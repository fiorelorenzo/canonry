/**
 * The loop's half of the tool surface (issue #22, SPEC.md §6.3): the eight tools are defined in
 * `@canonry/tools` under `import:job` (LOR-1244), and what each call does is here, against the
 * injected `SourceReader` and `ImageStore` halves (issues #25, #40) and a per-document
 * `DocumentRunContext` that `GatewayDriver` drains after every step. Two structural defenses live
 * here and in the definitions rather than in a text filter (issue #33 relies on both):
 *
 * - `job_finish`'s schema has no field for entity or relation counts. The model cannot
 *   report having created four thousand entities because there is nowhere on this tool
 *   to put that claim; `finishDocument` below computes the real counts from what
 *   `entity_propose`/`relation_propose` actually recorded in `ctx` during this run.
 * - `entity_propose`/`relation_propose` require a `sourceRef.documentId` that must equal
 *   this run's own document id, and `source_read`/`page_image`/`source_list` only ever
 *   see paths the injected `SourceReader` actually has (SPEC.md §6.5: "every tool call
 *   is checked against the job's universe"). A document telling the model to read
 *   another universe has no path to hand these tools that resolves to anything.
 */
import {
	isFunctionWordLabel,
	isLocationLabel,
	LOCALES,
	RELATION_TYPE_CATALOGUE,
	tieKey
} from '@canonry/lang';
import { withoutNumberedSiblings } from './matching.js';
import type { ToolSet } from 'ai';
import {
	createImportToolDefinitions,
	type ImportEntityKind,
	type ImportPredicate,
	type ImportToolHost,
	type ImportToolInput,
	type ImportToolName,
	type ImportToolOutput
} from '@canonry/tools';
import { toAiSdkTools } from '@canonry/tools/ai-sdk';
import type { Locale } from '@canonry/lang';
import type { SourceReader } from './sources.js';
import { UnsupportedImageFormatError, type ImageStore } from './images.js';
import { isWhollyHidden, splitHidden, type HiddenPassage } from './hidden.js';
import { normalizeForMatching } from './matching.js';
import { findWords, mayBePicture, pdfPages, type PdfPageSpan } from './pdf.js';
import type {
	EntityProposalPayload,
	JobEvent,
	PdfEvidence,
	RelationProposalPayload
} from './driver.js';

/** Per-document mutable state, owned by `GatewayDriver` and read/written by the tools
 * below. Every field a tool needs to enforce a real invariant (dedup, dangling
 * references, honest counts) lives here rather than being trusted from model input. */
export interface DocumentRunContext {
	jobId: string;
	documentId: string;
	/** The document's real path into this job's unpacked export (`ImportJob.documents`'
	 * own `sourcePath`, issue #186). The only place a proposal's `sourceRef.path` comes
	 * from - `entity_propose`/`relation_propose` no longer accept one from the model. */
	sourcePath: string;
	/** `ImportJob.withheld`: files no tool shows the model (LOR-2091). */
	withheld?: ReadonlySet<string>;
	/** LOR-2087: the document's pages an earlier run looked at, which are not looked at again,
	 * and those with text of their own, which are not counted when looked at. */
	lookedBefore: ReadonlySet<number>;
	textPages: ReadonlySet<number>;
	/** The pages of a PDF, null for any other file, and those this run has looked at. */
	pdfPages: readonly PdfPageSpan[] | null;
	seenPages: Set<number>;
	/** Pages rendered that the model has not been sent yet. */
	rendered: number[];
	/** Current step number, set by the driver before each `generateText` call. */
	step: number;
	/** Events a tool call produced this step; the driver drains and yields these after
	 * each `generateText` call resolves. */
	pending: JobEvent[];
	localIds: Set<string>;
	entityCount: number;
	relationCount: number;
	finished: boolean;
	finishOutcome: 'completed' | 'skipped' | null;
	/** issue #169: the most recent `(toolName, arguments)` pair this document called
	 * and how many times in a row it has repeated - reset the moment a call's tool
	 * name or arguments differ from the previous one. Read and written only by the
	 * loop guard below (`registerToolCall`); nothing else needs to know a document is
	 * looping until the guard decides to end it. */
	lastToolCall: { key: string; count: number } | null;
	/** issue #126: this document's own language, detected once by the driver before the
	 * loop starts (`detectLanguage` over the document's whole text - more signal than any
	 * one entity's short `summary` alone) and stamped onto every entity this document
	 * proposes. Never read from the model - see `EntityProposalPayload.language`'s own
	 * comment for why. */
	documentLanguage: Locale | null;
	/** The document's own text, read by the driver before the loop; empty when it has none. A
	 * proposal is checked against it without awaiting anything: a step's calls run together,
	 * and one that waits is queued after a `job_finish` beside it. */
	sourceText: string;
	/** The passages this document keeps from players, filled by the driver (LOR-1988). */
	hidden: HiddenPassage[];
	/** Set by the open reading's `job_finish`: the driver asks for the hidden passages once the
	 * step is over, so that no call beside it is taken for part of that reading. */
	askHidden: boolean;
	/** Set when the model has read the open text and is asked what the hidden passages add:
	 * everything it proposes from here on is kept from players. */
	readingHidden: boolean;
	/** The open reading's entries, by name, and the hidden reading's own local ids. */
	openNames: Map<string, string>;
	hiddenIds: Map<string, string>;
	/** The open reading's entries, by local id. */
	proposed: Map<string, EntityProposalPayload>;
	/** The evidence the open reading quoted, for each proposal (LOR-2093). */
	quotes: { start: number; end: number }[];
	/** The ties the open reading proposed, as words. */
	ties: string[];
	/** The pairs of entries a relation joins, by `pairKey` of their local ids. */
	tied: Set<string>;
	/** Set once the model has been asked for what no card of its reading says (LOR-2093). */
	askedForMore: boolean;
	/** The ids the model used to add to an entry it had proposed, to that entry's own. */
	addedIds: Map<string, string>;
	/** Set when the turn asked for more goes round in circles on a document whose hidden
	 * passages are still to be read: the driver goes on to them. */
	stopAsking: boolean;
}

export function createDocumentRunContext(
	jobId: string,
	documentId: string,
	sourcePath: string,
	documentLanguage: Locale | null = null,
	sourceText = ''
): DocumentRunContext {
	const pages = /\.pdf$/i.test(sourcePath) ? pdfPages(sourceText) : [];
	return {
		jobId,
		documentId,
		sourcePath,
		lookedBefore: new Set(),
		textPages: new Set(),
		pdfPages: pages.length > 0 ? pages : null,
		seenPages: new Set(),
		rendered: [],
		step: 0,
		pending: [],
		localIds: new Set(),
		entityCount: 0,
		relationCount: 0,
		finished: false,
		finishOutcome: null,
		lastToolCall: null,
		documentLanguage,
		sourceText,
		hidden: [],
		askHidden: false,
		readingHidden: false,
		openNames: new Map(),
		hiddenIds: new Map(),
		proposed: new Map(),
		quotes: [],
		ties: [],
		tied: new Set(),
		askedForMore: false,
		addedIds: new Map(),
		stopAsking: false
	};
}

export interface CreateImportToolsDeps {
	sources: SourceReader;
	images: ImageStore;
	/** The job's universe's kinds. Absent means the shipped six. */
	entityKinds?: readonly ImportEntityKind[];
	/** The ties the job's universe already names. */
	predicates?: readonly ImportPredicate[];
	/** The job's ties of its own words, by `tieKey`, which this document adds to and a document
	 * started later is offered (LOR-2181). */
	minted?: Map<string, ImportPredicate>;
}

/** issue #169: from the first live end-to-end run, one document called `source_list`
 * with the same argument fourteen times in a row until the step ceiling stopped it,
 * on a note whose real work took eight steps. The step ceiling is the right backstop
 * (SPEC.md §6.1), but a backstop that costs 52 wasted model calls before it fires is
 * expensive on a large import. Two identical calls in a row are let through
 * unremarked - checking the same thing twice is not yet a loop - but the third
 * identical call in a row (same tool, same arguments) gets an error telling it so
 * instead of the real answer, on the theory that a model that is actually looping
 * usually breaks out once the answer stops repeating. A fourth identical call in a
 * row proves it did not: that call ends the document there rather than letting it
 * grind through the rest of the step budget for nothing. */
const LOOP_WARN_AT_COUNT = 3;
const LOOP_END_AT_COUNT = 4;

/** Canonical string for a tool call's arguments, independent of key insertion order,
 * so the same arguments written in a different key order still compare equal. */
function canonicalArgs(value: unknown): string {
	if (Array.isArray(value)) return `[${value.map(canonicalArgs).join(',')}]`;
	if (value !== null && typeof value === 'object') {
		const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
			a < b ? -1 : a > b ? 1 : 0
		);
		return `{${entries.map(([key, v]) => `${JSON.stringify(key)}:${canonicalArgs(v)}`).join(',')}}`;
	}
	return JSON.stringify(value) ?? 'undefined';
}

/** Advances `ctx.lastToolCall`'s streak for this call and returns the tool result to
 * hand back instead of running it for real, or `null` if the call should run as
 * normal. Called from every tool's `execute` (`guardedExecute` below), never
 * selectively - a document stuck repeating `checkpoint` wastes the budget exactly as
 * badly as one stuck repeating `source_list`. */
function registerToolCall(
	ctx: DocumentRunContext,
	toolName: string,
	input: unknown
): { ok: false; error: string } | null {
	const key = `${toolName}\u0000${canonicalArgs(input)}`;
	if (ctx.lastToolCall && ctx.lastToolCall.key === key) {
		ctx.lastToolCall.count += 1;
	} else {
		ctx.lastToolCall = { key, count: 1 };
	}
	const count = ctx.lastToolCall.count;

	if (count === LOOP_WARN_AT_COUNT) {
		return {
			ok: false,
			error:
				`You have called ${toolName} with the exact same arguments ${count} times in a row; ` +
				'the result will not change. Do something different next, or call job_finish if ' +
				'this document has nothing left to do.'
		};
	}

	if (count >= LOOP_END_AT_COUNT) {
		const askingMore = ctx.askedForMore && !ctx.readingHidden;
		// Ending the document would skip what it keeps from players: only the asking ends.
		if (askingMore && ctx.hidden.length > 0) ctx.stopAsking = true;
		else if (!ctx.finished) {
			ctx.finished = true;
			ctx.pending.push({
				type: 'progress',
				jobId: ctx.jobId,
				documentId: ctx.documentId,
				step: ctx.step,
				// A document asked for more had already been read to its end.
				status: askingMore ? 'finished' : 'stopped_at_ceiling',
				entityCount: ctx.entityCount,
				relationCount: ctx.relationCount,
				detail: `stuck in a loop: ${toolName} was called with identical arguments ${count} times in a row, so this document was ended rather than run to its step ceiling`
			});
		}
		return {
			ok: false,
			error: `This document ended because ${toolName} kept repeating the same call.`
		};
	}

	return null;
}

/** Wraps a tool's real `execute` with the loop guard above - every one of the eight
 * tools goes through this, not just the one the first live run happened to catch
 * looping. */
function guardedExecute<Input, Output>(
	ctx: DocumentRunContext,
	toolName: ImportToolName,
	execute: (input: Input) => Promise<Output>
): (input: Input) => Promise<Output | { ok: false; error: string }> {
	return async (input) => {
		const blocked = registerToolCall(ctx, toolName, input);
		if (blocked) return blocked;
		return execute(input);
	};
}

/** The most words a tie of the reading's own goes by: "ha come guardiana", "ex membro di". */
const TIE_WORDS = 4;

/** What the eight tools do during one document's run. */
function documentHost(ctx: DocumentRunContext, deps: CreateImportToolsDeps): ImportToolHost {
	const failed = (cause: unknown) => ({
		ok: false as const,
		error: cause instanceof Error ? cause.message : String(cause)
	});
	const guarded = <Name extends ImportToolName>(name: Name, run: ImportToolHost[Name]) =>
		guardedExecute(ctx, name, run);
	const listed = new Set(
		(deps.predicates ?? []).flatMap((p) =>
			[
				p,
				...(p.shipped ? LOCALES.map((locale) => RELATION_TYPE_CATALOGUE[locale][p.key] ?? p) : [])
			].flatMap((words) => [tieKey(words.label), tieKey(words.inverseLabel)])
		)
	);
	/** A tie is named by a verb or a role that another pair could have, never by what happened to
	 * this one (LOR-2181): a link type's name is seen wherever the types are listed. */
	const sentenceError = (input: ImportToolInput<'relation_propose'>) => {
		const long = [input.label, input.inverseLabel].find(
			(words) => !listed.has(tieKey(words)) && words.trim().split(/\s+/).length > TIE_WORDS
		);
		return long === undefined
			? null
			: {
					ok: false as const,
					error:
						`"${long}" is a sentence, not the name of a tie. Send it again with a label and an ` +
						`inverseLabel of at most ${TIE_WORDS} words each, a verb or a role any other pair ` +
						'could have; what happened stays in the entries.'
				};
	};
	const proposedKind = (id: string) =>
		ctx.proposed.get(ctx.hiddenIds.get(id) ?? ctx.addedIds.get(id) ?? id)?.type;
	const admits = (kinds: readonly string[], kind: string | null): boolean =>
		kind !== null &&
		(kinds.includes(kind) ||
			admits(kinds, deps.entityKinds?.find((k) => k.key === kind)?.parentKey ?? null));
	/** A tie of prepositions and articles alone names nothing (LOR-2188), and the reading is
	 * asked for its words. Those for in or at, towards a place, are `located in` already, or
	 * `part of` from a place, where the kind at the other end can be either. */
	const unwordedError = (input: ImportToolInput<'relation_propose'>) => {
		const from = proposedKind(input.fromLocalId);
		const to = proposedKind(input.toLocalId);
		if (!from || !to || !isFunctionWordLabel(input.label) || listed.has(tieKey(input.label))) {
			return null;
		}
		const located =
			isLocationLabel(input.label) &&
			admits(['place'], to) &&
			(admits(['place'], from) ||
				deps.predicates?.some(
					(p) => p.key === 'located_in' && admits(p.from, from) && admits(p.to, to)
				));
		if (located) return null;
		return {
			ok: false as const,
			error:
				`"${input.label}" does not name a tie. Send it again with a label and an inverseLabel ` +
				'that have a verb or a role in them.'
		};
	};
	/** A tie in words of the job's own, for the documents read after this one. Never one of a
	 * passage kept from players: its words would reach a reading whose cards they see. */
	const noteNewTie = (input: ImportToolInput<'relation_propose'>) => {
		if (!deps.minted || ctx.readingHidden || isWhollyHidden(ctx.sourceText)) return;
		if (isFunctionWordLabel(input.label)) return;
		const key = tieKey(input.label);
		if (listed.has(key) || deps.minted.has(key) || deps.minted.has(tieKey(input.inverseLabel))) {
			return;
		}
		const kind = (id: string) => ctx.proposed.get(ctx.addedIds.get(id) ?? id)?.type;
		const from = kind(input.fromLocalId);
		const to = kind(input.toLocalId);
		if (!from || !to) return;
		deps.minted.set(key, {
			key,
			label: input.label,
			inverseLabel: input.inverseLabel,
			from: [from],
			to: [to],
			shipped: false
		});
	};

	return {
		source_list: guarded('source_list', async (input) => {
			const entries = await deps.sources.list(input.path);
			// The name of a file kept from players can say what it keeps (LOR-1988).
			const listed = await Promise.all(
				entries.map(async (entry) =>
					entry.kind === 'file' && (await keptWhole(ctx, deps.sources, entry.path)) ? [] : [entry]
				)
			);
			return { ok: true, entries: listed.flat() };
		}),
		source_read: guarded('source_read', async (input) => {
			if (ctx.withheld?.has(input.path)) return withheld(input.path);
			try {
				const { content, truncated } = await deps.sources.read(input.path);
				return { ok: true, content: shown(ctx, deps.sources, input.path, content), truncated };
			} catch (cause) {
				return failed(cause);
			}
		}),
		page_image: guarded('page_image', async (input) => {
			if (ctx.withheld?.has(input.path)) return withheld(input.path);
			const own = input.path === ctx.sourcePath;
			if (own && ctx.lookedBefore.has(input.page)) {
				return {
					ok: false,
					error: `page ${input.page} was read by an earlier run of this import: look at a page it did not reach`
				};
			}
			try {
				const rendered = await deps.sources.renderPage(input.path, input.page);
				const captioned = ctx.pdfPages?.some(
					(page) => page.page === input.page && mayBePicture(page)
				);
				if (own && (!ctx.textPages.has(input.page) || captioned)) ctx.rendered.push(input.page);
				return { ok: true, ...rendered };
			} catch (cause) {
				return failed(cause);
			}
		}),
		image_store: guarded('image_store', async (input) => {
			try {
				const asset = await deps.sources.readBinary(input.path);
				const stored = await deps.images.store({
					sourcePath: input.path,
					mimeType: asset.mimeType,
					base64: asset.base64
				});
				return { ok: true, assetId: stored.assetId };
			} catch (cause) {
				// A refused format is a reportable outcome, not a failure the model should
				// retry: it will get the same answer for the same bytes. The event is what
				// makes it reach the GM (#623); the model is told plainly so it moves on and
				// leaves the image out of the entity's `images` rather than looping on it.
				if (cause instanceof UnsupportedImageFormatError) {
					ctx.pending.push({
						type: 'image_skipped',
						jobId: ctx.jobId,
						documentId: ctx.documentId,
						step: ctx.step,
						path: cause.sourcePath,
						format: cause.format
					});
				}
				return failed(cause);
			}
		}),
		entity_propose: guarded('entity_propose', async (input) => {
			const evidence = evidenceOf(ctx, input, [input.name, ...input.aliases]);
			return 'error' in evidence ? evidence : proposeEntity(ctx, { ...input, ...evidence });
		}),
		relation_propose: guarded('relation_propose', async (input) => {
			const names = [input.fromLocalId, input.toLocalId].flatMap((id) => {
				const entry = ctx.proposed.get(ctx.addedIds.get(id) ?? id);
				return entry ? [entry.name, ...entry.aliases] : [];
			});
			const evidence = evidenceOf(ctx, input, names);
			if ('error' in evidence) return evidence;
			const worded = sentenceError(input) ?? unwordedError(input);
			if (worded) return worded;
			const answer = proposeRelation(ctx, { ...input, ...evidence });
			if (answer.ok) noteNewTie(input);
			return answer;
		}),
		checkpoint: guarded('checkpoint', async (input) => checkpointDocument(ctx, input)),
		job_finish: guarded('job_finish', async (input) => finishDocument(ctx, input))
	};
}

/** Builds the tool set for one document's run. `enabled` narrows it to the playbook's declared
 * tool list (playbook.ts); a tool the playbook does not enable is simply absent from the object
 * the model sees, not merely refused at call time. */
export function createImportTools(
	ctx: DocumentRunContext,
	deps: CreateImportToolsDeps,
	enabled: Set<string>
): ToolSet {
	const definitions = createImportToolDefinitions(
		deps.entityKinds,
		deps.predicates,
		ctx.documentLanguage,
		ctx.pdfPages !== null
	);
	const tools: ToolSet = toAiSdkTools(
		definitions.filter((definition) => enabled.has(definition.name)),
		documentHost(ctx, deps)
	);
	if (tools.page_image) {
		// A rendered page reaches the model as a picture, not as base64 in a JSON result.
		tools.page_image = {
			...tools.page_image,
			toModelOutput: ({ output }: { output: ImportToolOutput<'page_image'> }) => {
				if (!output.ok) return { type: 'json', value: output };
				return {
					type: 'content',
					value: [
						{
							type: 'text',
							text: JSON.stringify({ ok: true, width: output.width, height: output.height })
						},
						{
							type: 'file',
							data: { type: 'data', data: output.base64 },
							mediaType: output.mimeType
						}
					]
				};
			}
		} as ToolSet[string];
	}
	return tools;
}

/** A file as a model is given it: without what it keeps from players (LOR-1988). A document
 * kept whole is read for itself, since its entry is the GM's alone, and not for another's. */
function shown(
	ctx: DocumentRunContext,
	sources: SourceReader,
	path: string,
	content: string
): string {
	const kanka = sources.kanka?.();
	// A Kanka export's other JSON files are not read for players to see.
	if (kanka && /\.json$/i.test(path) && !kanka.document(path)) return '';
	const whole = isWhollyHidden(content) || kanka?.document(path)?.isPrivate === true;
	if (whole) return path === ctx.sourcePath ? content : '';
	return splitHidden(path, content).open;
}

const withheld = (path: string) => ({
	ok: false as const,
	error: `"${path}" is not part of this import.`
});

/** Whether another document's file is the GM's alone as a whole, or one no model reads. */
async function keptWhole(
	ctx: DocumentRunContext,
	sources: SourceReader,
	path: string
): Promise<boolean> {
	if (ctx.withheld?.has(path)) return true;
	if (path === ctx.sourcePath) return false;
	if (sources.kanka?.()?.document(path)?.isPrivate) return true;
	if (!/\.(md|markdown|mdx|txt)$/i.test(path)) return false;
	return isWhollyHidden((await sources.read(path)).content);
}

type Evidence = { evidenceSpan: { start: number; end: number }; pdf?: PdfEvidence };
type Refusal = { ok: false; error: string };

/** Guardrail 3: the evidence of a proposal is a passage of the document it names. `names` are
 * those of what it proposes, each of which is a passage on its own. */
function evidenceOf(
	ctx: DocumentRunContext,
	input: { evidenceSpan: { start: number; end: number }; page?: number; quote?: string },
	names: readonly string[]
): Evidence | Refusal {
	if (ctx.pdfPages) return pdfEvidence(ctx, ctx.pdfPages, input, names);
	const span = input.evidenceSpan;
	const text = ctx.sourceText;
	if (!text.trim() || (span.end <= text.length && text.slice(span.start, span.end).trim())) {
		return { evidenceSpan: span };
	}
	return {
		ok: false,
		error:
			`evidenceSpan ${span.start}-${span.end} is not a passage of this document, ` +
			`"${ctx.sourcePath}", which is ${text.length} characters long. Send the offsets of the ` +
			'words that support this, counted in the text source_read returns for this document and ' +
			'not for another one you read along the way.'
	};
}

/** A PDF's evidence is words of one page, which the model copies and code finds: a model
 * cannot count offsets. In the page's text, or, for a page looked at as a picture, on the
 * picture. A `--- page N ---` line is ours, never evidence. */
function pdfEvidence(
	ctx: DocumentRunContext,
	pages: readonly PdfPageSpan[],
	input: { page?: number; quote?: string },
	names: readonly string[]
): Evidence | Refusal {
	const refused = (error: string): Refusal => ({ ok: false, error });
	const quote = (input.quote ?? '').replace(/\s+/g, ' ').trim();
	if (!/\p{L}/u.test(quote) || /^-* ?page \d+ ?-*$/i.test(quote)) {
		return refused(
			'send as page the number of the page that says this and as quote its words that support ' +
				'it, copied as they are written there, never a page marker or a description of the page.'
		);
	}
	const words = quote.split(' ').filter((word) => /[\p{L}\p{N}]/u.test(word));
	const whole = normalizeForMatching(quote);
	if (words.length < 2 && !names.some((name) => normalizeForMatching(name) === whole)) {
		return refused(`"${quote}" proves nothing: copy the sentence of the page that says this.`);
	}
	const named = pages.find((one) => one.page === input.page);
	const seen = named !== undefined && ctx.seenPages.has(named.page);
	const pictured = (page: PdfPageSpan): Evidence => ({
		evidenceSpan: page.marker,
		pdf: { page: page.page, quote, pictured: true }
	});
	if (seen && named.end === named.start) return pictured(named);
	// The page named first, then the others: a model that numbers a page wrong copies right.
	for (const page of named ? [named, ...pages] : pages) {
		const found = findWords(ctx.sourceText.slice(page.start, page.end), quote);
		if (!found) continue;
		const start = page.start + found.start;
		const end = page.start + found.end;
		return {
			evidenceSpan: { start, end },
			pdf: { page: page.page, quote: ctx.sourceText.slice(start, end) }
		};
	}
	const picture = named !== undefined && mayBePicture(named);
	if (picture && seen) return pictured(named);
	return refused(
		picture
			? `you have not looked at page ${named.page}: call page_image for it, and quote it once ` +
					'you have seen it'
			: 'those words are not in the text of the document: copy them exactly as source_read ' +
					'returned them, with the number of their page'
	);
}

/** Two entries of a document, in either order. */
export const pairKey = (a: string, b: string): string =>
	a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`;

type Evidenced<Input> = Input & Evidence;

/** A number a model tells two entries apart by: "(2)", "(seconda)". */
const INVENTED_NUMBER = /\s*\((?:[2-9]|second[oa]?)\)$/i;

/** LOR-2187: an entry read off a picture has no text to hold its name to, and a model numbers one
 * it takes for a repeat. The number goes when the quoted words do not write it and no other entry
 * of the document has the name. */
function withoutInventedNumber(
	ctx: DocumentRunContext,
	input: Evidenced<ImportToolInput<'entity_propose'>>
): Evidenced<ImportToolInput<'entity_propose'>> {
	const base = input.name.replace(INVENTED_NUMBER, '');
	if (base === input.name || !input.pdf?.pictured) return input;
	const bare = normalizeForMatching(base);
	const written = ` ${normalizeForMatching(input.pdf.quote)} `;
	const taken = [...ctx.proposed.values()].some((entry) =>
		[entry.name, ...entry.aliases].map(normalizeForMatching).includes(bare)
	);
	if (!bare || taken || written.includes(` ${normalizeForMatching(input.name)} `)) return input;
	return {
		...input,
		name: base,
		aliases: input.aliases.filter((alias) => normalizeForMatching(alias) !== bare)
	};
}

function proposeEntity(
	ctx: DocumentRunContext,
	given: Evidenced<ImportToolInput<'entity_propose'>>
) {
	if (given.sourceRef.documentId !== ctx.documentId) {
		return {
			ok: false as const,
			error: `sourceRef.documentId "${given.sourceRef.documentId}" does not match this run's document`
		};
	}
	const input = withoutInventedNumber(ctx, given);
	const name = normalizeForMatching(input.name);
	// Reading the hidden passages, an entry the open text gave is proposed again under its own id,
	// to say what they add to it, and once.
	const same = ctx.readingHidden ? ctx.openNames.get(name) : undefined;
	// The open reading's ids are its entries': a new one numbered again would be merged into it.
	if (ctx.readingHidden && input.localId !== same && ctx.localIds.has(input.localId)) {
		return {
			ok: false as const,
			error:
				`localId "${input.localId}" is another entry's. To add to an entry you proposed, send ` +
				'its name as you proposed it; give a new entry an id you have not used.'
		};
	}
	// Asked for more, an entry proposed again is what it adds to that entry, never a second one.
	const before =
		ctx.askedForMore && !ctx.readingHidden
			? [...ctx.proposed.values()].find((entry) =>
					[entry.name, ...entry.aliases].map(normalizeForMatching).includes(name)
				)
			: undefined;
	if (before) return addToEntry(ctx, before, input);
	const localId = same ?? input.localId;
	if (
		ctx.readingHidden
			? ctx.hiddenIds.has(input.localId) || [...ctx.hiddenIds.values()].includes(localId)
			: ctx.localIds.has(localId)
	) {
		return {
			ok: false as const,
			error: `localId "${input.localId}" was already proposed in this document`
		};
	}
	if (ctx.readingHidden) ctx.hiddenIds.set(input.localId, localId);
	else ctx.openNames.set(name, localId);
	// An id once used to add to another entry is this one's from here on.
	ctx.addedIds.delete(localId);
	if (!ctx.localIds.has(localId)) ctx.entityCount += 1;
	ctx.localIds.add(localId);
	const payload: EntityProposalPayload = {
		localId,
		type: input.type,
		name: input.name,
		aliases: input.aliases,
		...(ctx.readingHidden ? { summary: '', secret: input.summary } : { summary: input.summary }),
		sourceRef: { documentId: input.sourceRef.documentId, path: ctx.sourcePath },
		evidenceSpan: input.evidenceSpan,
		...(input.pdf ? { pdf: input.pdf } : {}),
		images: input.images,
		language: ctx.documentLanguage
	};
	if (!ctx.readingHidden) {
		ctx.proposed.set(localId, payload);
		ctx.quotes.push(payload.evidenceSpan);
	}
	ctx.pending.push({
		type: 'proposal',
		jobId: ctx.jobId,
		documentId: ctx.documentId,
		step: ctx.step,
		proposal: { kind: 'entity', payload }
	});
	const siblings = input.aliases.filter(
		(alias) => !withoutNumberedSiblings(input.name, input.aliases).includes(alias)
	);
	return {
		ok: true as const,
		localId: input.localId,
		// Told, so the model can propose what it folded in as the entries they are.
		...(siblings.length > 0
			? {
					note:
						`${siblings.join(', ')}: not kept as aliases, a name that differs only in its ` +
						'number is another entry. Propose each on its own if the document describes it.'
				}
			: {})
	};
}

/** What a later turn says of an entry already proposed: its card gets the new words after the
 * ones it had, under the same id, so the job files one card. */
function addToEntry(
	ctx: DocumentRunContext,
	before: EntityProposalPayload,
	input: ImportToolInput<'entity_propose'>
) {
	const summary = before.summary.includes(input.summary)
		? before.summary
		: [before.summary, input.summary].filter(Boolean).join(' ').slice(0, 4000);
	const known = new Set([before.name, ...before.aliases].map(normalizeForMatching));
	const payload: EntityProposalPayload = {
		...before,
		summary,
		aliases: [
			...before.aliases,
			...withoutNumberedSiblings(before.name, [input.name, ...input.aliases]).filter(
				(alias) => !known.has(normalizeForMatching(alias))
			)
		],
		images: [...new Set([...before.images, ...input.images])]
	};
	ctx.proposed.set(before.localId, payload);
	// A tie sent beside this call names the entry by the id sent here, unless that id is another
	// entry's.
	if (!ctx.localIds.has(input.localId)) ctx.addedIds.set(input.localId, before.localId);
	ctx.quotes.push(input.evidenceSpan);
	ctx.pending.push({
		type: 'proposal',
		jobId: ctx.jobId,
		documentId: ctx.documentId,
		step: ctx.step,
		proposal: { kind: 'entity', payload }
	});
	return {
		ok: true as const,
		localId: before.localId,
		note: `added to the entry "${before.name}" you proposed as ${before.localId}`
	};
}

function proposeRelation(
	ctx: DocumentRunContext,
	input: Evidenced<ImportToolInput<'relation_propose'>>
) {
	if (input.sourceRef.documentId !== ctx.documentId) {
		return {
			ok: false as const,
			error: `sourceRef.documentId "${input.sourceRef.documentId}" does not match this run's document`
		};
	}
	const entryId = (id: string) => ctx.hiddenIds.get(id) ?? ctx.addedIds.get(id) ?? id;
	const fromLocalId = entryId(input.fromLocalId);
	const toLocalId = entryId(input.toLocalId);
	if (!ctx.localIds.has(fromLocalId)) {
		return {
			ok: false as const,
			error: `fromLocalId "${input.fromLocalId}" was never proposed in this document`
		};
	}
	if (!ctx.localIds.has(toLocalId)) {
		return {
			ok: false as const,
			error: `toLocalId "${input.toLocalId}" was never proposed in this document`
		};
	}
	ctx.relationCount += 1;
	ctx.ties.push(`${input.label} ${input.inverseLabel}`);
	ctx.tied.add(pairKey(fromLocalId, toLocalId));
	ctx.quotes.push(input.evidenceSpan);
	const payload: RelationProposalPayload = {
		fromLocalId,
		toLocalId,
		...(ctx.readingHidden ? { hidden: true } : {}),
		label: input.label,
		inverseLabel: input.inverseLabel,
		cardinality: input.cardinality,
		sourceRef: { documentId: input.sourceRef.documentId, path: ctx.sourcePath },
		evidenceSpan: input.evidenceSpan,
		...(input.pdf ? { pdf: input.pdf } : {})
	};
	ctx.pending.push({
		type: 'proposal',
		jobId: ctx.jobId,
		documentId: ctx.documentId,
		step: ctx.step,
		proposal: { kind: 'relation', payload }
	});
	return { ok: true as const };
}

function checkpointDocument(ctx: DocumentRunContext, input: ImportToolInput<'checkpoint'>) {
	ctx.pending.push({
		type: 'progress',
		jobId: ctx.jobId,
		documentId: ctx.documentId,
		step: ctx.step,
		status: 'running',
		entityCount: ctx.entityCount,
		relationCount: ctx.relationCount,
		detail: input.note || 'checkpoint'
	});
	return { ok: true as const };
}

function finishDocument(ctx: DocumentRunContext, input: ImportToolInput<'job_finish'>) {
	// A document that hides something is not done until its hidden passages are read: the driver
	// asks for them next (LOR-1988).
	if (ctx.hidden.length > 0 && !ctx.readingHidden) {
		ctx.askHidden = true;
		ctx.finishOutcome = input.outcome;
		return { ok: true as const, entityCount: ctx.entityCount, relationCount: ctx.relationCount };
	}
	ctx.finished = true;
	ctx.finishOutcome = input.outcome;
	ctx.pending.push({
		type: 'progress',
		jobId: ctx.jobId,
		documentId: ctx.documentId,
		step: ctx.step,
		status: 'finished',
		entityCount: ctx.entityCount,
		relationCount: ctx.relationCount,
		detail: input.outcome
	});
	return { ok: true as const, entityCount: ctx.entityCount, relationCount: ctx.relationCount };
}
