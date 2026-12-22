/**
 * Who wrote each sentence of an entry, told from its revisions: a reading is made only from the
 * GM's own text (SPEC §3). Pure, because it runs over the whole history on every read, inside
 * the web process.
 */
import { fenceSafeSentences, nameKey, sentenceKey, type SentenceSpan } from '@canonry/lang';

const LINK = /\[\[([^\]\n]+)\]\]/g;

export interface AuthoredRevision {
	id: string;
	body: string;
	authorKind: 'human' | 'ai_accepted';
}

/** What a sentence's words say, however often the sentence comes round. */
interface Words {
	key: string;
	/** The sentence with its link targets left out. */
	shape: string;
	/** Each link as written, and the entry it names when it names exactly one. */
	links: { written: string; entry: string | null }[];
}

/** One sentence of a revision, and whether it is the GM's. */
interface Authored {
	words: Words;
	gm: boolean;
}

/** Whether two sentences of one shape link the same things. `unsure` when a target that differs
 * names no entry or several, a renamed entry's old name included. */
function sameLinks(now: Words, was: Words): 'yes' | 'unsure' | 'no' {
	if (now.links.length !== was.links.length) return 'no';
	let answer: 'yes' | 'unsure' = 'yes';
	for (let at = 0; at < now.links.length; at++) {
		const a = now.links[at]!;
		const b = was.links[at]!;
		if (a.written === b.written || (a.entry !== null && a.entry === b.entry)) continue;
		if (a.entry !== null && b.entry !== null) return 'no';
		answer = 'unsure';
	}
	return answer;
}

function groupBy(sentences: Authored[], of: (words: Words) => string): Map<string, Authored[]> {
	const groups = new Map<string, Authored[]>();
	for (const sentence of sentences) {
		const at = of(sentence.words);
		(groups.get(at) ?? groups.set(at, []).get(at)!).push(sentence);
	}
	return groups;
}

/**
 * Says who wrote each sentence of a revision, given the revision before it and the sentences that
 * had left the entry by then (`gone`, by shape, the last to leave first). A sentence carried over,
 * or brought back, keeps its author: a restored version is nobody's new writing. A link counts as
 * the entry it names, so that a save which rewrites `[[an alias]]` to the entry's name changes
 * nobody's. Where that cannot be told, the GM is given no sentence that was not the GM's already,
 * and an accepted proposal's change is its own.
 */
function attribute(
	now: Authored[],
	previous: Authored[],
	gone: Map<string, Authored[]>,
	byGm: boolean
): void {
	// The unchanged ones first, so that a new twin of a sentence cannot take its author.
	const same = groupBy(previous, (words) => words.key);
	const taken = new Set<Authored>();
	const changed = now.filter((sentence) => {
		const was = same.get(sentence.words.key)?.shift();
		if (was) {
			sentence.gm = was.gm;
			taken.add(was);
		}
		return !was;
	});
	// In the order they stood, so that of two that fit the earlier one is taken first.
	const left = groupBy(
		previous.filter((sentence) => !taken.has(sentence)),
		(words) => words.shape
	);
	const open = new Set(changed);
	const carry = (
		from: Map<string, Authored[]>,
		answer: 'yes' | 'unsure',
		gm: (was: Authored) => boolean
	) => {
		for (const sentence of open) {
			const candidates = from.get(sentence.words.shape);
			const at =
				candidates?.findIndex((was) => sameLinks(sentence.words, was.words) === answer) ?? -1;
			if (at < 0) continue;
			sentence.gm = gm(candidates!.splice(at, 1)[0]!);
			open.delete(sentence);
		}
	};
	for (const from of [left, gone]) {
		carry(from, 'yes', (was) => was.gm);
		carry(from, 'unsure', (was) => was.gm && byGm);
	}
	for (const sentence of open) sentence.gm = byGm;

	// What this revision took out.
	for (const [shape, sentences] of left) {
		if (sentences.length > 0) gone.set(shape, [...sentences, ...(gone.get(shape) ?? [])]);
	}
}

/**
 * The sentences of `spans` that the GM wrote: each is attributed to the revision that first
 * brought it into the entry, so a sentence an accepted proposal introduced stays its, however
 * often the GM saves around it, takes it out or brings it back, until the GM edits it. `spans` are the readable sentences of the revision
 * `revisionId`, and `history` the entry's revisions, oldest first, up to it at least.
 * `entryNamed` answers the one entry a link target names, or null.
 */
export function gmSentences(
	history: readonly AuthoredRevision[],
	revisionId: string,
	spans: readonly SentenceSpan[],
	entryNamed: (written: string) => string | null
): SentenceSpan[] {
	// By the sentence as split: nearly all of a revision's are the last one's.
	const known = new Map<string, Words>();
	const wordsOf = (sentence: string): Words => {
		let words = known.get(sentence);
		if (!words) {
			const key = sentenceKey(sentence);
			words = {
				key,
				shape: key.replace(LINK, '[[]]'),
				links: Array.from(key.matchAll(LINK), (match) => ({
					written: nameKey(match[1]!),
					entry: entryNamed(match[1]!)
				}))
			};
			known.set(sentence, words);
		}
		return words;
	};

	let previous: Authored[] = [];
	const gone = new Map<string, Authored[]>();
	let previousBody: string | null = null;
	for (const row of history) {
		const last = row.id === revisionId;
		// A save that left the body alone (an alias, say) moves nobody's authorship.
		if (!last && row.body === previousBody) continue;
		// Only the last one's sentences have to line up with `spans`: the others need their words
		// and not where they stand, which is what costs.
		const sentences = last
			? spans.map((span) => span.text)
			: fenceSafeSentences(row.body).filter((sentence) => !sentence.startsWith('#'));
		const now = sentences.map((sentence): Authored => ({ words: wordsOf(sentence), gm: false }));
		attribute(now, previous, gone, row.authorKind === 'human');
		if (last) return spans.filter((_, at) => now[at]!.gm);
		previous = now;
		previousBody = row.body;
	}
	throw new Error(`gmSentences: revision ${revisionId} is not in the history`);
}
