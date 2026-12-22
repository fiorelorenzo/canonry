/**
 * LOR-1689: what a drafted update does to an entry that may have moved since it was drafted. A
 * draft is a whole new body written against one text; writing it over another would revert
 * whatever the entry gained in between. So what the draft changed is applied to the text the
 * entry holds now, where every passage it touches is still word for word the same, and refused
 * everywhere else.
 */
import { splitSecretBlocks, mergeAliasTexts, type EntityAlias } from '@canonry/lang';
import { and, desc, eq, lte } from 'drizzle-orm';
import type { Db } from '../client.js';
import { revision } from '../schema/revision.js';

/** A change to a text's lines: `[start, end)` of the base becomes `lines`. */
interface Hunk {
	start: number;
	end: number;
	lines: string[];
}

function hunks(base: readonly string[], next: readonly string[]): Hunk[] {
	// Longest common subsequence of lines, counted from the end.
	const common = Array.from({ length: base.length + 1 }, () => new Uint32Array(next.length + 1));
	for (let i = base.length - 1; i >= 0; i--) {
		for (let j = next.length - 1; j >= 0; j--) {
			common[i]![j] =
				base[i] === next[j]
					? common[i + 1]![j + 1]! + 1
					: Math.max(common[i + 1]![j]!, common[i]![j + 1]!);
		}
	}
	const found: Hunk[] = [];
	let open: Hunk | null = null;
	for (let i = 0, j = 0; i < base.length || j < next.length;) {
		if (i < base.length && j < next.length && base[i] === next[j]) {
			open = null;
			i++;
			j++;
			continue;
		}
		if (!open) found.push((open = { start: i, end: i, lines: [] }));
		if (j >= next.length || (i < base.length && common[i + 1]![j]! >= common[i]![j + 1]!)) {
			open.end = ++i;
		} else {
			open.lines.push(next[j++]!);
		}
	}
	return found;
}

const TEXT = /\S/;
const HEADING = /^ {0,3}#{1,6}\s/;

/** The nearest line from `at`, walking by `step`, that `wanted` matches; null past either end. */
function nearest(lines: readonly string[], at: number, step: 1 | -1, wanted = TEXT): string | null {
	for (let i = at; i >= 0 && i < lines.length; i += step) {
		if (wanted.test(lines[i]!)) return lines[i]!;
	}
	return null;
}

/** Whether more than one place reads like the one a change is made at: the same lines with text
 * above and below it, under the same heading. Nothing then says which was meant. */
function repeats(lines: readonly string[], around: (string | null)[], heading: string | null) {
	const text = [null, ...lines.filter((line) => TEXT.test(line)), null];
	let above: string | null = null;
	let found = 0;
	for (let at = 0; at + around.length <= text.length; at++) {
		const line = text[at]!;
		if (line !== null && HEADING.test(line)) above = line;
		if (above === heading && around.every((wanted, k) => text[at + k] === wanted)) found++;
	}
	return found > 1;
}

/** The secret or GM-note block a line written before line `at` would fall in, null in open text. */
function hiddenAt(lines: readonly string[], at: number): string | null {
	const offset = lines.slice(0, at).reduce((length, line) => length + line.length + 1, 0);
	const probe = [...lines.slice(0, at), 'x', ...lines.slice(at)].join('\n');
	const segment = splitSecretBlocks(probe).find((s) => offset >= s.start && offset < s.end);
	return segment && segment.kind !== 'body' ? segment.kind : null;
}

/**
 * `current` with the changes between `before` and `after` made to it, or null when they cannot be
 * made without writing over something or in the wrong place: a passage they rewrite, or the lines
 * with text next to it, is no longer what `before` had; the heading above it is another; several
 * places read alike; or it has moved into or out of a secret block. Two additions at the same
 * place write over nothing, so both stay, the draft's after the entry's.
 */
export function rebaseBody(before: string, after: string, current: string): string | null {
	if (current === before) return after;
	const linesOf = (body: string) => body.trimEnd().split(/\r?\n/);
	const base = linesOf(before);
	const theirs = linesOf(current);
	const changed = hunks(base, theirs);
	const edits: { at: number; hunk: Hunk }[] = [];
	for (const hunk of hunks(base, linesOf(after))) {
		let shift = 0;
		/** Lines the entry has gained at the very place the draft adds at. */
		let ahead = 0;
		let already = false;
		for (const other of changed) {
			if (hunk.start > other.end || other.start > hunk.end) {
				if (other.end < hunk.start) shift += other.lines.length - (other.end - other.start);
				continue;
			}
			if (
				other.start === hunk.start &&
				other.end === hunk.end &&
				other.lines.join('\n') === hunk.lines.join('\n')
			) {
				already = true;
				break;
			}
			if (hunk.start !== hunk.end || other.start !== other.end) return null;
			shift += other.lines.length;
			ahead += other.lines.length;
		}
		if (already) continue;
		const at = hunk.start + shift;
		// The place as it was before anything the entry gained there, and as it ends.
		const from = at - ahead;
		const to = at + hunk.end - hunk.start;
		const above = nearest(base, hunk.start - 1, -1);
		const below = nearest(base, hunk.end, 1);
		const heading = nearest(base, hunk.start - 1, -1, HEADING);
		const around = [above, ...base.slice(hunk.start, hunk.end).filter((l) => TEXT.test(l)), below];
		if (
			nearest(theirs, from - 1, -1) !== above ||
			nearest(theirs, to, 1) !== below ||
			nearest(theirs, from - 1, -1, HEADING) !== heading ||
			nearest(theirs, at - 1, -1, HEADING) !== heading ||
			hiddenAt(theirs, from) !== hiddenAt(base, hunk.start) ||
			hiddenAt(theirs, to) !== hiddenAt(base, hunk.end) ||
			repeats(base, around, heading) ||
			repeats(theirs, around, heading)
		) {
			return null;
		}
		edits.push({ at, hunk });
	}
	const lines = [...theirs];
	for (const { at, hunk } of edits.reverse()) {
		lines.splice(at, hunk.end - hunk.start, ...hunk.lines);
	}
	return lines.join('\n');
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
