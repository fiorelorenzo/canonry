/**
 * The seam of SPEC.md §11.2 and AGENTS.md's "one rule about packages/import that is easy
 * to break and expensive to fix": nothing outside this package knows which driver runs
 * behind `startJob`/`cancel`, and no provider or protocol type leaks past this file.
 * `GatewayDriver` (gateway-driver.ts, issue #23) is the only implementation that exists
 * yet; `SpoleDriver` (issue #34, deferred) will implement the same interface without
 * adding a single field here.
 *
 * SPEC.md §11.2 writes the interface as illustrative pseudocode,
 * `startJob(playbook, documents, budget) -> stream of {...}` and `cancel(jobId)`. Two
 * things that pseudocode elides but a real driver needs: a job id `cancel` can address
 * (assigned by whoever owns `import_job.id`, generally before the driver runs), and the
 * per-job read/write halves of the tool surface that SPEC.md §6.1 keeps out of the
 * model's hands (`sources`, `images` - issues #25 and #40). Both are folded into the
 * single `ImportJob` argument below rather than added as new positional parameters,
 * which is a documented deviation from the pseudocode's exact arity, not from its
 * meaning: `startJob` still takes a playbook, a document list and a budget, structured
 * as one object instead of three arguments.
 */
import type { ImportModelPurpose, LoadedPlaybook } from './playbook.js';
import type { StatementsRequest } from './statements.js';
import type { PlotRequest } from './plot.js';
import type { SourceReader } from './sources.js';
import type { ImageStore } from './images.js';
import type { ImportEntityKind, ImportPredicate } from '@canonry/tools';
import type { Locale } from '@canonry/lang';

/** One document, the unit of work SPEC.md §6.1 requires: "never the whole world, so
 * context cannot grow with the size of the export." */
export interface JobDocument {
	id: string;
	/** Path into this job's `SourceReader` where the document starts. */
	sourcePath: string;
	/** issue #24: this document runs on the premium purpose instead of the playbook's
	 * default, because the playbook's own `hardBytesThreshold` (playbook.ts) marked it
	 * hard. Set by whoever enumerates a job's documents, never by the model. */
	hard?: boolean;
	/** LOR-2087: the pages of a PDF an earlier run of this job had the model look at. */
	looked?: readonly number[];
}

/** Credit ceiling for the whole job (SPEC.md §6.7, §15: "a per-job ceiling... a clean
 * stop when it is reached with the proposals so far intact"), in the same credit unit
 * as `operation_price`/`proposal.credits`/`model_call.credits`. */
export interface JobBudget {
	maxCredits: number;
}

export interface EntityProposalPayload {
	localId: string;
	/** An `entity_kind` key: one of the shipped six or a kind of the job's universe's own. */
	type: string;
	name: string;
	aliases: string[];
	/** What the page shows of the entry; empty when only its hidden passages name it. */
	summary: string;
	/** What the page's hidden passages add, which players never read (LOR-1988). */
	secret?: string;
	/** Sentences of `summary` that give a plot away: the card marks them and hides none
	 * (LOR-2085). */
	plot?: string[];
	/** `externalId` is set where a re-import knows the file by something that outlasts its path
	 * (a Kanka entry's id). `ownsFile` is set on the entry the file is about, rather than one it
	 * names: that entry holds the file's source record, whichever of them is accepted first. */
	sourceRef: { documentId: string; path: string; externalId?: string; ownsFile?: boolean };
	evidenceSpan: { start: number; end: number };
	/** Set for a PDF. */
	pdf?: PdfEvidence;
	/** Asset ids returned by `image_store` (issue #40) that belong to this entity. Empty
	 * for the common case of a document with no images. */
	images: string[];
	/** issue #126, SPEC.md §17: the language of the *document* this entity came from,
	 * detected once per document by `@canonry/lang`'s `detectLanguage` (the same free,
	 * deterministic heuristic §17 requires for `entity.language`) and stamped onto every
	 * entity that document proposes - never reported by the model, which is exactly the
	 * "asked to translate a name" failure mode a self-reported field would invite. Null
	 * when the document's own text is too short or genuinely mixed to call, which is a
	 * real answer, not a missing one (SPEC.md §17, packages/lang/src/detect.ts). */
	language: Locale | null;
}

export interface RelationProposalPayload {
	fromLocalId: string;
	toLocalId: string;
	label: string;
	inverseLabel: string;
	cardinality: 'one_to_one' | 'one_to_many' | 'many_to_one' | 'many_to_many';
	sourceRef: { documentId: string; path: string };
	evidenceSpan: { start: number; end: number };
	/** Set for a PDF. */
	pdf?: PdfEvidence;
	/** Stated by a passage players do not see: the link lands marked "Only you". */
	hidden?: boolean;
}

/** Mirrors `import_job_status` (packages/db/src/schema/enums.ts) for the statuses that
 * apply to a single document's run within a job; the driver never touches that column
 * itself ("Shape is the driver's, and the database does not read it" - source.ts's
 * comment on `import_job.checkpoint`), but reusing its vocabulary keeps the two sides
 * of the seam speaking the same language. */
export type DocumentStatus = 'running' | 'finished' | 'stopped_at_ceiling' | 'cancelled' | 'failed';

export type JobEvent =
	| {
			type: 'proposal';
			jobId: string;
			documentId: string;
			step: number;
			proposal:
				| { kind: 'entity'; payload: EntityProposalPayload }
				| { kind: 'relation'; payload: RelationProposalPayload };
	  }
	| {
			type: 'progress';
			jobId: string;
			documentId: string;
			step: number;
			status: DocumentStatus;
			/** Counts computed by the driver from what actually ran in this document, never
			 * from a value the model claimed (SPEC.md §6.5, issue #33). */
			entityCount: number;
			relationCount: number;
			detail: string;
	  }
	| {
			type: 'usage';
			jobId: string;
			documentId: string;
			step: number;
			purpose: string;
			provider: string;
			modelId: string;
			inputTokens: number;
			outputTokens: number;
			credits: number;
			costEur: number;
			/** LOR-1695: the call was confirmed to have run on the GM's own provider key, as the
			 * transport that sent it says. */
			ownKey: boolean;
			/** issue #133: real wall-clock time of this model call, threaded straight into
			 * the `model_call` row job-runner.ts writes for it - the same field every other
			 * agent's `model_call.latency_ms` already carries. */
			latencyMs: number;
	  }
	| {
			type: 'partial_loss';
			jobId: string;
			documentId: string;
			step: number;
			/** issue #212: how many of this step's tool calls came back invalid - never every
			 * one of them, since a step that loses all of them yields the `progress`/`failed`
			 * event above (gateway-driver.ts's issue #134 check) instead of this one. The
			 * step's other, valid calls already landed as their own `proposal` events before
			 * this fires, and the document keeps running past it. */
			lostToolCallCount: number;
			detail: string;
	  }
	| {
			/** Something a document holds that was not proposed: an embedded file a parser does not
			 * read, or a text longer than the editor can save. */
			type: 'left_out';
			jobId: string;
			documentId: string;
			step: number;
			reason: 'embed' | 'too_long';
			path: string;
	  }
	| {
			/** A page of the document with no text that the model has been given to look at: sent
			 * with a call that was answered, not only rendered. A scanned page is charged once it
			 * has been (LOR-1323, LOR-2087). */
			type: 'page_looked';
			jobId: string;
			documentId: string;
			step: number;
			page: number;
	  }
	| {
			/** issue #623: an image in the export whose format Canonry does not store. The
			 * document keeps running: a picture it cannot keep is not a reason to abandon the
			 * text around it. Guardrail 7's habit applies to an image as much as to a
			 * sentence, so this is carried up to the job's `outcome_note` and shown on the
			 * review screen rather than left in a log the GM never opens. */
			type: 'image_skipped';
			jobId: string;
			documentId: string;
			step: number;
			/** The image's own path inside the export, the name a GM would recognise. */
			path: string;
			/** Its real format when the bytes could be identified, the export's own guess
			 * otherwise. */
			format: string;
	  };

/** How many documents of a job are read at once (LOR-1998). */
export const PARALLEL_DOCUMENTS = 4;

/** Where in a PDF a proposal comes from (guardrail 3): the page, and words of it. `pictured` words
 * were read off the page's picture, so no text holds them to be checked against. */
export interface PdfEvidence {
	page: number;
	quote: string;
	pictured?: true;
}

/** A `startJob` return value is a stream, decorated with the id `cancel` addresses -
 * the id is available synchronously, before the first event is awaited.
 *
 * Documents may be read several at a time, but the stream delivers them one at a time in the
 * job's order: the events of one document are contiguous. `usage` is the exception, and may
 * arrive for a document whose other events come later or, after a cancel, never do. */
export interface JobStream extends AsyncIterable<JobEvent> {
	readonly jobId: string;
}

export interface ImportJob {
	id: string;
	playbook: LoadedPlaybook;
	documents: JobDocument[];
	budget: JobBudget;
	sources: SourceReader;
	images: ImageStore;
	/** LOR-2091: the files of the pages kept as rules or left out, which no tool shows a model,
	 * whatever document it is reading. */
	withheld?: ReadonlySet<string>;
	/** The kinds `entity_propose` may use, from the job's universe. Absent means the shipped
	 * six, which is what every existing caller of this seam gets. */
	entityKinds?: readonly ImportEntityKind[];
	/** The ties the job's universe already names, which the model is asked to reuse. */
	predicates?: readonly ImportPredicate[];
	/** The most documents read at once, where fewer than `PARALLEL_DOCUMENTS` may be. */
	parallel?: number;
	/** Asked before every model call, since documents are read ahead of what the caller has
	 * taken from the stream: a caller that no longer wants calls cancels from here. */
	beforeCall?: () => Promise<void>;
}

/** What a model picked, and what the call cost. */
export interface StatementsAnswer extends CallCost {
	/** For each entry asked about, the places of the sentences that are new. */
	picks: number[][];
}

export interface PlotAnswer extends CallCost {
	/** For each entry asked about, the sentences that give a plot away. */
	picks: string[][];
}

export interface CallCost {
	provider: string;
	modelId: string;
	inputTokens: number;
	outputTokens: number;
	costEur: number;
	credits: number;
	ownKey: boolean;
	latencyMs: number;
}

export interface ImportDriver {
	startJob(job: ImportJob): JobStream;
	/** `out_of_time`: the job's own clock ran out, rather than somebody stopping it, and a
	 * document already read to its end is delivered as read (LOR-2093). */
	cancel(jobId: string, why?: 'out_of_time'): void;
	/** Which sentences of a page say something new of entries that have their own page
	 * (LOR-2011). A driver that reads with no model has none. */
	newStatements?(
		request: StatementsRequest,
		purpose: ImportModelPurpose
	): Promise<StatementsAnswer>;
	/** Which sentences of what was written of a page's entries give a plot away (LOR-2085). A
	 * driver that reads with no model has none. */
	plotSentences?(request: PlotRequest, purpose: ImportModelPurpose): Promise<PlotAnswer>;
}
