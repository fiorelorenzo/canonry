/**
 * LOR-1689: what a drafted update does to an entry that may have moved since it was drafted. A
 * draft is a whole new body written against one text; writing it over another would revert
 * whatever the entry gained in between. So only what the draft changed is applied to the text the
 * entry holds now. A draft that only adds is always put on it, whatever was added or rewritten
 * meanwhile, and says nothing the entry already says; one that rewrites a sentence is refused
 * where that sentence is no longer word for word the same.
 */
import {
	mergeAliasTexts,
	sentenceKey,
	tableLines,
	CLOSE_FENCE,
	OPEN_FENCE,
	SENTENCE_SPLIT_RE,
	type EntityAlias,
	type SecretBlockKind
} from '@canonry/lang';
import { and, desc, eq, lte } from 'drizzle-orm';
import type { Db } from '../client.js';
import { revision } from '../schema/revision.js';

type Kind = 'newline' | 'fence' | 'heading' | 'row' | 'code' | 'rule' | 'sentence' | 'other';

/** A piece of a text as a change moves it: a sentence, a heading, a row of a table, a line of
 * code, a rule, a fence or the end of a line, with the space that stood before it and the secret
 * block it is in. */
interface Unit {
	text: string;
	gap: string;
	kind: Kind;
	secret: SecretBlockKind | null;
}

const NEWLINE = '\n';
const TEXT = /\S/;
const HEADING = /^#{1,6}\s/;
const RULE = /^([-*_])(?:[ \t]*\1){2,}$/;
const CODE_MARK = /^(?:```+|~~~+)/;
const ITEM = /^(?:[-*+]|\d+[.)])\s+/;
/** Where `SENTENCE_SPLIT_RE` parts a line, kept with what follows. */
const SENTENCE_END = new RegExp(`(?=${SENTENCE_SPLIT_RE.source})`, SENTENCE_SPLIT_RE.flags);
/** A list's number or a short abbreviation ("Fr."), which ends no sentence. */
const NO_END = /(?:^\s*\d+[.)]|(?<!\p{L})\p{Lu}\p{Ll}{0,2}\.)$/u;

function unitsOf(body: string): Unit[] {
	const units: Unit[] = [];
	if (!TEXT.test(body)) return units;
	const lines = body.trimEnd().split(/\r?\n/);
	const rows = tableLines(lines);
	let secret: SecretBlockKind | null = null;
	let code: string | null = null;
	let tail = '';
	for (const [i, line] of lines.entries()) {
		if (i > 0) units.push({ text: NEWLINE, gap: tail, kind: 'newline', secret });
		const said = line.trimEnd();
		tail = line.slice(said.length);
		const text = said.trimStart();
		if (!text) continue;
		const whole = (kind: Kind) =>
			units.push({ text, gap: said.slice(0, said.length - text.length), kind, secret });
		// The fences are read as the players' side reads them, inside code too.
		const opens: RegExpExecArray | null = secret ? null : OPEN_FENCE.exec(text);
		if (opens) {
			secret = opens[1] as SecretBlockKind;
			whole('fence');
			continue;
		}
		if (secret && CLOSE_FENCE.test(text)) {
			whole('fence');
			secret = null;
			continue;
		}
		const mark: string | undefined = CODE_MARK.exec(text)?.[0];
		if (code || mark) {
			whole('code');
			if (!code) code = mark!;
			else if (text === mark && mark.startsWith(code)) code = null;
			continue;
		}
		if (HEADING.test(text)) whole('heading');
		else if (rows[i]) whole('row');
		else if (RULE.test(text)) whole('rule');
		else {
			const pieces = said.split(SENTENCE_END);
			let held = '';
			for (const [at, piece] of pieces.entries()) {
				held += piece;
				if (at < pieces.length - 1 && NO_END.test(held)) continue;
				const sentence = held.trimStart();
				units.push({
					text: sentence,
					gap: held.slice(0, held.length - sentence.length),
					kind: /[\p{L}\p{N}]/u.test(sentence) ? 'sentence' : 'other',
					secret
				});
				held = '';
			}
		}
	}
	return units;
}

const isNewline = (unit: Unit | undefined) => unit?.kind === 'newline';
const isContent = (unit: Unit) => unit.kind !== 'newline' && unit.kind !== 'fence';

function textOf(units: readonly Unit[]): string {
	return units
		.map(({ text, gap, kind }, i) => {
			if (kind === 'newline') return gap + text;
			if (i === 0 || isNewline(units[i - 1])) {
				return (kind === 'sentence' && gap === ' ' ? '' : gap) + text;
			}
			return (gap || ' ') + text;
		})
		.join('');
}

/** `units` written out, or null where they would not read back as themselves: a line fused with
 * another, a row out of its table, or a sentence under other secrets than it was written under. */
function written(units: readonly Unit[]): string | null {
	const text = textOf(units).trimEnd();
	const read = unitsOf(text).filter((unit) => !isNewline(unit));
	const meant = units.filter((unit) => !isNewline(unit));
	const same =
		read.length === meant.length &&
		read.every((unit, i) => {
			const other = meant[i]!;
			return unit.text === other.text && unit.kind === other.kind && unit.secret === other.secret;
		});
	return same ? text : null;
}

/** A change to a text's units: `[start, end)` of the base becomes `units`. */
interface Hunk {
	start: number;
	end: number;
	units: Unit[];
}

/** Two units are one where they say the same under the same secrets. */
const same = (one: Unit, other: Unit) =>
	one.text === other.text && (one.kind === 'newline' || one.secret === other.secret);

function hunks(base: readonly Unit[], next: readonly Unit[]): Hunk[] {
	// Longest common subsequence, counted from the end.
	const common = Array.from({ length: base.length + 1 }, () => new Uint32Array(next.length + 1));
	for (let i = base.length - 1; i >= 0; i--) {
		for (let j = next.length - 1; j >= 0; j--) {
			common[i]![j] = same(base[i]!, next[j]!)
				? common[i + 1]![j + 1]! + 1
				: Math.max(common[i + 1]![j]!, common[i]![j + 1]!);
		}
	}
	const found: Hunk[] = [];
	let open: Hunk | null = null;
	for (let i = 0, j = 0; i < base.length || j < next.length;) {
		if (i < base.length && j < next.length && same(base[i]!, next[j]!)) {
			open = null;
			i++;
			j++;
			continue;
		}
		if (!open) found.push((open = { start: i, end: i, units: [] }));
		if (j >= next.length || (i < base.length && common[i + 1]![j]! >= common[i]![j + 1]!)) {
			open.end = ++i;
		} else {
			open.units.push(next[j++]!);
		}
	}
	return found;
}

/** Whether `units` close every secret block and code block they open, and no other. */
function balanced(units: readonly Unit[]): boolean {
	let open = 0;
	let marks = 0;
	for (const unit of units) {
		if (unit.kind === 'fence') {
			open += OPEN_FENCE.test(unit.text) ? 1 : -1;
			if (open < 0 || open > 1) return false;
		} else if (unit.kind === 'code' && CODE_MARK.test(unit.text)) marks++;
	}
	return open === 0 && marks % 2 === 0;
}

/** An insertion can often be told in several places that make the same text. This is the one
 * that keeps its blocks whole and, failing a place inside a line, stands on lines of its own. */
function slid(base: readonly Unit[], hunk: Hunk): Hunk {
	if (hunk.start !== hunk.end) return hunk;
	let { start, units } = hunk;
	while (start > 0 && same(base[start - 1]!, units.at(-1)!)) {
		units = [base[start - 1]!, ...units.slice(0, -1)];
		start--;
	}
	const cost = () => {
		const prev = base[start - 1];
		const next = base[start];
		const lines =
			(isNewline(units[0]) && (!next || isNewline(next))) ||
			(isNewline(units.at(-1)) && (!prev || isNewline(prev)));
		const inside =
			!units.some(isNewline) && (prev?.kind === 'sentence' || next?.kind === 'sentence');
		return (balanced(units) ? 0 : 10) + (lines ? 0 : inside ? 1 : 2);
	};
	let best = { start, end: start, units };
	let least = cost();
	while (start < base.length && same(base[start]!, units[0]!)) {
		units = [...units.slice(1), base[start]!];
		start++;
		const now = cost();
		// The later of two as good, which at the end of the text is an addition after it.
		if (now <= least) {
			best = { start, end: start, units };
			least = now;
		}
	}
	return best;
}

/** The nearest unit from `at`, walking by `step`, that `wanted` matches, past those in `skip`;
 * null past either end. */
function nearest(
	units: readonly Unit[],
	at: number,
	step: 1 | -1,
	wanted = TEXT,
	skip?: ReadonlySet<number>
): string | null {
	for (let i = at; i >= 0 && i < units.length; i += step) {
		if (!skip?.has(i) && wanted.test(units[i]!.text)) return units[i]!.text;
	}
	return null;
}

/** Where `text` is said, when it is said in one place. */
function onlyAt(units: readonly Unit[], text: string): number {
	const at = units.findIndex((unit) => unit.text === text);
	return at >= 0 && units.findIndex((unit, i) => i > at && unit.text === text) < 0 ? at : -1;
}

/** Whether more than one place reads like the one a change is made at: the same units with text
 * above and below it, under the same heading. Nothing then says which was meant. */
function repeats(units: readonly Unit[], around: (string | null)[], heading: string | null) {
	const text = [null, ...units.map((unit) => unit.text).filter((t) => TEXT.test(t)), null];
	let above: string | null = null;
	let found = 0;
	for (let at = 0; at + around.length <= text.length; at++) {
		const line = text[at]!;
		if (line !== null && HEADING.test(line)) above = line;
		if (above === heading && around.every((wanted, k) => text[at + k] === wanted)) found++;
	}
	return found > 1;
}

/** The secret or GM-note block that a line written before unit `at` would fall in. */
function secretAt(units: readonly Unit[], at: number): SecretBlockKind | null {
	for (let i = at - 1; i >= 0; i--) {
		const unit = units[i]!;
		if (unit.kind === 'fence') return OPEN_FENCE.test(unit.text) ? unit.secret : null;
	}
	return null;
}

const lineStart = (units: readonly Unit[], at: number) => {
	let i = at;
	while (i > 0 && !isNewline(units[i - 1])) i--;
	return i;
};
const lineEnd = (units: readonly Unit[], at: number) => {
	let i = at;
	while (i < units.length && !isNewline(units[i])) i++;
	return i;
};

/** Where each unit of `base` stands in `current`, -1 where it is gone. */
function standing(base: readonly Unit[], current: readonly Unit[]): Int32Array {
	const at = new Int32Array(base.length).fill(-1);
	let shift = 0;
	let i = 0;
	for (const hunk of hunks(base, current)) {
		for (; i < hunk.start; i++) at[i] = i + shift;
		i = hunk.end;
		shift += hunk.units.length - (hunk.end - hunk.start);
	}
	for (; i < base.length; i++) at[i] = i + shift;
	return at;
}

/** Where a sentence the entry no longer has where it was is said now: -1 when nowhere tells, null
 * when it is said only under other secrets, so what went with it cannot follow. */
function movedTo(unit: Unit, current: readonly Unit[]): number | null {
	const found = current.flatMap((other, i) => (other.text === unit.text ? [i] : []));
	const alike = found.filter((i) => current[i]!.secret === unit.secret);
	if (alike.length === 1) return alike[0]!;
	return found.length > 0 && alike.length === 0 ? null : -1;
}

/** What makes a sentence one already said: its words, whether or not a list holds it. */
const saidKey = ({ text }: Unit) => sentenceKey(text.replace(ITEM, ''));

/** `added`, to go before unit `at` of `units`, without the sentences its section already says,
 * and without a secret block that leaves empty. A rule, a row or a line of code is no sentence,
 * and is never taken for one already there. */
function unsaid(added: readonly Unit[], units: readonly Unit[], at: number): Unit[] {
	const sections = new Map<string, Set<string>>();
	const section = (heading: string) => {
		let said = sections.get(heading);
		if (!said) sections.set(heading, (said = new Set()));
		return said;
	};
	let heading = '';
	let home = '';
	for (const [i, unit] of units.entries()) {
		if (i === at) home = heading;
		if (unit.kind === 'heading') heading = unit.text;
		else if (unit.kind === 'sentence') section(heading).add(saidKey(unit));
	}
	if (at >= units.length) home = heading;

	const kept: Unit[] = [];
	let breaks: Unit[] = [];
	for (let i = 0; i <= added.length;) {
		const end = lineEnd(added, i);
		const line = added.slice(i, end);
		const said = line.filter((unit) => {
			if (unit.kind === 'heading') home = unit.text;
			if (unit.kind !== 'sentence') return true;
			const key = saidKey(unit);
			if (section(home).has(key)) return false;
			section(home).add(key);
			return true;
		});
		if (said.length > 0 || line.length === 0) {
			const marker = ITEM.exec(line[0]?.text ?? '')?.[0];
			if (marker && said[0] !== line[0]) {
				// The item keeps its mark when the sentence that carried it is already said.
				said[0] = { ...said[0]!, text: marker + said[0]!.text, gap: line[0]!.gap };
			}
			kept.push(...breaks, ...said);
			breaks = [];
		} else breaks = [];
		if (end >= added.length) break;
		breaks.push(added[end]!);
		i = end + 1;
	}

	const result: Unit[] = [];
	for (const unit of kept) {
		if (unit.kind === 'fence' && !OPEN_FENCE.test(unit.text)) {
			let open = result.length - 1;
			while (open >= 0 && isNewline(result[open])) open--;
			const other = result[open];
			if (other?.kind === 'fence' && OPEN_FENCE.test(other.text)) {
				result.length = open;
				continue;
			}
		}
		result.push(unit);
	}
	return trimLines(result);
}

function trimLines(units: readonly Unit[]): Unit[] {
	let start = 0;
	let end = units.length;
	while (start < end && isNewline(units[start])) start++;
	while (end > start && isNewline(units[end - 1])) end--;
	return units.slice(start, end);
}

const newlines = (count: number): Unit[] =>
	Array.from({ length: Math.max(0, count) }, () => ({
		text: NEWLINE,
		gap: '',
		kind: 'newline',
		secret: null
	}));

/** How many ends of line a draft wrote above and below lines it added. */
interface Spacing {
	above: number;
	below: number;
}

/** How many ends of line part two lines: one between the items of a list, the rows of a table or
 * the lines of code, a blank line around a list or a table, and otherwise what the draft had. */
function apart(one: Unit | undefined, other: Unit | undefined, drafted: number): number {
	if (!one || !other) return 0;
	const run = (unit: Unit) => (ITEM.test(unit.text) ? 'item' : unit.kind);
	const first = run(one);
	const second = run(other);
	if (first === second && (first === 'item' || first === 'row' || first === 'code')) return 1;
	return [first, second].some((kind) => kind === 'item' || kind === 'row') ? 2 : drafted;
}

/** `units` with the lines `added` before unit `at`, where a line ends or begins. */
function put(units: Unit[], added: readonly Unit[], at: number, drafted: Spacing): Unit[] {
	const lines = unsaid(added, units, at);
	if (!lines.some(isContent)) return units;
	const before = units.slice(0, at);
	const after = units.slice(at);
	let breaksBefore = 0;
	while (isNewline(before.at(-1 - breaksBefore))) breaksBefore++;
	let breaksAfter = 0;
	while (isNewline(after[breaksAfter])) breaksAfter++;
	const above = before.length - breaksBefore - 1;
	const previous = above < 0 ? undefined : before[lineStart(before, above)];
	return [
		...before,
		...newlines(apart(previous, lines[0], drafted.above) - breaksBefore),
		...lines,
		...newlines(apart(lines.at(-1), after[breaksAfter], drafted.below) - breaksAfter),
		...after
	];
}

/** Where the section of the heading at `from` ends (-1: the text before any heading), outside
 * any secret block that opens in it. */
function sectionEnd(units: readonly Unit[], from: number): number {
	let at = units.findIndex((unit, i) => i > from && unit.kind === 'heading');
	if (at < 0) return units.length;
	if (secretAt(units, at)) {
		while (at > 0 && !(units[at]!.kind === 'fence' && OPEN_FENCE.test(units[at]!.text))) at--;
	}
	return lineStart(units, at);
}

/** `added` inside a line of `current`, after or before the sentence of `base` at `index`. */
function beside(
	base: readonly Unit[],
	current: Unit[],
	added: readonly Unit[],
	index: number,
	side: 'after' | 'before'
): Unit[] | null {
	const map = standing(base, current);
	let at = map[index]! >= 0 ? map[index]! : movedTo(base[index]!, current);
	if (at === null) return null;
	if (at < 0) {
		const start = side === 'after' ? index + 1 : index;
		return lines(base, current, added, start, { above: 2, below: 2 });
	}
	if (side === 'after') {
		const original = new Set(map);
		// After what others added to the same sentence.
		while (current[at + 1]?.kind === 'sentence' && !original.has(at + 1)) at++;
		const said = unsaid(added, current, at);
		return [...current.slice(0, at + 1), ...said, ...current.slice(at + 1)];
	}
	const said = unsaid(added, current, at);
	if (said.length === 0) return current;
	const next = current[at]!;
	if (at === lineStart(current, at)) said[0] = { ...said[0]!, gap: next.gap };
	return [...current.slice(0, at), ...said, { ...next, gap: ' ' }, ...current.slice(at + 1)];
}

/**
 * `current` with `added` as lines of their own, where they stood before unit `start` of `base`:
 * after the line they followed, else before the line that followed them, else at the end of the
 * section. Null where the text they were written after has since gone under other secrets.
 */
function lines(
	base: readonly Unit[],
	current: Unit[],
	added: readonly Unit[],
	start: number,
	drafted: Spacing
): Unit[] | null {
	const map = standing(base, current);
	let anchor = start - 1;
	while (anchor >= 0 && !isContent(base[anchor]!)) anchor--;
	const elsewhere = anchor < 0 || map[anchor]! >= 0 ? -1 : movedTo(base[anchor]!, current);
	if (elsewhere === null) return null;
	if (!added.some(isContent)) return current;

	const merged = added[0]!.kind === 'heading' ? onlyAt(current, added[0]!.text) : -1;
	if (merged >= 0) {
		return put(current, trimLines(added.slice(1)), sectionEnd(current, merged), drafted);
	}
	let previous = start - 1;
	while (previous >= 0 && isNewline(base[previous])) previous--;
	// An item, a row or a line of code goes with its list, table or block, at the end of the text too.
	const last = previous < 0 ? undefined : base[lineStart(base, previous)];
	const continues = apart(last, added[0], 2) === 1;
	if (start < base.length || continues) {
		let following = start;
		while (isNewline(base[following])) following++;
		const followed = following < base.length && map[following]! >= 0;
		// Lines written closer to what came after them stay with it.
		if (previous >= 0 && map[previous]! >= 0 && !(followed && drafted.below < drafted.above)) {
			const original = new Set(map);
			let at = lineEnd(current, map[previous]!);
			// After what others added to the list, table or code that line is in, which nothing else
			// may cut in two.
			for (let next = at; next < current.length;) {
				while (isNewline(current[next])) next++;
				const unit = current[next];
				if (!unit || original.has(next) || apart(last, unit, 2) !== 1) break;
				next = at = lineEnd(current, next);
			}
			return put(current, added, at, drafted);
		}
		if (followed) return put(current, added, lineStart(current, map[following]!), drafted);
	}
	// At the end of the section it was written at the end of.
	let heading = start - 1;
	while (heading >= 0 && base[heading]!.kind !== 'heading') heading--;
	let from = -1;
	if (heading >= 0) {
		from = map[heading]! >= 0 ? map[heading]! : onlyAt(current, base[heading]!.text);
		if (from < 0 && anchor >= 0) from = map[anchor]! >= 0 ? map[anchor]! : elsewhere;
		// The section is gone, and no other can be told to be it.
		if (from < 0 && current.some((unit) => unit.kind === 'heading')) return null;
	}
	// A text that opens with its title was empty when drafted: what was written for it goes in it.
	const titled = base.length === 0 && /^#\s/.test(current[0]?.text ?? '');
	return put(current, added, titled ? current.length : sectionEnd(current, from), drafted);
}

/**
 * `current` with what one insertion of a draft adds. What the draft wrote inside a line goes
 * beside the sentence it was written beside; what it wrote on lines of its own stays on its own.
 */
function insert(base: readonly Unit[], current: Unit[], { start, units }: Hunk): Unit[] | null {
	const prev = base[start - 1];
	const next = base[start];
	const first = units.findIndex(isNewline);
	const joinsPrev = prev?.kind === 'sentence' && units[0]!.kind === 'sentence';
	const head = joinsPrev ? units.slice(0, first < 0 ? units.length : first) : [];
	let rest = units.slice(head.length);
	const joinsNext = next?.kind === 'sentence' && rest.at(-1)?.kind === 'sentence';
	const tail = joinsNext ? rest.slice(rest.findLastIndex(isNewline) + 1) : [];
	rest = rest.slice(0, rest.length - tail.length);
	const middle = trimLines(rest);
	// What parts the added lines from their neighbours is the draft's: the ends of line it added,
	// or those the text already had on that side.
	const breaks = (from: readonly Unit[], at: number, step: 1 | -1) => {
		let count = 0;
		while (isNewline(from[at + step * count])) count++;
		return count;
	};
	const side = (added: number, there: number) => Math.min(added || there || 2, 2);
	const drafted = {
		above: side(breaks(rest, 0, 1), breaks(base, start - 1, -1)),
		below: side(breaks(rest, rest.length - 1, -1), breaks(base, start, 1))
	};
	let result: Unit[] | null = current;
	if (tail.length > 0) result = beside(base, result, tail, start, 'before');
	if (result && middle.length > 0) {
		result = lines(base, result, middle, start, drafted);
	}
	if (result && head.length > 0) result = beside(base, result, head, start - 1, 'after');
	return result;
}

/**
 * `current` with the changes between `before` and `after` made to it, or null when they cannot be
 * made without writing over something or in the wrong place. Additions are put on the text as it
 * is now (`insert`). A rewrite is refused when a sentence it rewrites is no longer what `before`
 * had, when the heading above it is another, when several places read alike, or when it has moved
 * into or out of a secret block.
 */
export function rebaseBody(before: string, after: string, current: string): string | null {
	if (current === before) return after;
	const base = unitsOf(before);
	const theirs = unitsOf(current);
	const mine = hunks(base, unitsOf(after)).map((hunk) => slid(base, hunk));
	if (mine.every((hunk) => hunk.start === hunk.end && balanced(hunk.units))) {
		let units = theirs;
		for (const hunk of mine) {
			const next = insert(base, units, hunk);
			if (!next) return null;
			units = next;
		}
		return written(units);
	}

	const changed = hunks(base, theirs);
	/** Where in `theirs` stands what the entry gained. */
	const gained = new Set<number>();
	let moved = 0;
	for (const other of changed) {
		if (other.start === other.end) {
			for (let i = 0; i < other.units.length; i++) gained.add(other.start + moved + i);
		}
		moved += other.units.length - (other.end - other.start);
	}
	const was = theirs.filter((_, i) => !gained.has(i));
	const saidOnce = (text: string) => onlyAt(base, text) >= 0 && onlyAt(theirs, text) >= 0;

	const edits: { at: number; remove: number; units: Unit[] }[] = [];
	for (const hunk of mine) {
		const adds = hunk.start === hunk.end;
		let shift = 0;
		/** Units the entry has gained at the very place the draft adds at. */
		let ahead = 0;
		let already = false;
		for (const other of changed) {
			const theyAdd = other.start === other.end;
			if (other.start > hunk.end) continue;
			const size = other.units.length - (other.end - other.start);
			if (hunk.start > other.end) {
				shift += size;
				continue;
			}
			if (
				other.start === hunk.start &&
				other.end === hunk.end &&
				textOf(other.units) === textOf(hunk.units)
			) {
				already = true;
				break;
			}
			if (!adds && !theyAdd) {
				// Two rewrites that touch and share no sentence are no clash.
				if (other.end <= hunk.start) shift += size;
				else if (other.start < hunk.end) return null;
				continue;
			}
			if (!adds && (other.start === hunk.start || other.start === hunk.end)) {
				const followed = other.start === hunk.end;
				// What they wrote inside a line goes with the sentence beside it: where the lines
				// around it change in number, nothing says which line that sentence is on now.
				if (
					theyAdd &&
					(followed ? other.units[0] : other.units.at(-1))!.kind === 'sentence' &&
					base[followed ? hunk.end - 1 : hunk.start]!.kind === 'sentence' &&
					reshapes(base, mine, hunk)
				) {
					return null;
				}
				if (!followed) shift += size;
				continue;
			}
			if (!adds || !theyAdd || other.start !== hunk.start) return null;
			shift += size;
			ahead += size;
		}
		if (already) continue;
		const at = hunk.start + shift;
		// The place as it was before anything the entry gained there, and as it ends.
		const from = at - ahead;
		const to = at + hunk.end - hunk.start;
		const rewritten = base.slice(hunk.start, hunk.end).map((unit) => unit.text);
		const sentences = rewritten.filter((text) => TEXT.test(text));
		const heading = nearest(base, hunk.start - 1, -1, HEADING);
		if (
			textOf(theirs.slice(at, to)) !== textOf(base.slice(hunk.start, hunk.end)) ||
			nearest(theirs, from - 1, -1, HEADING) !== heading ||
			nearest(theirs, at - 1, -1, HEADING) !== heading ||
			secretAt(theirs, from) !== secretAt(base, hunk.start) ||
			secretAt(theirs, to) !== secretAt(base, hunk.end)
		) {
			return null;
		}
		// A sentence said once is found by itself; otherwise the ones around it must tell.
		if (sentences.length === 0 || !sentences.every(saidOnce)) {
			const above = nearest(base, hunk.start - 1, -1);
			const below = nearest(base, hunk.end, 1);
			const around = [above, ...sentences, below];
			if (
				nearest(theirs, from - 1, -1, TEXT, gained) !== above ||
				nearest(theirs, to, 1, TEXT, gained) !== below ||
				repeats(base, around, heading) ||
				repeats(was, around, heading)
			) {
				return null;
			}
		}
		edits.push({ at, remove: hunk.end - hunk.start, units: hunk.units });
	}
	// Only what stays can already say a sentence the draft adds.
	const removed = new Set(
		edits.flatMap(({ at, remove }) => Array.from({ length: remove }, (_, i) => at + i))
	);
	const stays = theirs.filter((_, i) => !removed.has(i));
	const units = [...theirs];
	for (const { at, remove, units: added } of edits.reverse()) {
		const gone = [...removed].filter((i) => i < at).length;
		units.splice(at, remove, ...(remove ? added : unsaidBeside(added, stays, at - gone)));
	}
	return written(units);
}

/** Whether `hunk`, with the changes that reach it across line ends only, adds or drops lines.
 * `changes` are in the order of the text. */
function reshapes(base: readonly Unit[], changes: readonly Hunk[], hunk: Hunk): boolean {
	const lineEnds = (units: readonly Unit[]) => units.filter(isNewline).length;
	const touches = (one: Hunk | undefined, next: Hunk | undefined) =>
		!!one && !!next && base.slice(one.end, next.start).every(isNewline);
	let first = changes.indexOf(hunk);
	let last = first;
	while (touches(changes[first - 1], changes[first])) first--;
	while (touches(changes[last], changes[last + 1])) last++;
	return changes
		.slice(first, last + 1)
		.some((one) => lineEnds(one.units) !== lineEnds(base.slice(one.start, one.end)));
}

/** What an insertion of a draft that also rewrites adds, its line breaks kept. */
function unsaidBeside(units: readonly Unit[], stays: readonly Unit[], at: number): Unit[] {
	const inner = trimLines(units);
	const added = unsaid(inner, stays, at);
	if (added.length === 0) return [];
	const lead = units.findIndex((unit) => !isNewline(unit));
	return [...units.slice(0, lead), ...added, ...units.slice(lead + inner.length)];
}

/** What a draft was written against. `name` and `aliases` are null where nothing says. */
export interface DraftBase {
	body: string;
	name: string | null;
	aliases: readonly string[] | null;
}

export interface DraftText {
	name: string;
	aliases: EntityAlias[];
	body: string;
}

export interface EntityUpdatePatchShape {
	name?: string;
	aliases?: EntityAlias[];
	after?: string;
	language?: string;
}

const aliasKey = (text: string) => text.trim().toLowerCase();

/** The entry after the draft, or null when it cannot be applied without writing over a later
 * change. A name or an alias the draft does not itself change stays as the entry has it now. */
export function applyDraft(
	base: DraftBase,
	patch: EntityUpdatePatchShape,
	current: DraftText
): DraftText | null {
	const body =
		patch.after === undefined ? current.body : rebaseBody(base.body, patch.after, current.body);
	if (body === null) return null;

	let name = current.name;
	if (patch.name !== undefined && patch.name !== current.name && patch.name !== base.name) {
		if (base.name !== current.name) return null;
		name = patch.name;
	}

	if (!patch.aliases) return { name, aliases: current.aliases, body };
	const had = new Set((base.aliases ?? current.aliases.map((a) => a.text)).map(aliasKey));
	const has = new Set(current.aliases.map((a) => aliasKey(a.text)));
	const wants = new Set(patch.aliases.map((a) => aliasKey(a.text)));
	// Added since by either side stays; removed since by either side stays removed.
	const next = [
		...patch.aliases.filter((a) => !had.has(aliasKey(a.text)) || has.has(aliasKey(a.text))),
		...current.aliases.filter((a) => !had.has(aliasKey(a.text)) || wants.has(aliasKey(a.text)))
	];
	return { name, aliases: mergeAliasTexts(current.aliases, next, name), body };
}

/**
 * What a pending update was drafted against. Every writer stores `before` in the patch (the
 * import also the name and aliases); a draft from before the import did carries none, and then
 * it is the revision the entry had when the draft was made. Null when nothing says what that was
 * and the entry has been touched since.
 */
export async function draftBase(
	db: Pick<Db, 'select'>,
	draft: { targetEntityId: string | null; patch: unknown; createdAt: Date },
	current: DraftText & { updatedAt: Date }
): Promise<DraftBase | null> {
	const fields =
		typeof draft.patch === 'object' && draft.patch !== null
			? (draft.patch as Record<string, unknown>)
			: {};
	const before = typeof fields.before === 'string' ? fields.before : null;
	const name = typeof fields.beforeName === 'string' ? fields.beforeName : null;
	const aliases = Array.isArray(fields.beforeAliases)
		? fields.beforeAliases.filter((a): a is string => typeof a === 'string')
		: null;
	if (
		before !== null &&
		(fields.name === undefined || name !== null) &&
		(fields.aliases === undefined || aliases !== null)
	) {
		return { body: before, name, aliases };
	}

	const [then] = await db
		.select({ name: revision.name, aliases: revision.aliases, body: revision.body })
		.from(revision)
		.where(
			and(eq(revision.entityId, draft.targetEntityId!), lte(revision.createdAt, draft.createdAt))
		)
		.orderBy(desc(revision.createdAt))
		.limit(1);
	const found = then ?? (current.updatedAt <= draft.createdAt ? current : null);
	if (!found) return before === null ? null : { body: before, name, aliases };
	return {
		body: before ?? found.body,
		name: name ?? found.name,
		aliases: aliases ?? found.aliases.map((a) => a.text)
	};
}
