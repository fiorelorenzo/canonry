/**
 * The composition root import's other pieces predicted (driver.ts's own comment: "the
 * composition root that wires a real import job together... is the one place that needs
 * both @canonry/db and @canonry/import in scope"). `ImportJobRunner` is that place for
 * issues #26, #27, #30 and #36: it drives an `ImportDriver` against real Postgres,
 * turning its event stream into `import_job` lifecycle transitions, checkpoints, real
 * proposals and `entity_source_ref` bookkeeping.
 *
 * `GatewayDriver`, `tools.ts`, `driver.ts`, `sources.ts`, `images.ts` and `playbook.ts`
 * stay exactly as DB-agnostic and independently testable as before - this file is
 * additive, the one place in the package that imports `@canonry/db`.
 *
 * Six responsibilities, one per acceptance criterion of this wave (the sixth added by
 * issue #133):
 *
 * - **Admission** (issue #30): `admitAndCreateImportJob` checks the queue's global
 *   concurrency limit and the per-user quota (jobs, documents, currency) before a job ever
 *   touches the driver. The currency is what `quoteImport` says the job will take (LOR-2027).
 * - **Lifecycle and timeout** (issue #26): `run` owns a wall-clock timeout independent of
 *   whatever HTTP request or browser tab kicked it off, calls `cancel` itself when it
 *   fires, and settles the job exactly once through `settleImportJob`.
 * - **Checkpoint and resume** (issue #27): every document that finishes (however it
 *   finishes) is recorded in `import_job.checkpoint`; `run` called again on the same job
 *   id skips whatever the checkpoint already marks finished.
 * - **Idempotency** (issue #36): before a document is even handed to the driver, its
 *   content hash is checked against `entity_source_ref` - an unchanged document costs
 *   nothing and produces nothing, which is what makes a second import of the same export
 *   a no-op rather than a duplicate.
 * - **Matching and proposal persistence** (issues #36, #37, #160, §6.1's merge-engine
 *   line): every entity a document proposes is resolved through `resolveMatch` before it
 *   becomes a `proposal` row - exact source ref first, semantic similarity after, never
 *   a silent guess in the in-between band. The candidate pool for that similarity step is
 *   committed canon *and* this same job's own still-pending `create` proposals (issue
 *   #160): a document that names an entity a document earlier in this job already
 *   introduced folds into that pending proposal instead of writing a second, colliding
 *   one - `materializeDocumentProposals`'s own comment has the detail.
 * - **Relation vocabulary** (decision K1, issue #190): every relation's label is
 *   resolved through `@canonry/copilot`'s `resolveRelationType` before it becomes a
 *   `proposal` row - only its `'existing'` outcome may be used without a human
 *   (guardrail 1: a relation type is content, not configuration). The other three
 *   outcomes never write a `relation_type` row from here; they become a vocabulary
 *   proposal a GM accepts, one per distinct question per job rather than one per
 *   relation - `proposeRelationTypeVocabulary`'s own comment has the detail.
 * - **Cost attribution** (issue #133): every `usage` event a driver yields writes its own
 *   `model_call` row (agent `'import'`, operation naming the step's purpose) via
 *   `@canonry/ai`'s `recordCall` - real tokens and real euro cost, but zero credits,
 *   since the user is charged once per document below rather than once per call. The
 *   one real charge (`chargeImportDocument`, `operation: 'import.document'`, unchanged from
 *   before this issue) now points its `credit_transaction` row at the document's most
 *   recent `model_call` row instead of leaving `model_call_id` null.
 *
 * **A relation whose ends this same job is still only proposing** (issue #613). This used to
 * be a stated scope boundary: `proposal.kind = 'relation'` wanted two real entity ids, and a
 * relation that had neither was dropped, on the reasoning that the entities were still
 * proposed and a later import would supply the link. That reasoning held while a relation was
 * an occasional edge between two documents. It stopped holding when #603 made the point of
 * reading `.one` the parent/subpage tree, which arrives whole on run one: measured on a real
 * notebook, 203 of 203 relations had both ends new and every one was thrown away, tokens paid
 * for and output discarded.
 *
 * So an endpoint may now be a *proposal* rather than an entity
 * (`proposal.target_entity_proposal_id` / `related_entity_proposal_id`, whose comment in
 * `packages/db`'s `schema/proposal.ts` carries the state table). The relation is a real,
 * pending `relation` proposal from the moment this file writes it: in the queue, showing its
 * own evidence, rejectable. Three pieces, and nothing else:
 *
 *  - here, `RelationEndpoint` says which of the three shapes each end is (an existing
 *    entity, a pending `create` an earlier document folded onto, or a `create` in this same
 *    document's plan, which has no id until `createProposalPlan` chooses one and therefore
 *    travels as an index into that plan);
 *  - `acceptProposal` on the entry at one end fills that end's entity id in
 *    (`resolveRelationEndpoints`). That writes no relation and touches no canon: it swaps a
 *    pointer on a row that stays `pending`, and the relation still reaches canon only through
 *    its own accept, with its own allowed_from/allowed_to check (#191). Guardrail 1 is why it
 *    is a pointer swap and not a cascade that writes the edge;
 *  - `rejectProposal` on that entry settles the relations that can now never resolve as
 *    `superseded`, so nothing sits pending forever pointing at an entry that will not exist.
 *
 * Two drops remain, and both are drops because no accept order reaches them: an endpoint the
 * engine declined outright (a bare mention, issue #479, or a local id the model named in a
 * relation without ever proposing an entity for it), and both ends landing on the *same*
 * entry (issue #160), which `relation_from_ne_to` would refuse anyway.
 */
import {
	acceptAnyImportProposal as dbAcceptAnyImportProposal,
	acceptImportProposal as dbAcceptImportProposal,
	addTieEvidence,
	admitImportJob,
	candidateEntitiesForMatching,
	checkImportQuota,
	createImportJob,
	createProposalPlan,
	parsedTextFor,
	importedTies,
	addTieStatement,
	openTieEndCards,
	recordTieStatement,
	withdrawTieEndCards,
	type ImportedTie,
	type TieStatement,
	findEntityBySourceRef,
	adoptSourceKeys,
	entriesByPageKey,
	type PageEntry,
	fileImportedBefore,
	universeGenerationOn,
	entitiesByAliasIdentity,
	entitiesByIdentity,
	entityUpdateTargetsByIds,
	freeImportPagesLeft,
	getBalance,
	getSubscriptionPlan,
	FREE_PLAN_SUBSCRIPTION_CREDITS,
	importChargeKey,
	paidImportDocuments,
	importJobsAhead,
	setImportDocumentPages,
	laterImportReads,
	chargeImportDocument,
	relationEndpointTypesByIds,
	foldEntitySightingIntoPendingProposal,
	getImportJob,
	keepRulesPage,
	type KeptRulesPage,
	ImportJobNotFoundError,
	ImportLeaseLostError,
	InsufficientCreditsError,
	holdUnits,
	listByoKeys,
	releaseHold,
	renewHold,
	availableCredits,
	importQuotaForUser,
	importUsageForUser,
	isRelationTypeProposalKind,
	listEntityKindsForUniverse,
	importCards,
	leaveOffTakenNames,
	entityKindIndexForUniverse,
	addStatements,
	foldMentionCard,
	lockImportCards,
	worldNames,
	rewriteAdditions,
	additionSubject,
	additionSubjects,
	type AdditionTarget,
	type AdditionSubject,
	pendingImportCards,
	pendingImportUpdate,
	refreshImportCard,
	refreshImportUpdate,
	proposeRelationTypeVocabulary,
	pendingNewRelationTypes,
	addCardPictures,
	type ImportCard,
	queuePositionFor,
	recordEntitySourceRef,
	recordProposalDiff,
	listRelationTypesForUniverse,
	settleImportJob,
	statedTies,
	tieKeys,
	syncMissingEntitySourceRefs,
	updateImportJobCheckpoint,
	addImportJobProposals,
	type AcceptImportProposalInput,
	type CreateImportJobInput,
	type ImportDocumentPages,
	type CreateProposalPlanCandidate,
	type Db,
	type ImportJobRow,
	type MatchCandidatePool,
	type MatchCandidateRow,
	type ProposalRow,
	type RelationEndpointTypes,
	type TieEnd,
	type RelationTypeVocabResolutionInput,
	sql,
	dismissedPlot
} from '@canonry/db';
import { PARSED_IMPORT_MODEL_ID } from '@canonry/db/schema';
import {
	resolveRelationType,
	type Embedder,
	type RelationTypeResolution,
	importRationale,
	type ImportReason,
	type VocabularyReason
} from '@canonry/copilot';
import {
	plotUnits,
	stillOpen,
	sentenceKey,
	sentenceSpans,
	splitSecretBlocks,
	stripSecretsForPlayers,
	withoutArticle,
	shippedRelationKey,
	tieKey,
	wholeMentions,
	type Locale
} from '@canonry/lang';
import {
	chargeFor,
	recordCall,
	OwnKeyError,
	hasOwnKey,
	runForAccount,
	resolveModel,
	ModelNotConfiguredError,
	ownTextKeysEnabled
} from '@canonry/ai';
import {
	aliasLanguagesFromFrontmatter,
	tagAliasesFromSource,
	withoutFiling
} from './alias-tags.js';
import type { ImportPredicate } from '@canonry/tools';
import type { PlotRequest } from './plot.js';
import { fileNames, gmNote, passagesText, sourcePrivacy, splitHidden } from './hidden.js';
import {
	inParts,
	pageSentences,
	unsaidSentences,
	wordsOf,
	pageText,
	type PageSentence,
	type StatementsRequest
} from './statements.js';
import type {
	DocumentStatus,
	EntityProposalPayload,
	ImportDriver,
	ImportJob,
	JobBudget,
	JobDocument,
	JobEvent,
	RelationProposalPayload
} from './driver.js';
import { PARALLEL_DOCUMENTS } from './driver.js';
import { genericTarget, saidAsCommonNoun, type KnownThing } from './generic-mention.js';
import { withoutSourceTalk } from './source-talk.js';
import { onTextPage, pdfPageAt, pdfPages } from './pdf.js';
import type { LoadedPlaybook } from './playbook.js';
import { SCANNED_PAGE_CHARS, sourceKey, type SourceReader } from './sources.js';
import { fileHistory, pagesOf, readFileForImport, PARSED_HASH_PREFIX } from './file-history.js';
import { filesOfDocument, rulesDraft } from './rules-draft.js';
import type { ImageStore } from './images.js';
import {
	jobPictures,
	pictureReport,
	placePictures,
	recordFates,
	unplacedPictures,
	type ImportPictureReport,
	type JobPictures,
	type PictureFate,
	type PictureSlot,
	type PlacedPictures
} from './job-pictures.js';
import type { PictureWhy, SkippedFile } from './pictures.js';
import type { KankaDocument, KankaIndex } from './kanka.js';
import { UploadReaderError } from './reader-process.js';
import {
	findIdentityCollision,
	normalizeForMatching,
	withoutNumberedSiblings,
	oneLineSummary,
	resolveMatch,
	type IdentityCandidate,
	type MatchCandidate,
	type MatchThresholds,
	type SimilarityFn
} from './matching.js';
import {
	bodyWriteVerdict,
	isBareMention,
	pruneForeignAliases,
	updatePatchAddsNothing
} from './proposal-guards.js';
import type { OutcomeNoteLossy, OutcomeNoteOffender, OutcomeNotePayload } from './outcome-note.js';
import { passagesOf, type Passage } from './coverage.js';
import {
	checkedDocument,
	leftAcrossJob,
	leftDocument,
	leftOfDocument,
	patchText,
	type CheckedDocument,
	type DocumentCards,
	type LeftDocument,
	type LeftPassage,
	type LeftSaved
} from './left-out.js';

// ---------------------------------------------------------------------------
// Estimate (issue #30: "an estimate before the run covering size, time and cost").
// ---------------------------------------------------------------------------

/** What the GM is told a job will take before it starts (issue #30). */
export interface ImportEstimate {
	documentCount: number;
	estimatedMinutes: number;
	/** The credits the job will take from the balance (`quoteImport`), which admission checks
	 * it against. Not what reading it costs us, which only sizes the job's ceiling. */
	estimatedCredits: number;
}

// ---------------------------------------------------------------------------
// Admission (issue #30: queue, concurrency limit, per-user quota).
// ---------------------------------------------------------------------------

export type ImportQuotaRefusalReason = 'jobs_quota' | 'documents_quota' | 'insufficient_credits';

export class ImportQuotaExceededError extends Error {
	constructor(public readonly reason: ImportQuotaRefusalReason) {
		super(`import job refused at admission: ${reason}`);
		this.name = 'ImportQuotaExceededError';
	}
}

export interface AdmitAndCreateImportJobInput extends CreateImportJobInput {
	estimate: ImportEstimate;
	concurrencyLimit: number;
}

export interface AdmitAndCreateImportJobResult {
	jobId: string;
	admitted: boolean;
	/** 1-based position among still-queued jobs, 0 once admitted (SPEC.md §6.7's "third
	 * in queue"). */
	queuePosition: number;
}

/** The credits an import estimate costs `userId`: none when each model an import can use has
 * their own key (LOR-1695). */
export async function importCredits(db: Db, userId: string, estimated: number): Promise<number> {
	for (const purpose of ['import', 'premium', 'multimodal'] as const) {
		let provider: string;
		try {
			provider = (await resolveModel(db, purpose)).provider;
		} catch (err) {
			// A purpose with no model configured is never called.
			if (err instanceof ModelNotConfiguredError) continue;
			throw err;
		}
		if (!(await hasOwnKey(db, userId, provider))) return estimated;
	}
	return 0;
}

export interface ImportQuote {
	/** The pages that will be read (`countImportDocuments`). */
	pages: number;
	/** How many of them are free imported pages. */
	freePages: number;
	/** The price of `import.document`. */
	pagePrice: number;
	credits: number;
}

/** What `userId` can count on for a job that holds nothing yet: the free imported pages left
 * once the jobs ahead of it take theirs, and the pages those will pay for. */
async function afterJobsAhead(
	db: Db,
	userId: string,
	job?: Pick<ImportJobRow, 'id' | 'createdAt'>
) {
	let free = await freeImportPagesLeft(db, userId, job?.id);
	let paidAhead = 0;
	for (const ahead of await importJobsAhead(db, userId, job?.createdAt)) {
		if (ahead.id === job?.id) continue;
		const pages = await importPagesToPay(db, ahead);
		const freed = Math.min(pages, Math.max(0, free));
		free -= freed;
		paidAhead += pages - freed;
	}
	return { free: Math.max(0, free), paidAhead };
}

const roundCredits = (credits: number) => Math.round(credits * 10_000) / 10_000;

/**
 * LOR-2027: what reading `pages` pages takes from `userId`, which is what the GM reads, what
 * the balance is checked against and what the run charges: the price of `import.document` for
 * each, less the free imported pages, and nothing on the account's own keys. The free pages a
 * running import holds, or one waiting or not yet holding will take, are not counted on.
 * `job` is the job being quoted, when it exists already.
 */
export async function quoteImport(
	db: Db,
	input: { userId: string; pages: number; job?: Pick<ImportJobRow, 'id' | 'createdAt'> }
): Promise<ImportQuote> {
	const { pages, job } = input;
	const { credits: pagePrice } = await chargeFor(db, 'import.document');
	const nothing = { pages, freePages: 0, pagePrice, credits: 0 };
	if (pages === 0 || pagePrice === 0) return nothing;
	if ((await importCredits(db, input.userId, pagePrice)) === 0) return nothing;
	const { free } = await afterJobsAhead(db, input.userId, job);
	const freePages = Math.min(pages, free);
	const credits = roundCredits((pages - freePages) * pagePrice);
	return { pages, freePages, pagePrice, credits };
}

/** LOR-2077: how much of an import the free pages and the balance cover now. */
export interface ImportCover {
	/** The documents that wait: the first that does not fit and every one after it. */
	waiting: string[];
	waitingPages: number;
	/** What reading the waiting ones takes, after `now`. */
	waitingCredits: number;
	/** The documents that alone take more than the plan gives in a month, neither read nor
	 * waited for. */
	passed: string[];
	/** What reading all of them takes. */
	all: ImportQuote;
	/** What reading the ones that fit takes: `all` when none waits. */
	now: ImportQuote;
	/** The credits there are for it: the balance less what is held for other work and what the
	 * imports ahead of it will take. */
	creditsLeft: number;
}

/**
 * Takes the documents in the order they are read until the next one does not fit, never a part
 * of one. One that does not fit and would not even if the month turned now is passed over, so
 * that it does not hold back the ones after it.
 */
export async function coverImport(
	db: Db,
	input: {
		userId: string;
		documents: { id: string; pages: number }[];
		job?: Pick<ImportJobRow, 'id' | 'createdAt'>;
	}
): Promise<ImportCover> {
	const { userId, documents, job } = input;
	const total = documents.reduce((sum, document) => sum + document.pages, 0);
	const all = await quoteImport(db, { userId, pages: total, ...(job ? { job } : {}) });
	const whole = { waiting: [], waitingPages: 0, waitingCredits: 0, passed: [], all, now: all };
	if (all.credits === 0) return { ...whole, creditsLeft: 0 };
	const { paidAhead } = await afterJobsAhead(db, userId, job);
	const available = await availableCredits(db, userId, job?.id);
	const creditsLeft = Math.max(0, roundCredits(available - paidAhead * all.pagePrice));
	const reach = all.freePages + Math.floor(creditsLeft / all.pagePrice + 1e-9);
	if (total <= reach) return { ...whole, creditsLeft };
	const { plan } = await getBalance(db, userId);
	const monthly =
		getSubscriptionPlan(plan)?.subscriptionCreditsPerPeriod ?? FREE_PLAN_SUBSCRIPTION_CREDITS;
	const monthPages = Math.floor(monthly / all.pagePrice + 1e-9);
	let pages = 0;
	let waitingPages = 0;
	const waiting: string[] = [];
	const passed: string[] = [];
	for (const document of documents) {
		if (waiting.length === 0 && pages + document.pages <= reach) {
			pages += document.pages;
		} else if (document.pages > Math.max(0, all.freePages - pages) + monthPages) {
			passed.push(document.id);
		} else {
			waiting.push(document.id);
			waitingPages += document.pages;
		}
	}
	const freePages = Math.min(pages, all.freePages);
	const credits = roundCredits((pages - freePages) * all.pagePrice);
	const freeAfter = all.freePages - freePages;
	return {
		waiting,
		waitingPages,
		waitingCredits: roundCredits(Math.max(0, waitingPages - freeAfter) * all.pagePrice),
		passed,
		all,
		now: { pages, freePages, pagePrice: all.pagePrice, credits },
		creditsLeft
	};
}

/** The documents of a job with pages still to pay for: those no run has finished, skipped as
 * unchanged or charged, and the scans charged only for the pages a run got to (LOR-2087). */
async function documentsNotSettled(db: Db, job: ImportJobRow) {
	const { documents, scans } = readCheckpoint(job.checkpoint);
	const done = new Set(
		Object.entries(documents)
			.filter(([, { status }]) => status === 'finished' || status === 'skipped_unchanged')
			.map(([id]) => id)
	);
	const paid = await paidImportDocuments(db, job);
	return (id: string) => !done.has(id) && (scans?.[id] !== undefined || !paid.has(id));
}

/** LOR-2091: a document no model reads and nobody pays for: a rules page, kept or left out, or
 * one an import with generation off does not read. */
const readByNobody = (counted: ImportDocumentPages | undefined): boolean =>
	counted?.rules !== undefined || counted?.unread === true;

/** A document's id is `doc-<n>`, counted in the order they are read (documents.ts). */
const documentNumber = (id: string) => Number(id.slice(id.indexOf('-') + 1));

/** The documents of a job still to be charged, in the order they are read, those waiting or
 * passed over included. Counted from the rows, without reading the upload. */
export async function importDocumentsToPay(db: Db, job: ImportJobRow) {
	const open = await documentsNotSettled(db, job);
	const { scans } = readCheckpoint(job.checkpoint);
	return Object.entries(job.documentPages)
		.filter(([id, counted]) => !counted.unchanged && !readByNobody(counted) && open(id))
		.map(([id, { pages, path, waits, passed }]) => ({
			id,
			pages: pages - (scans?.[id]?.charged ?? 0),
			path,
			/** Whether the job as it stands reads it. */
			held: waits === true || passed === true
		}))
		.filter(({ pages }) => pages > 0)
		.sort((a, b) => documentNumber(a.id) - documentNumber(b.id));
}

/** The pages the job will be charged for as it stands: those of `importDocumentsToPay` it
 * reads. A job from before pages were counted has one page a document. */
export async function importPagesToPay(db: Db, job: ImportJobRow): Promise<number> {
	if (Object.keys(job.documentPages).length === 0) {
		const open = await documentsNotSettled(db, job);
		let pages = 0;
		for (let n = 1; n <= job.documentCount; n += 1) if (open(`doc-${n}`)) pages += 1;
		return pages;
	}
	return (await importDocumentsToPay(db, job)).reduce(
		(sum, document) => (document.held ? sum : sum + document.pages),
		0
	);
}

/** `documentPages` with these left waiting and passed over, and no other. */
export function withUnread(
	documentPages: Record<string, ImportDocumentPages>,
	{ waiting, passed }: Pick<ImportCover, 'waiting' | 'passed'>
): Record<string, ImportDocumentPages> {
	const waits = new Set(waiting);
	const over = new Set(passed);
	return Object.fromEntries(
		Object.entries(documentPages).map(([id, { waits: _, passed: __, ...counted }]) => [
			id,
			waits.has(id)
				? { ...counted, waits: true }
				: over.has(id)
					? { ...counted, passed: true }
					: counted
		])
	);
}

/**
 * Quota (jobs, documents, currency) checked first, since a job that will never be allowed to
 * run should never occupy a queue slot; then the job, queued. Throws
 * `ImportQuotaExceededError` before creating any row when quota refuses - a refused job leaves
 * no trace to clean up.
 */
export async function createImportJobWithinQuota(
	db: Db,
	input: CreateImportJobInput & { estimate: ImportEstimate }
): Promise<ImportJobRow> {
	if (input.createdBy) {
		const [quota, usage, available] = await Promise.all([
			importQuotaForUser(db, input.createdBy),
			importUsageForUser(db, input.createdBy, periodStartFloor(input)),
			availableCredits(db, input.createdBy)
		]);
		const check = checkImportQuota({
			quota,
			usage,
			availableCredits: available,
			estimate: {
				...input.estimate,
				estimatedCredits: await importCredits(db, input.createdBy, input.estimate.estimatedCredits)
			}
		});
		if (!check.allowed) throw new ImportQuotaExceededError(check.reason);
	}

	return createImportJob(db, input);
}

/** The full admission decision, `createImportJobWithinQuota` and then the concurrency limit,
 * for a caller that runs the job itself. */
export async function admitAndCreateImportJob(
	db: Db,
	input: AdmitAndCreateImportJobInput
): Promise<AdmitAndCreateImportJobResult> {
	// One transaction: a job visible as `queued` in between is any import queue's to start, and
	// this caller would then run it a second time.
	const { job, admission } = await db.transaction(async (handle) => {
		const tx = handle as unknown as Db;
		const job = await createImportJobWithinQuota(tx, input);
		return { job, admission: await admitImportJob(tx, job.id, input.concurrencyLimit) };
	});
	const queuePosition = admission.admitted ? 0 : await queuePositionFor(db, job.id);
	return { jobId: job.id, admitted: admission.admitted, queuePosition };
}

/** A job's quota resets on its `user_billing.period_start` - `importQuotaForUser`
 * already reads that column, but the usage count needs the same boundary as its own
 * argument, so this reads the period start once up front for both calls to share. */
function periodStartFloor(input: { createdBy: string | null }): Date {
	void input;
	// A billing period is at most a month; a 31-day floor is a safe, cheap upper bound
	// that never undercounts usage even if `user_billing.period_start` has not been read
	// yet at the point this function is called (admitAndCreateImportJob reads the real
	// period_start via importQuotaForUser in the same Promise.all, but importUsageForUser
	// needs its own `since` argument before that result is available).
	return new Date(Date.now() - 31 * 24 * 60 * 60 * 1000);
}

// ---------------------------------------------------------------------------
// Slugging entities created from a proposal (issue #36's `patch.slug`).
// ---------------------------------------------------------------------------

function slugify(name: string): string {
	const base = name
		.normalize('NFKD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
	return base.length > 0 ? base : 'entity';
}

// ---------------------------------------------------------------------------
// The runner.
// ---------------------------------------------------------------------------

interface DocumentBuffer {
	entities: Map<string, EntityProposalPayload>;
	relations: RelationProposalPayload[];
}

/** What a checkpoint entry can say about one document. `skipped_unchanged` is not a
 * `DocumentStatus`, deliberately: no driver ever emits it, because it is this runner's own
 * record that it never handed the document to a driver at all. It used to be written as
 * `finished`, which made a skipped document indistinguishable from one that ran and let a
 * partial re-import divide its real spend by all its documents (issue #620). Both are
 * terminal for a resume: neither is re-run when `run` is called again on the same job. */
type CheckpointDocumentStatus = DocumentStatus | 'skipped_unchanged';

/** What a note that is an entry the world already had came to: skipped as unchanged since the
 * last import, read and holding nothing to add, or proposing an update to the entry. */
export type ImportMatchOutcome = 'unchanged' | 'nothing_new' | 'update';

export interface ImportNoteMatch {
	/** The note, by its path in the source. */
	path: string;
	entityId: string;
	outcome: ImportMatchOutcome;
}

interface CheckpointDocument {
	status: CheckpointDocumentStatus;
	/** Set on a document read to the end: what re-imports know the file by, and its content. A
	 * later job reads it again only if it changed (`filesReadInFull`). */
	key?: string;
	hash?: string;
	/** How long the model took over it, its calls summed: what the estimate is learnt from, since
	 * documents read at once share the job's wall clock (LOR-1998). */
	modelMs?: number;
	/** Set together, when the note matched entries the world already had (LOR-1678). */
	path?: string;
	matched?: Omit<ImportNoteMatch, 'path'>[];
	/** A page a model has read and not yet been asked about what it says of other entries, which
	 * the job does once every page is written (LOR-2011). `recordAs` is the entry whose source
	 * record the page earns once it has been asked about. It stays until the page has been asked:
	 * a continued job asks it, and so does a later import of the unchanged page. */
	unasked?: { recordAs?: string };
	/** LOR-2091: a document of the rules pages the GM was asked about, what came of it and the
	 * file it is in. No `path` beside `rules` on one left out: nothing has read it. */
	/** `id` is the world's rules page, none for a document left out. */
	rules?: { did: KeptRulesPage | 'left'; title: string; path: string; id?: string };
	/** LOR-2091: not read, generation being off. */
	unread?: true;
	/** LOR-2093: the passages of this document that no card carries. */
	left?: LeftDocument;
	/** LOR-2093: the document was not checked for them (`passagesOf`). */
	unlisted?: true;
	/** Sentences about the note the model wrote, which went into no card. */
	remarks?: { path: string; sentences: string[] };
}

/** Who reads an import's documents: a model, or a parser with no model (B199). */
type ImportReading = 'model' | 'rules';

/** How far the job has got in a PDF with pages that have no text (LOR-2087). Kept by a
 * Continue, which reads the rest of it. */
interface ScanProgress {
	/** The pages with no text whose proposals are written. */
	looked: number[];
	/** The pages of the document already paid for. */
	charged: number;
}

interface CheckpointShape {
	documents: Record<string, CheckpointDocument>;
	scans?: Record<string, ScanProgress>;
	/** LOR-2259: what became of each picture a page shows, by its path. */
	pictures?: Record<string, PictureFate>;
	/** Why each other picture of the upload is on no card, as of the last run. */
	unplaced?: Record<string, PictureWhy>;
	/** The files of the upload that are neither pages nor pictures. */
	skipped?: SkippedFile[];
}

/** The pages with no text of a document that no run of the job has looked at. */
const scanPagesLeft = (
	progress: ScanProgress | undefined,
	counted: ImportDocumentPages | undefined
): number =>
	progress && counted?.scan ? Math.max(0, counted.scan.scanned - progress.looked.length) : 0;

/** LOR-2087: whether an earlier run of this job left pages of this document not looked at, so
 * that it is read on although an accepted card has recorded the file as it is. */
export function importScanGoesOn(
	checkpoint: unknown,
	documentId: string,
	counted: ImportDocumentPages | undefined
): boolean {
	return scanPagesLeft(readCheckpoint(checkpoint).scans?.[documentId], counted) > 0;
}

/** The documents of an import a model still has something to do with: those no run has read to
 * the end, and those read and still to be asked about (LOR-2011). A continued job's budget and
 * time are for both, by their pages; only the first cost the GM anything. */
export function importJobWorkLeft(
	checkpoint: unknown,
	documents: JobDocument[],
	documentPages: Record<string, ImportDocumentPages> = {}
): { unread: number; unasked: number; pages: number } {
	const recorded = readCheckpoint(checkpoint).documents;
	let unread = 0;
	let unasked = 0;
	let pages = 0;
	for (const { id } of documents) {
		const read = recorded[id];
		if (read?.status !== 'finished' && read?.status !== 'skipped_unchanged') unread += 1;
		else if (read.unasked) unasked += 1;
		else continue;
		const counted = documentPages[id];
		pages += readByNobody(counted) ? 0 : (counted?.pages ?? 1);
	}
	return { unread, unasked, pages };
}

/** A page of an import's result: its path only where another listed page has its title, and the
 * id of the rules page it is, where it is one. */
export interface ReportedRulesPage {
	title: string;
	path?: string;
	id?: string;
}

/** LOR-2091: what an import did with the pages it recognised as rules pages, by title, and how
 * many documents it left unread with generation off. */
export function importJobRulesPages(checkpoint: unknown): {
	kept: ReportedRulesPage[];
	updated: ReportedRulesPage[];
	edited: ReportedRulesPage[];
	left: ReportedRulesPage[];
	unread: number;
} {
	const report = {
		kept: [] as ReportedRulesPage[],
		updated: [] as ReportedRulesPage[],
		edited: [] as ReportedRulesPage[],
		left: [] as ReportedRulesPage[],
		unread: 0
	};
	const documents = Object.values(readCheckpoint(checkpoint).documents);
	// A page that already said the same was kept before: this import did nothing with it.
	const listed = documents.flatMap(({ rules }) =>
		rules && rules.did !== 'unchanged' ? [{ ...rules, did: rules.did }] : []
	);
	const titles = new Map<string, number>();
	for (const { title } of listed) titles.set(title, (titles.get(title) ?? 0) + 1);
	for (const { did, title, path, id } of listed) {
		report[did].push({
			title,
			...(titles.get(title)! > 1 ? { path } : {}),
			...(id ? { id } : {})
		});
	}
	for (const pages of [report.kept, report.updated, report.edited, report.left]) {
		pages.sort(
			(a, b) => a.title.localeCompare(b.title) || (a.path ?? '').localeCompare(b.path ?? '')
		);
	}
	report.unread = documents.filter((document) => document.unread).length;
	return report;
}

/** LOR-2093: the documents of a job with passages no card carries, in the job's order: a path only
 * where another listed document has its title, and the entries the document matched. */
export function importJobLeftPassages(checkpoint: unknown): {
	/** The document, which saving the page names. */
	id: string;
	title: string;
	path?: string;
	/** The file the page is in, whatever its title. */
	file: string;
	passages: LeftPassage[];
	more: number;
	entryIds: string[];
	saved?: LeftSaved;
}[] {
	const listed = Object.entries(readCheckpoint(checkpoint).documents)
		.flatMap(([id, { left, matched }]) =>
			left ? [{ id, left, entryIds: (matched ?? []).map((match) => match.entityId) }] : []
		)
		.sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
	const titles = new Map<string, number>();
	for (const { left } of listed) titles.set(left.title, (titles.get(left.title) ?? 0) + 1);
	return listed.map(({ id, left, entryIds }) => ({
		id,
		title: left.title,
		...(titles.get(left.title)! > 1 ? { path: left.path } : {}),
		file: left.path,
		passages: left.passages,
		more: left.more,
		entryIds,
		...(left.saved ? { saved: left.saved } : {})
	}));
}

/** What the model wrote about the notes of a job and no card holds, by page. */
export function importJobRemarks(checkpoint: unknown): { path: string; sentences: string[] }[] {
	return Object.values(readCheckpoint(checkpoint).documents)
		.flatMap(({ remarks }) => remarks ?? [])
		.sort((a, b) => a.path.localeCompare(b.path));
}

/** The notes of a job that turned out to be entries the world already had, by path. A note that
 * only names an entry in passing is not listed. */
export function importJobMatches(checkpoint: unknown): ImportNoteMatch[] {
	return Object.values(readCheckpoint(checkpoint).documents)
		.flatMap(({ path, matched }) => (matched ?? []).map((match) => ({ path: path!, ...match })))
		.sort((a, b) => a.path.localeCompare(b.path));
}

function readCheckpoint(value: unknown): CheckpointShape {
	if (typeof value !== 'object' || value === null) return { documents: {} };
	const record = value as Record<string, unknown>;
	const documents = record.documents;
	if (typeof documents !== 'object' || documents === null) return { documents: {} };
	return { ...(record as unknown as CheckpointShape) };
}

export interface ImportUploadReport extends ImportPictureReport {
	skipped: SkippedFile[];
}

/** LOR-2259: what an import's result says of the upload itself: the pictures it kept and where,
 * those it did not with why, and the files it left alone. */
export function importJobUploadReport(checkpoint: unknown): ImportUploadReport {
	const { pictures = {}, unplaced = {}, skipped = [] } = readCheckpoint(checkpoint);
	return { ...pictureReport(pictures, unplaced), skipped };
}

/** Whether two recorded hashes are of the same file, however it was read. */
const sameContent = (a: string | null | undefined, b: string) =>
	a?.replace(PARSED_HASH_PREFIX, '') === b.replace(PARSED_HASH_PREFIX, '');

export interface RunImportJobParams {
	db: Db;
	driver: ImportDriver;
	dbJobId: string;
	universeId: string;
	/** Also the model's provenance system for `entity_source_ref.source_system` - the
	 * playbook id (SPEC.md §6.2's shipped playbooks) doubles as this identity. */
	sourceSystem: string;
	/** Charged to the user's balance whom the job runs for, or `null` for a system/no-op
	 * run that never spends the user's balance (SPEC.md §15's import charge is per
	 * document, not per job, but there is no document charge with nobody to charge). */
	userId: string | null;
	playbook: LoadedPlaybook;
	documents: JobDocument[];
	sources: SourceReader;
	images: ImageStore;
	budget: JobBudget;
	similarity: SimilarityFn;
	thresholds: MatchThresholds;
	/** Issue #189/#190, decision K1: the embedder `resolveRelationType` uses for its
	 * semantic rung, injected exactly like `similarity` above rather than imported, so
	 * this stays testable without a real gateway credential. */
	embedRelationLabel: Embedder;
	/** issue #26: this job cancels itself once this many milliseconds of wall clock pass,
	 * independent of whatever HTTP request or browser tab started it. */
	timeoutMs: number;
	/** issue #263: the reader's interface locale, threaded into each proposal's
	 * deterministic `rationale` (speech.ts's `IMPORT_RATIONALE_*`) and recorded on
	 * `proposal.locale` exactly like every other row this codebase writes speech into.
	 * Optional and defaulting to `'en'` so a caller with no request-scoped locale (a
	 * script, a test) still gets a real sentence rather than an unset one. */
	locale?: Locale;
	/** The process holding the job's lease (LOR-1714). Nothing is written or settled once the
	 * job is taken from it, and the run throws `ImportLeaseLostError`. */
	leaseHolder?: string | null;
	/** The job was running when its process went away: every document the checkpoint names is
	 * done with, whatever it ended as. */
	afterRestart?: boolean;
	/** `model` (the default) stops at the next step once the world's generation is switched off
	 * (guardrail 4). `rules` is a parser: it needs no generation, and what it reads is the GM's
	 * own (B199). */
	reading?: ImportReading;
}

/**
 * Why the relations one document proposed did not become `relation` proposals (issue
 * #613). Broken down rather than counted as one number, because the breakdown is the
 * whole question: a relation whose two ends are both entities this same job is proposing
 * becomes proposable the moment the GM accepts them, while one whose end the engine
 * declined outright has no accept order that reaches it. #573 already counted the total;
 * counting only the total is what made the loss look like an edge case for two releases.
 */
export interface RelationDropLedger {
	/** Every relation this document proposed that did not become a pending `relation`
	 * proposal in its own plan: the sum of the fields below but `deferred`. A relation held for a
	 * vocabulary question (decision K1) is not in here at all - it is waiting on a
	 * proposal the GM can already see, which is not a drop. */
	total: number;
	/** Both endpoints are entities this job proposes and has not written yet. */
	bothEndsProposed: number;
	/** One endpoint is canon that already exists, the other is one of this job's own
	 * pending proposals. */
	oneEndProposed: number;
	/** At least one endpoint is neither: the engine declined that sighting (a bare
	 * mention, issue #479) or the model named a local id it never proposed an entity
	 * for. No accept order reaches this one. */
	noEndProposed: number;
	/** Both endpoints resolved onto the same entity (issue #160). Never proposable at
	 * all: `relation_from_ne_to` refuses a self-loop. */
	selfLoop: number;
	/** The label was function words alone and named no tie for these two kinds (LOR-2188).
	 * The reading is asked to word one its own kinds leave no tie for, so one gets here when
	 * an end folded onto an entry of another kind, or the world's ties changed during the job.
	 * Its passage is on no card, and stays listed among what was left out. */
	unworded: number;
	/** Endpoints that are not real yet but were parked against the proposals that will
	 * make them real, so accepting those unblocks the relation into its own proposal.
	 * Counted apart from the drops above because it is the opposite of a drop. */
	deferred: number;
}

export function newRelationDropLedger(): RelationDropLedger {
	return {
		total: 0,
		bothEndsProposed: 0,
		oneEndProposed: 0,
		noEndProposed: 0,
		selfLoop: 0,
		unworded: 0,
		deferred: 0
	};
}

export interface DocumentOutcome {
	documentId: string;
	/** issue #177: `JobDocument.sourcePath`, the file a GM actually wrote and would
	 * recognise - `outcome_note` names a document by this rather than by `documentId`
	 * (an opaque `doc-1`) because it is read on a review screen, not a log. */
	sourcePath: string;
	status: DocumentStatus | 'skipped_unchanged';
	entityCount: number;
	relationCount: number;
	proposalsCreated: number;
	/** issue #212: tool calls in this document's steps that came back invalid and were
	 * skipped rather than executed, summed across every `partial_loss` event the run
	 * emitted for it (gateway-driver.ts, guardrail 3). Zero for a clean run and for
	 * `skipped_unchanged`, which never ran a step at all. */
	lostToolCallCount: number;
	/** issue #613: what became of the relations this document proposed. All zeroes for a
	 * document that never reached the merge engine (`skipped_unchanged`, `cancelled`,
	 * `failed`), which is the honest answer for one: nothing became of them because
	 * nothing was decided. */
	droppedRelations: RelationDropLedger;
	/** issue #627: sightings in this document whose candidate pool was capped, so the merge
	 * decision that followed saw part of the universe or part of the job rather than all of
	 * it. Zero is the normal answer and the one every import under the cap gives; a non-zero
	 * count is what says a fold rate measured on this run is not comparable with one measured
	 * on a smaller universe. */
	truncatedPools: number;
	/** issue #666: sightings in this document whose pool the *pre-filter* cut, which is a
	 * different and much earlier cap than the one above. `candidateEntitiesForMatching` reads
	 * at most 200 rows of one type; `preFilterCandidates` then keeps 20 of them, ranked by
	 * name and alias token overlap with the subject and tied on the pool's own order, so for
	 * a subject sharing no token with any candidate the 20 that reach the scorer are the
	 * alphabetically first 20. This number is here because `truncatedPools: 0` on its own
	 * reads as "nothing was dropped" and is only ever a claim about the 200: one type reaches
	 * 21 entities at 69 to 121 entries depending on the type mix (#641), so a small campaign
	 * can have every sighting decided on a window and still report zero truncated pools. */
	narrowedPools: number;
	/** issue #177: the settling `progress` event's own `detail` (issue #169 made every
	 * terminal status specific and legible - "stuck in a loop: source_list was called
	 * with identical arguments 4 times in a row..." rather than a generic "this
	 * document's step ceiling was reached") - threaded up so the job's own
	 * `outcomeNote` can name why a document did not finish cleanly instead of only
	 * counting it. `skipped_unchanged` never went through the driver, so it carries a
	 * literal note rather than a driver-authored one. */
	detail: string;
}

/** `DocumentOutcome.detail` is drawn from a small closed set of literal strings
 * `gateway-driver.ts`'s `runDocument` and `tools.ts`'s loop guard yield (this module's
 * own `'never started'` and `'unchanged since the last import'` join that set) - matched
 * here rather than threaded as a code from the driver, since the driver's own progress
 * events are consumed by more than this function and changing their shape is a bigger
 * move than this issue asks for. Anything that does not match (there is currently
 * exactly one such literal, `model call failed: ${errorName}`, itself pattern-matched
 * below) falls back to `'other'` with the raw text kept as a last resort. */
function classifyOffenderDetail(detail: string): Omit<OutcomeNoteOffender, 'path' | 'othersCount'> {
	switch (detail) {
		case "this document's step ceiling was reached":
			return { reason: 'step_ceiling' };
		case 'cancelled before this step started':
			return { reason: 'cancelled_before_step' };
		case 'cancelled mid-step':
			return { reason: 'cancelled_mid_step' };
		case 'every tool call in this step failed to parse, most likely truncated by the output limit':
			return { reason: 'tool_calls_unparseable' };
		case "this step's worst case would not fit this job's remaining credit budget":
			return { reason: 'step_worst_case_exceeds_budget' };
		case "this job's credit budget is exhausted":
			return { reason: 'job_budget_exhausted' };
		case 'never started':
			return { reason: 'never_started' };
	}
	const modelFailed = /^model call failed: (.+)$/.exec(detail);
	if (modelFailed) return { reason: 'model_call_failed', errorName: modelFailed[1] ?? '' };
	const loop =
		/^stuck in a loop: (.+) was called with identical arguments (\d+) times in a row, so this document was ended rather than run to its step ceiling$/.exec(
			detail
		);
	if (loop)
		return { reason: 'loop_guard', toolName: loop[1] ?? '', loopCount: Number(loop[2] ?? 0) };
	return { reason: 'other', text: detail };
}

/** The optional suffixes of an outcome note, only the ones there are: `OutcomeNotePayload` wants
 * an absent key rather than an `undefined` one (`exactOptionalPropertyTypes`). */
type OutcomeNoteSuffixes = Pick<
	OutcomeNotePayload,
	| 'lossy'
	| 'embeds'
	| 'tooLong'
	| 'cutPages'
	| 'crowdedPages'
	| 'readSince'
	| 'passedOver'
	| 'uncheckedPages'
	| 'uncarried'
	| 'unlisted'
	| 'pagesLeft'
>;

/** Something a document holds that a parser did not propose (`left_out`), a page not wholly
 * looked at for what it says of other entries, too long (`cut`) or naming too many (`crowded`),
 * or a document not read: a later import had (`read_since`), or it does not fit the plan
 * (`passed_over`). */
interface LeftOut {
	reason:
		| 'embed'
		| 'too_long'
		| 'cut'
		| 'crowded'
		| 'read_since'
		| 'passed_over'
		| 'unchecked'
		| 'uncarried'
		| 'unlisted'
		/** One for each page of a scan no model has looked at (LOR-2087). */
		| 'pages_left';
	path: string;
}

function leftOutSuffixes(leftOut: LeftOut[]): OutcomeNoteSuffixes {
	const suffixes: OutcomeNoteSuffixes = {};
	const keys = {
		embed: 'embeds',
		too_long: 'tooLong',
		cut: 'cutPages',
		crowded: 'crowdedPages',
		read_since: 'readSince',
		passed_over: 'passedOver',
		unchecked: 'uncheckedPages',
		uncarried: 'uncarried',
		unlisted: 'unlisted',
		pages_left: 'pagesLeft'
	} as const;
	for (const { reason, path } of leftOut) {
		const found = suffixes[keys[reason]];
		if (found) found.count += 1;
		else suffixes[keys[reason]] = { path, count: 1 };
	}
	const scans = new Set(leftOut.flatMap((one) => (one.reason === 'pages_left' ? one.path : [])));
	if (scans.size > 1) suffixes.pagesLeft!.others = scans.size - 1;
	return suffixes;
}

/** issue #177, guardrail 7 ("the product says what did not add up, it never
 * certifies that anything is fine"): a job that did not finish cleanly names the
 * document that stopped it, not only a count. Several outstanding documents
 * name the first and say how many others there were, rather than an unbounded
 * sentence - `outcome_note` is one line on a review screen, not a log. */
function buildOutcomeNote(
	documentsToRun: JobDocument[],
	outcomes: DocumentOutcome[],
	/** The whole job's counts, a resumed one's earlier runs included. */
	totals: { documents: number; proposals: number },
	finalStatus: RunImportJobResult['finalStatus'],
	leftOut: LeftOut[],
	/** Stopped because the world's generation was switched off under the run. */
	switchedOff: boolean
): string {
	// issue #212, guardrail 7: a document can lose tool calls to a step's output limit
	// without ever becoming one of the "unfinished" documents below - the model still
	// gets its step budget to retry narrower, and the document usually still finishes.
	// Computed once, up front, so every branch below can attach it instead of only the
	// branch its author happened to be thinking about staying honest about it.
	const lossy = outcomes.filter((outcome) => outcome.lostToolCallCount > 0);
	const [firstLoss, ...restLoss] = lossy;
	const lossyPayload: OutcomeNoteLossy | undefined = firstLoss
		? {
				path: firstLoss.sourcePath,
				count: firstLoss.lostToolCallCount,
				othersCount: restLoss.length
			}
		: undefined;

	const suffixes: OutcomeNoteSuffixes = {
		...(lossyPayload ? { lossy: lossyPayload } : {}),
		...leftOutSuffixes(leftOut)
	};
	const note = (payload: Record<string, unknown>) => JSON.stringify({ ...payload, ...suffixes });

	if (finalStatus === 'finished') return note({ v: 1, kind: 'finished', ...totals });
	if (switchedOff && finalStatus === 'stopped_at_ceiling') {
		return note({ v: 1, kind: 'generation_off', ...totals });
	}

	const unfinished = outcomes.filter(
		(outcome) => outcome.status !== 'finished' && outcome.status !== 'skipped_unchanged'
	);
	// A job-wide credit ceiling can stop the driver's outer loop before the next
	// document is even started (gateway-driver.ts's `startJob` checks the ceiling
	// between documents, not just within one), so nothing terminal is ever reported
	// for it - named here as "never started" instead of silently dropped from the note.
	const settledIds = new Set(outcomes.map((outcome) => outcome.documentId));
	const neverStarted = documentsToRun.filter((doc) => !settledIds.has(doc.id));

	const offenders = [
		...unfinished.map((outcome) => ({ path: outcome.sourcePath, detail: outcome.detail })),
		...neverStarted.map((doc) => ({ path: doc.sourcePath, detail: 'never started' }))
	];
	const [first, ...rest] = offenders;
	if (!first) {
		// Every branch that sets finalStatus to something other than 'finished' also
		// puts at least one entry into unfinished or neverStarted, so this is not
		// reachable - kept honest rather than silent if that ever stops being true.
		return note({ v: 1, kind: 'stopped_no_offender', ...totals });
	}
	return note({
		v: 1,
		kind: 'offender',
		offender: {
			path: first.path,
			othersCount: rest.length,
			...classifyOffenderDetail(first.detail)
		}
	});
}

export interface RunImportJobResult {
	jobId: string;
	finalStatus: 'finished' | 'stopped_at_ceiling' | 'cancelled' | 'failed';
	documents: DocumentOutcome[];
	proposalsEmitted: number;
}

export class ImportJobRunner {
	constructor(private readonly deps: { pricingOperation?: string } = {}) {}

	cancel(driver: ImportDriver, jobId: string): void {
		driver.cancel(jobId);
	}

	/** Runs (or resumes) one import job to completion. Safe to call again with the same
	 * `dbJobId` after a crash or a cancel: documents the checkpoint already marks
	 * `finished` or `skipped_unchanged` are skipped, and a document whose content is
	 * unchanged since the last import of the same source ref is skipped before the driver
	 * ever sees it. */
	async run(params: RunImportJobParams): Promise<RunImportJobResult> {
		await params.sources.prepare?.();
		const { db, leaseHolder } = params;
		const jobRow = await getImportJob(db, params.dbJobId);
		// Cancelled, or taken from this process, before it got here: nothing is read.
		if (leaseHolder && (jobRow.status !== 'running' || jobRow.leaseHolder !== leaseHolder)) {
			throw new ImportLeaseLostError(params.dbJobId);
		}
		const checkpoint = readCheckpoint(jobRow.checkpoint);
		const reading = params.reading ?? 'model';

		const outcomes: DocumentOutcome[] = [];
		// Documents an earlier run of this job finished with: this run has no outcome for them.
		let settledBefore = 0;
		const statusesBefore = new Set<CheckpointDocumentStatus>();
		const documentsToRun: JobDocument[] = [];
		const contentHashByDocument = new Map<string, string>();
		// Files a parser read and that have not changed since: a model may find more in them, but
		// what they say about the entry they already made is left alone (SPEC §6.4).
		const unchangedSinceParsed = new Set<string>();
		// LOR-2004: each file with the key it is followed by and, where its source has one, its title.
		const pages = params.documents.map((doc) => ({
			path: doc.sourcePath,
			key: sourceKey(params.sources, doc.sourcePath),
			title: titleOf(params, doc.sourcePath)
		}));
		/** Once, and only when this job has read something: moves the records made by path to the
		 * source's own ids, then says which entry each page made. */
		let followed: Promise<PageEntry[]> | undefined;
		const followPages = () =>
			(followed ??= adoptSourceKeys(db, {
				universeId: params.universeId,
				sourceSystem: params.sourceSystem,
				files: pages
			}).then(() =>
				entriesByPageKey(
					db,
					params.universeId,
					pages.flatMap(({ key, title }) => (title ? [{ key, title }] : []))
				)
			));
		const lookUp = await fileHistory(db, {
			universeId: params.universeId,
			sourceSystem: params.sourceSystem,
			playbook: params.playbook.id,
			jobId: params.dbJobId,
			sources: params.sources,
			reading
		});
		// What each document counts as, taken at admission; a job that did not get it then is
		// counted here, once, and keeps it.
		const counted = { ...jobRow.documentPages };
		let recounted = false;
		const leftOut: LeftOut[] = [];
		const pictures = await jobPictures(params.sources, params.playbook.id, params.documents);
		if (pictures.inventory.skipped.length > 0) checkpoint.skipped = pictures.inventory.skipped;
		const readSince = await laterImportReads(db, jobRow);
		await followEndCards(params, readSince ?? null);
		/** A document this run does not hand to the driver, and which cost nothing. */
		const skip = (doc: JobDocument, detail: string) =>
			outcomes.push({
				documentId: doc.id,
				sourcePath: doc.sourcePath,
				status: 'skipped_unchanged',
				entityCount: 0,
				relationCount: 0,
				proposalsCreated: 0,
				droppedRelations: newRelationDropLedger(),
				truncatedPools: 0,
				narrowedPools: 0,
				lostToolCallCount: 0,
				detail
			});
		/** Documents this job did something with that no model reads (LOR-2091), and those of
		 * them left unread with generation off. */
		let unmodelled = 0;
		let unread = 0;
		for (const doc of params.documents) {
			const recorded = checkpoint.documents[doc.id]?.status;
			// After a restart, a document that stopped short is not read again either: its
			// proposals and its charge are already written.
			if (
				recorded === 'finished' ||
				recorded === 'skipped_unchanged' ||
				(params.afterRestart && recorded)
			) {
				const before = checkpoint.documents[doc.id]!;
				if (before.unread) unread += 1;
				if (before.rules || before.unread) unmodelled += 1;
				else {
					settledBefore += 1;
					statusesBefore.add(recorded);
				}
				continue;
			}
			// LOR-2077: passed over, it is not read by this job, which does not wait for it.
			if (counted[doc.id]?.passed) {
				leftOut.push({ reason: 'passed_over', path: doc.sourcePath });
				continue;
			}
			// A later import holds this file as the GM has it now: reading this older copy would
			// propose what has since been changed, and charge the page again (LOR-2077).
			if (
				readSince?.has(sourceKey(params.sources, doc.sourcePath)) ||
				readSince?.has(doc.sourcePath)
			) {
				skip(doc, 'read by a later import');
				checkpoint.documents[doc.id] = { status: 'skipped_unchanged', path: doc.sourcePath };
				leftOut.push({ reason: 'read_since', path: doc.sourcePath });
				continue;
			}
			if (counted[doc.id]?.unread) {
				unmodelled += 1;
				unread += 1;
				checkpoint.documents[doc.id] = { status: 'skipped_unchanged', unread: true };
				continue;
			}
			const choice = counted[doc.id]?.rules;
			if (choice) {
				// The page and the record of it are written together: a run that dies between two
				// pages has listed every page it kept.
				const entry = await db.transaction(async (handle) => {
					const tx = handle as unknown as Db;
					const settled = await settleRulesDocument({ ...params, db: tx }, doc, choice);
					checkpoint.documents[doc.id] = settled;
					await updateImportJobCheckpoint(tx, params.dbJobId, {
						checkpoint,
						spentCreditsDelta: 0,
						inputTokensDelta: 0,
						outputTokensDelta: 0,
						...(leaseHolder ? { leaseHolder } : {})
					});
					return settled;
				});
				if (entry.rules?.did === 'unchanged') skip(doc, 'unchanged since the last import');
				else unmodelled += 1;
				continue;
			}

			const { pages, scan, fileHash, contentHash, key, existing, unchanged, owed } =
				await lookUp(doc);
			contentHashByDocument.set(doc.id, contentHash);
			// A file unchanged at admission and read after all (its entry went) is paid for.
			if (!counted[doc.id] || (!unchanged && counted[doc.id]!.unchanged)) {
				const before = counted[doc.id];
				const file = before ?? { pages, scan };
				counted[doc.id] = {
					pages: file.pages,
					...(before?.path ? { path: before.path } : {}),
					...(file.scan ? { scan: file.scan } : {})
				};
				recounted = true;
			}
			// SPEC.md §6.4: an unchanged file proposes nothing. A scan this job is part way through
			// is read on: the record of the file came from a card of its first pages (LOR-2087).
			const progress = checkpoint.scans?.[doc.id];
			if (unchanged && scanPagesLeft(progress, counted[doc.id]) === 0) {
				skip(doc, 'unchanged since the last import');
				// Not `finished`: this document cost nothing, and `estimate.ts` divides a
				// job's real spend by the documents that did cost something (issue #620).
				// What an earlier job read and never asked about is asked here, the page not read
				// again (LOR-2011). A parser asks nothing, and leaves it owed.
				const unasked = asksStatements(params) ? owed : undefined;
				checkpoint.documents[doc.id] = {
					status: 'skipped_unchanged',
					path: doc.sourcePath,
					...(unasked ? { key, hash: contentHash, unasked } : {}),
					...(existing ? { matched: [{ entityId: existing.entityId, outcome: 'unchanged' }] } : {})
				};
				continue;
			}
			if (existing?.contentHash === `${PARSED_HASH_PREFIX}${fileHash}`) {
				unchangedSinceParsed.add(doc.id);
			}
			documentsToRun.push(progress ? { ...doc, looked: progress.looked } : doc);
		}
		await updateImportJobCheckpoint(db, params.dbJobId, {
			checkpoint,
			spentCreditsDelta: 0,
			inputTokensDelta: 0,
			outputTokensDelta: 0,
			...(leaseHolder ? { leaseHolder } : {})
		});
		if (recounted) await setImportDocumentPages(db, params.dbJobId, counted);

		/** How the job ends once every document is settled, counting the earlier runs'. */
		const statusOf = (seen: ReadonlySet<CheckpointDocumentStatus>, everySettled: boolean) =>
			seen.has('cancelled')
				? ('cancelled' as const)
				: seen.has('failed')
					? ('failed' as const)
					: seen.has('stopped_at_ceiling') || !everySettled
						? ('stopped_at_ceiling' as const)
						: ('finished' as const);

		/** Settles, for the result, why each picture no card took is not in the world. */
		const accountPictures = async () => {
			try {
				const unplaced = await unplacedPictures({
					sources: params.sources,
					pictures,
					documents: params.documents,
					standing: (id) => {
						const read = checkpoint.documents[id];
						if (read?.rules) return 'rules_page';
						if (read?.status === 'skipped_unchanged') {
							return read.unread ? 'not_read' : 'unchanged';
						}
						return read?.status === 'finished' || read?.status === 'stopped_at_ceiling'
							? 'read'
							: 'not_read';
					},
					fates: checkpoint.pictures ?? {}
				});
				if (Object.keys(unplaced).length === 0 && !checkpoint.unplaced) return;
				checkpoint.unplaced = unplaced;
			} catch (error) {
				// A run the GM cancelled has had its upload closed under it.
				if (error instanceof UploadReaderError) return;
				throw error;
			}
			await updateImportJobCheckpoint(db, params.dbJobId, {
				checkpoint,
				spentCreditsDelta: 0,
				inputTokensDelta: 0,
				outputTokensDelta: 0,
				...(leaseHolder ? { leaseHolder } : {})
			});
		};

		// A run that stopped before putting them to the GM still owes what its pages said.
		const owesStatements =
			asksStatements(params) && Object.values(checkpoint.documents).some((one) => one.unasked);
		/** Pages are left to be asked about: the job is one to continue (LOR-2011). */
		let statementsOwed = false;
		const spentBefore = jobRow.spentCredits;
		if (documentsToRun.length === 0 && !owesStatements) {
			const finalStatus = statusOf(statusesBefore, true);
			const note: OutcomeNotePayload =
				settledBefore > 0
					? {
							v: 1,
							kind: finalStatus === 'finished' ? 'finished' : 'stopped_no_offender',
							documents: settledBefore + outcomes.length,
							proposals: jobRow.proposalsEmitted
						}
					: unread > 0
						? { v: 1, kind: 'not_read', documents: unread }
						: unmodelled > 0
							? { v: 1, kind: 'rules_only' }
							: outcomes.length > 0
								? { v: 1, kind: 'unchanged', documents: outcomes.length }
								: { v: 1, kind: 'no_documents' };
			await accountPictures();
			const settled = await settleImportJob(db, params.dbJobId, {
				status: finalStatus,
				outcomeNote: JSON.stringify({ ...note, ...leftOutSuffixes(leftOut) }),
				proposalsEmitted: jobRow.proposalsEmitted,
				...(leaseHolder ? { leaseHolder } : {})
			});
			await syncMissingAfterSettle(params, settled.job.status, params.dbJobId, followPages);
			return {
				jobId: params.dbJobId,
				finalStatus: settled.job.status as 'finished',
				documents: outcomes,
				proposalsEmitted: 0
			};
		}

		const documentPrice = await chargeFor(db, 'import.document');
		const { userId } = params;
		// LOR-1972: the documents this account still has to pay for, with their pages. A resumed
		// job has charged some already, and reading those again costs it nothing.
		const unpaid = new Map<string, number>();
		// What is held again (`holdUnpaid`) is the price of these alone.
		if (userId && documentPrice.credits > 0) {
			const paid = await paidImportDocuments(db, jobRow);
			for (const doc of documentsToRun) {
				// A scan paid for by a run that recorded no pages, as one stopped before LOR-2087
				// is: what was paid cannot be told apart from the rest, so none of it is charged again.
				if (paid.has(doc.id) && counted[doc.id]!.scan && !checkpoint.scans?.[doc.id]) {
					checkpoint.scans = {
						...checkpoint.scans,
						[doc.id]: { looked: [], charged: counted[doc.id]!.pages }
					};
				}
				const before = checkpoint.scans?.[doc.id];
				const owed = before
					? counted[doc.id]!.pages - before.charged
					: paid.has(doc.id)
						? 0
						: counted[doc.id]!.pages;
				if (owed > 0) unpaid.set(doc.id, owed);
			}
		}
		const unpaidPages = () => [...unpaid.values()].reduce((sum, pages) => sum + pages, 0);
		/** Sets aside the price of the unpaid pages, as many as the free pages and the balance
		 * cover, under the job's own id: taken again, by a restart or a later call, it replaces
		 * what was held. Answers how many. */
		const holdUnpaid = async (): Promise<number> => {
			if (!userId || unpaid.size === 0) return 0;
			const hold = await holdUnits(db, {
				id: params.dbJobId,
				userId,
				operation: 'import.document',
				credits: documentPrice.credits,
				units: unpaidPages(),
				freePages: true
			});
			return hold?.units ?? 0;
		};
		// LOR-2077: what a job asked for in part leaves for later is neither held for nor read.
		const waiting = new Set(
			documentsToRun.filter((doc) => counted[doc.id]!.waits).map((doc) => doc.id)
		);
		for (const id of waiting) unpaid.delete(id);
		let documents = documentsToRun.filter((doc) => !waiting.has(doc.id));
		// Nothing is held for an import that runs wholly on the GM's own keys (LOR-1695).
		const platformPays =
			userId !== null &&
			unpaid.size > 0 &&
			(await importCredits(db, userId, documentPrice.credits)) > 0;
		const covered = platformPays ? await holdUnpaid() : 0;
		let parallel = PARALLEL_DOCUMENTS;
		if (platformPays && covered < unpaidPages()) {
			// A key of the GM's own may carry what the balance does not cover: then every document
			// is read, and each call that would be ours is refused as it comes (`beforeOurs`). Which
			// ones the balance reaches is then known only call by call, so one at a time.
			if (ownTextKeysEnabled() && (await listByoKeys(db, userId)).some((key) => key.active)) {
				parallel = 1;
			} else {
				// In the job's order, as far as the pages held reach: a document is read whole.
				let reach = covered;
				const beyond = new Set<string>();
				for (const [id, pages] of unpaid) {
					reach -= pages;
					if (reach < 0) beyond.add(id);
				}
				for (const id of beyond) unpaid.delete(id);
				documents = documents.filter((doc) => !beyond.has(doc.id));
			}
		}
		/** Some documents are left unread, waiting or beyond what the balance covers. */
		const uncovered = documents.length < documentsToRun.length;
		const job: ImportJob = {
			id: params.dbJobId,
			playbook: params.playbook,
			documents,
			parallel,
			budget: params.budget,
			sources: params.sources,
			withheld: new Set(
				params.documents.flatMap(({ id, sourcePath }) =>
					counted[id]?.rules ? filesOfDocument(sourcePath) : []
				)
			),
			beforeCall: async () => {
				switchedOff ||= await switchedOffNow();
				if (switchedOff) params.driver.cancel(params.dbJobId);
			},
			entityKinds: await listEntityKindsForUniverse(db, params.universeId),
			predicates: await tiesToOffer(db, params.universeId)
		};

		let timedOut = false;
		const timeoutHandle = setTimeout(() => {
			timedOut = true;
			params.driver.cancel(params.dbJobId, 'out_of_time');
		}, params.timeoutMs);
		/** LOR-1695: the documents a call of ran on the GM's key, and those one ran on ours. */
		const ownKeyDocuments = new Set<string>();
		const platformDocuments = new Set<string>();
		/** LOR-1972: documents a model read on our account that are not charged yet. */
		const unbilled = new Set<string>();
		/** The pages with no text of each PDF a model has been given in this run. */
		const looked = new Map<string, Set<number>>();
		/** LOR-2093: the documents written in this run, with what no card of theirs carries. */
		const leftOfRun = new Map<string, { checked: CheckedDocument; left: Passage[] }>();
		/** Where the job stands in a scan once this run's pages are added to the earlier ones,
		 * and how many of its pages that makes. A scanned page nobody looked at was not read: a
		 * document stopped at its step ceiling is charged for its text and the pages it got to,
		 * never more than was quoted. */
		const tally = (documentId: string): { pages: number; progress?: ScanProgress } => {
			const { pages, scan } = counted[documentId]!;
			if (!scan) return { pages };
			const before = checkpoint.scans?.[documentId];
			const seen = [...new Set([...(before?.looked ?? []), ...(looked.get(documentId) ?? [])])];
			return {
				pages: Math.min(
					pages,
					pagesOf(scan.textChars + Math.min(seen.length, scan.scanned) * SCANNED_PAGE_CHARS)
				),
				progress: { looked: seen.sort((a, b) => a - b), charged: before?.charged ?? 0 }
			};
		};
		/** Takes `pages` of a document out of the hold, less the `paid` of an earlier run of the
		 * job: each part under a key of its own, so that a run done again charges nothing. */
		const chargeDocument = async (
			conn: Db,
			documentId: string,
			pages: number,
			paid: number
		): Promise<void> => {
			if (!userId || (paid > 0 && pages <= paid)) return;
			const key = importChargeKey(params.dbJobId, documentId);
			await chargeImportDocument(conn, {
				userId,
				universeId: params.universeId,
				operation: 'import.document',
				pricePerPage: documentPrice.credits,
				pages: pages - paid,
				idempotencyKey: paid > 0 ? `${key}:${paid}` : key,
				modelCallId: lastModelCallIdByDocument.get(documentId) ?? null,
				holdId: params.dbJobId
			});
		};
		const buffers = new Map<string, DocumentBuffer>();
		const sourcePathByDocument = new Map(documentsToRun.map((doc) => [doc.id, doc.sourcePath]));
		const partialLossByDocument = new Map<string, number>();
		const modelMsByDocument = new Map<string, number>();
		const lastModelCallIdByDocument = new Map<string, string>();
		let proposalsEmitted = 0;
		// Guardrail 4: switched off under a model run, nothing new starts. Asked before the first
		// call, and before every event, which includes materialising a finished document.
		const switchedOffNow = async () =>
			reading === 'model' && !(await universeGenerationOn(db, params.universeId));
		let switchedOff = await switchedOffNow();
		let outOfCredits = false;

		try {
			// Every model call of the run is billed to this account, so each takes the GM's key for
			// its provider (LOR-1695).
			const calls = {
				universeId: params.universeId,
				agent: 'import' as const,
				operation: 'import.aborted',
				// LOR-1716: a call that takes no key of the GM's, though the run may have been
				// admitted as free, is sent only while the balance covers the document it is for and,
				// with nothing held at the start, every other that may be being read beside it.
				beforeOurs: async () => {
					const reading = platformPays ? 1 : Math.min(unpaid.size, parallel);
					// The pages of the documents that may be being read, in the job's order.
					const needed = [...unpaid.values()].slice(0, reading).reduce((sum, n) => sum + n, 0);
					if (!userId || unpaid.size === 0 || (await holdUnpaid()) >= needed) return;
					outOfCredits = true;
					throw new InsufficientCreditsError(
						userId,
						documentPrice.credits,
						await availableCredits(db, userId)
					);
				}
			};
			const readDocuments = async () => {
				/** A write the GM's cancel refused, rethrown once every call made is recorded. */
				let refused: ImportLeaseLostError | undefined;
				const stream = switchedOff || documents.length === 0 ? [] : params.driver.startJob(job);
				for await (const event of stream) {
					switchedOff ||= await switchedOffNow();
					// The document whose call was refused is left unread, to be read again. Calls
					// already made, for it or for one read beside it, are still paid for and recorded.
					if ((switchedOff || outOfCredits || refused) && event.type !== 'usage') {
						params.driver.cancel(params.dbJobId);
						continue;
					}
					const before = checkpoint.documents[event.documentId];
					await handleEvent(event, {
						params,
						checkpoint,
						buffers,
						tally,
						chargeDocument,
						unbilled,
						unpaid,
						looked,
						leftOfRun,
						platformPays,
						timedOut: () => timedOut,
						contentHashByDocument,
						sourcePathByDocument,
						partialLossByDocument,
						pictures,
						modelMsByDocument,
						lastModelCallIdByDocument,
						ownKeyDocuments,
						platformDocuments,
						unchangedSinceParsed,
						followPages,
						leftOut,
						onDocumentSettled: (outcome) => {
							outcomes.push(outcome);
							proposalsEmitted += outcome.proposalsCreated;
							statusesBefore.add(outcome.status);
						}
					}).catch(async (error: unknown) => {
						// An empty balance found by a call made while writing a document leaves it
						// unwritten and unread, as one found while reading it does.
						if (outOfCredits && error instanceof InsufficientCreditsError) {
							params.driver.cancel(params.dbJobId);
							return;
						}
						// A job another process took over is that one's to record.
						const cancelled =
							error instanceof ImportLeaseLostError &&
							(await getImportJob(db, params.dbJobId)).status === 'cancelled';
						if (!cancelled) throw error;
						refused = error;
						// The checkpoint the next calls are recorded with must not name what was not written.
						if (before) checkpoint.documents[event.documentId] = before;
						else delete checkpoint.documents[event.documentId];
						params.driver.cancel(params.dbJobId);
					});
					if (switchedOff) params.driver.cancel(params.dbJobId);
				}
				if (refused) throw refused;
				/** Asked before every call: the switch, the GM, the clock and the balance, and
				 * before a page's first one the job's budget, so that a continued job gets through
				 * at least one page. */
				const mayAsk = async (pageBegun: boolean): Promise<StatementsGate> => {
					await job.beforeCall?.();
					const now = await getImportJob(db, params.dbJobId);
					if (now.status === 'cancelled') return 'cancelled';
					if (switchedOff) return 'off';
					return outOfCredits ||
						timedOut ||
						(!pageBegun && now.spentCredits - spentBefore >= params.budget.maxCredits)
						? 'paused'
						: 'go';
				};
				// After the pages are asked what they add, which takes a page's earlier additions off.
				const foldMentions = async () => {
					if (reading === 'model') proposalsEmitted -= await foldGenericMentions(params);
				};
				if (!asksStatements(params)) return foldMentions();
				const unread = documentsToRun.filter((doc) => !documents.includes(doc));
				const statements = await proposeStatements(params, checkpoint, unread, mayAsk);
				proposalsEmitted += statements.filed;
				statementsOwed = statements.owed;
				leftOut.push(
					...statements.cut.map((path) => ({ reason: 'cut' as const, path })),
					...statements.crowded.map((path) => ({ reason: 'crowded' as const, path })),
					...statements.unchecked.map((path) => ({ reason: 'unchecked' as const, path }))
				);
				await foldMentions();
			};
			await runForAccount(db, params.userId, new Set(), readDocuments, calls);
			// What one document left out another's card may say: asked once all are written.
			const read = [...leftOfRun.entries()];
			const left = await leftAcrossJob(
				db,
				params.dbJobId,
				read.map(([, document]) => document)
			);
			let relisted = false;
			for (const [index, [documentId, { checked }]] of read.entries()) {
				const recorded = checkpoint.documents[documentId];
				if (!recorded) continue;
				relisted ||= left[index]!.length !== read[index]![1].left.length;
				const kept = leftDocument(checked, left[index]!);
				if (kept) recorded.left = kept;
				else delete recorded.left;
			}
			if (relisted) {
				await updateImportJobCheckpoint(db, params.dbJobId, {
					checkpoint,
					spentCreditsDelta: 0,
					inputTokensDelta: 0,
					outputTokensDelta: 0,
					...(leaseHolder ? { leaseHolder } : {})
				});
			}
			// Off the checkpoint, so that a continued job's note keeps what an earlier run found.
			for (const { id, sourcePath } of params.documents) {
				const status = checkpoint.documents[id]?.status;
				if (status === 'finished' || status === 'stopped_at_ceiling') {
					const pages = scanPagesLeft(checkpoint.scans?.[id], counted[id]);
					for (let at = 0; at < pages; at += 1) {
						leftOut.push({ reason: 'pages_left', path: sourcePath });
					}
				}
				if (checkpoint.documents[id]?.left) {
					leftOut.push({ reason: 'uncarried', path: sourcePath });
				}
				if (checkpoint.documents[id]?.unlisted) {
					leftOut.push({ reason: 'unlisted', path: sourcePath });
				}
			}
		} finally {
			clearTimeout(timeoutHandle);
			if (userId) {
				// A job whose world was deleted under it has no row left, and nothing to charge: its
				// hold is let go all the same.
				const now = await getImportJob(db, params.dbJobId).catch((error: unknown) => {
					if (error instanceof ImportJobNotFoundError) return null;
					throw error;
				});
				if (!now) await releaseHold(db, params.dbJobId);
				// A job another process took over is that process's to charge and to hold for.
				else if (!leaseHolder || now.leaseHolder === leaseHolder) {
					// Stopped by the GM, the job or the switch, under a document a model was
					// reading: it was read. A run that broke, or ran out of time, was our failure.
					// Only the document the writing was at: what was read ahead of it is our cost,
					// so stopping costs what it did when documents were read one at a time.
					if (!timedOut && (switchedOff || now.status === 'cancelled')) {
						const written = new Set(outcomes.map((outcome) => outcome.documentId));
						const at = documents.find((doc) => !written.has(doc.id));
						if (at && unbilled.has(at.id)) {
							const { pages, progress } = tally(at.id);
							const paid = progress?.charged ?? 0;
							await chargeDocument(db, at.id, pages, paid);
							unpaid.delete(at.id);
							// Its proposals are not written, so a Continue looks at these pages again, and
							// pays for none of them twice.
							if (progress) {
								checkpoint.scans = {
									...checkpoint.scans,
									[at.id]: {
										looked: checkpoint.scans?.[at.id]?.looked ?? [],
										charged: Math.max(paid, pages)
									}
								};
								await updateImportJobCheckpoint(db, params.dbJobId, {
									checkpoint,
									spentCreditsDelta: 0,
									inputTokensDelta: 0,
									outputTokensDelta: 0,
									...(leaseHolder ? { leaseHolder } : {})
								});
							}
						}
					}
					await releaseHold(db, params.dbJobId);
				}
			}
		}

		// A job-wide credit ceiling (as opposed to a per-document step ceiling) stops the
		// driver's outer loop *before* the next document's runDocument ever starts, so it
		// never yields an explicit 'stopped_at_ceiling' event for the document that got
		// skipped - the stream just ends. Detecting that silence (some document this run
		// was supposed to process never reached a terminal outcome, and nothing cancelled
		// or failed) is what tells the two apart from a clean finish.
		const settledDocumentIds = new Set(outcomes.map((outcome) => outcome.documentId));
		const everyDocumentSettled = documentsToRun.every((doc) => settledDocumentIds.has(doc.id));
		// Stopped by the switch: paused, so it can be continued, with its own words.
		// Out of credits, the unread documents have to stay readable: only this status continues.
		const settledStatus = statusOf(statusesBefore, everyDocumentSettled);
		// A job with pages still to ask about is left as one the GM can continue, and so is one
		// with documents waiting, whatever became of those it read (LOR-2077).
		const finalStatus =
			outOfCredits ||
			(statementsOwed && settledStatus === 'finished') ||
			(waiting.size > 0 && settledStatus === 'failed')
				? 'stopped_at_ceiling'
				: settledStatus;
		const noCredits = outOfCredits || (uncovered && finalStatus === 'stopped_at_ceiling');
		const totals = {
			documents: settledBefore + outcomes.length,
			proposals: jobRow.proposalsEmitted + proposalsEmitted
		};
		/** LOR-2077: every document of a job read in part that is still to be read. */
		const unreadNote = (): OutcomeNotePayload => {
			const unread = documentsToRun.filter((doc) => {
				const status = checkpoint.documents[doc.id]?.status;
				return status !== 'finished' && status !== 'skipped_unchanged';
			});
			// A scan's pages already paid for are not among those still to be read (LOR-2087).
			const pages = unread.reduce(
				(sum, doc) => sum + counted[doc.id]!.pages - (checkpoint.scans?.[doc.id]?.charged ?? 0),
				0
			);
			const suffixes = leftOutSuffixes(leftOut);
			return { v: 1, kind: 'waiting', documents: unread.length, pages, ...suffixes };
		};
		await accountPictures();
		const settled = await settleImportJob(db, params.dbJobId, {
			status: finalStatus,
			outcomeNote: noCredits
				? JSON.stringify(
						waiting.size > 0 && !outOfCredits
							? unreadNote()
							: ({
									v: 1,
									kind: 'no_credits',
									...leftOutSuffixes(leftOut)
								} satisfies OutcomeNotePayload)
					)
				: buildOutcomeNote(documentsToRun, outcomes, totals, finalStatus, leftOut, switchedOff),
			// A resumed run adds to what the earlier one left (the row is 0 on a first run).
			proposalsEmitted: jobRow.proposalsEmitted + proposalsEmitted,
			...(leaseHolder ? { leaseHolder } : {})
		});
		await syncMissingAfterSettle(params, settled.job.status, params.dbJobId, followPages);

		return { jobId: params.dbJobId, finalStatus, documents: outcomes, proposalsEmitted };
	}
}

/**
 * A new entry this job proposed under a common noun ("il santuario") that is something the world
 * or a waiting card already has by its name is folded into it. Run once every page is written, so
 * that the order they were read in does not matter. Answers how many cards went.
 */
async function foldGenericMentions(params: RunImportJobParams): Promise<number> {
	const { db, universeId } = params;
	const [{ entries, cards }, kinds] = await Promise.all([
		worldNames(db, universeId),
		entityKindIndexForUniverse(db, universeId)
	]);
	const kind = (type: string) => kinds.rootKey(type) ?? type;
	const known: (KnownThing & { entry: boolean })[] = [
		...entries.map(({ id, name, type }) => ({ id, name, type: kind(type), entry: true })),
		...cards.map(({ id, name, type }) => ({ id, name, type: kind(type), entry: false }))
	];
	let folded = 0;
	for (const card of cards) {
		if (card.importJobId !== params.dbJobId || card.ownsFile || card.path === null) continue;
		const found = genericTarget(
			{ name: card.name, type: kind(card.type), language: card.language },
			known.filter((thing) => thing.id !== card.id)
		);
		if (!found) continue;
		const { path } = card;
		const { content } = await params.sources.read(path);
		if (!saidAsCommonNoun(found.phrase, content, found.name)) continue;
		const entry = known.find((thing) => thing.id === found.id)!.entry;
		// An entry takes pictures only by an accept of its own card.
		if (entry && card.hasPictures) continue;
		// The fold and the words it moves land together, or the card stays with its words.
		const moved = await db.transaction(async (handle) => {
			const tx = handle as unknown as Db;
			await lockImportCards(tx, universeId);
			const done = await foldMentionCard(
				tx,
				universeId,
				card.id,
				entry ? { entity: found.id } : { card: found.id }
			);
			if (!done) return null;
			// What the mention's page said of the thing is put to the GM as an addition to it.
			if (!card.body) return { created: false };
			const reason: ImportReason = { code: 'matched', again: false };
			const locale = params.locale ?? 'en';
			return addStatements(tx, {
				universeId,
				importJobId: params.dbJobId,
				target: entry ? { entity: found.id } : { card: found.id },
				addition: {
					path,
					key: sourceKey(params.sources, path),
					sentences: [card.body],
					// What was hidden stays hidden wherever it goes.
					text: card.gmOnly ? gmNote(card.body) : card.body,
					source: params.sourceSystem,
					...(card.plot ? { plot: card.plot } : {})
				},
				evidence: { ...card.evidence, reason },
				rationale: importRationale(reason, path, locale),
				modelId: proposalModelId(params),
				locale
			});
		});
		if (!moved) continue;
		folded += moved.created ? 0 : 1;
		known.splice(
			known.findIndex((thing) => thing.id === card.id),
			1
		);
	}
	return folded;
}

/**
 * LOR-2091: a document the GM chose to keep as a rules page, or to leave out. No model reads it.
 * The page is stored as the file says it, or left as the GM edited it.
 */
async function settleRulesDocument(
	params: RunImportJobParams,
	doc: JobDocument,
	choice: 'keep' | 'leave'
): Promise<CheckpointDocument> {
	const { content } = await params.sources.read(doc.sourcePath);
	const draft = await rulesDraft(params.sources, doc.sourcePath, content);
	// A file that holds no page any more is left out, and said so by its path.
	if (choice === 'leave' || !draft) {
		return {
			status: 'skipped_unchanged',
			rules: { did: 'left', title: draft?.title ?? doc.sourcePath, path: doc.sourcePath }
		};
	}
	const key = sourceKey(params.sources, doc.sourcePath);
	const { did, id } = await keepRulesPage(params.db, {
		universeId: params.universeId,
		sourceSystem: params.sourceSystem,
		externalIds: key === doc.sourcePath ? [key] : [key, doc.sourcePath],
		title: draft.title,
		body: draft.body
	});
	return {
		status: 'skipped_unchanged',
		path: doc.sourcePath,
		rules: { did, title: draft.title, path: doc.sourcePath, id }
	};
}

/** Whether the job may still call a model. `paused` and `off` (the world's generation switched
 * off) are stops it can be continued from; after `off` or `cancelled`, an answer already on its
 * way is not filed either. */
type StatementsGate = 'go' | 'paused' | 'off' | 'cancelled';

/**
 * LOR-2011: puts to the GM what each page read by this job says of entries that have a page of
 * their own, and neither that page nor the entry says. Run once every page is written, so that
 * each entry's card or update is there to add to whatever order the pages were read in. Which
 * pages name which entries is found by code, not left to what the model proposed.
 *
 * A page that names no such entry is done with. One that does and could not be asked about stays
 * unasked: `owed` says the job is one to continue, and a later import asks it in any case.
 * `cut` names the pages too long to be looked at whole, `crowded` those naming more entries than
 * one page is asked about.
 */
async function proposeStatements(
	params: RunImportJobParams,
	checkpoint: CheckpointShape,
	/** The documents this run leaves unread. */
	unread: JobDocument[],
	mayAsk: (pageBegun: boolean) => Promise<StatementsGate>
): Promise<{
	filed: number;
	owed: boolean;
	cut: string[];
	crowded: string[];
	unchecked: string[];
}> {
	const waiting = params.documents.flatMap((document) => {
		const read = checkpoint.documents[document.id];
		return read?.unasked ? [{ document, read }] : [];
	});
	let filed = 0;
	let owed = false;
	const cut: string[] = [];
	const crowded: string[] = [];
	const unchecked: string[] = [];
	let subjects: Subject[] | undefined;
	// LOR-2077: the titles of the pages not read yet, whose entries are not there to add to.
	const unreadTitles = unread.flatMap(({ sourcePath }) =>
		fileNames(sourcePath, undefined, titleOf(params, sourcePath))
	);
	for (const { document, read } of waiting) {
		let outcome: StatementsGate | 'failed' = 'go';
		try {
			subjects ??= await statementSubjects(params);
			const page = await statementsOfPage(
				params,
				checkpoint,
				document,
				subjects,
				unreadTitles,
				mayAsk
			);
			filed += page.filed;
			if (page.cut) cut.push(document.sourcePath);
			if (page.crowded) crowded.push(document.sourcePath);
			if (page.unchecked) unchecked.push(document.sourcePath);
			outcome = page.outcome;
		} catch (error) {
			if (error instanceof ImportLeaseLostError) throw error;
			console.error('import: could not ask what a page adds', error);
			outcome = 'failed';
		}
		if (outcome === 'paused' || outcome === 'off') owed = true;
		if (outcome !== 'go') continue;
		const entityId = read.unasked!.recordAs;
		// The entry may have been deleted since an earlier job left the page to be asked.
		if (entityId && (await additionSubject(params.db, params.universeId, { entity: entityId }))) {
			await recordEntitySourceRef(params.db, {
				entityId,
				sourceSystem: params.sourceSystem,
				externalId: sourceKey(params.sources, document.sourcePath),
				sourceUrl: null,
				contentHash:
					read.hash ?? (await readFileForImport(params.sources, document.sourcePath)).hash,
				lastImportJobId: params.dbJobId
			});
		}
		delete read.unasked;
		await updateImportJobCheckpoint(params.db, params.dbJobId, {
			checkpoint,
			spentCreditsDelta: 0,
			inputTokensDelta: 0,
			outputTokensDelta: 0,
			...(params.leaseHolder ? { leaseHolder: params.leaseHolder } : {})
		});
	}
	return { filed, owed, cut, crowded, unchecked };
}

/** An entry or card a page could say something new of: one that a page of this export is titled
 * by, or a card an earlier import left waiting. */
interface Subject {
	target: AdditionTarget;
	name: string;
	aliases: string[];
	/** Its own pages: those titled by one of its names, and the one an earlier card came from. */
	pages: string[];
}

/** The title a file's source gives it, where it has one. */
const titleOf = (params: RunImportJobParams, path: string) =>
	params.sources.kanka?.()?.document(path)?.name ?? params.sources.sourceIds?.()?.get(path)?.name;

async function statementSubjects(params: RunImportJobParams): Promise<Subject[]> {
	const titled = new Map<string, string[]>();
	for (const { sourcePath } of params.documents) {
		for (const name of fileNames(sourcePath, undefined, titleOf(params, sourcePath))) {
			titled.set(name, [...(titled.get(name) ?? []), sourcePath]);
		}
	}
	const inExport = new Set(params.documents.map((document) => document.sourcePath));
	return (await additionSubjects(params.db, params.universeId)).flatMap(({ card, ...entry }) => {
		const earlier = card !== undefined && card.jobId !== params.dbJobId;
		const pages = [entry.name, ...entry.aliases].flatMap(
			(name) => titled.get(normalizeForMatching(name)) ?? []
		);
		if (earlier && card.path && inExport.has(card.path)) pages.push(card.path);
		return pages.length > 0 || earlier ? [{ ...entry, pages: [...new Set(pages)] }] : [];
	});
}

/** How many entries one call asks about, and how many of those a page names are asked about at
 * all: with its parts, that bounds the calls one page can cause. */
const ENTRIES_PER_QUESTION = 12;
export const PAGE_ENTRIES = 3 * ENTRIES_PER_QUESTION;

async function statementsOfPage(
	params: RunImportJobParams,
	checkpoint: CheckpointShape,
	document: JobDocument,
	subjects: Subject[],
	unreadTitles: string[],
	mayAsk: (pageBegun: boolean) => Promise<StatementsGate>
): Promise<{
	filed: number;
	cut: boolean;
	crowded: boolean;
	unchecked: boolean;
	outcome: StatementsGate;
}> {
	const { db, universeId, driver } = params;
	const path = document.sourcePath;
	const { content } = await params.sources.read(path);
	const kanka = params.sources.kanka?.() ?? null;
	const file = kanka?.document(path) ?? null;
	const text = pageText(path, content);
	const privacy = sourcePrivacy(file, path, text);
	const { parts, cut } = inParts(
		pageSentences(
			text,
			sourcePrivacy(file, path, content).whole ? { whole: true, open: '' } : privacy
		)
	);
	const sentences = parts.flat();
	const page = ` ${wordsOf(sentences.map((sentence) => sentence.text).join(' '))} `;
	// Asked once the pages it names are read, or their entries would never hear of it.
	if (unreadTitles.some((title) => page.includes(` ${wordsOf(title)} `))) {
		return { filed: 0, cut: false, crowded: false, unchecked: false, outcome: 'paused' };
	}
	const mentions = (entry: Subject) =>
		[entry.name, ...entry.aliases].reduce(
			(sum, name) => sum + page.split(` ${wordsOf(name)} `).length - 1,
			0
		);
	// The entries named most first: past the cap, the least named are not asked about.
	const named = subjects
		.filter((entry) => !entry.pages.includes(path))
		.map((entry) => ({ ...entry, mentions: mentions(entry) }))
		.filter((entry) => entry.mentions > 0)
		.sort((a, b) => b.mentions - a.mentions);
	let crowded = false;
	const stop = (outcome: StatementsGate) => ({
		filed: 0,
		cut,
		crowded,
		unchecked: false,
		outcome
	});
	const gate = await mayAsk(false);
	if (gate !== 'go' && named.length > 0) return stop(gate);
	await followAdditions(params, path, sentences);
	const entries: (Omit<StatementsRequest['entries'][number], 'candidates'> & {
		target: AdditionTarget;
		subject: AdditionSubject;
		picked: number[];
	})[] = [];
	for (const { target, pages } of named) {
		if (entries.length === PAGE_ENTRIES) {
			crowded = true;
			break;
		}
		const subject = await additionSubject(db, universeId, target);
		if (!subject) continue;
		// The entry's own page says it as much as its text does, which may be a summary.
		const ownTexts = await Promise.all(
			pages.map(async (own) => pageText(own, (await params.sources.read(own)).content))
		);
		const known = [...subject.texts, ...ownTexts].join('\n\n');
		// One the page says nothing unsaid of takes no place.
		if (unsaidSentences(sentences, subject, known).length === 0) continue;
		entries.push({
			target,
			subject,
			name: subject.name,
			aliases: subject.aliases,
			known,
			picked: []
		});
	}
	let asked = false;
	let offset = 0;
	for (const part of parts) {
		const questions = entries.flatMap((entry) => {
			const candidates = unsaidSentences(part, entry.subject, entry.known);
			return candidates.length > 0 ? [{ entry, candidates }] : [];
		});
		for (let at = 0; at < questions.length; at += ENTRIES_PER_QUESTION) {
			const before = await mayAsk(asked);
			if (before !== 'go') return stop(before);
			const batch = questions.slice(at, at + ENTRIES_PER_QUESTION);
			const answer = await driver.newStatements!(
				{
					sentences: part.map((sentence) => sentence.text),
					entries: batch.map(({ entry: { name, aliases, known }, candidates }) => ({
						name,
						aliases,
						known,
						candidates
					}))
				},
				params.playbook.modelPurpose
			);
			asked = true;
			for (const [index, picks] of answer.picks.entries()) {
				batch[index]!.entry.picked.push(...picks.map((place) => offset + place));
			}
			await updateImportJobCheckpoint(db, params.dbJobId, {
				checkpoint,
				spentCreditsDelta: answer.credits,
				inputTokensDelta: answer.inputTokens,
				outputTokensDelta: answer.outputTokens,
				...(params.leaseHolder ? { leaseHolder: params.leaseHolder } : {})
			});
			await recordCall(db, {
				userId: params.userId,
				universeId,
				agent: 'import',
				operation: 'import.additions',
				provider: answer.provider,
				modelId: answer.modelId,
				inputTokens: answer.inputTokens,
				outputTokens: answer.outputTokens,
				embeddingTokens: 0,
				credits: 0,
				costEur: answer.costEur,
				latencyMs: answer.latencyMs,
				requestId: null
			});
		}
		offset += part.length;
	}
	if (!asked) return stop('go');
	// Switched off or cancelled while the last answer was coming: the page is sent no further.
	const before = await mayAsk(true);
	if (before === 'off' || before === 'cancelled') return stop(before);
	// LOR-2085: what the page adds to other entries can give a plot away as much as their own.
	const plot = await askPlot(
		params,
		checkpoint,
		path,
		entries.map(({ name, picked: places }) => ({
			name,
			sentences: places.flatMap((place) =>
				sentences[place]!.hidden ? [] : unitsOf(sentences[place]!.text)
			)
		}))
	);
	// Switched off or cancelled while the last answer was coming: nothing is filed from it.
	const after = await mayAsk(true);
	if (after === 'off' || after === 'cancelled') return stop(after);

	const key = sourceKey(params.sources, path);
	const { hash: contentHash } = await readFileForImport(params.sources, path);
	const locale: Locale = params.locale ?? 'en';
	const reason: ImportReason = { code: 'addition' };
	const pages = /\.pdf$/i.test(path) ? pdfPages(content) : null;
	let filed = 0;
	for (const [index, { target, picked: places }] of entries.entries()) {
		const picked = places.map((place) => sentences[place]!);
		if (picked.length === 0) continue;
		const page = pages && pdfPageAt(pages, picked[0]!.start);
		const { created } = await addStatements(db, {
			universeId,
			importJobId: params.dbJobId,
			target,
			addition: {
				path,
				key,
				sentences: picked.map((one) => one.text),
				text: additionText(picked),
				plot: stillOpen(additionText(picked), plot?.picks?.[index] ?? []),
				source: params.sourceSystem
			},
			evidence: {
				documentId: document.id,
				sourceRef: {
					documentId: document.id,
					path,
					...(key === path ? {} : { externalId: key })
				},
				evidenceSpan: { start: picked[0]!.start, end: picked[0]!.end },
				...(page ? { page: page.page, quote: picked[0]!.text } : {}),
				contentHash,
				foldedSources: [],
				reason
			},
			rationale: importRationale(reason, path, locale),
			modelId: proposalModelId(params),
			locale
		});
		if (created) filed += 1;
	}
	return { filed, cut, crowded, unchecked: plot?.failed ?? false, outcome: 'go' };
}

/** A page's sentence as the units pointed at one by one: a list that ends no line with a
 * full stop is one sentence to the page's reader and several to the players. */
function unitsOf(text: string): string[] {
	const units = plotUnits(text);
	return units.length > 0 ? units : [text];
}

/** Sentences as a card holds them: what players may not see in a GM note. */
function additionText(picked: PageSentence[]): string {
	const open = picked.filter((one) => !one.hidden).map((one) => one.text);
	const hidden = picked.filter((one) => one.hidden).map((one) => one.text);
	return [open.join(' '), hidden.length > 0 ? gmNote(hidden.join(' ')) : '']
		.filter(Boolean)
		.join('\n\n');
}

/**
 * What waiting cards already hold from the page about to be asked. What an earlier reading of it
 * added is taken off, to be asked about afresh. What it added under a name the export no longer
 * has, all of it still on this page, is kept under this name, hidden if the page or the card
 * had it so. Nothing else is touched: a path an upload merely does not hold withdraws nothing.
 */
async function followAdditions(
	params: RunImportJobParams,
	path: string,
	sentences: PageSentence[]
): Promise<void> {
	const key = sourceKey(params.sources, path);
	const there = new Set(params.documents.map((document) => document.sourcePath));
	const onPage = new Map(sentences.map((sentence) => [sentence.text, sentence]));
	await rewriteAdditions(params.db, params.universeId, (addition) => {
		if (addition.source !== params.sourceSystem) return addition;
		if (addition.key === key) return null;
		if (there.has(addition.path) || !addition.sentences.every((one) => onPage.has(one))) {
			return addition;
		}
		// Following it never opens what was hidden: the page may only be quoting it.
		const open = stripSecretsForPlayers(addition.text);
		const text = additionText(
			addition.sentences.map((one) => {
				const found = onPage.get(one)!;
				return open.includes(one) ? found : { ...found, hidden: true };
			})
		);
		return { ...addition, path, key, text };
	});
}

/** Whether this run asks, once its pages are written, what they say of other entries. */
const asksStatements = (params: RunImportJobParams) =>
	params.reading !== 'rules' && params.driver.newStatements !== undefined;

/** issue #163, SPEC.md §6.4: only a job whose *authoritative* settled status is
 * `finished` gets to mark anything missing - "we did not get to it"
 * (`stopped_at_ceiling`, `cancelled`, `failed`) and "it is gone" are different facts,
 * and marking on the wrong one tells a GM their canon vanished. Reads `settleImportJob`'s
 * own returned row rather than this run's locally computed `finalStatus`, so a settle
 * that lost a race (a concurrent cancel already moved the job to a final status before
 * this call landed) never marks anything either - "settles exactly once" (issue #26)
 * protects the job row; this reads that same protection rather than re-deciding on stale
 * local state.
 *
 * `touchedExternalIds` is the run's *full* document list (`params.documents`), not just
 * the ones this call actually reprocessed - a document a checkpoint resume already
 * marked `finished` in an earlier partial run is still part of the current export and
 * must not be treated as vanished. */
async function syncMissingAfterSettle(
	params: RunImportJobParams,
	settledStatus: ImportJobRow['status'],
	jobId: string,
	followPages: () => Promise<unknown>
): Promise<void> {
	if (settledStatus !== 'finished') return;
	// A job that found every file unchanged has read them too.
	await followPages();
	// A later import says better what the source holds now: an older one finishing after it marks
	// nothing gone (LOR-2077).
	if (await laterImportReads(params.db, await getImportJob(params.db, jobId))) return;
	// A file that is there marks no record gone: not one kept by its path, nor one under an id two
	// files claim.
	const touchedExternalIds = [
		...new Set(
			params.documents.flatMap(({ sourcePath }) => {
				const claimed = params.sources.sourceIds?.()?.get(sourcePath)?.id;
				return [
					sourceKey(params.sources, sourcePath),
					sourcePath,
					...(claimed === undefined ? [] : [claimed])
				];
			})
		)
	];
	await syncMissingEntitySourceRefs(params.db, {
		universeId: params.universeId,
		sourceSystem: params.sourceSystem,
		touchedExternalIds,
		importJobId: jobId
	});
}

interface HandleEventContext {
	params: RunImportJobParams;
	checkpoint: CheckpointShape;
	buffers: Map<string, DocumentBuffer>;
	/** How many pages of a document have been read, and where a scan stands (LOR-2087). */
	tally: (documentId: string) => { pages: number; progress?: ScanProgress };
	/** Takes one document's price out of the job's hold, once per job and part of a document. */
	chargeDocument: (conn: Db, documentId: string, pages: number, paid: number) => Promise<void>;
	/** Documents a model read on our account that are not charged yet. */
	unbilled: Set<string>;
	/** Documents whose price the job still holds for. */
	unpaid: Map<string, number>;
	looked: Map<string, Set<number>>;
	leftOfRun: Map<string, { checked: CheckedDocument; left: Passage[] }>;
	/** This account pays for the run, rather than its own keys. */
	platformPays: boolean;
	timedOut: () => boolean;
	/** Populated once per document in `run()`, from the same read of the file that already
	 * decides whether to skip it. Threaded down to `matchEvidence` so a later accept
	 * (`acceptImportProposal`, called from the review UI, not from this file) can record
	 * `entity_source_ref.content_hash` without re-reading the source document - the review
	 * screen has no `SourceReader` and should not need one just to accept a proposal. */
	contentHashByDocument: Map<string, string>;
	/** issue #177: `documentsToRun`'s own sourcePath, keyed by documentId - threaded down
	 * so `onDocumentSettled` can put `DocumentOutcome.sourcePath` on every terminal
	 * outcome without the driver's own `progress` event needing to carry it. */
	sourcePathByDocument: Map<string, string>;
	/** issue #212: running total of tool calls lost to partial parse failures, keyed by
	 * documentId - accumulated across every `partial_loss` event a document's run emits
	 * (a document can lose calls in more than one step) and read once, at the terminal
	 * `progress` event, onto that document's `DocumentOutcome.lostToolCallCount`. */
	partialLossByDocument: Map<string, number>;
	unchangedSinceParsed: Set<string>;
	followPages: () => Promise<PageEntry[]>;
	leftOut: LeftOut[];
	pictures: JobPictures;
	modelMsByDocument: Map<string, number>;
	/** issue #133: the id of the most recent `model_call` row written for this document,
	 * one written per `usage` event as it arrives (real per-call tokens and cost, agent
	 * 'import', zero credits since the user is charged once per document below, never per
	 * call). Read once, at the terminal `progress` event, so the flat per-document
	 * `chargeImportDocument` charge points at a real row from this document's own run instead of
	 * leaving `credit_transaction.model_call_id` null. */
	lastModelCallIdByDocument: Map<string, string>;
	/** LOR-1695: a document is free when every call of it ran on the GM's own key. */
	ownKeyDocuments: Set<string>;
	platformDocuments: Set<string>;
	onDocumentSettled: (outcome: DocumentOutcome) => void;
}

const DOCUMENT_TERMINAL_STATUSES: readonly DocumentStatus[] = [
	'finished',
	'stopped_at_ceiling',
	'cancelled',
	'failed'
];

async function handleEvent(event: JobEvent, ctx: HandleEventContext): Promise<void> {
	if (event.type === 'proposal') {
		const buffer = bufferFor(ctx.buffers, event.documentId);
		if (event.proposal.kind === 'entity') {
			const { payload } = event.proposal;
			// What the hidden passages add joins what the open text said of the entry.
			const said = payload.secret ? buffer.entities.get(payload.localId) : undefined;
			buffer.entities.set(payload.localId, said ? { ...said, secret: payload.secret! } : payload);
		} else {
			buffer.relations.push(event.proposal.payload);
		}
		return;
	}

	if (event.type === 'usage') {
		await updateImportJobCheckpoint(ctx.params.db, ctx.params.dbJobId, {
			checkpoint: ctx.checkpoint,
			spentCreditsDelta: event.credits,
			inputTokensDelta: event.inputTokens,
			outputTokensDelta: event.outputTokens,
			...(ctx.params.leaseHolder ? { leaseHolder: ctx.params.leaseHolder } : {})
		});
		const modelCallId = await recordCall(ctx.params.db, {
			userId: ctx.params.userId,
			universeId: ctx.params.universeId,
			agent: 'import',
			// issue #133: identifies which kind of step this call was (the playbook's own
			// purpose tier - a plain extraction pass, a hard document escalated to premium,
			// or a page image read multimodally), so the rows this writes are groupable by
			// step rather than one undifferentiated blob per job.
			operation: `import.${event.purpose === 'import' ? 'extract' : event.purpose}`,
			provider: event.provider,
			modelId: event.modelId,
			inputTokens: event.inputTokens,
			outputTokens: event.outputTokens,
			embeddingTokens: 0,
			// Never charged individually - see SpendCreditsInput's modelCallId doc comment for
			// why the flat per-document charge below stays the only real spend. Real cost
			// still lands on costEur, computed the same computeCost path every other agent
			// uses (gateway-driver.ts), so the margin question stays answerable per call.
			credits: 0,
			costEur: event.costEur,
			latencyMs: event.latencyMs,
			requestId: null
		});
		ctx.lastModelCallIdByDocument.set(event.documentId, modelCallId);
		ctx.modelMsByDocument.set(
			event.documentId,
			(ctx.modelMsByDocument.get(event.documentId) ?? 0) + event.latencyMs
		);
		(event.ownKey ? ctx.ownKeyDocuments : ctx.platformDocuments).add(event.documentId);
		if (!event.ownKey) {
			ctx.unbilled.add(event.documentId);
			await renewHold(ctx.params.db, ctx.params.dbJobId);
		}
		return;
	}

	if (event.type === 'partial_loss') {
		ctx.partialLossByDocument.set(
			event.documentId,
			(ctx.partialLossByDocument.get(event.documentId) ?? 0) + event.lostToolCallCount
		);
		return;
	}

	if (event.type === 'left_out') {
		ctx.leftOut.push({ reason: event.reason, path: event.path });
		return;
	}

	if (event.type === 'page_looked') {
		const pages = ctx.looked.get(event.documentId) ?? new Set<number>();
		ctx.looked.set(event.documentId, pages.add(event.page));
		return;
	}

	if (event.type !== 'progress' || !DOCUMENT_TERMINAL_STATUSES.includes(event.status)) return;
	let proposalsCreated = 0;
	let relationDrops = newRelationDropLedger();
	let truncatedPools = 0;
	let narrowedPools = 0;
	const { documentId, status } = event;
	// A call cut off in flight reported no usage, and the model had the document all the same.
	if (
		ctx.platformPays &&
		event.detail === 'cancelled mid-step' &&
		!ctx.ownKeyDocuments.has(documentId)
	) {
		ctx.unbilled.add(documentId);
	}
	// Read before any transaction: one rolled back and tried again starts from the same place.
	const { pages, progress } = ctx.tally(documentId);
	const paid = progress?.charged ?? 0;
	const readsOn = (ctx.checkpoint.scans?.[documentId]?.looked.length ?? 0) > 0;
	// The checkpoint and the charge of a document, written in the transaction that writes its
	// proposals, so a run that dies leaves all of them or none and the next one reads the
	// document once (LOR-1714). The checkpoint goes first: it refuses a job taken from this
	// process and locks its row.
	const settle = async (
		db: Db,
		proposals: number,
		matched: NonNullable<CheckpointDocument['matched']>,
		recordAs?: string,
		left: Passage[] = [],
		remarks: string[] = []
	): Promise<void> => {
		const sourcePath = ctx.sourcePathByDocument.get(documentId) ?? '';
		const modelMs = ctx.modelMsByDocument.get(documentId);
		const listed = checked && leftDocument(checked, left);
		if (checked) ctx.leftOfRun.set(documentId, { checked, left });
		// LOR-1972: a document a model read is charged whatever it proposed, unless reading it
		// failed or ran out of the job's time. Nothing is charged for one read wholly on the GM's
		// own key (LOR-1695).
		const onOwnKey = ctx.ownKeyDocuments.has(documentId) && !ctx.platformDocuments.has(documentId);
		const ourFailure = status === 'failed' || (status === 'cancelled' && ctx.timedOut());
		const charges = (proposals > 0 || ctx.unbilled.has(documentId)) && !onOwnKey && !ourFailure;
		if (progress && wasRead && ctx.params.reading !== 'rules') {
			ctx.checkpoint.scans = {
				...ctx.checkpoint.scans,
				[documentId]: {
					looked: progress.looked,
					// Pages read on the GM's own key are not charged by a later run either.
					charged: charges || onOwnKey ? Math.max(paid, pages) : paid
				}
			};
		}
		ctx.checkpoint.documents[documentId] = {
			status,
			...(listed ? { left: listed } : {}),
			...(checked && !checked.passages ? { unlisted: true as const } : {}),
			...(remarks.length > 0 ? { remarks: { path: sourcePath, sentences: remarks } } : {}),
			...(modelMs !== undefined ? { modelMs } : {}),
			// One that lost a call to the output limit is read again, to recover what it lost.
			...(status === 'finished' && !ctx.partialLossByDocument.has(documentId)
				? {
						key: sourceKey(ctx.params.sources, sourcePath),
						hash: ctx.contentHashByDocument.get(documentId) ?? ''
					}
				: {}),
			...(matched.length > 0 ? { path: sourcePath, matched } : {}),
			...(wasRead && asksStatements(ctx.params) ? { unasked: recordAs ? { recordAs } : {} } : {})
		};
		await updateImportJobCheckpoint(db, ctx.params.dbJobId, {
			checkpoint: ctx.checkpoint,
			spentCreditsDelta: 0,
			inputTokensDelta: 0,
			outputTokensDelta: 0,
			proposalsEmittedDelta: proposals,
			...(ctx.params.leaseHolder
				? { leaseHolder: ctx.params.leaseHolder, onlyWhileRunning: true }
				: {})
		});
		if (charges) await ctx.chargeDocument(db, documentId, pages, paid);
	};
	const buffer = ctx.buffers.get(documentId);
	const wasRead = status === 'finished' || status === 'stopped_at_ceiling';
	const checked = wasRead ? await documentToCheck(ctx.params, documentId) : null;
	if (buffer && wasRead) await markPlot(ctx.params, ctx.checkpoint, buffer, ctx.leftOut);
	// Before anything is written of it, so that an accept records under the source's own id.
	const pageEntries = wasRead ? await ctx.followPages() : [];
	if (buffer && wasRead) {
		// Taken before the page is placed: a write done again places the same pictures again.
		const known = { ...ctx.checkpoint.pictures };
		const materialized = await materializeDocumentProposals(
			ctx.params,
			documentId,
			buffer,
			ctx.contentHashByDocument.get(documentId) ?? '',
			status,
			ctx.unchangedSinceParsed.has(documentId),
			readsOn,
			pageEntries,
			checked,
			settle,
			async (path, slots) =>
				placePictures({
					sources: ctx.params.sources,
					images: ctx.params.images,
					pictures: ctx.pictures,
					path,
					slots,
					known
				}),
			(fates) => {
				if (Object.keys(fates).length > 0) recordFates((ctx.checkpoint.pictures ??= {}), fates);
			}
		);
		proposalsCreated = materialized.proposalsCreated;
		relationDrops = materialized.relationDrops;
		truncatedPools = materialized.truncatedPools;
		narrowedPools = materialized.narrowedPools;
	} else {
		const left = checked
			? await leftOfDocument(ctx.params.db, checked, {
					texts: [],
					quotes: [],
					entityIds: [],
					proposalIds: []
				})
			: [];
		// One transaction, as with proposals: the checkpoint and the charge land together.
		await ctx.params.db.transaction((tx) => settle(tx as unknown as Db, 0, [], undefined, left));
	}
	// Past the commit: a charge that rolled back is still owed.
	ctx.unbilled.delete(documentId);
	ctx.unpaid.delete(documentId);

	ctx.onDocumentSettled({
		documentId: event.documentId,
		sourcePath: ctx.sourcePathByDocument.get(event.documentId) ?? '',
		status,
		entityCount: event.entityCount,
		relationCount: event.relationCount,
		proposalsCreated,
		droppedRelations: relationDrops,
		truncatedPools,
		narrowedPools,
		lostToolCallCount: ctx.partialLossByDocument.get(event.documentId) ?? 0,
		detail: event.detail
	});
}

/** LOR-2093: the document's passages, to check against what is written of it. Null for one a
 * parser read, whose entry is its whole text, and for one with no text to read. */
async function documentToCheck(
	params: RunImportJobParams,
	documentId: string
): Promise<CheckedDocument | null> {
	const path = params.documents.find((doc) => doc.id === documentId)?.sourcePath;
	if (path === undefined || params.reading === 'rules') return null;
	let content: string;
	try {
		content = (await params.sources.read(path)).content;
	} catch (error) {
		if (error instanceof UploadReaderError) throw error;
		return null;
	}
	const passages = passagesOf(path, content);
	if (passages?.length === 0) return null;
	return checkedDocument(
		path,
		content,
		passages,
		titleOf(params, path),
		params.sources.kanka?.()?.document(path)?.isPrivate === true
	);
}

function bufferFor(buffers: Map<string, DocumentBuffer>, documentId: string): DocumentBuffer {
	const existing = buffers.get(documentId);
	if (existing) return existing;
	const created: DocumentBuffer = { entities: new Map(), relations: [] };
	buffers.set(documentId, created);
	return created;
}

interface ResolvedEntityCandidate {
	localId: string;
	candidate: CreateProposalPlanCandidate;
	patch: unknown;
}

/** What one document's materialisation produced, for the outcome the run reports. The
 * count was the whole return value until issue #613 needed the relation ledger beside
 * it, and the two travel together because they come out of the same pass. */
const matchList = (matches: Map<string, ImportMatchOutcome>) =>
	[...matches].map(([entityId, outcome]) => ({ entityId, outcome }));

interface MaterializeResult {
	proposalsCreated: number;
	relationDrops: RelationDropLedger;
	truncatedPools: number;
	narrowedPools: number;
}

/**
 * One end of a relation this document proposed, in the three shapes it can actually be
 * (issue #613). Nothing else is a valid endpoint: a local id that is none of these has no
 * entry behind it at all and its relation is dropped.
 *
 *  - `entity`: canon that already exists, either matched by source ref or by the merge
 *    engine. The only shape that existed before this issue, and the only one that can be
 *    accepted immediately.
 *  - `proposal`: a still-pending `create` an *earlier* document in this same job wrote,
 *    which this document's sighting folded into (issue #160). Its id is real, so it goes
 *    straight onto the relation row.
 *  - `candidate`: a `create` this same document is about to write, identified by its index
 *    in the plan being built, because that is the only handle that exists before
 *    `createProposalPlan` has chosen the ids. `createProposalPlan` resolves it inside its
 *    own transaction.
 */
type RelationEndpoint =
	| { kind: 'entity'; entityId: string }
	| { kind: 'proposal'; proposalId: string }
	| { kind: 'candidate'; index: number };

/** A relation whose type is an unanswered vocabulary question (decision K1), held until
 * the plan exists. It cannot be written inside the relation loop any more: an endpoint of
 * kind `candidate` has no id until `createProposalPlan` has run, and the vocabulary
 * proposal's patch is jsonb that has to carry a durable reference rather than an index
 * into a local array. */
interface VocabularyWaitingRelation {
	resolution: RelationTypeVocabResolutionInput;
	from: RelationEndpoint;
	to: RelationEndpoint;
	rationale: string;
	evidence: unknown;
}

function endpointFor(
	localId: string,
	localIdToEntityId: Map<string, string>,
	localIdToCandidate: Map<string, RelationEndpoint>
): RelationEndpoint | null {
	const entityId = localIdToEntityId.get(localId);
	if (entityId) return { kind: 'entity', entityId };
	return localIdToCandidate.get(localId) ?? null;
}

/** What `tieKeys` knows one end by. A `create` of the document in hand has no id yet. */
function tieEnd(endpoint: RelationEndpoint): TieEnd {
	if (endpoint.kind === 'entity') return [endpoint.entityId];
	if (endpoint.kind === 'proposal') return [endpoint.proposalId];
	return [`new:${endpoint.index}`];
}

/** Whether both ends of a relation land on the same entry, whichever shape they arrived
 * in. Two `candidate` ends are never equal: each `create` takes its own index. */
function sameEndpoint(a: RelationEndpoint, b: RelationEndpoint): boolean {
	if (a.kind !== b.kind) return false;
	if (a.kind === 'entity' && b.kind === 'entity') return a.entityId === b.entityId;
	if (a.kind === 'proposal' && b.kind === 'proposal') return a.proposalId === b.proposalId;
	return false;
}

/** The entity type that will actually sit at one end of the relation, which is what #191's
 * allowed-type check reasons about at accept time and therefore what a relation type has
 * to be sized against (issue #628).
 *
 * Three endpoint shapes, three sources. An `entity` end has a real row, so its own `type`
 * decides. A `proposal` end is one of this job's earlier documents' pending `create`s, so
 * the type that create declares decides - not what *this* document called the same name,
 * which is the disagreement #628 is about. A `candidate` end is a create in the document
 * being materialised right now, whose declared type is the payload in hand.
 *
 * `declared` is the fallback for an id the batch found no row for, and it is the only
 * other thing this function knows: the document's own declaration. That is the pre-#628
 * behaviour, kept for the case where the row genuinely cannot be read rather than made
 * into a silent default for the common path. */
function endpointType(
	endpoint: RelationEndpoint,
	declared: EntityProposalPayload['type'],
	types: RelationEndpointTypes
): EntityProposalPayload['type'] {
	if (endpoint.kind === 'entity') return types.entities.get(endpoint.entityId) ?? declared;
	if (endpoint.kind === 'proposal') return types.proposals.get(endpoint.proposalId) ?? declared;
	return declared;
}

/** The `CreateProposalPlanCandidate` fields one end contributes. An `entity` end
 * contributes none of them: its id is already on `targetEntityId`/`relatedEntityId`, and a
 * present-but-undefined key is not the same as an absent one under
 * `exactOptionalPropertyTypes`, which is why this returns a spread rather than assigning. */
function endpointRefs(
	side: 'target' | 'related',
	endpoint: RelationEndpoint
): Partial<CreateProposalPlanCandidate> {
	if (endpoint.kind === 'entity') return {};
	if (endpoint.kind === 'proposal') {
		return side === 'target'
			? { targetEntityProposalId: endpoint.proposalId }
			: { relatedEntityProposalId: endpoint.proposalId };
	}
	return side === 'target'
		? { targetEntityProposalIndex: endpoint.index }
		: { relatedEntityProposalIndex: endpoint.index };
}

/** The endpoint's real proposal id, once the plan has been written. A `candidate` end is
 * resolved through the plan's own returned rows, in the same order they were passed in. */
function endpointProposalId(endpoint: RelationEndpoint, proposals: ProposalRow[]): string | null {
	if (endpoint.kind === 'entity') return null;
	if (endpoint.kind === 'proposal') return endpoint.proposalId;
	const row = proposals[endpoint.index];
	if (!row) {
		throw new Error(
			`materializeDocumentProposals: relation endpoint names candidate ${endpoint.index}, which the plan did not return`
		);
	}
	return row.id;
}

/** Writes (or folds into) one vocabulary proposal per queued relation, once the plan's own
 * `create` rows have ids. Sequential rather than `Promise.all`, and that is the point:
 * `proposeRelationTypeVocabulary` folds a repeat sighting into the proposal a previous call
 * created, so two concurrent calls asking the same question would both find nothing and both
 * create one, which is the "twelve relations, twelve questions" shape decision K1 exists to
 * avoid.
 *
 * Answers how many new cards that made, and adds them to the job's count: a question is a card
 * in the queue like any other, so the report counts it too. */
async function writeVocabularyProposals(
	params: RunImportJobParams,
	waiting: VocabularyWaitingRelation[],
	proposals: ProposalRow[]
): Promise<number> {
	let made = 0;
	for (const item of waiting) {
		const { created } = await proposeRelationTypeVocabulary(params.db, {
			universeId: params.universeId,
			importJobId: params.dbJobId,
			resolution: item.resolution,
			relation: {
				fromEntityId: item.from.kind === 'entity' ? item.from.entityId : null,
				fromProposalId: endpointProposalId(item.from, proposals),
				toEntityId: item.to.kind === 'entity' ? item.to.entityId : null,
				toProposalId: endpointProposalId(item.to, proposals),
				rationale: item.rationale,
				evidence: item.evidence
			},
			provider: 'import',
			modelId: proposalModelId(params)
		});
		if (created) made += 1;
	}
	if (made > 0) await addImportJobProposals(params.db, params.dbJobId, made);
	return made;
}

/** The ties a reading is offered: the world's, the most used first, then those asked about and
 * not answered (LOR-2181): a long list of the world's own is cut at its end. */
async function tiesToOffer(db: Db, universeId: string): Promise<ImportPredicate[]> {
	const [types, asked] = await Promise.all([
		listRelationTypesForUniverse(db, universeId),
		pendingNewRelationTypes(db, universeId)
	]);
	return [
		...types
			.filter((type) => type.objectKind === 'entity')
			.sort((a, b) => b.usageCount - a.usageCount)
			.map((type) => ({
				key: type.key,
				label: type.label,
				inverseLabel: type.inverseLabel,
				from: type.allowedFrom,
				to: type.allowedTo,
				shipped: type.universeId === null
			})),
		// A wider copy of a shipped type is offered as that type is.
		...asked
			.filter((patch) => shippedRelationKey(patch.label) === null)
			.map((patch) => ({
				key: tieKey(patch.label),
				label: patch.label,
				inverseLabel: patch.inverseLabel,
				from: patch.allowedFrom,
				to: patch.allowedTo,
				shipped: false
			}))
	];
}

/** Translates `@canonry/copilot`'s `RelationTypeResolution` into the plain shape
 * `@canonry/db`'s `proposeRelationTypeVocabulary` accepts - `packages/db` stays free of
 * a dependency on `@canonry/copilot` (see import.ts's own comment on that boundary), so
 * this file, which already depends on both, is where the translation happens.
 * `existingTypeId` below is `resolution.type.id`, the row's uuid primary key, on purpose:
 * this becomes a foreign key write (`relation.relation_type_id` / `proposal.patch`'s
 * `existingTypeId`), and a foreign key always points at `id`, never at `relation_type.key`
 * - `key` (decision L1, #195) is for comparing identity across contexts that have no
 * shared row to join against (evidence paths, the reject signal), which this is not. */
function toVocabResolutionInput(
	resolution: Exclude<RelationTypeResolution, { kind: 'existing' | 'reuse-proposed' | 'unworded' }>,
	locale: Locale
): RelationTypeVocabResolutionInput {
	// The reason is a code, worded for whoever reads the card; `why` is the job's wording of it.
	const said = (reason: VocabularyReason) => ({ reason, why: importRationale(reason, '', locale) });
	const met = (type: { key: string; label: string; universeId: string | null }) => ({
		key: type.universeId === null ? type.key : null,
		type: type.label
	});
	switch (resolution.kind) {
		case 'widen-proposed':
			return {
				kind: 'relation_type_widen',
				existingTypeId: resolution.type.id,
				addFrom: resolution.addFrom ?? null,
				addTo: resolution.addTo ?? null,
				...said({ code: 'widenTie', ...met(resolution.type) })
			};
		case 'new-proposed': {
			// Under a shipped type's words: that type, which does not admit these kinds yet.
			const key = shippedRelationKey(resolution.label);
			return {
				kind: 'relation_type_new',
				label: resolution.label,
				inverseLabel: resolution.inverseLabel,
				cardinality: resolution.cardinality,
				fromType: resolution.from,
				toType: resolution.to,
				...said(
					key === null
						? { code: 'newTie', label: resolution.label }
						: { code: 'widenTie', key, type: resolution.label }
				)
			};
		}
	}
}

/**
 * The `MatchContext` (matching.ts) for one already-existing candidate: its own type, and one
 * line off the head of its body. No source sentence, because an already-imported entity has
 * no source document text kept anywhere - `entity_source_ref` records which document it came
 * from and its hash, never the text.
 */
function toMatchCandidate(row: MatchCandidateRow, pending: boolean): MatchCandidate {
	return {
		id: row.id,
		name: row.name,
		aliases: row.aliases,
		gmOnly: row.gmOnly,
		pending,
		statedAliases: row.aliases.filter((alias) => !row.hiddenAliases.includes(alias)),
		context: {
			type: row.type,
			summary: oneLineSummary(row.bodyLead),
			sourceSentence: null
		}
	};
}

/** Neither pool is read at all when an external id already settled the sighting (SPEC.md
 * §6.4 step 1 short-circuits step 2), and "not read" is not a truncated read. */
const EMPTY_POOL: MatchCandidatePool = { candidates: [], truncated: false };

/**
 * The text of every document this buffer's entities point at, for the source sentence half of
 * their `MatchContext` (issue #310).
 *
 * One read per distinct path, dropped as soon as this document's proposals are materialised,
 * rather than caching every document's text for the length of the job: a vault is hundreds of
 * documents and only the current one's spans are ever sliced. Keyed by path rather than taken
 * from the first payload because `tools.ts` pins `sourceRef.documentId` to this run's document
 * and says nothing about the path, so a driver that proposed an entity against a second path
 * gets its own text rather than a span sliced out of the wrong string.
 *
 * A read that fails yields no entry and therefore no source sentence. Matching then scores
 * what it scored before this issue, which is the right failure: an import must not die because
 * a path that was readable during the hash pass is not readable now, and the alternative -
 * slicing a span out of some other document - would be a quotation of the wrong text.
 */
async function readSourceTextsForContext(
	params: RunImportJobParams,
	buffer: DocumentBuffer
): Promise<Map<string, string>> {
	const texts = new Map<string, string>();
	const paths = new Set<string>();
	for (const payload of buffer.entities.values()) paths.add(payload.sourceRef.path);
	for (const path of paths) {
		try {
			const { content } = await params.sources.read(path);
			texts.set(path, content);
		} catch (error) {
			// A reader that failed says nothing of what the file keeps from players.
			if (error instanceof UploadReaderError) throw error;
			// See this function's own comment: no context beats the wrong context.
		}
	}
	return texts;
}

/** Whether every sentence players would read of `body` is one the source shows openly. */
function saysOnlyWhatIsOpen(body: string, open: string): boolean {
	const shown = new Set(sentenceSpans(open).map((span) => sentenceKey(span.text)));
	return sentenceSpans(stripSecretsForPlayers(body)).every((span) =>
		shown.has(sentenceKey(span.text))
	);
}

/** Whether `open`, the text players may be shown, says `name`. */
function namedOpenly(open: string, name: string): boolean {
	const wanted = normalizeForMatching(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	return new RegExp(`(?<![\\p{L}\\p{N}])${wanted}(?![\\p{L}\\p{N}])`, 'u').test(
		normalizeForMatching(open)
	);
}

/** Which of each entry's sentences give a plot away, asked of the model once for a page
 * (LOR-2085), or null where nothing was asked: a driver with no model. A call that failed leaves
 * the text as it was written and says so (`failed`), for the import's result to name the page. A
 * refused key or an empty balance is no such failure: it stops the run as anywhere else. */
async function askPlot(
	params: RunImportJobParams,
	checkpoint: CheckpointShape,
	path: string,
	entries: PlotRequest['entries']
): Promise<{ picks: string[][] | null; failed: boolean } | null> {
	const { driver, db } = params;
	if (params.reading === 'rules' || !driver.plotSentences) return null;
	if (entries.every((entry) => entry.sentences.length === 0)) return null;
	let answer;
	try {
		const { content } = await params.sources.read(path);
		answer = await driver.plotSentences(
			{ page: pageText(path, content), entries },
			params.playbook.modelPurpose
		);
	} catch (error) {
		if (error instanceof OwnKeyError || error instanceof InsufficientCreditsError) throw error;
		console.error('import: could not ask what gives the plot away', error);
		return { picks: null, failed: true };
	}
	await updateImportJobCheckpoint(db, params.dbJobId, {
		checkpoint,
		spentCreditsDelta: answer.credits,
		inputTokensDelta: answer.inputTokens,
		outputTokensDelta: answer.outputTokens,
		...(params.leaseHolder ? { leaseHolder: params.leaseHolder } : {})
	});
	await recordCall(db, {
		userId: params.userId,
		universeId: params.universeId,
		agent: 'import',
		operation: 'import.plot',
		provider: answer.provider,
		modelId: answer.modelId,
		inputTokens: answer.inputTokens,
		outputTokens: answer.outputTokens,
		embeddingTokens: 0,
		credits: 0,
		costEur: answer.costEur,
		latencyMs: answer.latencyMs,
		requestId: null
	});
	// What the GM said is fine to show of an entry is not pointed at on it again.
	const dismissed = await dismissedPlot(db, params.universeId);
	return {
		picks: answer.picks.map((picks, at) => {
			const left = dismissed({ names: [entries[at]!.name] });
			return picks.filter((one) => !left.has(one));
		}),
		failed: false
	};
}

/** What a card says of the sentences of its text that give a plot away. */
function plotPatch(body: string, plot: readonly string[] | undefined): { plot?: string[] } {
	const open = stillOpen(body, plot ?? []);
	return open.length > 0 ? { plot: open } : {};
}

/** Sets on each entry a page proposed the sentences of its text that give a plot away. */
async function markPlot(
	params: RunImportJobParams,
	checkpoint: CheckpointShape,
	buffer: DocumentBuffer,
	leftOut: LeftOut[]
): Promise<void> {
	const entries = [...buffer.entities.values()].filter((payload) => payload.summary);
	if (entries.length === 0) return;
	const picks = await askPlot(
		params,
		checkpoint,
		entries[0]!.sourceRef.path,
		entries.map((payload) => ({ name: payload.name, sentences: plotUnits(payload.summary) }))
	);
	if (picks?.failed) leftOut.push({ reason: 'unchecked', path: entries[0]!.sourceRef.path });
	for (const [at, payload] of entries.entries()) {
		const plot = picks?.picks?.[at];
		if (plot?.length) payload.plot = plot;
	}
}

/** An entity's text and visibility once what its source marks as not for players is held back:
 * a private entry is proposed for the GM alone, as is one that only hidden passages name, and a
 * public one's private parts follow its text in a GM note. For an entry that is already there,
 * `intoExisting` is the body that replaces its own, or null where what is new is the GM note
 * alone, and `note` is then all that may be added to it; `shown` is null unless the source keeps
 * something, and is otherwise the only text a new name for the entry may come from. A model is
 * given no hidden passage when it writes `summary` (`tools.ts`), so only a parser's text, which
 * is the note itself, is checked against what the source shows. `own` says the payload is the
 * entry its Kanka file is about. */
function heldFromPlayers(
	kanka: KankaIndex | null,
	payload: EntityProposalPayload,
	parsing: boolean,
	source: string | undefined
): {
	body: string;
	intoExisting: string | null;
	note: string;
	shown: string | null;
	gmOnly: boolean;
	own: boolean;
	/** The GM note of what the page hides, which a sighting folded into a pending create adds
	 * to it. */
	hiddenNote: string | null;
} {
	const file = kanka?.document(payload.sourceRef.path) ?? null;
	const own = file !== null && file.name.toLowerCase() === payload.name.trim().toLowerCase();
	const privacy = sourcePrivacy(file, payload.sourceRef.path, source);
	const hiddenAlone = payload.summary === '' && !payload.unsaid;
	// Two entries may share a name, and a mention of one says nothing of which: hidden wins.
	const gmOnly =
		(kanka && file
			? own
				? file.isPrivate
				: (kanka.isPrivateName(payload.name) ?? privacy.whole)
			: privacy.whole) ||
		(hiddenAlone && !namedOpenly(privacy.open ?? '', payload.name));
	// What a page hides about the entry it is named after is the page's own words, all of them,
	// and not what a model retells of it.
	const passages =
		!parsing &&
		!privacy.whole &&
		source !== undefined &&
		isNamedAfterFile(payload, source, undefined)
			? splitHidden(payload.sourceRef.path, source).hidden
			: [];
	const secret = passages.length > 0 ? passagesText(passages) : payload.secret;
	const apart = [own ? (parsing ? file.gmLinkedText : file.gmText) : '', secret]
		.filter(Boolean)
		.join('\n\n');
	const all = [payload.summary, apart].filter(Boolean).join('\n\n');
	const open = [payload.summary, apart && gmNote(apart)].filter(Boolean).join('\n\n');
	const body = !gmOnly && privacy.whole ? gmNote(all) : open;
	const openIsSafe =
		!hiddenAlone &&
		!privacy.whole &&
		(!parsing || privacy.open === null || saysOnlyWhatIsOpen(open, privacy.open));
	return {
		body,
		intoExisting: openIsSafe ? open : null,
		// A model's open text is its own to propose; what is added beside an entry's is the hidden.
		note: gmNote(!parsing && apart ? apart : all),
		shown: privacy.open,
		gmOnly,
		own,
		hiddenNote: secret ? gmNote(secret) : null
	};
}

/** A span a model counted past the end of its document is cut to it, and one wholly outside
 * it points at the whole document. */
function inDocument(
	text: string | undefined,
	span: { start: number; end: number }
): { start: number; end: number } {
	if (text === undefined) return span;
	const start = Math.max(0, span.start);
	const end = Math.min(text.length, span.end);
	return text.slice(start, end).trim()
		? wholeMentions(text, start, end)
		: { start: 0, end: text.length };
}

/** The slice `evidenceSpan` names, out of the same string `source_read` returned to the
 * driver (playbooks state the span is an offset range into that text). Clamped rather than
 * trusted: a span past the end is what a truncated read produces, and `undefined` is what a
 * failed read produces. */
function spanText(text: string | undefined, span: { start: number; end: number }): string | null {
	if (!text) return null;
	const start = Math.min(Math.max(span.start, 0), text.length);
	const end = Math.min(Math.max(span.end, start), text.length);
	const sliced = text.slice(start, end).trim();
	return sliced.length > 0 ? sliced : null;
}

/** The names that belong to somebody else, for `pruneForeignAliases` (issue #479): every
 * other entity this document proposed, plus every entity or pending create the identity
 * pool turned up that this payload did *not* resolve to.
 *
 * `resolvedId` is what the payload matched, or null for a create. Excluding it is what
 * keeps a legitimate alias alive: an entity whose own name came back from the identity
 * lookup must not have that name treated as a stranger's. */
function foreignNamesFor(
	payload: EntityProposalPayload,
	proposedInDocument: EntityProposalPayload[],
	identityCandidates: IdentityCandidate[],
	resolvedId: string | null
): string[] {
	return [
		...proposedInDocument
			.filter((other) => other !== payload && other.name !== payload.name)
			.map((other) => other.name),
		...identityCandidates.filter((row) => row.id !== resolvedId).map((row) => row.name)
	];
}

/** The aliases of a sighting its card does not carry, which `leaveOffTakenNames` says on the
 * card where one is another entry's name, and `rejectProposal` may give back. One that differs
 * from the entry's name only in its number is another entry whatever happens (B710). */
function prunedOf(name: string, sighted: string[], kept: readonly string[]) {
	const prunedAliases = withoutNumberedSiblings(name, sighted).filter(
		(alias) => !kept.includes(alias)
	);
	return prunedAliases.length > 0 ? { prunedAliases } : {};
}

/**
 * What one document's sightings did when the engine declined them (issue #573), kept so
 * the end of `materializeDocumentProposals` can tell "the engine looked and deliberately
 * had nothing to propose" from "this run did not get to the end of it". Every field is a
 * reason to re-read the document on the next import; `ontoEntityIds` is the only one that
 * can earn it a skip, and only at size 1. See `declinedDocumentEarnsSourceRef`.
 */
interface DeclineLedger {
	/** The already-existing entities this document's declined sightings resolved onto,
	 * de-duplicated. Dynamic, and `.size` is the whole decision, so a `Set`. */
	ontoEntityIds: Set<string>;
	/** Sightings the engine declined with no existing entity behind them: a `create` whose
	 * body was a bare mention (issue #479). There is no entity for a source ref to point
	 * at, so the document is re-read. */
	withoutEntity: number;
	/** Sightings that folded into a still-pending create (issue #178). Those already
	 * carry this document's path and hash into the surviving proposal, so the accept
	 * writes the ref and this function must not write one first: the entity does not
	 * exist yet. */
	folded: number;
	/** issue #613: the per-reason breakdown of the relations this document did not get to
	 * propose. `relationDrops.total` is what `declinedDocumentEarnsSourceRef` reads, and
	 * it means what the single counter before it meant: work a later import can still
	 * recover, but only if the document is read again. */
	relationDrops: RelationDropLedger;
	/** Relation-type vocabulary proposals written for this document (decision K1, issue
	 * #190). They do not appear in `allCandidates`, so a document that produced one and
	 * nothing else did produce something, and is not a declined document at all. */
	vocabularyProposals: number;
}

function newDeclineLedger(): DeclineLedger {
	return {
		ontoEntityIds: new Set<string>(),
		withoutEntity: 0,
		folded: 0,
		relationDrops: newRelationDropLedger(),
		vocabularyProposals: 0
	};
}

/**
 * Whether a document that produced no proposal at all has earned the `entity_source_ref`
 * row that makes the next import skip it (issue #573).
 *
 * **The cost this exists for.** `entity_source_ref` was only ever written on accept, and
 * `run()`'s skip reads that table, so a document the engine deliberately produced nothing
 * for left no row, and every later import re-read it, re-ran the driver on it and paid for
 * the tokens again. Correctness was never affected (SPEC.md §6.4's acceptance test is that
 * the second run produces zero changes, and it did: the same nothing), which is why this is
 * a cost and §14-latency defect rather than a canon one.
 *
 * **Guardrail 1, argued rather than waved at.** This is a write with no proposal behind it,
 * so it has to stand where SPEC.md §6.4's named exception stands, and it stands narrower.
 * That exception writes a canon *field* when the source changed and the user never touched
 * it, and it is allowed because the merge engine and not a model made the write. This
 * writes no canon field at all: `entity_source_ref` is provenance (which system, which
 * document, which bytes), it carries no `revision`, nothing about the entity's body, name,
 * aliases or relations moves, and nothing reaches a player. The decision is taken by the
 * deterministic half of the pipeline SPEC.md §6.1 describes as "no model decides it": the
 * model's sighting only named an entity, and §6.4's matching plus #479's guards are what
 * concluded there was nothing to propose. What the write *can* do is stop the next import
 * reading a document, and that is why the conditions below are the conservative half of the
 * argument rather than a formality.
 *
 * **Every condition is "or else the document is read again".** Losing a document silently
 * is worse than paying for it twice, so an outcome that is ambiguous re-reads:
 *
 *  - the document reached `finished`, which in this pipeline means the model called
 *    `job_finish` (tools.ts is the only emitter of that status). `stopped_at_ceiling`,
 *    `cancelled` and `failed` never reach here as anything but a re-read, and the two that
 *    do reach this function are separated by `documentStatus`;
 *  - it produced no proposal of any kind, vocabulary proposals included;
 *  - nothing folded and no relation was dropped, both of which are work a later import can
 *    still recover but only if it reads the document;
 *  - every declined sighting resolved onto an already-existing entity, and onto exactly
 *    **one** of them. This is the condition that is not obvious. `entity_source_ref` is
 *    unique on `(universe_id, source_system, external_id)`, so one path holds one row in a
 *    world, that row names one entity, and `findEntityBySourceRef` is §6.4 step 1: for a file
 *    that names one thing, `resolveMatch` returns `exact` on it without looking at the name.
 *    A path pointing at whichever of
 *    three cross-linked entries happened to be first would therefore make the next import
 *    propose an update to the wrong entity, which is the false merge §6.4 weights heaviest.
 *    At size 1 the row is exactly the one an accepted update from this document would have
 *    written, and issue #178 already writes that shape for a folded document.
 *
 * A document with no sighting at all (`job_finish` with outcome `skipped` - an empty note,
 * a template) never reaches this function, because `handleEvent` only calls it when the
 * document buffered something. That case leaks the same way and cannot be fixed here:
 * `entity_source_ref.entity_id` is `NOT NULL` and there is no entity to point at. It needs
 * a document-level row, which is a migration, and it is written up on issue #573 rather
 * than guessed at here.
 */
function declinedDocumentEarnsSourceRef(
	documentStatus: DocumentStatus,
	declined: DeclineLedger
): boolean {
	return (
		documentStatus === 'finished' &&
		declined.withoutEntity === 0 &&
		declined.folded === 0 &&
		declined.relationDrops.total === 0 &&
		declined.vocabularyProposals === 0 &&
		declined.ontoEntityIds.size === 1
	);
}

/** An entry a page of this export made, under the title that page has now (LOR-2004). */

/**
 * SPEC.md §6.1's "match against what already exists, merge, resolve conflicts - a
 * deterministic engine, this is where damage would happen, so no model decides it." Runs
 * `resolveMatch` (matching.ts) for every entity this document proposed, turns the
 * decision into a real `proposal` row (never a silent write to canon - guardrail 1's only
 * exception is a genuinely unchanged field, handled upstream by the content-hash
 * short-circuit before this function is ever called), then does the same for relations
 * whose endpoints both resolved to real, already-existing entities.
 *
 * The one row this writes without a proposal behind it is provenance rather than canon:
 * issue #573's `entity_source_ref` for a document the engine deliberately produced nothing
 * for. `declinedDocumentEarnsSourceRef` carries that argument and the conditions.
 *
 * issue #126: every patch carries `language`, straight from `payload.language` (the
 * per-document detection `GatewayDriver` already ran - see `EntityProposalPayload`'s own
 * comment). This package stops at proposing it; the accept-time write of
 * `entity.language` from a patch is issue #122's own boundary (packages/db), not
 * duplicated here - `patch` is `unknown` all the way down this file on purpose, exactly
 * so a field like this can travel through a proposal without this module having to know
 * what reads it on the other end.
 */
async function materializeDocumentProposals(...args: MaterializeArgs): Promise<MaterializeResult> {
	// Another import of this world, or the GM deciding, can move a card between the read and the
	// write: the document is matched again against what is there now. The third time it is written
	// as matched.
	for (let attempt = 1; ; attempt += 1) {
		try {
			return await materializeOnce(attempt < 3, ...args);
		} catch (error) {
			if (!(error instanceof CardsMovedError) || attempt >= 3) throw error;
		}
	}
}

/** A card or entry the document was matched against is no longer what was read. */
class CardsMovedError extends Error {}

type MaterializeArgs =
	Parameters<typeof materializeOnce> extends [boolean, ...infer Rest] ? Rest : never;

async function materializeOnce(
	/** Whether to check, before writing, that no other card claimed the same meanwhile. */
	check: boolean,
	params: RunImportJobParams,
	documentId: string,
	buffer: DocumentBuffer,
	contentHash: string,
	/** This document's terminal status (issue #573). Only `'finished'` is the model
	 * asserting it had nothing more to say; `'stopped_at_ceiling'` is the other status
	 * that reaches here, and a document cut off mid-run must never earn the source ref
	 * `declinedDocumentEarnsSourceRef` writes. */
	documentStatus: DocumentStatus,
	/** A file a parser read before and that has not changed: what it says about an entry is
	 * left alone. */
	unchangedSinceParsed: boolean,
	/** An earlier run of this job wrote what the first pages of this scan hold (LOR-2087). */
	readsOn: boolean,
	/** The entries made from this export's pages (LOR-2004). */
	pageEntries: PageEntry[],
	/** The document's passages, checked against what is written of it (LOR-2093). */
	checked: CheckedDocument | null,
	/** Records the document as done, inside the transaction of what is written for it. */
	settle: (
		db: Db,
		proposals: number,
		matched: NonNullable<CheckpointDocument['matched']>,
		recordAs?: string,
		left?: Passage[],
		remarks?: string[]
	) => Promise<void>,
	/** Stores the pictures the page shows and says which card takes each. */
	place: (path: string, slots: PictureSlot[]) => Promise<PlacedPictures>,
	/** Records what became of them, inside the same transaction. */
	recordPictures: (fates: Record<string, PictureFate>) => void
): Promise<MaterializeResult> {
	const { db } = params;
	/** What no card of this document carries, known once every sighting is decided. */
	let left: Passage[] = [];
	/** The words of the ties proposed, their quotes, and the cards a GM turned down, whose
	 * passages the GM has seen. */
	const onCards: Pick<DocumentCards, 'texts' | 'quotes' | 'proposalIds'> = {
		texts: [],
		quotes: [],
		proposalIds: []
	};
	/** Evidence this document adds to relation proposals an earlier one wrote. */
	const restated: [proposalId: string, evidence: unknown][] = [];
	/** Brings the ties earlier imports of this file wrote up to what it says now (LOR-2172). */
	let followTies: (tx: Db) => Promise<void> = async () => {};
	let placed: PlacedPictures | undefined;
	/** Ties already in canon that this file states, to be remembered as its words. */
	const statedHere: [Parameters<typeof recordTieStatement>[2], TieStatement][] = [];
	/** Re-asked under the lock: whether what is about to be written was said meanwhile. */
	let moved: (tx: Db) => Promise<boolean> = async () => false;
	const commit = (proposals: number, write: (tx: Db) => Promise<void>, recordAs?: string) =>
		db.transaction(async (handle) => {
			const tx = handle as unknown as Db;
			await lockImportCards(tx, params.universeId);
			if (check && (await moved(tx))) throw new CardsMovedError();
			if (placed) {
				recordPictures(placed.fates);
				for (const [proposalId, added] of placed.cards) {
					await addCardPictures(tx, proposalId, added);
				}
			}
			await settle(
				tx,
				proposals,
				matchList(matches),
				recordAs,
				left,
				[...buffer.entities.values()].flatMap((payload) => payload.removed ?? [])
			);
			for (const [proposalId, evidence] of restated) await addTieEvidence(tx, proposalId, evidence);
			await followTies(tx);
			for (const [tie, statement] of statedHere) {
				await recordTieStatement(tx, params.universeId, tie, statement);
			}
			await write(tx);
			// LOR-2078: after every card this document wrote or added to, under the same lock.
			await leaveOffTakenNames(tx, params.universeId);
		});
	const locale: Locale = params.locale ?? 'en';
	const sourcePath = params.documents.find((doc) => doc.id === documentId)?.sourcePath;
	// What makes a reason say "re-imported" rather than "imported".
	const importedUnder = (externalId: string) =>
		fileImportedBefore(db, params.universeId, params.sourceSystem, externalId, params.dbJobId);
	const again =
		sourcePath !== undefined &&
		((await importedUnder(sourceKey(params.sources, sourcePath))) ||
			(await importedUnder(sourcePath)));
	const localIdToEntityId = new Map<string, string>();
	// issue #613: the local ids whose entry this job is only *proposing*, and which of the
	// two proposal shapes that is (`RelationEndpoint`'s own comment has both). A local id in
	// neither this map nor `localIdToEntityId` has no entry behind it at all: the engine
	// declined that sighting, or the model named it in a relation without ever proposing an
	// entity for it, and a relation naming it is the one loss that stays a loss.
	const localIdToCandidate = new Map<string, RelationEndpoint>();
	const localIdToType = new Map<string, EntityProposalPayload['type']>();
	const resolved: ResolvedEntityCandidate[] = [];
	const declined = newDeclineLedger();
	// LOR-1678: what the review says of each existing entry this document is about. A sighting
	// that proposes an update says more than one that adds nothing to the same entry.
	const matches = new Map<string, ImportMatchOutcome>();
	// issue #627: sightings in this document whose candidate pool came back capped, so the
	// merge decision that followed was taken against a partial view of the universe or of
	// the job. Reported rather than acted on: SPEC.md §6.4 weights a false merge far above a
	// false split, and a truncated pool can only cause the cheap error, but a fold rate
	// measured over truncated pools is a different number from one measured over complete
	// pools and the benchmark has no way to tell them apart unless the run says so.
	let truncatedPools = 0;
	// issue #666: and sightings whose pool the pre-filter cut, which is the cap that decides.
	// Counted from `resolveMatch`'s own callback rather than from `candidates.length` here,
	// because a sighting settled by an external id or an identity collision never reaches the
	// pre-filter and must not be counted as narrowed by it.
	let narrowedPools = 0;
	const sourceTexts = await readSourceTextsForContext(params, buffer);
	// Guardrail 3: the passage a proposal shows is one that is there.
	for (const payload of [...buffer.entities.values(), ...buffer.relations]) {
		payload.evidenceSpan = inDocument(
			sourceTexts.get(payload.sourceRef.path),
			payload.evidenceSpan
		);
	}

	// The identity pool (issue #479), built once for the document rather than per entity:
	// everything the universe already carries under a slug or a name this document is about
	// to propose, plus this job's own still-pending creates that claim one, both type-blind
	// because `entity_universe_slug_key` is unique per universe and not per type. This is the
	// step SPEC.md §6.4's order was missing between the external id and the embeddings:
	// #479's Cairnmouth reached the scorer with the right candidate in its pool and came back
	// `new` anyway, at cosine 0.5446 under a `newBelow` of 0.60, because an identical name
	// is one line of four in the text `matchTextFor` embeds.
	//
	// Both halves are keyed by the identity asked about (issue #627). The pending half used
	// to be a capped page of the job's pending creates filtered here, which on a job with
	// more than 200 of them silently answered "no collision" for every create outside the
	// page: #479's defect back again, on exactly the size of import this pool exists for.
	//
	// Aliases go into the *names* asked for but never into the identity comparison: they
	// are here so `pruneForeignAliases` can see that an alias is somebody else's title,
	// which is #479's third defect and would become a false merge if it counted as
	// identity.
	const proposedEntities = [...buffer.entities.values()];
	const identitySlugs = proposedEntities.map((payload) => slugify(payload.name));
	const identityNames = proposedEntities.flatMap((payload) => [payload.name, ...payload.aliases]);
	// A parser reads each note as one entry with its whole text, so nothing it reads folds into a
	// pending create: folding keeps the names alone, and the second note's text would be lost.
	// A Kanka export is the exception, since an entry read after a file that named it takes the
	// name's place (`own` below).
	const parsing = params.reading === 'rules';
	const kanka = params.sources.kanka?.() ?? null;
	// LOR-2006: the cards imports of this world filed and the GM has not accepted, by name and by
	// the file they came from.
	const [existingIdentities, cards] = await Promise.all([
		entitiesByIdentity(db, params.universeId, identitySlugs, identityNames),
		importCards(db, params.universeId, {
			slugs: identitySlugs,
			names: identityNames,
			keys: proposedEntities.map((payload) => sourceKey(params.sources, payload.sourceRef.path))
		})
	]);
	const wantedSlugs = new Set(identitySlugs);
	const wantedNames = new Set(identityNames.map((name) => name.trim().toLowerCase()));
	const pendingIdentities =
		parsing && !kanka
			? []
			: cards.filter(
					(card) =>
						card.outcome === 'pending' &&
						(wantedSlugs.has(card.slug) || wantedNames.has(card.name.toLowerCase()))
				);
	const seen = new Set([...existingIdentities, ...cards].map((row) => row.id));
	/** Whether a card was proposed from this file for the entry the sighting is of. */
	const cardOfPage = (card: ImportCard, payload: EntityProposalPayload) =>
		card.sourceSystem === params.sourceSystem &&
		(card.key === sourceKey(params.sources, payload.sourceRef.path) ||
			card.path === payload.sourceRef.path) &&
		([card.name, ...card.aliases]
			.map(normalizeForMatching)
			.includes(normalizeForMatching(payload.name)) ||
			(card.ownsFile && payload.sourceRef.ownsFile === true));
	const identityCandidates: IdentityCandidate[] = [
		...existingIdentities,
		...pendingIdentities.map((row) => ({
			id: row.id,
			name: row.name,
			slug: row.slug,
			type: row.type as string
		}))
	];
	const identityProposalIds = new Set(pendingIdentities.map((row) => row.id));
	/** Pending creates made from their own entry's file, by proposal id. */
	const ownNamesakes = new Map(
		pendingIdentities.flatMap((row) =>
			row.path && kanka?.document(row.path)?.name.toLowerCase() === row.name.toLowerCase()
				? [[row.id, row.path] as const]
				: []
		)
	);
	// Every name this document put on the table, the entity's own and its neighbours'.
	// `isBareMention` subtracts these before asking whether anything is left
	// that the source actually says: "the marsh road" in #479's Cairnmouth body is another
	// entry's title, not a fact about the town.
	const documentNames = proposedEntities.flatMap((payload) => [payload.name, ...payload.aliases]);

	// LOR-2004: a page about one thing only mentions the others.
	const titleOf = (path: string) =>
		kanka?.document(path)?.name ?? params.sources.sourceIds?.()?.get(path)?.name;
	const pageNames = (path: string) => fileNames(path, sourceTexts.get(path), titleOf(path));
	const namedByPage = (payload: EntityProposalPayload) =>
		pageNames(payload.sourceRef.path).includes(normalizeForMatching(payload.name));
	const pageIsAboutOne = proposedEntities.some(namedByPage);
	/** Whether a page of this export other than `except` is titled by one of these names. */
	const titledElsewhere = (names: ReadonlySet<string>, except: string) =>
		params.documents.some(
			({ sourcePath }) =>
				sourcePath !== except &&
				fileNames(sourcePath, undefined, titleOf(sourcePath)).some((name) => names.has(name))
		);
	/** Whether the sighting is of an entry with a page of its own, on another page (LOR-2011). */
	const hasOwnPage = (entry: { name: string; aliases: string[] }, payload: EntityProposalPayload) =>
		!namedByPage(payload) &&
		titledElsewhere(
			new Set([entry.name, ...entry.aliases].map(normalizeForMatching)),
			payload.sourceRef.path
		);
	/** Whether this export gives the entry its text somewhere else: in another sighting of it
	 * here, under the page's own name, or on another page of its own, one it was made from or one
	 * titled by a name it goes by. */
	const saidElsewhere = (
		entry: { id: string; name: string; aliases: string[] },
		payload: EntityProposalPayload,
		key: string
	) => {
		const path = payload.sourceRef.path;
		const madeFrom = pageEntries.filter((page) => page.id === entry.id);
		const goesBy = new Set(
			[entry.name, ...entry.aliases, ...madeFrom.map((page) => page.alias)].map(
				normalizeForMatching
			)
		);
		const isIts = (name: string) => goesBy.has(name);
		if (madeFrom.some((page) => page.key === key) || pageNames(path).some(isIts)) {
			return proposedEntities.some(
				(other) =>
					other !== payload && namedByPage(other) && isIts(normalizeForMatching(other.name))
			);
		}
		return madeFrom.length > 0 || titledElsewhere(goesBy, path);
	};

	// A Kanka export says what players may not see, and code holds to it (`kanka.ts`).
	for (const [localId, payload] of buffer.entities) {
		localIdToType.set(localId, payload.type);
		const key = sourceKey(params.sources, payload.sourceRef.path);
		if (key !== payload.sourceRef.path) {
			payload.sourceRef = { ...payload.sourceRef, externalId: key };
		}
		// A parsed export's words are the GM's own; a model's may retell the page's tags.
		if (!parsing) {
			const source = sourceTexts.get(payload.sourceRef.path);
			// Never to nothing: an empty summary says the page's words are all hidden ones.
			payload.summary = withoutFiling(payload.summary, source) || payload.summary;
			if (payload.secret) payload.secret = withoutFiling(payload.secret, source) || payload.secret;
			// Nor does a sentence about the note become the world's. What goes is kept on the
			// payload, which a second attempt reads already stripped.
			const said = withoutSourceTalk(payload.summary, source ?? '');
			const secret = withoutSourceTalk(payload.secret ?? '', source ?? '');
			const removed = [...said.removed, ...secret.removed];
			if (removed.length > 0) {
				payload.removed = removed;
				payload.unsaid = said.removed.length > 0 && said.text === '';
				payload.summary = said.text;
				if (secret.text) payload.secret = secret.text;
				else delete payload.secret;
			}
		}
		const held = heldFromPlayers(kanka, payload, parsing, sourceTexts.get(payload.sourceRef.path));
		// What the model wrote of it, wherever on the page it was.
		const modelText = payload.summary || payload.secret || '';
		const recordOf = (externalId: string) =>
			findEntityBySourceRef(db, params.universeId, params.sourceSystem, externalId);
		const underKey = await recordOf(key);
		// A record made by path that could not move to the source's id is still this file's.
		const byPath =
			underKey ?? (key === payload.sourceRef.path ? null : await recordOf(payload.sourceRef.path));
		// Only a file with no record under its key yet: an entry that holds one keeps it, renamed or
		// not. A Kanka file is one entry, the one by its name; a note is about the one it is named
		// after.
		if (!underKey && (kanka?.document(payload.sourceRef.path) ? held.own : namedByPage(payload))) {
			payload.sourceRef = { ...payload.sourceRef, ownsFile: true };
		}
		/** The body the parser last proposed for this file into the entry its record is on. */
		const recordedText = byPath
			? await parsedTextFor(db, byPath.entityId, underKey ? key : payload.sourceRef.path)
			: null;
		// The entry this very page made, sighted under the title the page has now (LOR-2004).
		const ownPage =
			byPath !== null &&
			namedByPage(payload) &&
			pageEntries.some((page) => page.key === key && page.id === byPath.entityId);
		const exact =
			byPath &&
			(ownPage ||
				isRecordedEntry(payload, byPath, {
					parsedFromFile: recordedText !== null,
					parsing,
					siblings: proposedEntities,
					namesakes: existingIdentities,
					unchangedSinceParsed,
					named: namedByPage(payload)
				}))
				? byPath
				: null;
		const [candidatePool, pendingPool]: [MatchCandidatePool, MatchCandidatePool] = exact
			? [EMPTY_POOL, EMPTY_POOL]
			: await Promise.all([
					candidateEntitiesForMatching(db, params.universeId, payload.type),
					parsing
						? EMPTY_POOL
						: pendingImportCards(db, params.universeId, payload.type, undefined, params.dbJobId)
				]);
		// Another entry the page itself proposes is no other name of this one (#479).
		const siblings = new Set(
			proposedEntities
				.filter((other) => other !== payload)
				.map((other) => normalizeForMatching(other.name))
		);
		// The tags this document's own frontmatter gives its aliases (a Canonry export carries
		// them), read from the text and not from the model.
		const aliasTags = aliasLanguagesFromFrontmatter(sourceTexts.get(payload.sourceRef.path));
		const bare = () =>
			!held.hiddenNote &&
			isBareMention({
				name: payload.name,
				body: modelText,
				sourceText: sourceTexts.get(payload.sourceRef.path),
				documentNames
			});
		/** What a card for a new entry made of this sighting would hold. */
		const newCard = () => {
			const own = pruneForeignAliases(
				payload.name,
				payload.aliases,
				foreignNamesFor(payload, proposedEntities, identityCandidates, null)
			);
			// An entry players can read gets no name from a passage they cannot.
			const open = (alias: string) =>
				payload.summary || payload.unsaid || held.gmOnly || namedOpenly(held.shown ?? '', alias);
			return {
				patch: {
					type: payload.type,
					name: payload.name,
					slug: slugify(payload.name),
					aliases: tagAliasesFromSource(own.filter(open), aliasTags),
					body: held.body,
					...plotPatch(held.gmOnly ? '' : held.body, payload.plot),
					language: payload.language,
					...(held.gmOnly ? { visibility: 'gm_only' as const } : {})
				},
				evidence: {
					...prunedOf(payload.name, payload.aliases.filter(open), own),
					// The page's own words, apart from what other pages add to the card.
					ownText: held.body,
					// An alias only a hidden passage states is no proof for a later page.
					...(held.shown === null
						? {}
						: {
								hiddenAliases: payload.aliases.filter((alias) => !namedOpenly(held.shown!, alias))
							})
				}
			};
		};
		// LOR-2006: an earlier import's card of this very page is brought up to date, never filed
		// again.
		const waiting = exact
			? undefined
			: cards.find(
					(card) =>
						card.outcome === 'pending' &&
						card.importJobId !== params.dbJobId &&
						cardOfPage(card, payload) &&
						!existingIdentities.some(
							(row) => row.name.toLowerCase() === payload.name.trim().toLowerCase()
						)
				);
		if (waiting) {
			localIdToCandidate.set(localId, { kind: 'proposal', proposalId: waiting.id });
			declined.folded += 1;
			if (!sameContent(waiting.contentHash, contentHash) && !bare()) {
				const card = newCard();
				const refreshed = await refreshImportCard(db, {
					proposalId: waiting.id,
					patch: card.patch,
					evidence: {
						...matchEvidence(documentId, payload, null, [], contentHash),
						...card.evidence
					},
					ownsEntry: waiting.ownsFile && payload.sourceRef.ownsFile === true,
					hides: (name) =>
						held.shown !== null &&
						!namedOpenly(held.shown, name) &&
						namedOpenly(sourceTexts.get(payload.sourceRef.path) ?? '', name)
				});
				if (!refreshed) throw new CardsMovedError();
			}
			continue;
		}
		// LOR-1232 (B52): the entries that already go by this name in this document's language.
		// Skipped when an external id decided it, and empty when the document's language is not
		// known, which is the direction that costs a question and never a false merge.
		const aliasCandidates = exact
			? []
			: [
					...(await entitiesByAliasIdentity(
						db,
						params.universeId,
						payload.type,
						[payload.name],
						payload.language
					)),
					// The title a page has now is a name of the entry it made, of that kind, unless
					// the entry has been renamed since. This page's own is no other entry's to claim.
					...pageEntries.filter(
						(page) => page.key !== key && !page.renamed && page.kinds.includes(payload.type)
					)
				];
		if (candidatePool.truncated || pendingPool.truncated) truncatedPools += 1;
		// Every candidate id in play that is a pending proposal rather than an entity, so a
		// `match` or `identity` decision naming one folds instead of being read as an entity
		// id. Both pools contribute: the identity half is type-blind on purpose (issue #479 -
		// a collision can land on a pending create of a *different* type and still has to
		// fold), and the semantic half is this type's, which the identity half no longer
		// contains now that it is keyed by identity rather than being every pending create.
		const pendingProposalIds = new Set(identityProposalIds);
		for (const row of pendingPool.candidates) pendingProposalIds.add(row.id);

		const decision = await resolveMatch({
			subject: {
				name: payload.name,
				aliases: payload.aliases,
				// Nor is one only a passage players never see states (LOR-1988).
				statedAliases: payload.aliases.filter(
					(alias) =>
						!siblings.has(normalizeForMatching(alias)) &&
						(held.shown === null || namedOpenly(held.shown, alias))
				),
				gmOnly: held.gmOnly,
				// Two files of a parsed export are two entries the GM made.
				distinct: parsing || held.own,
				context: {
					type: payload.type,
					summary: oneLineSummary(modelText),
					sourceSentence: oneLineSummary(
						payload.pdf?.quote ??
							spanText(sourceTexts.get(payload.sourceRef.path), payload.evidenceSpan)
					)
				}
			},
			exactSourceRefMatch: exact
				? { id: exact.entityId, name: exact.name, aliases: exact.aliases }
				: null,
			// Omitted rather than passed as undefined when an external id already decided it:
			// `exactSourceRefMatch` short-circuits first anyway, and the free identity lookup
			// has nothing to add to a decision SPEC.md §6.4 already calls step 1.
			...(exact
				? {}
				: {
						identity: {
							subject: { name: payload.name, slug: slugify(payload.name) },
							// Two entries of one export under one name are two entries: the second
							// one's own file does not fold into the first one's.
							candidates: held.own
								? identityCandidates.filter(
										(row) =>
											!ownNamesakes.has(row.id) ||
											ownNamesakes.get(row.id) === payload.sourceRef.path
									)
								: identityCandidates,
							aliasCandidates
						}
					}),
			candidates: [
				...candidatePool.candidates.map((row) => toMatchCandidate(row, false)),
				...pendingPool.candidates.map((row) => toMatchCandidate(row, true))
			],
			similarity: params.similarity,
			thresholds: params.thresholds,
			onPreFilter: ({ poolSize, scoredSize }) => {
				if (scoredSize < poolSize) narrowedPools += 1;
			}
		});

		if (
			decision.outcome === 'exact' ||
			decision.outcome === 'match' ||
			decision.outcome === 'identity'
		) {
			if (decision.outcome !== 'exact' && pendingProposalIds.has(decision.candidateId)) {
				// SPEC.md §6.4's order extended to the job's own output (issue #160): this
				// document's sighting matches a `create` proposal an earlier document in
				// this same job already wrote, still pending. It folds into that proposal -
				// never a second create, and never an `update` either, since the entity
				// behind a pending create does not exist yet for one to target. Nothing
				// lands in `resolved` and `localIdToEntityId` stays unset for this local id,
				// exactly like a brand-new entity: a relation naming it in this same
				// document has nothing real to point at yet either.
				//
				// issue #178: this document's own sourceRef/contentHash travels with the
				// fold (not just its names) so the eventual accept can still give *this*
				// document an `entity_source_ref` row of its own - the surviving proposal's
				// `evidence.sourceRef` stays the first document's forever, which used to mean
				// every document after the first was invisible to the next import's skip
				// check and got re-processed on every run.
				const into = [...pendingPool.candidates, ...identityCandidates].find(
					(row) => row.id === decision.candidateId
				)!;
				const card = cards.find((one) => one.id === decision.candidateId);
				// LOR-2011: a card another page made is the entry's own page's to write; what that
				// other page said is asked about once every page is read.
				const takesOver =
					!parsing &&
					!held.own &&
					payload.sourceRef.ownsFile === true &&
					card !== undefined &&
					!card.ownsFile &&
					card.path !== null &&
					card.path !== payload.sourceRef.path;
				const folded = await foldEntitySightingIntoPendingProposal(db, {
					proposalId: decision.candidateId,
					sourceSystem: params.sourceSystem,
					names: withoutNumberedSiblings(into.name, [payload.name, ...payload.aliases]).filter(
						// An entry players can read gets no name from a passage they cannot.
						(name) => payload.summary || payload.unsaid || namedOpenly(held.shown ?? '', name)
					),
					documentId,
					sourceRef: payload.sourceRef,
					contentHash,
					jobId: params.dbJobId,
					// Two names folded by rule may be wrong, so the card says what this page said of it
					// (LOR-2002); under one name it keeps what it hides. A card an earlier run made of
					// the first pages of a scan takes what the later ones say (LOR-2087).
					...(readsOn &&
					card?.importJobId === params.dbJobId &&
					card.path === payload.sourceRef.path
						? // A page with text was given to the earlier run too: what the model says of it
							// again is on the card already, in other words. What later pages noted stays.
							onTextPage(sourceTexts.get(payload.sourceRef.path) ?? '', payload.evidenceSpan.start)
							? { readsOn: true }
							: { note: held.body, readsOn: true }
						: decision.outcome === 'identity' &&
							  decision.via === 'same' &&
							  !isBareMention({
									name: payload.name,
									body: modelText,
									sourceText: sourceTexts.get(payload.sourceRef.path),
									documentNames
							  })
							? { note: held.body }
							: held.hiddenNote
								? { note: held.hiddenNote }
								: {}),
					plot: plotPatch(held.gmOnly ? '' : held.body, payload.plot).plot,
					...(held.shown === null
						? {}
						: {
								hiddenNames: [payload.name, ...payload.aliases].filter(
									(name) => !namedOpenly(held.shown!, name)
								)
							}),
					// The entry's own file, read after a file that only named it: what the GM
					// wrote there is the entry's text, so it takes the place of the mention's.
					...(held.own || takesOver
						? {
								own: {
									type: payload.type,
									body: held.body,
									evidence: {
										...matchEvidence(documentId, payload, null, [], contentHash),
										ownText: held.body
									},
									...(held.gmOnly ? { visibility: 'gm_only' as const } : {})
								}
							}
						: {}),
					// An entry the hidden passages of an earlier file alone named gets what players
					// may read from the first file that shows it.
					...(payload.summary && !held.gmOnly
						? {
								open: {
									type: payload.type,
									body: held.body,
									evidence: matchEvidence(documentId, payload, null, [], contentHash),
									says: (name: string) =>
										namedOpenly(held.shown ?? sourceTexts.get(payload.sourceRef.path) ?? '', name)
								}
							}
						: {})
				});
				if (!folded) throw new CardsMovedError();
				// issue #613: the surviving proposal is what a relation naming this local id
				// has to wait for, so this sighting is 'proposed' rather than nothing.
				localIdToCandidate.set(localId, { kind: 'proposal', proposalId: decision.candidateId });
				declined.folded += 1;
				continue;
			}
			// Guardrail 3 as a precondition rather than a decoration (issue #479): a payload
			// whose body shares not one content word with the document it claims to come from
			// has no evidence to show, so there is no proposal to make. #479's Cairnmouth was
			// never described in the vault at all - it appeared as a `[[Cairnmouth]]` link in
			// two other notes and the model wrote "A place mentioned in relation to the marsh
			// road", a sentence about the import. The resolution still stands, and that
			// matters: `localIdToEntityId` is set, so a relation this document really does
			// support ("warden of the marsh road east of Cairnmouth") still points at the
			// right entity. What is dropped is the entity-content proposal, not the sighting.
			localIdToEntityId.set(localId, decision.candidateId);
			// LOR-1678: a note corresponds to the entry it is about, never to one it mentions.
			const about = exact !== null || namedByPage(payload) || proposedEntities.length === 1;
			// The parser already proposed this file's whole text and name; reading it again with a
			// model proposes nothing over either (SPEC §6.4: unchanged at the source).
			if (unchangedSinceParsed && decision.candidateId === byPath?.entityId) {
				declined.ontoEntityIds.add(decision.candidateId);
				continue;
			}
			// A sighting that carries what its page hides is not declined: the note would be lost.
			if (bare()) {
				declined.ontoEntityIds.add(decision.candidateId);
				continue;
			}

			const target = (await entityUpdateTargetsByIds(db, [decision.candidateId])).get(
				decision.candidateId
			);
			// A parser's text is the whole note, not a model's summary of it, so for a file it has
			// read into this entry before, what the file says now is what gets proposed (SPEC §6.4).
			const currentBody = target?.body ?? '';
			const parsedBefore = !parsing
				? null
				: decision.candidateId === byPath?.entityId
					? recordedText
					: await parsedTextFor(db, decision.candidateId, key);
			const fromParsedFile =
				parsing && (parsedBefore !== null || byPath?.entityId === decision.candidateId);
			// What the source keeps private is added to an entry players can read in a GM note,
			// after what it says, unless the text adds nothing to it.
			const gmAlone = target?.visibility === 'gm_only';
			// LOR-2004: the page is about something else, or the record of it is, and the entry's
			// text comes from elsewhere. An entry the export says nothing else of takes it from here.
			const ownPageElsewhere = !parsing && !!target?.body && hasOwnPage(target, payload);
			const mentionOnly =
				!parsing &&
				!!target?.body &&
				!namedByPage(payload) &&
				(pageIsAboutOne ||
					ownPageElsewhere ||
					(byPath !== null &&
						byPath.entityId !== decision.candidateId &&
						pageNames(payload.sourceRef.path).includes(normalizeForMatching(byPath.name)))) &&
				saidElsewhere(target, payload, key);
			// What a page hides is added to the entry even where its open text may not replace it.
			const replacement =
				held.hiddenNote && bodyWriteVerdict(currentBody, held.intoExisting ?? '').loses
					? null
					: held.intoExisting;
			// A mention adds only what its page hides.
			const hiddenAdded =
				held.hiddenNote && !currentBody.includes(held.hiddenNote)
					? `${currentBody}\n\n${held.hiddenNote}`
					: currentBody;
			const written = mentionOnly
				? hiddenAdded
				: gmAlone || currentBody === held.body
					? held.body
					: (replacement ??
						(currentBody.includes(held.note)
							? currentBody
							: [currentBody, held.note].filter(Boolean).join('\n\n')));
			const loses = bodyWriteVerdict(currentBody, written).loses;
			// Unchanged at the source, the entry is left alone, whatever it says by now.
			const writesBody = mentionOnly
				? written !== currentBody
				: fromParsedFile
					? written !== parsedBefore && written !== currentBody
					: !loses && written !== currentBody;
			// Changed at the source and edited here: both, side by side, for the GM to choose.
			const conflict =
				fromParsedFile &&
				writesBody &&
				(parsedBefore === null ? loses : currentBody !== parsedBefore);
			// LOR-1232: a sighting that matched on an alias is the same entry under another of its
			// names, so the entry keeps the name it has: the update must not rename an English
			// entry after its Italian alias, and must not drop the aliases the document does not
			// mention (the patch is the entry's next list, `acceptProposal` writes it whole).
			// LOR-2002: so does one the names alone settled, which also keeps the sighting's name.
			const same = decision.outcome === 'identity' && decision.via === 'same';
			const viaAlias = same || (decision.outcome === 'identity' && decision.via === 'alias');
			const otherName =
				same &&
				normalizeForMatching(withoutArticle(payload.name)) !==
					normalizeForMatching(withoutArticle(target?.name ?? payload.name));
			// A source that keeps something renames an entry players can read, or gives it another
			// name, only by what it shows openly.
			const shown = gmAlone ? null : held.shown;
			const heldName =
				viaAlias || mentionOnly || (shown !== null && !namedOpenly(shown, payload.name));
			const patchName = heldName ? (target?.name ?? payload.name) : payload.name;
			// A name the entry has is its own, whoever else is called that (LOR-2078).
			const has = new Set((target?.aliases ?? []).map(normalizeForMatching));
			const named = otherName ? [payload.name, ...payload.aliases] : payload.aliases;
			// A mention leaves the entry's names as they are.
			const sighted = mentionOnly
				? []
				: pruneForeignAliases(
						patchName,
						named,
						foreignNamesFor(
							payload,
							proposedEntities,
							identityCandidates,
							decision.candidateId
						).filter((name) => !has.has(normalizeForMatching(name))),
						target?.aliases ?? []
					);
			const aliases =
				shown === null ? sighted : sighted.filter((alias) => namedOpenly(shown, alias));
			// The patch is the entry's next list, so one that holds back keeps the names it has.
			const keepsNames = viaAlias || mentionOnly || shown !== null;
			// LOR-2006: the update an earlier import filed of this entry from this page, undecided.
			const earlier = await pendingImportUpdate(db, {
				universeId: params.universeId,
				entityId: decision.candidateId,
				sourceSystem: params.sourceSystem,
				key,
				jobId: params.dbJobId
			});
			const unchanged =
				earlier !== null &&
				sameContent((earlier.evidence as { contentHash?: string }).contentHash, contentHash);
			// SPEC.md §6.4's "field edited by the user, unchanged at the source: leave it
			// alone", read at the level of the whole proposal (issue #479). Once a refused
			// body write has taken `after` out, an update that repeats the entity's own name
			// and no new alias costs the GM a decision and changes nothing.
			if (
				updatePatchAddsNothing({
					currentName: target?.name ?? payload.name,
					currentAliases: target?.aliases ?? [],
					proposedName: patchName,
					proposedAliases: keepsNames ? [...(target?.aliases ?? []), ...aliases] : aliases,
					writesBody
				})
			) {
				declined.ontoEntityIds.add(decision.candidateId);
				if (about && !matches.has(decision.candidateId)) {
					matches.set(decision.candidateId, 'nothing_new');
				}
				// The page no longer says what its undecided update proposed.
				if (earlier && !unchanged && !mentionOnly) {
					if (!(await refreshImportUpdate(db, earlier.id, null))) throw new CardsMovedError();
				}
				continue;
			}
			if (about) matches.set(decision.candidateId, 'update');
			if (unchanged) {
				declined.folded += 1;
				continue;
			}
			const reason: ImportReason = conflict ? { code: 'conflict' } : { code: 'matched', again };
			const rationale = importRationale(reason, payload.sourceRef.path, locale);
			const evidence = {
				...matchEvidence(
					documentId,
					payload,
					decision.outcome === 'match' ? decision.similarity : null,
					[],
					contentHash
				),
				reason,
				...(mentionOnly
					? {}
					: prunedOf(
							patchName,
							shown === null ? named : named.filter((alias) => namedOpenly(shown, alias)),
							sighted
						))
			};
			const patch = {
				// LOR-1689: what this update was drafted against.
				before: target?.body ?? '',
				beforeName: target?.name ?? patchName,
				beforeAliases: target?.aliases ?? [],
				name: patchName,
				aliases: tagAliasesFromSource(
					keepsNames ? [...new Set([...(target?.aliases ?? []), ...aliases])] : aliases,
					aliasTags
				),
				// A refused body write drops `after` from the patch rather than softening
				// it: `acceptProposal` writes `body: patch.after ?? current.body`, so an
				// absent `after` is exactly "leave the body alone" and needs no new
				// vocabulary on the accept side.
				...(writesBody ? { after: written } : {}),
				...(writesBody && !gmAlone ? plotPatch(written, payload.plot) : {}),
				language: payload.language
			};
			if (earlier && !mentionOnly) {
				declined.folded += 1;
				if (!(await refreshImportUpdate(db, earlier.id, { patch, evidence, rationale }))) {
					throw new CardsMovedError();
				}
				continue;
			}
			resolved.push({
				localId,
				candidate: {
					kind: 'update',
					targetEntityId: decision.candidateId,
					rationale,
					evidence,
					rank: resolved.length
				},
				patch
			});
		} else {
			// Same guardrail 3 precondition as the update branch, and the reason it has to be
			// on both: #479's Cairnmouth only became an update once the identity guard above
			// existed. In a universe that does not already carry the name, the identical bad
			// extraction is a `create` whose whole body is a sentence about the import.
			// A card the GM turned down stays turned down, for its page and for its name and kind
			// from the same source; another source's thing of that name is another question (B872).
			const turnedDown = cards.find(
				(card) =>
					card.outcome === 'rejected' &&
					(cardOfPage(card, payload) ||
						(!(parsing && !kanka) &&
							card.sourceSystem === params.sourceSystem &&
							card.type === payload.type &&
							card.name.toLowerCase() === payload.name.trim().toLowerCase()))
			);
			if (bare() || turnedDown) {
				if (turnedDown) onCards.proposalIds.push(turnedDown.id);
				declined.withoutEntity += 1;
				continue;
			}
			const ambiguousCandidateIds = decision.outcome === 'ask' ? decision.candidateIds : [];
			const reason: ImportReason =
				decision.outcome === 'ask'
					? { code: 'ambiguous', count: ambiguousCandidateIds.length }
					: { code: 'extracted' };
			// issue #613: this document is proposing the entity, so a relation naming it is
			// waiting on an accept rather than on nothing.
			localIdToCandidate.set(localId, { kind: 'candidate', index: resolved.length });
			const card = newCard();
			resolved.push({
				localId,
				candidate: {
					kind: 'create',
					targetEntityId: null,
					rationale: importRationale(reason, payload.sourceRef.path, locale),
					evidence: {
						...matchEvidence(
							documentId,
							payload,
							decision.outcome === 'ask' ? decision.similarity : null,
							ambiguousCandidateIds,
							contentHash
						),
						reason,
						...card.evidence
					},
					rank: resolved.length
				},
				patch: card.patch
			});
		}
	}

	if (sourcePath !== undefined) {
		placed = await place(
			sourcePath,
			[...buffer.entities].map(([localId, payload]) => {
				const at = resolved.findIndex((one) => one.localId === localId);
				const waiting = localIdToCandidate.get(localId);
				const entity = localIdToEntityId.get(localId);
				return {
					name: payload.name,
					names: [payload.name, ...payload.aliases],
					ofPage: namedByPage(payload),
					target:
						at !== -1
							? { candidate: at, ...(entity === undefined ? {} : { entity }) }
							: waiting?.kind === 'proposal'
								? { card: waiting.proposalId }
								: entity === undefined
									? null
									: { entity }
				};
			})
		);
		for (const [at, added] of placed.candidates) {
			resolved[at]!.patch = { ...(resolved[at]!.patch as object), pictures: added };
		}
	}

	const relationCandidates: Array<{ candidate: CreateProposalPlanCandidate; patch: unknown }> = [];
	// Decision K1's own queue, drained after the plan exists rather than inside this loop:
	// see `vocabularyWaiting`'s type above for why the two cannot happen in one pass.
	const vocabularyWaiting: VocabularyWaitingRelation[] = [];
	// Issue #628: every end's real type, read off the thing that end resolved onto, in one
	// batched pair of reads before the loop. The loop used to size the relation type from
	// `localIdToType`, this document's own declaration for the local id, which is a
	// different fact whenever the end folded onto an entity or onto an earlier document's
	// create - and #191 checks the accept against the first fact, not the second.
	const endpointEntityIds: string[] = [];
	const endpointProposalIds: string[] = [];
	for (const relationPayload of buffer.relations) {
		for (const localId of [relationPayload.fromLocalId, relationPayload.toLocalId]) {
			const endpoint = endpointFor(localId, localIdToEntityId, localIdToCandidate);
			if (endpoint?.kind === 'entity') endpointEntityIds.push(endpoint.entityId);
			else if (endpoint?.kind === 'proposal') endpointProposalIds.push(endpoint.proposalId);
		}
	}
	const endpointTypes = await relationEndpointTypesByIds(
		db,
		endpointEntityIds,
		endpointProposalIds
	);
	// A tie is proposed once per job, and never when the canon holds it: a later sighting adds
	// its evidence to the card that says it, whichever way round and in whichever document.
	const stated = new Map<string, string | { alsoIn?: unknown[] } | null>(
		await statedTies(db, {
			universeId: params.universeId,
			importJobId: params.dbJobId,
			entityIds: endpointEntityIds,
			proposalIds: endpointProposalIds
		})
	);
	/** The statements this document's new relation cards make. */
	const newTies: string[] = [];
	/** Every tie this reading of the document states, new or not, with its words (LOR-2172). */
	const readTies = new Map<string, string | null>();
	for (const relationPayload of buffer.relations) {
		const from = endpointFor(relationPayload.fromLocalId, localIdToEntityId, localIdToCandidate);
		const to = endpointFor(relationPayload.toLocalId, localIdToEntityId, localIdToCandidate);
		const declaredFrom = localIdToType.get(relationPayload.fromLocalId);
		const declaredTo = localIdToType.get(relationPayload.toLocalId);
		// The one loss issue #613 does not recover, and the only one left: an endpoint the
		// engine declined outright (a bare mention, issue #479) or a local id the model named
		// in a relation without ever proposing an entity for it. There is no proposal to wait
		// for, so no accept order reaches this relation and a later import is the only way
		// back - which is why issue #573 still counts it as a reason to re-read the document.
		if (!from || !to || !declaredFrom || !declaredTo) {
			declined.relationDrops.total += 1;
			declined.relationDrops.noEndProposed += 1;
			continue;
		}
		// Two local ids in *this* document can also resolve onto the same target (issue
		// #160), whether that target is an entity or one of this job's own pending
		// proposals: the relation between them would be a self-loop, which
		// `relation_from_ne_to` refuses at accept time anyway. Never propose one - there
		// is nothing a GM could usefully accept about an entity relating to itself.
		if (sameEndpoint(from, to)) {
			declined.relationDrops.total += 1;
			declined.relationDrops.selfLoop += 1;
			continue;
		}

		const fromType = endpointType(from, declaredFrom, endpointTypes);
		const toType = endpointType(to, declaredTo, endpointTypes);
		const found = await resolveRelationType(
			{ db, embed: params.embedRelationLabel },
			{
				universeId: params.universeId,
				label: relationPayload.label,
				inverseLabel: relationPayload.inverseLabel,
				cardinality: relationPayload.cardinality,
				fromType,
				toType
			}
		);
		// A type near enough to mean the same is the one the tie is filed under, with the GM's words
		// beside it as its quote: a new type is asked about only when none says it.
		const resolution =
			found.kind === 'reuse-proposed' ? ({ ...found, kind: 'existing' } as const) : found;

		if (resolution.kind === 'unworded') {
			declined.relationDrops.total += 1;
			declined.relationDrops.unworded += 1;
			continue;
		}

		// The tie is on a card from here on, a new one or one that says it already.
		const quote =
			relationPayload.pdf?.quote ??
			spanText(sourceTexts.get(relationPayload.sourceRef.path), relationPayload.evidenceSpan);
		// Words read off a picture stand in no text, so a later import cannot look for them.
		const verifiable = relationPayload.pdf?.pictured ? null : quote;
		onCards.texts.push(
			[relationPayload.label, relationPayload.inverseLabel, quote ?? ''].join(' ').slice(0, 400)
		);
		onCards.quotes.push(relationPayload.evidenceSpan);

		// Issue #628: the label matched the chosen type's *inverse*, so the row belongs in
		// the type's own direction - the resolver already ran its admission check that way.
		// "X Compagnia 5 ha come membro Lena" is the shipped `member of` read backwards, and
		// writing it as the model phrased it is what made the accept meet faction ->
		// character on a type that admits character -> faction. Both the relation candidate
		// and the vocabulary patch below use these rather than the payload's own order.
		const fromEnd = resolution.reversed ? to : from;
		const toEnd = resolution.reversed ? from : to;

		const reason: ImportReason = relationPayload.hidden
			? { code: 'hiddenTie' }
			: { code: 'tie', again };
		const rationale = importRationale(reason, relationPayload.sourceRef.path, locale);
		const evidence: { alsoIn?: unknown[] } & Record<string, unknown> = {
			documentId,
			// Under the key the next import knows the file by, and with the words (LOR-2172).
			sourceRef:
				sourceKey(params.sources, relationPayload.sourceRef.path) === relationPayload.sourceRef.path
					? relationPayload.sourceRef
					: {
							...relationPayload.sourceRef,
							externalId: sourceKey(params.sources, relationPayload.sourceRef.path)
						},
			...(quote === null ? {} : { quote }),
			...relationPayload.pdf,
			evidenceSpan: relationPayload.evidenceSpan,
			reason,
			...(relationPayload.hidden ? { hidden: true } : {})
		};

		const keys =
			resolution.kind === 'new-proposed'
				? []
				: tieKeys(resolution.type, tieEnd(fromEnd), tieEnd(toEnd));
		for (const key of keys) readTies.set(key, verifiable);
		const said = keys.find((key) => stated.has(key));
		if (said !== undefined) {
			const first = stated.get(said);
			if (typeof first === 'string') restated.push([first, evidence]);
			else if (first) (first.alsoIn ??= []).push(evidence);
			else if (
				verifiable !== null &&
				resolution.kind !== 'new-proposed' &&
				fromEnd.kind === 'entity' &&
				toEnd.kind === 'entity'
			) {
				statedHere.push([
					{
						predicate: resolution.type,
						subjectId: fromEnd.entityId,
						objectId: toEnd.entityId
					},
					{ sourceRef: evidence.sourceRef as TieStatement['sourceRef'], quote: verifiable }
				]);
			}
			continue;
		}

		if (resolution.kind === 'existing') {
			for (const key of keys) stated.set(key, evidence);
			newTies.push(...keys);
			// Issue #613: whichever of the two ends is still a proposal travels as a proposal
			// reference rather than stopping the relation here. The row this writes is a
			// pending `relation` proposal either way, shown with its own evidence and
			// accepted on its own; the only difference is that an unresolved end refuses the
			// accept until the entry at that end is accepted first.
			if (fromEnd.kind !== 'entity' || toEnd.kind !== 'entity') {
				declined.relationDrops.deferred += 1;
			}
			relationCandidates.push({
				candidate: {
					kind: 'relation',
					targetEntityId: fromEnd.kind === 'entity' ? fromEnd.entityId : null,
					relationTypeId: resolution.type.id,
					relatedEntityId: toEnd.kind === 'entity' ? toEnd.entityId : null,
					...endpointRefs('target', fromEnd),
					...endpointRefs('related', toEnd),
					rationale,
					evidence,
					rank: resolved.length + relationCandidates.length
				},
				patch: {}
			});
			continue;
		}

		// Decision K1, issue #190: reuse-proposed/widen-proposed/new-proposed never write
		// a relation_type row or a relation row from here - each becomes (or folds into)
		// one vocabulary proposal this job's own review queue shows, and only a GM's
		// accept on that proposal unblocks this relation into its own pending `relation`
		// proposal. See proposeRelationTypeVocabulary's own comment for the fold shape.
		//
		// Issue #613 moved the write out of this loop: an endpoint that is a `create` in
		// this document's own plan has no id until `createProposalPlan` below has run, and a
		// vocabulary patch is jsonb that outlives this function, so it cannot carry an index
		// into an array that no longer exists. Queued here, written once the ids are real.
		vocabularyWaiting.push({
			resolution: toVocabResolutionInput(resolution, params.locale ?? 'en'),
			from: fromEnd,
			to: toEnd,
			rationale,
			evidence
		});
		declined.vocabularyProposals += 1;
	}

	// LOR-2172: what an earlier import of this file put in canon and this one no longer finds in
	// it is offered for ending. Only a reading that finished can say a file no longer says a thing.
	if (again && sourcePath !== undefined && documentStatus === 'finished') {
		const ended = await tiesNoLongerStated(params, sourcePath, readTies);
		for (const tie of ended.gone) {
			const reason: ImportReason = { code: 'tieGone', quote: readableQuote(tie.quotes.at(-1)!) };
			const key = sourceKey(params.sources, sourcePath);
			relationCandidates.push({
				candidate: {
					kind: 'relation',
					targetEntityId: tie.subjectId,
					relationTypeId: tie.predicate.id,
					relatedEntityId: tie.objectId,
					rationale: importRationale(reason, sourcePath, locale),
					evidence: {
						documentId,
						sourceRef: fileRef(sourcePath, key),
						reason,
						quotes: tie.quotes
					},
					rank: resolved.length + relationCandidates.length
				},
				patch: { ends: tie.claimIds[0]!, claims: tie.claimIds }
			});
		}
		followTies = async (tx) => {
			for (const [proposalId, statement] of ended.restated) {
				await addTieStatement(tx, proposalId, statement);
			}
			await withdrawTieEndCards(tx, ended.saidAgain, true);
			await withdrawTieEndCards(tx, ended.heldElsewhere, false);
		};
	}

	const allCandidates = [
		...resolved.map((r) => r.candidate),
		...relationCandidates.map((r) => r.candidate)
	];
	if (checked) {
		const reached = [...buffer.entities]
			.filter(([localId]) => localIdToEntityId.has(localId) || localIdToCandidate.has(localId))
			.map(([, payload]) => payload.evidenceSpan);
		left = await leftOfDocument(db, checked, {
			texts: [...onCards.texts, ...resolved.map(({ patch }) => patchText(patch))],
			quotes: [...onCards.quotes, ...reached],
			entityIds: [...localIdToEntityId.values()],
			proposalIds: [
				...onCards.proposalIds,
				...[...localIdToCandidate.values()].flatMap((end) =>
					end.kind === 'proposal' ? [end.proposalId] : []
				)
			]
		});
	}
	const creates = resolved.flatMap(({ candidate, patch }) =>
		candidate.kind === 'create' ? [patch as { name: string; slug: string }] : []
	);
	moved = async (tx) => {
		if (creates.length > 0) {
			const slugs = creates.map((card) => card.slug);
			const names = creates.map((card) => card.name);
			const claimed = [
				...(await entitiesByIdentity(tx, params.universeId, slugs, names)),
				...(await importCards(tx, params.universeId, { slugs, names }))
			];
			if (claimed.some((row) => !seen.has(row.id))) return true;
		}
		if (newTies.length === 0) return false;
		const now = await statedTies(tx, {
			universeId: params.universeId,
			importJobId: params.dbJobId,
			entityIds: endpointEntityIds,
			proposalIds: endpointProposalIds
		});
		return newTies.some((key) => now.has(key));
	};
	if (allCandidates.length === 0) {
		// `run()`'s skip looks a ref up by `JobDocument.sourcePath`, so that is the key this
		// has to write, not the path off a payload's `sourceRef`. They are the same string
		// today (tools.ts stamps it from the document context and the model cannot pass one),
		// and reading it from the job's own document list is what keeps them the same string
		// if that ever stops being true. No path, no key the skip could ever match, so no row.
		const [entityId] = [...declined.ontoEntityIds];
		const earned =
			sourcePath && entityId && declinedDocumentEarnsSourceRef(documentStatus, declined);
		// A page still to be asked about earns its record once it has been (LOR-2011).
		const later = earned && asksStatements(params);
		let asked = 0;
		await commit(
			0,
			async (tx) => {
				// No candidates means no `candidate`-kind endpoint can exist either (there is nothing
				// for an index to point at), so the vocabulary queue is safe to drain with no plan.
				asked = await writeVocabularyProposals({ ...params, db: tx }, vocabularyWaiting, []);
				if (earned && !later) {
					await recordEntitySourceRef(tx, {
						entityId,
						sourceSystem: params.sourceSystem,
						externalId: sourceKey(params.sources, sourcePath),
						sourceUrl: null,
						contentHash,
						lastImportJobId: params.dbJobId
					});
				}
			},
			later ? entityId : undefined
		);
		return {
			proposalsCreated: asked,
			relationDrops: declined.relationDrops,
			truncatedPools,
			narrowedPools
		};
	}

	const allPatches = [...resolved.map((r) => r.patch), ...relationCandidates.map((r) => r.patch)];
	let asked = 0;
	await commit(allCandidates.length, async (tx) => {
		const { proposals } = await createProposalPlan(tx, {
			universeId: params.universeId,
			trigger: 'import',
			importJobId: params.dbJobId,
			summary: `Import: ${resolved.length} entit${resolved.length === 1 ? 'y' : 'ies'}, ${relationCandidates.length} relation(s) from document "${documentId}".`,
			candidateCap: allCandidates.length,
			estimatedCredits: 0,
			candidates: allCandidates,
			locale
		});
		// One at a time: they share the transaction's one connection.
		for (const [index, row] of proposals.entries()) {
			if (isEmptyPatchTarget(allPatches[index])) continue;
			await recordProposalDiff(tx, {
				proposalId: row.id,
				patch: allPatches[index],
				provider: 'import',
				modelId: proposalModelId(params),
				credits: 0
			});
		}
		// Decision K1's queue, now that every `create` in this plan has an id a jsonb patch can
		// hold onto (issue #613).
		asked = await writeVocabularyProposals({ ...params, db: tx }, vocabularyWaiting, proposals);
	});

	return {
		proposalsCreated: allCandidates.length + asked,
		relationDrops: declined.relationDrops,
		truncatedPools,
		narrowedPools
	};
}

/** A quoted passage with its wiki links read as the words they show. */
function readableQuote(quote: string): string {
	return quote.replace(/\[\[(?:[^\]|\n]*\|)?([^\]\n]*)\]\]/g, '$1').replace(/\s+/g, ' ');
}

const fileRef = (path: string, key: string): TieStatement['sourceRef'] =>
	key === path ? { path } : { path, externalId: key };

const plain = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** The files of this export by the key each is followed by, each read once when asked. */
function exportPages(params: RunImportJobParams) {
	const paths = new Map(
		params.documents.map(({ sourcePath }) => [sourceKey(params.sources, sourcePath), sourcePath])
	);
	const read = new Map<string, Promise<string>>();
	/** Whether the file under `key` holds one of these passages; null when it is not here. */
	return async (key: string, quotes: readonly string[]): Promise<boolean | null> => {
		const path = paths.get(key);
		if (path === undefined) return null;
		const page =
			read.get(path) ??
			read
				.set(
					path,
					params.sources.read(path).then(({ content }) => plain(content))
				)
				.get(path)!;
		const text = await page;
		return quotes.some((quote) => text.includes(plain(quote)));
	};
}

/**
 * LOR-2172, before anything is read: a card asking to end a tie whose file says it again, in the
 * same words, is withdrawn, or, turned down, may be asked once more when the file drops it. Here
 * and not only as a page is read, since a file back to what the world holds is not read at all.
 */
async function followEndCards(
	params: RunImportJobParams,
	/** Files a later import has read since this job was made: this one's copies are old. */
	readSince: ReadonlySet<string> | null
): Promise<void> {
	const cards = await openTieEndCards(params.db, params.universeId, params.sourceSystem);
	const holds = exportPages(params);
	const said: string[] = [];
	for (const card of cards) {
		if (!readSince?.has(card.key) && (await holds(card.key, card.quotes))) said.push(card.id);
	}
	await withdrawTieEndCards(params.db, said, true);
}

/**
 * The ties an earlier import of `path` wrote that the file no longer states: this reading found
 * none of them (`read`, tie keys with their words) and none of the passages of it that stated one
 * is on the page. One that something else still states, the GM or a file that has not dropped it,
 * is not asked about, nor is one asked already unless the file has said it since. Also which ties
 * it states in other words now, and which cards that answers.
 */
async function tiesNoLongerStated(
	params: RunImportJobParams,
	path: string,
	read: ReadonlyMap<string, string | null>
): Promise<{
	gone: ImportedTie[];
	restated: [proposalId: string, statement: TieStatement][];
	saidAgain: string[];
	heldElsewhere: string[];
}> {
	const key = sourceKey(params.sources, path);
	const ties = await importedTies(params.db, {
		universeId: params.universeId,
		sourceSystem: params.sourceSystem,
		keys: [...new Set([key, path])]
	});
	const found = {
		gone: [] as ImportedTie[],
		restated: [] as [string, TieStatement][],
		saidAgain: [] as string[],
		heldElsewhere: [] as string[]
	};
	if (ties.length === 0) return found;
	const holds = exportPages(params);
	const cards = await openTieEndCards(params.db, params.universeId, params.sourceSystem);
	/** A file that is not in this export has dropped nothing, nor has one whose words were not
	 * kept. */
	const stands = async ({ others }: ImportedTie) => {
		for (const { key: other, quote } of others) {
			if (quote === null || (await holds(other, [quote])) !== false) return true;
		}
		return false;
	};
	for (const tie of ties) {
		const words = tieKeys(tie.predicate, [tie.subjectId], [tie.objectId])
			.map((tieKey) => read.get(tieKey))
			.find((quote) => quote !== undefined);
		const asked = cards.filter((card) => card.claimIds.some((id) => tie.claimIds.includes(id)));
		if (words !== undefined || (await holds(key, tie.quotes))) {
			if (words && !tie.quotes.includes(words)) {
				found.restated.push([tie.proposalId, { sourceRef: fileRef(path, key), quote: words }]);
			}
			found.saidAgain.push(...asked.map((card) => card.id));
		} else if (tie.byOthers || (await stands(tie))) {
			found.heldElsewhere.push(...asked.map((card) => card.id));
		} else if (asked.length === 0) {
			found.gone.push(tie);
		}
	}
	return found;
}

/** `proposal.model_id` of what this run writes: the playbook it read by, or the mark of a parser
 * run, which is what makes an accept store the text as the GM's (B199). */
function proposalModelId(params: RunImportJobParams): string {
	return params.reading === 'rules' ? PARSED_IMPORT_MODEL_ID : params.playbook.id;
}

/** Whether a sighting from a file is the entry the file's record is on (SPEC §6.4's external id).
 * A file can name several things, and the record is on whichever was accepted first, so the path
 * alone only says so for a file read as one thing that nothing else in the world is called. */
function isRecordedEntry(
	payload: EntityProposalPayload,
	entry: { entityId: string; name: string; aliases: string[] },
	file: {
		siblings: EntityProposalPayload[];
		namesakes: IdentityCandidate[];
		unchangedSinceParsed: boolean;
		parsedFromFile: boolean;
		parsing: boolean;
		/** The sighting goes by the file's name: the entry may have been renamed since. */
		named: boolean;
	}
): boolean {
	const own = new Set([entry.name, ...entry.aliases].map(normalizeForMatching));
	const namesEntry = (sighting: EntityProposalPayload) =>
		own.has(normalizeForMatching(sighting.name));
	if (namesEntry(payload)) return true;
	const namesFile = file.named;
	// An entry the parser wrote from this file is the file, whoever else now has its old name. A
	// model can name somebody else in it, so its one sighting has to carry the file's name.
	if (file.parsedFromFile && (namesFile || (file.parsing && file.siblings.length === 1))) {
		return true;
	}
	const namesake = findIdentityCollision(
		{ name: payload.name, slug: slugify(payload.name) },
		file.namesakes.filter((other) => other.id !== entry.entityId)
	);
	if (namesake || file.siblings.some(namesEntry)) return false;
	if (file.siblings.length === 1 && !file.unchangedSinceParsed) return true;
	return namesFile;
}

/** Whether the payload goes by the file's name, the heading that opens it or the name its
 * export gives it: the entry may have been renamed since it was first read. */
function isNamedAfterFile(
	payload: EntityProposalPayload,
	source: string | undefined,
	exportName: string | undefined
): boolean {
	return fileNames(payload.sourceRef.path, source, exportName).includes(
		normalizeForMatching(payload.name)
	);
}

function isEmptyPatchTarget(patch: unknown): boolean {
	return typeof patch === 'object' && patch !== null && Object.keys(patch).length === 0;
}

/** `contentHash` is the hash of the raw source document `run()` already computed to
 * decide whether to skip this document - carried into the evidence blob (rather than,
 * say, a new proposal_plan column) because it is per-*entity-proposal* provenance, the
 * same shape `sourceRef`/`evidenceSpan` already are, and the review UI's accept action
 * (`acceptImportProposal`) needs it to record `entity_source_ref` without a `SourceReader`
 * of its own. `foldedSources` starts empty: it only grows past this call, on a `create`/
 * `draft_entity` proposal, if a later document's own sighting folds into this one
 * (`foldEntitySightingIntoPendingProposal`, issue #178) - never here, since this document
 * has not folded into anything, it *is* the sighting a later one might fold into. */
function matchEvidence(
	documentId: string,
	payload: EntityProposalPayload,
	similarity: number | null,
	ambiguousCandidateIds: string[],
	contentHash: string
) {
	return {
		documentId,
		sourceRef: payload.sourceRef,
		evidenceSpan: payload.evidenceSpan,
		...payload.pdf,
		similarity,
		ambiguousCandidateIds,
		contentHash,
		foldedSources: [],
		// Named only where players do not read: a later file that shows it gives its open text.
		...(payload.summary === '' && !payload.unsaid ? { hiddenOnly: true } : {})
	};
}

// ---------------------------------------------------------------------------
// Accept + source-ref bookkeeping, re-exported for review flows (issue #36): the review
// UI's accept action should call this rather than @canonry/db's bare acceptImportProposal
// so entity_source_ref always lands with the same call that writes the entity.
// acceptAnyImportProposal (issue #190) dispatches by kind first - a relation-type
// vocabulary proposal never touches entity_source_ref, an entity/relation one always
// goes through acceptImportProposal exactly as before - so a review flow only ever has
// to call the one function regardless of what kind the job happened to produce.
// ---------------------------------------------------------------------------

export type { AcceptImportProposalInput };
export const acceptImportProposal = dbAcceptImportProposal;
export const acceptAnyImportProposal = dbAcceptAnyImportProposal;
export { isRelationTypeProposalKind };
