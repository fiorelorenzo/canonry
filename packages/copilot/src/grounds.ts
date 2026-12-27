/**
 * What ties each candidate of a plan to the edit (LOR-1978). The planner was given names and the
 * new sentence alone, so it could not tell an entry the edit makes wrong from one that is merely
 * connected, and it wrote a reason for either. Here each candidate comes with the sentences of
 * its own text that the edit can make wrong and with the claims that tie it to the edited entry,
 * and an entry the edit cannot concern never reaches the model.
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

/** An entry is shown at most this many of its own sentences. */
const MAX_SENTENCES = 3;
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

/** Whether this change writes the entry's name where it was not, or takes it out. */
function renames(change: FactChange, names: readonly string[]): boolean {
	const now = namesAny(change.statement, names);
	return change.previousStatement === undefined
		? now
		: now !== namesAny(change.previousStatement, names);
}

/** The words a changed sentence lost and gained, in order: what is actually different. */
export function wordsChanged(
	before: string,
	after: string
): { removed: string[]; added: string[] } {
	const was = before.split(/\s+/).filter(Boolean);
	const is = after.split(/\s+/).filter(Boolean);
	const table = Array.from({ length: was.length + 1 }, () =>
		new Array<number>(is.length + 1).fill(0)
	);
	for (let i = was.length - 1; i >= 0; i--) {
		for (let j = is.length - 1; j >= 0; j--) {
			table[i]![j] =
				was[i] === is[j]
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
	for (let i = 0, j = 0; i < was.length || j < is.length;) {
		if (i < was.length && j < is.length && was[i] === is[j]) {
			flush();
			i++;
			j++;
		} else if (j >= is.length || (i < was.length && table[i + 1]![j]! >= table[i]![j + 1]!)) {
			run[0].push(was[i++]!);
		} else {
			run[1].push(is[j++]!);
		}
	}
	flush();
	return { removed, added };
}

/** The candidates the edit can concern: those a claim joins to the edited entry, those whose
 * own text speaks of it or of what it replaced, and those the edit starts or stops naming.
 * Being named in a part of a sentence that did not change, or being two claims away, is not
 * enough. */
export function groundCandidates(
	edited: { name: string; aliases: readonly string[] },
	diff: readonly FactChange[],
	candidates: readonly GroundCandidate[]
): Grounded[] {
	const editedNames = [edited.name, ...edited.aliases].filter((name) => name.trim().length > 0);
	const called = [...editedNames, ...editedNames.flatMap(nameWords)];
	const replaced = diff.flatMap((change) => {
		const old = change.kind === 'removed' ? change.statement : change.previousStatement;
		return old === undefined ? [] : [tokenize(old)];
	});

	return candidates.flatMap((candidate) => {
		const all = fenceSafeSentences(candidate.body);
		const sentences = all
			.map((sentence) => {
				const words = tokenize(sentence);
				const same = Math.max(0, ...replaced.map((old) => jaccard(old, words)));
				const score = same >= SAME_SENTENCE ? 1 + same : namesAny(sentence, called) ? 1 : 0;
				return { sentence, score };
			})
			.filter(({ score }) => score > 0)
			.sort((a, b) => b.score - a.score)
			.slice(0, MAX_SENTENCES)
			.map(({ sentence }) => sentence);
		const names = [candidate.name, ...candidate.aliases].filter((name) => name.trim().length > 0);
		const concerned =
			sentences.length > 0 ||
			candidate.ties.length > 0 ||
			diff.some((change) => renames(change, names));
		if (!concerned) return [];
		return [
			{
				entityId: candidate.entityId,
				name: candidate.name,
				ties: candidate.ties,
				sentences,
				opening: all[0] ?? null
			}
		];
	});
}
