/**
 * Semantic diff of an edit (issue #48, SPEC.md §5.1 step 1): "which facts were added,
 * removed, changed."
 *
 * Deterministic, sentence-level text diff - no model call. Nothing in `operation_price`
 * prices this step (only `propagate.plan` and `propagate.diff` do, per issue #52's model
 * routing), and SPEC.md §15 makes an unpriced chargeable call a defect, so this stays a
 * plain algorithm rather than an embedding or generation call. "Semantic" describes the
 * output granularity (one row per fact-sized sentence, not a line-level text diff), not
 * the technique: an LCS match at sentence level finds what is genuinely new or gone, and
 * a word-overlap heuristic turns a coincidental add+remove pair into a single "changed"
 * entry when they are clearly the same fact reworded.
 */
import { hiddenSentences, jaccard, openSentences, tokenize } from '@canonry/lang';

export type FactChangeKind = 'added' | 'removed' | 'changed';

export interface FactChange {
	kind: FactChangeKind;
	/** The current text: the new sentence for 'added'/'changed', the removed sentence for
	 * 'removed'. This is what candidate-finding (issue #49) scans for mentions and what a
	 * diff's evidence (issue #51) quotes as the source sentence. */
	statement: string;
	/** Only set for 'changed': the sentence this replaced. */
	previousStatement?: string;
	/** LOR-1979: a change inside a secret or a GM note. A writer of open text is not given it. */
	hidden?: boolean;
}

/** Below this word-overlap ratio, a removed and an added sentence are treated as an
 * unrelated deletion plus an unrelated addition rather than one edited fact. */
const CHANGE_SIMILARITY_THRESHOLD = 0.4;

interface LcsResult {
	keptOld: Set<number>;
	keptNew: Set<number>;
}

/** Longest common subsequence over sentence arrays (exact text match per sentence), so
 * everything genuinely unchanged - including a sentence that also happens to occur
 * elsewhere in the body - never shows up as a fact change. */
function lcs(oldSentences: string[], newSentences: string[]): LcsResult {
	const n = oldSentences.length;
	const m = newSentences.length;
	const table: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
	for (let i = n - 1; i >= 0; i--) {
		for (let j = m - 1; j >= 0; j--) {
			table[i]![j] =
				oldSentences[i] === newSentences[j]
					? table[i + 1]![j + 1]! + 1
					: Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
		}
	}

	const keptOld = new Set<number>();
	const keptNew = new Set<number>();
	let i = 0;
	let j = 0;
	while (i < n && j < m) {
		if (oldSentences[i] === newSentences[j]) {
			keptOld.add(i);
			keptNew.add(j);
			i++;
			j++;
		} else if (table[i + 1]![j]! >= table[i]![j + 1]!) {
			i++;
		} else {
			j++;
		}
	}
	return { keptOld, keptNew };
}

/** Which facts an edit added, removed and changed (issue #48). The open text and the secrets
 * are compared apart, so a change never pairs a sentence of one with a sentence of the other,
 * and the secrets' changes come last, marked `hidden`. A sentence moved into a secret is a
 * secret added, not an open one removed, and one moved out of it is the other way round. */
export function semanticDiff(oldBody: string, newBody: string): FactChange[] {
	const was = { open: openSentences(oldBody), hidden: hiddenSentences(oldBody) };
	const is = { open: openSentences(newBody), hidden: hiddenSentences(newBody) };
	const nowHidden = new Set(is.hidden);
	const nowOpen = new Set(is.open);
	return [
		...sentenceChanges(was.open, is.open).filter(
			(change) => change.kind !== 'removed' || !nowHidden.has(change.statement)
		),
		...sentenceChanges(was.hidden, is.hidden)
			.filter((change) => change.kind !== 'removed' || !nowOpen.has(change.statement))
			.map((change) => ({ ...change, hidden: true }))
	];
}

/** Sentence order in the output follows the new body's reading order for added/changed
 * entries, with pure removals appended at the end in their original order. */
function sentenceChanges(oldSentences: string[], newSentences: string[]): FactChange[] {
	const { keptOld, keptNew } = lcs(oldSentences, newSentences);

	const removedIndices = oldSentences.map((_, i) => i).filter((i) => !keptOld.has(i));
	const addedIndices = newSentences.map((_, j) => j).filter((j) => !keptNew.has(j));

	// Greedily pair the best-matching removed/added sentences above the similarity floor,
	// highest similarity first, so a clean rewrite pairs before a coincidental partial
	// overlap steals its match.
	const candidates: Array<{ oldIdx: number; newIdx: number; score: number }> = [];
	for (const oldIdx of removedIndices) {
		const oldTokens = tokenize(oldSentences[oldIdx]!);
		for (const newIdx of addedIndices) {
			const score = jaccard(oldTokens, tokenize(newSentences[newIdx]!));
			if (score >= CHANGE_SIMILARITY_THRESHOLD) candidates.push({ oldIdx, newIdx, score });
		}
	}
	candidates.sort((a, b) => b.score - a.score);

	const pairedOld = new Map<number, number>(); // oldIdx -> newIdx
	const pairedNew = new Set<number>();
	for (const candidate of candidates) {
		if (pairedOld.has(candidate.oldIdx) || pairedNew.has(candidate.newIdx)) continue;
		pairedOld.set(candidate.oldIdx, candidate.newIdx);
		pairedNew.add(candidate.newIdx);
	}

	const changes: FactChange[] = [];
	const newIdxToOldIdx = new Map<number, number>();
	for (const [oldIdx, newIdx] of pairedOld) newIdxToOldIdx.set(newIdx, oldIdx);

	for (const newIdx of addedIndices) {
		const oldIdx = newIdxToOldIdx.get(newIdx);
		if (oldIdx !== undefined) {
			changes.push({
				kind: 'changed',
				statement: newSentences[newIdx]!,
				previousStatement: oldSentences[oldIdx]!
			});
		} else {
			changes.push({ kind: 'added', statement: newSentences[newIdx]! });
		}
	}
	for (const oldIdx of removedIndices) {
		if (!pairedOld.has(oldIdx)) changes.push({ kind: 'removed', statement: oldSentences[oldIdx]! });
	}

	return changes;
}

/** The text an edit added or changed, as it reads now. */
export const freshStatements = (diff: readonly FactChange[]): string[] =>
	diff
		.filter((change) => change.kind === 'added' || change.kind === 'changed')
		.map((change) => change.statement);
