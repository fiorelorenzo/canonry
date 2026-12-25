import {
	and,
	entityRevealedExists,
	eq,
	getTableColumns,
	namesPlayersHaveSeen,
	not,
	or,
	playersGapOf,
	publiclyVisible,
	sql,
	type SQL,
	type SQLWrapper
} from '@canonry/db';
import { entity, entityKind, revealedEntry } from '@canonry/db/schema';
import { detectLanguage, stripSecretsForPlayers, type EntityAlias } from '@canonry/lang';
import { audienceOf, type ToolContext } from '../context.js';
import type { EntryRef } from '../schemas.js';
import { ToolError } from '../tool.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** An entry the caller may at least name, with what every tool that names one needs. */
export interface ReadableEntry {
	id: string;
	slug: string;
	name: string;
	/** The kind to show this caller: the entry's own kind for a GM or a discovered entry, its
	 * shipped root kind for an undiscovered one a non-GM can see by name. */
	kind: string;
	/** Each alias with its language (LOR-1232), or none for a non-GM looking at an entry the players
	 * have not discovered. */
	aliases: EntityAlias[];
	/** The body this caller may read. A non-GM's is the one the players were last revealed
	 * (LOR-1583), with its secret and GM-note blocks removed, so character offsets into it are not
	 * offsets into the stored body. Name, aliases and kind are the revealed ones too. */
	body: string;
	language: string | null;
	visibility: 'gm_only' | 'revealable';
	updatedAt: Date;
	/** Whether the players have discovered the entry (a confirmed revelation exists), for every
	 * caller, the GM included. What a caller may read is `mayRead`, not this. */
	revealed: boolean;
}

export function entryRef(entry: Pick<ReadableEntry, 'id' | 'slug' | 'name' | 'kind'>): EntryRef {
	return { id: entry.id, slug: entry.slug, name: entry.name, kind: entry.kind };
}

/** Whether the caller may read what is in the entry: the GM always, anyone else only once the
 * players have discovered it. A non-GM gets only a name and a kind for an undiscovered one, and
 * `findEntry` has already emptied everything else. */
export function mayRead(ctx: ToolContext, entry: Pick<ReadableEntry, 'revealed'>): boolean {
	return audienceOf(ctx.caller) === 'gm' || entry.revealed;
}

/**
 * One entry of the caller's universe by name, slug or id, or undefined. Never reaches into another
 * universe, and for a non-GM never reaches a `gm_only` entry (undefined, exactly as for one that
 * does not exist). A non-GM gets a discovered entry as it was last revealed to the players, never
 * as it reads now, and an undiscovered one as the name they have read of it, with its `body` and
 * `aliases` empty, so a tool that forgets to check `mayRead` still cannot leak them.
 */
export async function findEntry(
	ctx: ToolContext,
	reference: string
): Promise<ReadableEntry | undefined> {
	const byId = UUID.test(reference);
	const lookup = byId ? eq(entity.id, reference) : eq(entity.slug, reference);
	const found = await (audienceOf(ctx.caller) === 'gm'
		? liveEntry(ctx, lookup)
		: playersEntry(ctx, lookup));
	if (found || byId) return found;
	// A model reads entries by their names, so a name or an alias stands for the slug too.
	const matches = await entriesNamed(ctx, reference);
	// Two entries under one name look alike on the card: which one is meant is never guessed.
	if (matches.length > 1) {
		throw new ToolError(
			'invalid_input',
			`More than one entry goes by "${reference}": ${matches.map((m) => m.slug).join(', ')}. ` +
				'If the request does not say which, ask the person; then use its slug.',
			{ reason: 'ambiguous', name: reference }
		);
	}
	return matches[0] && findEntry(ctx, matches[0].id);
}

async function liveEntry(ctx: ToolContext, lookup: SQL): Promise<ReadableEntry | undefined> {
	const [row] = await ctx.db
		.select({
			id: entity.id,
			slug: entity.slug,
			name: entity.name,
			kind: entityKind.key,
			aliases: entity.aliases,
			body: entity.body,
			language: entity.language,
			visibility: entity.visibility,
			updatedAt: entity.updatedAt,
			revealed: entityRevealedExists(entity.id)
		})
		.from(entity)
		.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
		.where(and(eq(entity.universeId, ctx.universe.id), lookup))
		.limit(1);
	return row;
}

/** `findEntry` for a caller outside the GM side. It reads the copy and never the entry's live
 * name, text, aliases or kind (LOR-1583). */
async function playersEntry(ctx: ToolContext, lookup: SQL): Promise<ReadableEntry | undefined> {
	const [row] = await ctx.db
		.select({
			id: entity.id,
			slug: entity.slug,
			visibility: entity.visibility,
			updatedAt: entity.updatedAt,
			revealed: entityRevealedExists(entity.id),
			copy: getTableColumns(revealedEntry)
		})
		.from(entity)
		.leftJoin(
			revealedEntry,
			and(eq(revealedEntry.entityId, entity.id), not(revealedEntry.secretsPending))
		)
		.where(and(eq(entity.universeId, ctx.universe.id), lookup, publiclyVisible(entity.visibility)))
		.limit(1);
	if (!row) return undefined;

	const found = {
		id: row.id,
		slug: row.slug,
		visibility: row.visibility,
		revealed: row.revealed
	};
	const copy = row.revealed ? row.copy : null;
	if (!copy) {
		const gap = await playersGapOf(ctx.db, ctx.universe.id, row.id);
		// Nothing the players read names it: the same answer as for one that does not exist.
		if (!gap) return undefined;
		return {
			...found,
			name: gap.name,
			kind: gap.type,
			aliases: [],
			body: '',
			language: null,
			updatedAt: row.updatedAt
		};
	}
	// `@canonry/lang`'s parser is the one definition of what a fence hides (guardrail 6).
	const body = stripSecretsForPlayers(copy.body);
	return {
		...found,
		name: copy.name,
		kind: copy.kindKey,
		aliases: copy.aliases,
		body,
		language: detectLanguage(body),
		updatedAt: copy.revealedAt
	};
}

/** What players have read of the entries they have not discovered, as a column of an entry query:
 * null where nothing they read names it. */
export async function seenByPlayers(
	ctx: ToolContext
): Promise<{ name: SQL<string | null>; type: SQL<string | null> }> {
	const seen = await namesPlayersHaveSeen(ctx.db, ctx.universe.id);
	const json = JSON.stringify(Object.fromEntries(seen));
	const read = (field: 'name' | 'type') =>
		sql<string | null>`(${json}::text::jsonb -> "entity"."id"::text ->> ${field}::text)`;
	return { name: read('name'), type: read('type') };
}

/**
 * The entries of the caller's universe that go by `name`, case-insensitively, oldest first: the
 * ones named so, or else the ones with it as an alias. For a non-GM only what they could name
 * anyway: a `gm_only` entry is never a match (a clash with one would say it exists), a discovered
 * one matches by the names it was revealed with, and an undiscovered entry by the name they have
 * read of it only, never by a hidden alias, as `nameContains` does (decision B36).
 */
async function entriesNamed(
	ctx: ToolContext,
	name: string
): Promise<{ id: string; slug: string }[]> {
	const lowered = name.trim().toLowerCase();
	if (lowered === '') return [];
	const aliasMatch = (aliases: SQLWrapper) =>
		sql`exists (select 1 from jsonb_array_elements(${aliases}) as a where lower(a ->> 'text') = ${lowered})`;
	let byName;
	let byAlias;
	if (audienceOf(ctx.caller) === 'gm') {
		byName = sql`lower(${entity.name}) = ${lowered}`;
		byAlias = aliasMatch(entity.aliases);
	} else {
		const seen = await seenByPlayers(ctx);
		const revealedAs = (match: SQL) =>
			sql`exists (
				select 1 from ${revealedEntry}
				where ${revealedEntry.entityId} = ${entity.id} and ${match}
			)`;
		byName = and(
			publiclyVisible(entity.visibility),
			or(
				and(not(entityRevealedExists(entity.id)), sql`lower(${seen.name}) = ${lowered}`),
				revealedAs(sql`lower(${revealedEntry.name}) = ${lowered}`)
			)
		);
		byAlias = and(
			publiclyVisible(entity.visibility),
			revealedAs(aliasMatch(revealedEntry.aliases))
		);
	}
	const goingBy = (match: SQL | undefined) =>
		ctx.db
			.select({ id: entity.id, slug: entity.slug })
			.from(entity)
			.where(and(eq(entity.universeId, ctx.universe.id), match))
			.orderBy(entity.createdAt)
			.limit(5);
	const named = await goingBy(byName);
	return named.length > 0 ? named : goingBy(byAlias);
}

/** The entry that already goes by `name` (`entriesNamed`), the oldest if more than one does: what
 * a new entry under that name would clash with. */
export async function findEntryNamed(
	ctx: ToolContext,
	name: string
): Promise<ReadableEntry | undefined> {
	const [first] = await entriesNamed(ctx, name);
	return first && findEntry(ctx, first.id);
}

/** The body as stored, secret blocks included. Only for a tool that writes a diff against it and
 * has already checked, with `findEntry` and `mayRead`, that the caller may touch this entry: what a
 * non-GM is told of it is never this. */
export async function storedBody(ctx: ToolContext, entryId: string): Promise<string> {
	const [row] = await ctx.db
		.select({ body: entity.body })
		.from(entity)
		.where(and(eq(entity.id, entryId), eq(entity.universeId, ctx.universe.id)))
		.limit(1);
	return row?.body ?? '';
}
