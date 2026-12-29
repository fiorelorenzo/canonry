/**
 * What ties each candidate of a plan to the edit (LOR-1978). The planner was given names and the
 * new sentence alone, so it could not tell an entry the edit makes wrong from one that is merely
 * connected, and it wrote a reason for either. Here each candidate comes with the sentences of
 * its own text that the edit can make wrong and with the claims that tie it to the edited entry,
 * and an entry the edit cannot concern never reaches the model. What is sent of each is bounded,
 * and so is how many are: a plan is one call at one price, however much the world holds.
 */
import { fenceSafeSentences, isDeterminer, jaccard, tokenize, withoutArticle } from '@canonry/lang';
import { namesEntityIn } from './candidates.js';
import type { FactChange } from './diff.js';

export interface GroundCandidate {
	entityId: string;
	name: string;
	aliases: string[];
	body: string;
	/** The claims that join it to the edited entry directly, as "A employs B". */
	ties: string[];
}

export interface Grounded {
	entityId: string;
	name: string;
	ties: string[];
	/** Sentences of its own text that name the edited entry, or say what the edit replaced. */
	sentences: string[];
	/** Its first sentence, to tell what it is when `sentences` does not. */
	opening: string | null;
}

/** An entry is shown at most this many of its own sentences, and this many claims. */
const MAX_SENTENCES = 3;
const MAX_TIES = 5;
/** A sentence is cut to this many characters around the name it was picked for: a passage with
 * no full stop can be a whole entry. */
export const MAX_EXCERPT_CHARS = 1000;
/** A plan asks about this many entries at most, the most tied first. It bounds what one plan
 * sends, and keeps the answer's schema under the size the provider refuses: 177 entries did. */
export const MAX_PLAN_CANDIDATES = 80;
/** Word overlap above which a sentence says what a replaced one said. */
const SAME_SENTENCE = 0.5;

/** The words of a name an entry may be called by on its own: "Sennah" for "Mother Sennah". */
function nameWords(name: string): string[] {
	const words = withoutArticle(name).split(/\s+/);
	if (words.length < 2) return [];
	return words.filter((word) => /^\p{Lu}\p{L}{3,}$/u.test(word) && !isDeterminer(word));
}

const namesAny = (text: string, names: readonly string[]) =>
	names.some((name) => namesEntityIn(text, name));

/** `text`, or `chars` of it around `at`, marked where it was cut. */
export function clipped(text: string, at: number, chars: number): string {
	if (text.length <= chars) return text;
	const from = Math.max(0, Math.min(at - Math.floor(chars / 2), text.length - chars));
	const cut = text.slice(from, from + chars);
	return `${from > 0 ? '…' : ''}${cut}${from + chars < text.length ? '…' : ''}`;
}

/** Where a sentence says the first of these names, or its start. */
function namedAt(sentence: string, names: readonly string[]): number {
	const text = sentence.toLowerCase();
	const found = names.map((name) => text.indexOf(name.toLowerCase())).filter((at) => at >= 0);
	return found.length === 0 ? 0 : Math.min(...found);
}

/** Whether this change writes the entry's name where it was not, or takes it out. */
function renames(change: FactChange, names: readonly string[]): boolean {
	const now = namesAny(change.statement, names);
	return change.previousStatement === undefined
		? now
		: now !== namesAny(change.previousStatement, names);
}

/** Past this many pairs of words the two sentences are not compared word by word. */
const MAX_WORD_PAIRS = 1_000_000;

/** The words a changed sentence lost and gained, in order: what is actually different. */
export function wordsChanged(
	before: string,
	after: string
): { removed: string[]; added: string[] } {
	const was = before.split(/\s+/).filter(Boolean);
	const is = after.split(/\s+/).filter(Boolean);
	// What both begin and end with is left out of the table, which grows with their product.
	let head = 0;
	while (head < was.length && head < is.length && was[head] === is[head]) head++;
	let tail = 0;
	while (
		tail < was.length - head &&
		tail < is.length - head &&
		was[was.length - 1 - tail] === is[is.length - 1 - tail]
	) {
		tail++;
	}
	const old = was.slice(head, was.length - tail);
	const now = is.slice(head, is.length - tail);
	if (old.length * now.length > MAX_WORD_PAIRS) {
		return { removed: [old.join(' ')], added: [now.join(' ')] };
	}
	const table = Array.from({ length: old.length + 1 }, () =>
		new Array<number>(now.length + 1).fill(0)
	);
	for (let i = old.length - 1; i >= 0; i--) {
		for (let j = now.length - 1; j >= 0; j--) {
			table[i]![j] =
				old[i] === now[j]
					? table[i + 1]![j + 1]! + 1
					: Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
		}
	}
	const removed: string[] = [];
	const added: string[] = [];
	let run: [string[], string[]] = [[], []];
	const flush = () => {
		if (run[0].length > 0) removed.push(run[0].join(' '));
		if (run[1].length > 0) added.push(run[1].join(' '));
		run = [[], []];
	};
	for (let i = 0, j = 0; i < old.length || j < now.length;) {
		if (i < old.length && j < now.length && old[i] === now[j]) {
			flush();
			i++;
			j++;
		} else if (j >= now.length || (i < old.length && table[i + 1]![j]! >= table[i]![j + 1]!)) {
			run[0].push(old[i++]!);
		} else {
			run[1].push(now[j++]!);
		}
	}
	flush();
	return { removed, added };
}

/**
 * The candidates the edit can concern: those a claim joins to the edited entry, those whose own
 * text speaks of it or of what it replaced, and those the edit starts or stops naming. Being
 * named in a part of a sentence that did not change, or being two claims away, is not enough.
 * Of more than `MAX_PLAN_CANDIDATES`, the most tied are kept, in the order they came: those the
 * edit starts or stops naming, then those that say what it replaced, then by claims and by
 * sentences naming the edited entry. `leftOut` counts the others.
 */
export function groundCandidates(
	edited: { name: string; aliases: readonly string[] },
	diff: readonly FactChange[],
	candidates: readonly GroundCandidate[]
): { grounded: Grounded[]; leftOut: number } {
	const editedNames = [edited.name, ...edited.aliases].filter((name) => name.trim().length > 0);
	const called = [...editedNames, ...editedNames.flatMap(nameWords)];
	const replaced = diff.flatMap((change) => {
		const old = change.kind === 'removed' ? change.statement : change.previousStatement;
		return old === undefined ? [] : [tokenize(old)];
	});

	const tied = candidates.flatMap((candidate) => {
		const all = fenceSafeSentences(candidate.body);
		const speaking = all
			.map((sentence) => {
				const words = tokenize(sentence);
				const same = Math.max(0, ...replaced.map((old) => jaccard(old, words)));
				const score = same >= SAME_SENTENCE ? 1 + same : namesAny(sentence, called) ? 1 : 0;
				return { sentence, score };
			})
			.filter(({ score }) => score > 0)
			.sort((a, b) => b.score - a.score);
		const names = [candidate.name, ...candidate.aliases].filter((name) => name.trim().length > 0);
		const named = diff.some((change) => renames(change, names));
		if (speaking.length === 0 && candidate.ties.length === 0 && !named) return [];
		return [
			{
				strength: [
					Number(named),
					Number((speaking[0]?.score ?? 0) > 1),
					candidate.ties.length,
					speaking.length
				],
				entry: {
					entityId: candidate.entityId,
					name: candidate.name,
					ties: candidate.ties.slice(0, MAX_TIES),
					sentences: speaking
						.slice(0, MAX_SENTENCES)
						.map(({ sentence }) => clipped(sentence, namedAt(sentence, called), MAX_EXCERPT_CHARS)),
					opening: all[0] === undefined ? null : clipped(all[0], 0, MAX_EXCERPT_CHARS)
				}
			}
		];
	});

	if (tied.length <= MAX_PLAN_CANDIDATES) {
		return { grounded: tied.map(({ entry }) => entry), leftOut: 0 };
	}
	const strongest = new Set(
		tied
			.toSorted((a, b) => {
				const at = a.strength.findIndex((value, i) => value !== b.strength[i]);
				return at < 0 ? 0 : b.strength[at]! - a.strength[at]!;
			})
			.slice(0, MAX_PLAN_CANDIDATES)
	);
	return {
		grounded: tied.filter((one) => strongest.has(one)).map(({ entry }) => entry),
		leftOut: tied.length - MAX_PLAN_CANDIDATES
	};
}
