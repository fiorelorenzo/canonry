import { and, entityRevealedExists, eq, or, publiclyVisible, sql, type SQL } from '@canonry/db';
import { entity, entityKind } from '@canonry/db/schema';
import { stripSecretsForPlayers, type EntityAlias } from '@canonry/lang';
import { audienceOf, type ToolContext } from '../context.js';
import type { EntryRef } from '../schemas.js';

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
	/** The body this caller may read: a non-GM's has its secret and GM-note blocks removed, so
	 * character offsets into it are not offsets into the stored body. */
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
 * One entry of the caller's universe by slug or id, or undefined. Never reaches into another
 * universe, and for a non-GM never reaches a `gm_only` entry (undefined, exactly as for one that
 * does not exist). A non-GM gets an undiscovered entry back with its `body` and `aliases` already
 * emptied, so a tool that forgets to check `mayRead` still cannot leak them.
 */
export async function findEntry(
	ctx: ToolContext,
	reference: string
): Promise<ReadableEntry | undefined> {
	const audience = audienceOf(ctx.caller);
	const lookup = UUID.test(reference) ? eq(entity.id, reference) : eq(entity.slug, reference);
	const conditions: SQL[] = [eq(entity.universeId, ctx.universe.id), lookup];
	if (audience === 'table') conditions.push(publiclyVisible(entity.visibility));

	const [row] = await ctx.db
		.select({
			id: entity.id,
			slug: entity.slug,
			name: entity.name,
			kind: entityKind.key,
			rootKind: sql<string>`entity_kind_root_key(${entity.kindId})`,
			aliases: entity.aliases,
			body: entity.body,
			language: entity.language,
			visibility: entity.visibility,
			updatedAt: entity.updatedAt,
			revealed: entityRevealedExists(entity.id)
		})
		.from(entity)
		.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
		.where(and(...conditions))
		.limit(1);
	if (!row) return undefined;

	const visible = audience === 'gm' || row.revealed;
	return {
		id: row.id,
		slug: row.slug,
		name: row.name,
		kind: visible ? row.kind : row.rootKind,
		aliases: visible ? row.aliases : [],
		// `@canonry/lang`'s parser is the one definition of what a fence hides (guardrail 6).
		body: !visible ? '' : audience === 'gm' ? row.body : stripSecretsForPlayers(row.body),
		language: visible ? row.language : null,
		visibility: row.visibility,
		updatedAt: row.updatedAt,
		revealed: row.revealed
	};
}

/**
 * The entry of the caller's universe that already goes by `name`: its name, case-insensitively, or
 * one of its aliases. For a non-GM only what they could name anyway: a `gm_only` entry is never a
 * match (a clash with one would say it exists), and an undiscovered entry matches by its name only,
 * never by a hidden alias, as `nameContains` does (decision B36).
 */
export async function findEntryNamed(
	ctx: ToolContext,
	name: string
): Promise<ReadableEntry | undefined> {
	const lowered = name.trim().toLowerCase();
	if (lowered === '') return undefined;
	const byName = sql`lower(${entity.name}) = ${lowered}`;
	const byAlias = sql`exists (select 1 from jsonb_array_elements(${entity.aliases}) as a where lower(a ->> 'text') = ${lowered})`;
	const match =
		audienceOf(ctx.caller) === 'gm'
			? or(byName, byAlias)
			: and(
					publiclyVisible(entity.visibility),
					or(byName, and(entityRevealedExists(entity.id), byAlias))
				);
	const [row] = await ctx.db
		.select({ id: entity.id })
		.from(entity)
		.where(and(eq(entity.universeId, ctx.universe.id), match))
		.orderBy(entity.createdAt)
		.limit(1);
	return row ? findEntry(ctx, row.id) : undefined;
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
