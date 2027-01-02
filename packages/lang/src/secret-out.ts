// LOR-2289: the secret sentences a GM can give the players one at a time, and the text each one
// leaves behind. A sentence leaves the hidden part by splitting it: what stood before and after
// it goes into secret blocks of its own, so no mark has to hold it any longer. Listing them is
// one pass over the text; whether one can be opened is asked of the one pressed.
import { revealParts } from './partial.js';
import {
	asSecretBlock,
	saysSomething,
	splitFences,
	unitSpans,
	withoutOpening,
	writtenRanges,
	type Unit
} from './secret-blocks.js';

export interface SecretSentence {
	/** As players will read it, without a list or quote mark. */
	text: string;
	/** Where the sentence stands in the entry as it is. */
	from: number;
}

/** A stretch that is hidden: what is in it, and what of the text it stands on. */
interface Hidden {
	from: number;
	to: number;
	/** The block with its two fences, or the stretch itself where no fence holds it. */
	outer: [number, number];
}

/** A sentence of a stretch that can be given: where it stands, and what it will read. */
interface Candidate extends SecretSentence {
	to: number;
	opened: string;
	stretch: Hidden;
}

const LIST_MARKS = /^[ \t]*(?:(?:[-*+]|\d+[.)])[ \t]+)?/;
const QUOTE_MARKS = /^[ \t]*(?:>[ \t]*)+/gm;
const ROW = /^[ \t]*\|/;
const CODE = /^[ \t]*(?:```|~~~)/;
const BLANK_LINES = /^(?:[ \t\r]*\n)+/;
const CLOSER = /\n[ \t]*:::[ \t]*(?=\r?\n|$)/y;

function hiddenStretches(body: string): Hidden[] {
	const found: Hidden[] = writtenRanges(body).map(([from, to]) => ({
		from,
		to,
		outer: [from, to]
	}));
	for (const segment of splitFences(body)) {
		if (segment.kind !== 'secret') continue;
		const opener = body.lastIndexOf('\n', segment.start - 2) + 1;
		CLOSER.lastIndex = segment.end;
		const closer = CLOSER.exec(body);
		const end = closer ? segment.end + closer[0].length : body.length;
		found.push({ from: segment.start, to: segment.end, outer: [opener, end] });
	}
	return found.sort((a, b) => a.from - b.from);
}

const count = (text: string, mark: RegExp): number => text.match(mark)?.length ?? 0;

/** The emphasis, code and mentions a run of units has opened, counted a unit at a time. */
function emphasis() {
	let bold = 0;
	let under = 0;
	let single = 0;
	let tick = 0;
	let mention = 0;
	return {
		/** Reads `text` and says whether something is still open. */
		read(text: string): boolean {
			const inline = text.replace(LIST_MARKS, '');
			bold += count(inline, /\*\*/g);
			under += count(inline, /__/g);
			single += count(inline.replace(/\*\*|__/g, ''), /\*/g);
			if (!CODE.test(inline)) tick += count(inline, /`/g);
			mention += count(inline, /\[\[/g) - count(inline, /\]\]/g);
			return [bold, under, single, tick].some((times) => times % 2 === 1) || mention !== 0;
		}
	};
}

const FENCE_LINE = /^[ \t]*(?:```|~~~).*$/gm;

/** `units` with each line that opens or closes a block of code as one of its own, so what follows
 * such a block is a sentence and not part of it. */
function atFences(body: string, units: readonly Unit[]): Unit[] {
	return units.flatMap((unit) => {
		const fences = [...unit.text.matchAll(FENCE_LINE)];
		if (fences.length === 0) return [unit];
		const pieces: Unit[] = [];
		let from = 0;
		const add = (to: number) => {
			const text = unit.text.slice(from, to).trim();
			if (text) {
				const start = unit.start + unit.text.indexOf(text, from);
				pieces.push({ ...unit, start, end: start + text.length, text });
			}
			from = to;
		};
		for (const fence of fences) {
			add(fence.index);
			add(fence.index + fence[0].length);
		}
		add(unit.text.length);
		return pieces;
	});
}

/** The units of one stretch, a table, a block of code or what stands in bold taken whole. */
function wholes(units: readonly Unit[]): { spans: [number, number][]; closed: boolean } {
	const spans: [number, number][] = [];
	/** The fence of the block of code being read. */
	let code = '';
	let row = false;
	let pending = false;
	let marks = emphasis();
	for (const { start, end, text } of units) {
		const isRow = ROW.test(text);
		if (code || pending || (isRow && row)) spans.at(-1)![1] = end;
		else {
			spans.push([start, end]);
			marks = emphasis();
		}
		const fence = CODE.exec(text)?.[0].trim();
		const fences = count(text, /```|~~~/g);
		if (code) code = fences % 2 ? '' : code;
		else if (fence && fences % 2) code = fence;
		row = isRow;
		const unclosed = !isRow && !fence && marks.read(text);
		pending = !code && unclosed;
	}
	return { spans, closed: !pending && !code };
}

/** `units`, in order, cut where `stretches` cut the text: those inside each. */
function within(units: readonly Unit[], stretches: readonly { from: number; to: number }[]) {
	let at = 0;
	return stretches.map(({ from, to }) => {
		while (at < units.length && units[at]!.start < from) at++;
		const first = at;
		while (at < units.length && units[at]!.end <= to) at++;
		return units.slice(first, at);
	});
}

/** What a sentence reads once it is given, without the marks of its line. */
const shown = (opened: string): string =>
	ROW.test(opened) || CODE.test(opened)
		? opened
		: opened.replace(QUOTE_MARKS, '').replace(LIST_MARKS, '');

/** The number of a list's item with nothing after it, which says nothing. */
const BARE_NUMBER = /^[ \t>]*\d+[.)][ \t]*$/;

function candidates(body: string): Candidate[] {
	const stretches = hiddenStretches(body);
	if (stretches.length === 0) return [];
	const units = atFences(
		body,
		unitSpans(body).filter((unit) => unit.block !== 'gmnote')
	);
	return within(units, stretches).flatMap((inside, i) => {
		const stretch = stretches[i]!;
		const { spans, closed } = wholes(inside);
		// What opens and never closes ends the list: no half of it is given.
		return (closed ? spans : spans.slice(0, -1)).flatMap(([start, end]): Candidate[] => {
			const raw = body.slice(start, end);
			if (!saysSomething(raw)) return [];
			const opened = withoutOpening(raw);
			const text = shown(opened);
			if (!/[\p{L}\p{N}]/u.test(text) || BARE_NUMBER.test(text)) return [];
			return [{ text, from: start, to: end, opened, stretch }];
		});
	});
}

/** The sentences `body` says in the open, each where it stands, taken whole as one is given. */
function openUnits(body: string): { from: number; to: number; text: string }[] {
	const written = writtenRanges(body);
	let next = 0;
	const units = unitSpans(body).filter((unit) => {
		while (next < written.length && written[next]![1] <= unit.start) next++;
		return unit.block === 'body' && !(next < written.length && written[next]![0] < unit.end);
	});
	const segments = splitFences(body)
		.filter((segment) => segment.kind === 'body')
		.map(({ start, end }) => ({ from: start, to: end }));
	return within(atFences(body, units), segments).flatMap((inside) =>
		wholes(inside).spans.map(([from, to]) => ({
			from,
			to,
			text: flat(shown(body.slice(from, to)))
		}))
	);
}

/** Every sentence of `body` kept from the players by a secret block or a secret's opening, that
 * may be given on its own. A GM note never is. */
export const secretSentences = (body: string): SecretSentence[] =>
	candidates(body).map(({ text, from }) => ({ text, from }));

const flat = (text: string): string => text.replace(QUOTE_MARKS, '').replace(/\s+/g, ' ').trim();

/** The sentences `body` says in the open, as a reveal takes them. */
const openSentences = (body: string): string[] =>
	revealParts(body).flatMap((part) =>
		part.kind === 'sentence' && part.fence === null ? [flat(part.text)] : []
	);

/** Whether `next` says in the open everything `body` did, and `text` and nothing else besides. */
function addsOnly(body: string, next: string, text: string): boolean {
	const added = openSentences(next);
	for (const had of openSentences(body)) {
		const at = added.indexOf(had);
		if (at === -1) return false;
		added.splice(at, 1);
	}
	return added.join(' ') === flat(text);
}

/** `body` with `candidate` out of its hidden stretch: where it stood, or `apart`, in a paragraph
 * of its own. */
function moved(body: string, { from, to, opened, stretch }: Candidate, apart: boolean): string {
	const before = body.slice(stretch.from, from).replace(BLANK_LINES, '').trimEnd();
	// What followed on the same line starts its block; a later line keeps its own indent.
	const after = body
		.slice(to, stretch.to)
		.replace(/^[ \t]+(?=\S)/, '')
		.replace(BLANK_LINES, '')
		.trimEnd();
	const [outerFrom, outerTo] = stretch.outer;
	// Alone in its stretch of a line, it may stay where it stands.
	if (!apart && outerFrom === stretch.from && !before && !after) {
		return body.slice(0, outerFrom) + opened + body.slice(outerTo);
	}
	return [
		body.slice(0, outerFrom).trimEnd(),
		before && asSecretBlock(before),
		opened,
		after && asSecretBlock(after),
		body
			.slice(outerTo)
			.replace(BLANK_LINES, '')
			.replace(/^[ \t]+(?=\S)/, '')
	]
		.filter(Boolean)
		.join('\n\n');
}

/** The entry once the sentence at `from` is the players', or null where it cannot be given
 * alone: what they would read is then exactly the sentence shown, and no more. */
export function openSecret(
	body: string,
	from: number
): { text: string; body: string; nth: number } | null {
	const candidate = candidates(body).find((one) => one.from === from);
	if (!candidate) return null;
	for (const apart of [false, true]) {
		const next = moved(body, candidate, apart);
		if (!addsOnly(body, next, candidate.text)) continue;
		// Which of those that read the same it is, counted from the top of the entry.
		const text = flat(candidate.text);
		const nth = openUnits(body).filter((one) => one.from < from && one.text === text).length;
		return { text: candidate.text, body: next, nth };
	}
	return null;
}

/** The entry with a sentence that was given under a secret block again where it stands: the
 * `nth` of those that read `text`. Null where it says no such sentence in the open, or cannot
 * hide that one alone. */
export function hideGiven(body: string, text: string, nth: number): string | null {
	const said = flat(text);
	const same = openUnits(body).filter((one) => one.text === said);
	const found = same[Math.min(nth, same.length - 1)];
	if (!found) return null;
	const next = [
		body.slice(0, found.from).trimEnd(),
		asSecretBlock(body.slice(found.from, found.to)),
		body
			.slice(found.to)
			.replace(/^[ \t]+(?=\S)/, '')
			.replace(BLANK_LINES, '')
	]
		.filter(Boolean)
		.join('\n\n');
	const left = openUnits(next).filter((one) => one.text === said).length;
	return left === same.length - 1 ? next : null;
}
