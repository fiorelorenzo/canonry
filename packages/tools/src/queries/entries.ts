import { and, eq, ne, sql, type SQL, type SQLWrapper } from '@canonry/db';
import { entity, entityKind, revelation } from '@canonry/db/schema';
import { stripSecretsForPlayers } from '@canonry/lang';
import { audienceOf, type ToolContext } from '../context.js';
import type { EntryRef } from '../schemas.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** SQL for "this entry has a confirmed revelation": the one condition under which a `table`
 * caller reads more than its name (decision E7). */
export function entryRevealed(entityId: SQLWrapper): SQL<boolean> {
	return sql<boolean>`exists (
		select 1 from ${revelation} rv
		where rv.entity_id = ${entityId} and rv.kind = 'entity' and rv.confirmed_at is not null
	)`;
}

/** An entry the caller may read, with what every tool that names one needs. */
export interface ReadableEntry {
	id: string;
	slug: string;
	name: string;
	/** The kind to show this caller: the entry's own kind for a GM or a revealed entry, its
	 * shipped root kind for an undiscovered one a `table` caller can see by name. */
	kind: string;
	aliases: string[];
	/** The body this caller may read: a `table` caller's has its secret and GM-note blocks removed.
	 * Character offsets into it are not offsets into the stored body. */
	body: string;
	language: string | null;
	visibility: 'gm_only' | 'revealable';
	updatedAt: Date;
	/** False only for a `table` caller reading an undiscovered entry: the caller gets the
	 * name and kind and nothing else, so every other field above is to be ignored. */
	revealed: boolean;
}

export function entryRef(entry: Pick<ReadableEntry, 'id' | 'slug' | 'name' | 'kind'>): EntryRef {
	return { id: entry.id, slug: entry.slug, name: entry.name, kind: entry.kind };
}

/**
 * One entry of the caller's universe by slug or id, or undefined. Never reaches into another
 * universe, and for a `table` caller never reaches a `gm_only` entry (undefined, exactly as for
 * one that does not exist). A `table` caller gets an undiscovered entry back with `revealed:
 * false`: its `body` and `aliases` are already emptied here, so a tool that forgets to check the
 * flag still cannot leak them.
 */
export async function findEntry(
	ctx: ToolContext,
	reference: string
): Promise<ReadableEntry | undefined> {
	const audience = audienceOf(ctx.caller);
	const lookup = UUID.test(reference) ? eq(entity.id, reference) : eq(entity.slug, reference);
	const conditions: SQL[] = [eq(entity.universeId, ctx.universe.id), lookup];
	if (audience === 'table') conditions.push(ne(entity.visibility, 'gm_only'));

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
			revealed: entryRevealed(entity.id)
		})
		.from(entity)
		.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
		.where(and(...conditions))
		.limit(1);
	if (!row) return undefined;

	const revealed = audience === 'gm' || row.revealed;
	return {
		id: row.id,
		slug: row.slug,
		name: row.name,
		kind: revealed ? row.kind : row.rootKind,
		aliases: revealed ? row.aliases : [],
		// `@canonry/lang`'s parser is the one definition of what a fence hides (guardrail 6). The
		// offsets of a stripped body are not the stored body's, so no span is ever taken from it.
		body: !revealed ? '' : audience === 'gm' ? row.body : stripSecretsForPlayers(row.body),
		language: revealed ? row.language : null,
		visibility: row.visibility,
		updatedAt: row.updatedAt,
		revealed
	};
}
