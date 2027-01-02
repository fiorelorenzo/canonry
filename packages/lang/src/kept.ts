// LOR-1979, guardrail 6: what a model drafts from a secret stays in a secret. A model is never
// trusted to keep the fence itself. A writer of open text is given none of the fenced text
// (`maskSecretBlocks`), and what was written is then checked here, with no model: the save path
// refuses an open sentence that says a fenced one again, and a draft whose writer did read fenced
// text keeps its addition to the GM when nothing open accounts for it.

import { withoutArticle } from './aliases.js';
import { functionWords } from './function-words.js';
import { LOCALES } from './locale.js';
import { stripMentionSyntax } from './mentions.js';
import { splitSecretBlocks } from './secret-blocks.js';
import { sentenceSpans, splitIntoSentences, type SentenceSpan } from './sentences.js';

const HEADING = /^#{1,6}\s/;

function sentencesOf(body: string, gmOnly: boolean, hidden: boolean): string[] {
	return splitSecretBlocks(body)
		.filter((segment) => (gmOnly || segment.kind !== 'body') === hidden)
		.flatMap((segment) => splitIntoSentences(segment.text));
}

/** The sentences of `body` players are never shown. `gmOnly` is an entry for the GM alone. */
export const hiddenSentences = (body: string, gmOnly = false): string[] =>
	sentencesOf(body, gmOnly, true);

/** The sentences of `body` players may be shown once it is revealed. */
export const openSentences = (body: string, gmOnly = false): string[] =>
	sentencesOf(body, gmOnly, false);

/** `text` as a secret block. A line of it that would close the block early is escaped. */
export function inSecret(text: string): string {
	return `:::secret\n${text.trim().replace(/^([ \t]*):::/gm, '$1\\:::')}\n:::`;
}

/** `body` with each of `blocks` after it, in one secret block. Nothing to add leaves it alone. */
export function withSecret(body: string, blocks: readonly string[]): string {
	const added = blocks.map((block) => block.trim()).filter(Boolean);
	if (added.length === 0) return body;
	const start = body.trimEnd();
	return `${start}${start === '' ? '' : '\n\n'}${inSecret(added.join('\n\n'))}`;
}

const words = new Set(LOCALES.flatMap((locale) => functionWords(locale)).map((word) => fold(word)));

function fold(text: string): string {
	return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** How long a stem is: enough to tell words apart, short enough that a plural or a tense of one
 * is the same word, in either language. */
const STEM = 5;

/** The words of `text` that carry meaning, cut to their stems. */
function stems(text: string): Set<string> {
	const found = new Set<string>();
	for (const word of fold(stripMentionSyntax(text)).match(/[\p{L}\p{N}]+/gu) ?? []) {
		if (word.length > 2 && !words.has(word)) found.add(word.slice(0, STEM));
	}
	return found;
}

function shareIn(of: ReadonlySet<string>, inside: ReadonlySet<string>): number {
	if (of.size === 0) return 0;
	let shared = 0;
	for (const stem of of) if (inside.has(stem)) shared++;
	return shared / of.size;
}

const plain = (text: string): string =>
	fold(stripMentionSyntax(text))
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim();

/** How much of a fenced sentence's words another sentence has to carry to say it again. */
const SAID = 0.75;
/** How much of an added sentence's words one open sentence has to carry to account for it. */
const ACCOUNTED = 0.6;

interface Read {
	plain: string;
	stems: Set<string>;
}

const read = (sentence: string): Read => ({ plain: plain(sentence), stems: stems(sentence) });

/** Whether `said` says `fact` again. */
function says(said: Read, fact: Read): boolean {
	// Two or three words are too few for a share of them to mean anything: only the words as
	// they were written.
	if (fact.stems.size < 4) return ` ${said.plain} `.includes(` ${fact.plain} `);
	return shareIn(fact.stems, said.stems) >= SAID;
}

/** Whether every sentence `before` had is still a sentence of `after`, word for word, the open
 * ones open and the hidden ones hidden: what an edit asked only to add has to do (LOR-1976).
 * Linking a name is not a change of its words. */
export function keepsAll(before: string, after: string): boolean {
	const words = (sentence: string) => stripMentionSyntax(sentence).replace(/\s+/g, ' ').trim();
	// An item of a list or a row of a table is a line of its own, full stop or not.
	const spaced = (body: string) => body.replace(/\n(?=[ \t]*(?:[-*+|]|\d+[.)])[ \t])/g, '\n\n');
	return [openSentences, hiddenSentences].every((sentences) => {
		const now = new Set(sentences(spaced(after)).map(words));
		return sentences(spaced(before)).every((sentence) => now.has(words(sentence)));
	});
}

/** A sentence of the world players are never shown, and the entry that holds it. */
export interface HiddenSentence {
	entryId: string;
	sentence: string;
}

export interface NamedEntry {
	id: string;
	/** Its name and its aliases. */
	names: readonly string[];
}

/** The ids of the entries `text` names, by a name or one of its aliases, with or without the
 * article. */
function namedIn(text: string, entries: readonly NamedEntry[]): Set<string> {
	const written = ` ${plain(text)} `;
	const found = new Set<string>();
	for (const entry of entries) {
		for (const name of entry.names) {
			const bare = withoutArticle(name);
			const forms = bare !== name && /^\p{Lu}/u.test(bare) ? [name, bare] : [name];
			if (forms.some((form) => plain(form) !== '' && written.includes(` ${plain(form)} `))) {
				found.add(entry.id);
				break;
			}
		}
	}
	return found;
}

/** Whether `name` is in a sentence players are never shown and in none of the open ones: a name
 * only a secret knows. */
export function namedOnlyInSecret(
	name: string,
	hidden: readonly HiddenSentence[],
	open: readonly string[]
): boolean {
	const wanted = ` ${plain(name)} `;
	const has = (sentence: string) => ` ${plain(sentence)} `.includes(wanted);
	return wanted.trim() !== '' && hidden.some(({ sentence }) => has(sentence)) && !open.some(has);
}

export interface KeepInput {
	/** The entry's text as it stands, empty for a new one. */
	before: string;
	/** The text drafted for it. */
	after: string;
	/** The entry the draft is about, null for a new one. */
	entryId: string | null;
	hidden: readonly HiddenSentence[];
	/** The world's open sentences: a fenced sentence one of them says is no secret. Asked for
	 * only when the draft comes near a secret. */
	open: () => readonly string[];
	/** What the GM typed, which a sentence may be accounted for by. It opens no secret. */
	asked?: readonly string[];
	/** What the writer was given to read, when the host knows: a fenced sentence that is in none
	 * of it is one the writer never saw, so only saying it again keeps a draft. */
	given?: readonly string[];
	entries: readonly NamedEntry[];
	/** `stated`: the draft's writer read no fenced text, so only an addition that says a fenced
	 * sentence again is kept. `touched`: it did, so an addition about what a fenced sentence is
	 * about is kept too unless one open sentence accounts for it. */
	strictness: 'stated' | 'touched';
}

/** A sentence the draft added that was put under the entry's secrets. */
export interface KeptSentence {
	text: string;
	/** The open sentence the draft wrote it in place of, which the entry still says. */
	replaces: string | null;
}

export interface Kept {
	after: string;
	/** What was moved into a secret block, empty when the draft stands as it was. */
	kept: KeptSentence[];
}

/** How alike a removed and an added sentence are for one to be the other rewritten, as
 * `semanticDiff` pairs them. */
const REWRITTEN = 0.4;

/** Each open sentence the draft took out, beside the added one that most rewrites it. */
function rewrites(removed: readonly string[], added: readonly string[]): Map<string, string> {
	const pairs: { was: string; is: string; score: number }[] = [];
	const read = added.map((sentence) => ({ sentence, stems: stems(sentence) }));
	for (const was of removed) {
		const old = stems(was);
		for (const is of read) {
			const shared = shareIn(old, is.stems) * old.size;
			const score = shared / (old.size + is.stems.size - shared || 1);
			if (score >= REWRITTEN) pairs.push({ was, is: is.sentence, score });
		}
	}
	const found = new Map<string, string>();
	const taken = new Set<string>();
	for (const { was, is } of pairs.sort((a, b) => b.score - a.score)) {
		if (taken.has(was) || found.has(is)) continue;
		taken.add(was);
		found.set(is, was);
	}
	return found;
}

/**
 * The draft with its addition kept to the GM, when any sentence of it has to be: the entry's text
 * stays as it was, and everything the draft added follows it in one secret block. All of it or
 * none, because a sentence that leans on the one before it ("he takes their money") says the
 * secret without saying any of its words.
 */
export function keepHidden(input: KeepInput): Kept {
	const stands: Kept = { after: input.after, kept: [] };
	if (input.hidden.length === 0) return stands;
	// Whatever was not open before is added, a copy of the entry's own secret included.
	const wasOpen = openSentences(input.before);
	const had = new Set(wasOpen.map(plain));
	const added = openSentences(input.after).filter((sentence) => !had.has(plain(sentence)));
	if (added.length === 0) return stands;
	// A heading can state a secret as a sentence can; only its wording is not held against an
	// open one, being a title.
	const said = added.map((sentence) => ({ ...read(sentence), heading: HEADING.test(sentence) }));

	// The secrets the draft could be saying are found first, and only those are then looked for in
	// the open: comparing every secret with every open sentence would not end on a big world.
	const about = namedIn(added.join(' '), input.entries);
	const near = new Set(about);
	if (input.entryId !== null) near.add(input.entryId);
	const nearby = input.entries.filter((entry) => near.has(entry.id));
	const given = input.given === undefined ? null : ` ${input.given.map(plain).join(' ')} `;
	const candidates = input.hidden.flatMap((item) => {
		// A heading of a secret says nothing by itself.
		if (HEADING.test(item.sentence)) return [];
		const fact = read(item.sentence);
		const stated = said.some((sentence) => says(sentence, fact));
		let touched = false;
		if (
			!stated &&
			input.strictness === 'touched' &&
			(near.has(item.entryId) || namedIn(item.sentence, nearby).size > 0) &&
			(given === null || given.includes(` ${fact.plain} `))
		) {
			const subjects = namedIn(item.sentence, input.entries).add(item.entryId);
			let shared = 0;
			for (const id of about) if (subjects.has(id)) shared++;
			touched =
				(input.entryId !== null && subjects.has(input.entryId)) ||
				shared >= Math.min(2, subjects.size);
		}
		return stated || touched ? [{ fact, stated }] : [];
	});
	if (candidates.length === 0) return stands;

	const open = input.open().map(read);
	// A fenced sentence the world also says openly somewhere is no secret.
	const secrets = candidates.filter((item) => !open.some((other) => says(other, item.fact)));
	if (secrets.length === 0) return stands;
	if (!secrets.some((item) => item.stated)) {
		const sources = [...open, ...(input.asked ?? []).map(read)];
		const unaccounted = said.some(
			(sentence) =>
				!sentence.heading &&
				sentence.stems.size > 0 &&
				!sources.some((source) => shareIn(sentence.stems, source.stems) >= ACCOUNTED)
		);
		if (!unaccounted) return stands;
	}

	// A draft that only adds keeps what else it did to the text, such as a link. One that rewrote
	// or removed something is set aside, so nothing the entry said leaves it.
	const isOpen = new Set(openSentences(input.after).map(plain));
	const isHidden = new Set(hiddenSentences(input.after).map(plain));
	const wasHidden = hiddenSentences(input.before).map(plain);
	const removed = wasOpen.filter((sentence) => !isOpen.has(plain(sentence)));
	const onlyAdds = removed.length === 0 && wasHidden.every((sentence) => isHidden.has(sentence));
	const rewritten = rewrites(removed, added);
	// A copy of one of the entry's own secrets is already under them.
	const already = new Set(wasHidden);
	const kept = added
		.filter((sentence) => !already.has(plain(sentence)))
		.map((text) => ({ text, replaces: rewritten.get(text) ?? null }));
	const texts = kept.map((item) => item.text);
	if (onlyAdds) return { after: withSecret(without(input.after, had), texts), kept };
	const fenced = hiddenSentences(input.after).filter((sentence) => !already.has(plain(sentence)));
	return {
		after: withSecret(input.before, [...texts, ...fenced]),
		kept: [...kept, ...fenced.map((text) => ({ text, replaces: null }))]
	};
}

/** `body` with every open sentence that is not one of `had` cut out. */
function without(body: string, had: ReadonlySet<string>): string {
	let out = body;
	for (const span of sentenceSpans(body).reverse()) {
		if (span.block === 'body' && !had.has(plain(span.text))) {
			out = out.slice(0, span.start) + out.slice(span.end);
		}
	}
	return tidy(out);
}

const tidy = (body: string): string =>
	body
		.replace(/[ \t]+$/gm, '')
		.replace(/^:::(?:secret|gmnote)[ \t]*\n\s*^:::[ \t]*$/gm, '')
		.replace(/\n{3,}/g, '\n\n')
		.trim();

const OPENER = /^[ \t]*:::(?:secret|gmnote)[ \t]*$/gm;

/** `word` in either case: a pattern that also reads capital letters takes no `i` flag. */
const anyCase = (word: string) =>
	word.replace(/[a-z]/g, (letter) => `[${letter}${letter.toUpperCase()}]`);

/** A line the writer opened as a secret: "Segreto:", "SEGRETO,", "Solo GM:", "Secret:", "GM
 * only:", "GM only.", after any mark of a list, a quote or emphasis. The word is set off by a mark: "Secret
 * passages connect the towers" is a sentence like any other. */
const SECRET_OPENING = `[ \\t]*(?:>[ \\t]*)?(?:(?:[-*+]|\\d+[.)])[ \\t]+)?[*_]{0,2}(?:${anyCase(
	'segreto'
)}|${anyCase('solo')}[ \\t]+(?:${anyCase('per')}[ \\t]+(?:${anyCase('il')}[ \\t]+)?)?${anyCase(
	'gm'
)}|${anyCase('secret')}|${anyCase('gm')}[ \\t-]${anyCase('only')})(?=[*_]{0,2}(?:[ \\t]*(?:[:,;!]|\\.(?![\\p{L}\\p{N}]))|[ \\t]+[-\u2013\u2014]|[\u2013\u2014]))`;
const SECRET_LINE = new RegExp(`^${SECRET_OPENING}`, 'u');

/** Where one sentence ends for LOR-2085 that `splitIntoSentences` does not tell apart: before an
 * item of a list, before a line that calls itself a secret, and before a bracketed aside. */
const UNIT_BREAK = new RegExp(
	`\\n(?=[ \\t]*(?:[-*+|]|\\d+[.)])[ \\t])|\\n(?=${SECRET_OPENING})|(?<=[.!?])\\s+(?=\\()|(?<=[.!?][)\\]])\\s+(?=\\p{Lu})`,
	'gu'
);
/** A short capitalised word with a full stop ("Fr.", "Dr.") ends no sentence. */
const ABBREVIATION = /(?<!\p{L})\p{Lu}\p{Ll}{0,2}\.$/u;
/** The number of a list's item, which the splitter takes for a sentence of its own. */
const ITEM_NUMBER = /^[ \t]*\d+[.)]$/;

/** The sentences of `body` as they are kept or left open one by one (LOR-2085). */
function unitSpans(body: string): SentenceSpan[] {
	const units: SentenceSpan[] = [];
	const add = (start: number, end: number, block: SentenceSpan['block']) => {
		const last = units.at(-1);
		if (
			last?.block === block &&
			(ABBREVIATION.test(last.text) || ITEM_NUMBER.test(last.text)) &&
			/^[ \t]*$/.test(body.slice(last.end, start))
		) {
			start = units.pop()!.start;
		}
		units.push({ start, end, text: body.slice(start, end), block });
	};
	for (const span of sentenceSpans(body)) {
		let from = 0;
		for (const found of span.text.matchAll(UNIT_BREAK)) {
			const end = span.start + from + span.text.slice(from, found.index).trimEnd().length;
			add(span.start + from, end, span.block);
			from = found.index + found[0].length;
			from += span.text.slice(from).length - span.text.slice(from).trimStart().length;
		}
		add(span.start + from, span.end, span.block);
	}
	return units;
}

/** The open sentences on a line that calls itself a secret: marked whatever any model says. */
export const secretLines = (body: string): string[] =>
	unitSpans(body)
		.filter(
			(span) =>
				span.block === 'body' &&
				!HEADING.test(span.text) &&
				SECRET_LINE.test(body.slice(body.lastIndexOf('\n', span.start) + 1, span.end))
		)
		.map((span) => span.text);

/** The open sentences of `body` that may be kept from the players one by one. A heading stays
 * where it is. */
export const plotUnits = (body: string): string[] =>
	unitSpans(body)
		.filter((span) => span.block === 'body' && !HEADING.test(span.text))
		.map((span) => span.text);

/** Those of `sentences` that `body` still says in the open, word for word (LOR-2085). */
export function stillOpen(body: string, sentences: readonly string[]): string[] {
	const open = new Set(plotUnits(body).map(plain));
	return [...new Set(sentences)].filter((one) => open.has(plain(one)));
}

/** Whether `text`, a sentence or a line as a screen shows it, says one of those pointed at. */
export function pointsAt(text: string, sentences: readonly string[]): boolean {
	const said = plain(text);
	if (!said || /^\d+$/.test(said)) return false;
	return sentences.some((one) => {
		const at = plain(one);
		return ` ${said} `.includes(` ${at} `) || ` ${at} `.includes(` ${said} `);
	});
}

/** `text` cut from inside a nested list, its items moved back to the margin: a block stands
 * between them and their parent, and an indented line on its own reads as code. */
function outdent(text: string): string {
	const indent = /^([ \t]+)(?:[-*+]|\d+[.)])[ \t]/.exec(text)?.[1];
	if (!indent) return text;
	const lines = text.split('\n');
	const end = lines.findIndex((line) => line.trim() !== '' && !line.startsWith(indent));
	return lines
		.map((line, at) => (end !== -1 && at >= end ? line : line.slice(indent.length)))
		.join('\n');
}

/** LOR-2085: `body` with each of its `plotUnits` that is one of `plot` put under a secret where
 * it stands, so the text keeps its order: what the GM asks for about sentences they have read. A
 * row of a table goes after the text instead, since a block would cut the table in two. */
export function keepPlot(body: string, plot: readonly string[]): string {
	const wanted = new Set(plot.map(plain));
	const moved = unitSpans(body).filter(
		(span) => span.block === 'body' && !HEADING.test(span.text) && wanted.has(plain(span.text))
	);
	if (moved.length === 0) return body;
	const hidden = new Set(
		unitSpans(body)
			.filter((span) => span.block !== 'body')
			.map((span) => plain(span.text))
	);
	/** A stretch to cut out, and whether a block takes its place. */
	const cuts: { start: number; end: number; keep: boolean }[] = [];
	const rows: string[] = [];
	for (const span of moved) {
		const known = hidden.has(plain(span.text));
		const row = span.text.startsWith('|');
		if (row && !known) rows.push(span.text);
		const keep = !known && !row;
		const last = cuts.at(-1);
		if (keep && last?.keep && body.slice(last.end, span.start).trim() === '') last.end = span.end;
		else cuts.push({ start: span.start, end: span.end, keep });
	}
	let out = body;
	for (const { start, end, keep } of cuts.toReversed()) {
		let before = out.slice(0, start);
		let after = out.slice(end);
		if (keep) {
			// What followed on the same line starts the next one; a later line keeps its own indent.
			const rest = outdent(after.replace(/^[ \t]+(?=\S)/, '').replace(/^(?:[ \t]*\n)+/, ''));
			out = [before.trimEnd(), inSecret(out.slice(start, end)), rest].filter(Boolean).join('\n\n');
			continue;
		}
		// The space that set a moved sentence apart goes with it.
		if (/(^|\n)$/.test(before)) after = after.replace(/^[ \t]+/, '');
		else if (/^([ \t\n]|$)/.test(after)) before = before.replace(/[ \t]+$/, '');
		out = before + after;
	}
	return withSecret(tidy(out), rows);
}

/**
 * `after` with the kept sentences written in the open: what the GM asks for on purpose, about
 * sentences they have read. Each leaves its secret block, and one that rewrote an open sentence
 * takes that one's place. Nothing else of a block moves.
 */
export function openKept(after: string, kept: readonly KeptSentence[]): string {
	let body = after;
	for (const { text, replaces } of kept) {
		// The last of the copies: what was kept is written after what the entry had.
		const fenced = sentenceSpans(body).findLast(
			(span) => span.block !== 'body' && plain(span.text) === plain(text)
		);
		if (!fenced) continue;
		body = body.slice(0, fenced.start) + body.slice(fenced.end);
		const old =
			replaces === null
				? undefined
				: sentenceSpans(body).find(
						(span) => span.block === 'body' && plain(span.text) === plain(replaces)
					);
		if (old) {
			body = body.slice(0, old.start) + text + body.slice(old.end);
			continue;
		}
		// Before the block it was in, after what was opened from it already.
		const opener = [...body.slice(0, fenced.start).matchAll(OPENER)].at(-1)!.index;
		body = `${body.slice(0, opener)}${text}\n\n${body.slice(opener)}`;
	}
	return tidy(body);
}

/** Whether a sentence of `text` says mostly what none of `sources` says: what decides that a
 * draft was made up, whatever its writer called it (LOR-2278). */
export function saysBeyond(text: string, sources: readonly string[]): boolean {
	const said = new Set(sources.flatMap((source) => [...stems(source)]));
	return splitIntoSentences(text).some((sentence) => {
		const words = stems(sentence);
		return words.size > 2 && shareIn(words, said) < ACCOUNTED / 2;
	});
}
