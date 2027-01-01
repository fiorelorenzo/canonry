/**
 * C5 = B (docs/design/DECISIONS.md): evidence normalised into one small display shape,
 * regardless of which producer wrote it - `packages/copilot`'s `CandidateEvidence[]` for a
 * propagation candidate, `@canonry/tools`' `StoredEvidence[]` for a tool-filed one (Ask's included), or `packages/import`'s
 * ad hoc match-evidence object for an import candidate. Guardrail 3's "never a bare
 * confidence score" is enforced here: nothing below ever surfaces a raw number on its own,
 * only a plain-word reason a quote can sit beside.
 *
 * `similarEntry` is an import's: an entry told to be the same by how alike the texts read.
 *
 * The forced-open rule is the one guardrail-load-bearing piece: a candidate with no graph
 * relation and no textual mention behind it - reached only by embedding similarity, or
 * drafted from nothing but the GM's own request in Ask - is exactly the case guardrail 3
 * exists for, and its evidence renders open by default rather than behind a click
 * (`EvidencePopover`'s `forceOpen`). `caveat` says which of the two it is, because a
 * header reading "embedding similarity only" over a quote of the GM's own sentence would
 * be its own small lie (issue #270).
 */

import { stripMentionSyntax } from '@canonry/lang';

export type EvidenceReason =
	| { kind: 'relation'; path: string[]; hops: number; read?: boolean; derived?: boolean }
	| { kind: 'mention'; direction: 'forward' | 'reverse'; matchedText: string }
	| { kind: 'embedding' }
	| { kind: 'instruction' }
	| { kind: 'entryQuote'; entryName: string; entityId?: string }
	| { kind: 'sourceQuote'; source: string; verified: boolean }
	| { kind: 'importAmbiguous'; path: string | null; count: number; page?: number }
	| { kind: 'importMatched'; path: string | null; page?: number }
	| { kind: 'importExtracted'; path: string | null; page?: number };

export interface EvidenceView {
	/** The source sentence, when the producer captured one. Import's match evidence only
	 * carries offsets into a document this app cannot re-read (packages/import's own
	 * provider boundary - see job-runner.ts), so an import candidate's view has no quote,
	 * only its rationale and source path, which is what is actually known. */
	quote: string | null;
	/** Structured, never a pre-formatted sentence: this module carries no English words,
	 * so a locale only has to format a known shape, never re-parse a sentence to
	 * translate it (issue #121 - see `EvidencePopover.svelte`'s formatting switch). */
	reason: EvidenceReason;
}

interface RelationEvidenceShape {
	kind: 'relation';
	hops: number;
	path: string[];
	/** The path takes an edge that was read from an entry's text (LOR-1299). */
	read?: boolean;
	/** The path takes an edge a rule worked out (LOR-1318). */
	derived?: boolean;
}

interface MentionEvidenceShape {
	kind: 'mention';
	direction: 'forward' | 'reverse';
	matchedText: string;
	sourceSentence: string;
}

interface EmbeddingEvidenceShape {
	kind: 'embedding';
	similarity: number;
	sourceSentence: string;
}

/** issue #270: what an Ask-originated proposal is actually built on - the GM's own message,
 * verbatim (`StoredEvidence`'s `instruction` kind). Quoted like any other evidence, so
 * a reviewer can read the request beside the draft that came out of it. */
interface InstructionEvidenceShape {
	kind: 'instruction';
	instruction: string;
}

/** LOR-1313: what a propose tool's proposal stores (`packages/tools`' `StoredEvidence`): a
 * sentence of an entry, quoted as it is there, or a passage of a source the caller quoted, with
 * whether Canonry could check it against a copy. The quote is always one that exists, or says that
 * Canonry could not look. */
interface EntryQuoteEvidenceShape {
	kind: 'entry_quote';
	entityId: string;
	entityName: string;
	quote: string;
}

interface SourceQuoteEvidenceShape {
	kind: 'source_quote';
	source: string;
	quote: string;
	verified: boolean;
}

type CandidateEvidenceShape =
	| RelationEvidenceShape
	| MentionEvidenceShape
	| EmbeddingEvidenceShape
	| InstructionEvidenceShape
	| EntryQuoteEvidenceShape
	| SourceQuoteEvidenceShape;

function isCandidateEvidence(value: unknown): value is CandidateEvidenceShape {
	if (typeof value !== 'object' || value === null || !('kind' in value)) return false;
	return (
		value.kind === 'relation' ||
		value.kind === 'mention' ||
		value.kind === 'embedding' ||
		value.kind === 'instruction' ||
		value.kind === 'entry_quote' ||
		value.kind === 'source_quote'
	);
}

function viewForCandidateEvidence(evidence: CandidateEvidenceShape): EvidenceView {
	switch (evidence.kind) {
		case 'relation':
			return {
				quote: null,
				reason: {
					kind: 'relation',
					path: evidence.path,
					hops: evidence.hops,
					...(evidence.read ? { read: true } : {}),
					...(evidence.derived ? { derived: true } : {})
				}
			};
		case 'mention':
			return {
				quote: stripMentionSyntax(evidence.sourceSentence),
				reason: {
					kind: 'mention',
					direction: evidence.direction,
					matchedText: evidence.matchedText
				}
			};
		case 'embedding':
			return { quote: stripMentionSyntax(evidence.sourceSentence), reason: { kind: 'embedding' } };
		case 'instruction':
			return { quote: evidence.instruction, reason: { kind: 'instruction' } };
		case 'entry_quote':
			return {
				quote: stripMentionSyntax(evidence.quote),
				reason: { kind: 'entryQuote', entryName: evidence.entityName, entityId: evidence.entityId }
			};
		case 'source_quote':
			return {
				quote: evidence.quote,
				reason: { kind: 'sourceQuote', source: evidence.source, verified: evidence.verified }
			};
	}
}

interface ImportEvidenceShape {
	documentId?: unknown;
	sourceRef?: { path?: unknown };
	/** The words of the source it rests on, where the import kept them, and their PDF page. */
	quote?: unknown;
	page?: unknown;
	similarity?: unknown;
	ambiguousCandidateIds?: unknown;
}

function isImportEvidence(value: unknown): value is ImportEvidenceShape {
	return typeof value === 'object' && value !== null && 'sourceRef' in value;
}

/** Every propagation `CandidateEvidence` kind is "relation" or "mention" except pure
 * embedding matches, so an import candidate (extraction, not a graph the model walked)
 * counts as embedding-strength evidence only when the match itself was uncertain (an
 * `ask` decision, carrying a similarity score) - an exact or confident match has a real
 * channel (the source document itself matched by content), not a stretch. */
/** A passage of a source as a popover holds it: a span can be a whole page. */
function shortQuote(quote: string): string {
	const text = stripMentionSyntax(quote).replace(/\s+/g, ' ').trim();
	return text.length > 300 ? `${text.slice(0, 300).trimEnd()}\u2026` : text;
}

function viewForImportEvidence(evidence: ImportEvidenceShape): {
	view: EvidenceView;
	weak: boolean;
} {
	// A GM knows a file by its name, not by the folders an export put it in.
	const source = evidence.sourceRef?.path;
	const path = typeof source === 'string' ? source.slice(source.lastIndexOf('/') + 1) : null;
	// A quote is shown only where it names its page: an older import kept other things under it,
	// a `--- page N ---` marker or a file's own syntax among them.
	const paged = typeof evidence.page === 'number';
	const page = paged ? { page: evidence.page as number } : {};
	const quote = paged && typeof evidence.quote === 'string' ? shortQuote(evidence.quote) : null;
	const ambiguousCount = Array.isArray(evidence.ambiguousCandidateIds)
		? evidence.ambiguousCandidateIds.length
		: 0;
	if (typeof evidence.similarity === 'number' && ambiguousCount > 0) {
		return {
			// The card asks whether it is the same at its top.
			view: { quote, reason: { kind: 'importAmbiguous', path, count: ambiguousCount, ...page } },
			weak: false
		};
	}
	if (typeof evidence.similarity === 'number') {
		return { view: { quote, reason: { kind: 'importMatched', path, ...page } }, weak: true };
	}
	return { view: { quote, reason: { kind: 'importExtracted', path, ...page } }, weak: false };
}

/** Which weakness the forced-open popover states at the top. `embeddingOnly`: nothing but
 * similar wording reached this candidate. `instructionOnly`: an Ask-originated draft whose
 * strongest link is the GM's own request (issue #270) - a retrieved sentence may still ride
 * along beside it, labelled for what it is, but no relation and no mention back it. */
export type EvidenceCaveat =
	'embeddingOnly' | 'similarEntry' | 'instructionOnly' | 'sourceUnchecked';

export interface NormalizedEvidence {
	views: EvidenceView[];
	/** C5's rule: non-null exactly when nothing stronger than embedding similarity or the
	 * GM's own instruction backs this candidate, which is what forces the popover open. */
	caveat: EvidenceCaveat | null;
}

export function normalizeEvidence(trigger: string, evidence: unknown): NormalizedEvidence {
	if (trigger === 'import') {
		if (!isImportEvidence(evidence)) return { views: [], caveat: null };
		const { view, weak } = viewForImportEvidence(evidence);
		return { views: [view], caveat: weak ? 'similarEntry' : null };
	}

	// A played session's near name holds its quotes under `items`, beside the question (LOR-1321).
	const listed = (evidence as { items?: unknown } | null)?.items ?? evidence;
	if (!Array.isArray(listed)) return { views: [], caveat: null };
	const items = listed.filter(isCandidateEvidence);
	if (items.length === 0) return { views: [], caveat: null };

	const views = items.map(viewForCandidateEvidence);
	// A quote of a source Canonry holds no copy of cannot be checked against anything, and the card
	// says so beside any other evidence too: a real sentence of the canon next to it must not lend
	// it the look of one.
	if (items.some((item) => item.kind === 'source_quote' && !item.verified)) {
		return { views, caveat: 'sourceUnchecked' };
	}
	// A relation, a mention or a sentence of an entry is a real channel through canon, and so is
	// a source quote Canonry checked; anything else is not, however many items of it there are.
	const linked = items.some(
		(item) =>
			item.kind === 'relation' ||
			item.kind === 'mention' ||
			item.kind === 'entry_quote' ||
			item.kind === 'source_quote'
	);
	if (linked) return { views, caveat: null };
	const instructed = items.some((item) => item.kind === 'instruction');
	return { views, caveat: instructed ? 'instructionOnly' : 'embeddingOnly' };
}
