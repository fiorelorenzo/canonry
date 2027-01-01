import { and, asc, count, eq, ne, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { readAliases, type EntityAlias } from '@canonry/lang';
import type { Db } from '../client.js';
import { claim } from '../schema/claim.js';
import { entity } from '../schema/entity.js';
import { relationType } from '../schema/relation.js';
import { keptToGm } from './link-marks.js';
import type { EntityVisibility } from '../schema/enums.js';
import type { EntityKindKey } from '../schema/entity-kind.js';
import { universe } from '../schema/universe.js';

export interface UniverseExportMeta {
	id: string;
	name: string;
	slug: string;
}

export interface ExportEntityRow {
	name: string;
	type: EntityKindKey;
	/** Each alias with its language (LOR-1232), in the order the GM put them. */
	aliases: EntityAlias[];
	slug: string;
	visibility: EntityVisibility;
	body: string;
	createdAt: Date;
	updatedAt: Date;
}

/** Rows fetched per round trip to Postgres while streaming an export. Large enough that a
 * thousand-entity universe still only takes a handful of fetches, small enough that one
 * batch in memory is never the bottleneck a whole-universe `select` would be. */
const EXPORT_CURSOR_BATCH_SIZE = 200;

/** Issue #21: the universe a slug names, or undefined if none exists. `universe.slug` is
 * globally unique (decision J1, issue #153), so one row is the whole answer - there is
 * no owner to disambiguate against. That matters most for `/p/<slug>` (via apps/web's
 * loadPublicUniverse), the one link a GM shares with people outside the product: a slug
 * that could resolve differently per reader would not be a shareable URL. The GM export
 * route reuses this same lookup after its own access check. The README this feeds needs
 * the name, and the route needs the id to scope the entity stream below. */
export async function universeForExport(
	db: Db,
	slug: string
): Promise<UniverseExportMeta | undefined> {
	const rows = await db
		.select({ id: universe.id, name: universe.name, slug: universe.slug })
		.from(universe)
		.where(eq(universe.slug, slug))
		.limit(1);
	return rows[0];
}

/** Issue #21: how many files the export's README should say it contains. A cheap count
 * query kept separate from `streamEntitiesForExport` below, so the README can report an
 * accurate total without the caller having to buffer the streamed rows first just to
 * count them. */
export async function countEntitiesForExport(db: Db, universeId: string): Promise<number> {
	const rows = await db
		.select({ total: count() })
		.from(entity)
		.where(eq(entity.universeId, universeId));
	return rows[0]?.total ?? 0;
}

/** A link between two entries, or a fact about one, as the export lists it (LOR-2267). */
export interface ExportLinkRow {
	subject: string;
	predicate: string;
	/** The other entry, or null for a fact, whose words are in `value`. */
	object: string | null;
	value: unknown;
	validFrom: number | null;
	validTo: number | null;
	/** The GM keeps it: "only for you". */
	kept: boolean;
	/** Either end is a GM-only entry. */
	gmEntry: boolean;
	/** It has been revealed to the players. */
	revealed: boolean;
}

/** Every active link and fact somebody or a reading said, by entry; what a rule derives from
 * them is not listed, since it follows from these. */
export async function linksForExport(db: Db, universeId: string): Promise<ExportLinkRow[]> {
	const other = alias(entity, 'other');
	return db
		.select({
			subject: entity.name,
			predicate: relationType.label,
			object: other.name,
			value: claim.objectLiteral,
			validFrom: claim.validFrom,
			validTo: claim.validTo,
			kept: keptToGm(claim.id),
			gmEntry: sql<boolean>`${entity.visibility} = 'gm_only' or coalesce(${other.visibility} = 'gm_only', false)`,
			// Spelled out: an interpolated column would correlate with the inner table.
			revealed: sql<boolean>`exists (select 1 from revelation rv
				where rv.claim_id = "claim"."id" and rv.confirmed_at is not null)`
		})
		.from(claim)
		.innerJoin(entity, eq(entity.id, claim.subjectEntityId))
		.innerJoin(relationType, eq(relationType.id, claim.predicateId))
		.leftJoin(other, eq(other.id, claim.objectEntityId))
		.where(
			and(
				eq(claim.universeId, universeId),
				eq(claim.status, 'active'),
				ne(claim.sourceKind, 'derived')
			)
		)
		.orderBy(asc(entity.name), asc(relationType.label), asc(claim.id));
}

/** Issue #21 acceptance: one row per entity, one file the caller writes into the zip per
 * row. Reads through `db.$client` (postgres.js) directly rather than drizzle's query
 * builder because only postgres.js exposes a server-side cursor here: `.cursor()` opens
 * an implicit transaction and `FETCH`es `EXPORT_CURSOR_BATCH_SIZE` rows at a time, so a
 * universe with thousands of entries never sits in Node memory all at once - only the
 * batch currently in flight does. `apps/web/src/lib/server/export.ts` consumes this
 * generator and writes each entity straight into a streaming zip entry as it arrives.
 *
 * Reads `entity.body` and nothing from `revision`: the entity row is already exactly
 * what's canon (guardrail 1 - nothing else ever writes it), which is also what F4's
 * "rejected outright" list requires: an export must never carry an unaccepted proposal.
 * Ordered by slug, which is also each file's name, so two exports of an unchanged
 * universe list identically. */
export async function* streamEntitiesForExport(
	db: Db,
	universeId: string
): AsyncGenerator<ExportEntityRow> {
	const client = db.$client;
	const query = client<
		{
			name: string;
			type: EntityKindKey;
			// jsonb comes back off `$client` as the driver's text for the same reason timestamptz
			// does (below), so it is read through `readAliases`, which parses a string.
			aliases: unknown;
			slug: string;
			visibility: EntityVisibility;
			body: string;
			// `db.$client` is the raw postgres.js client drizzle wraps; drizzle disables its
			// automatic Date parsing so its own query builder can do the mapping, which means
			// a tagged-template query run straight off `$client` (as this one is) gets the
			// driver's unparsed text form back for timestamptz, not a Date.
			created_at: string;
			updated_at: string;
		}[]
	>`
		select e.name, k.key as type, e.aliases, e.slug, e.visibility, e.body, e.created_at, e.updated_at
		from entity e
		join entity_kind k on k.id = e.kind_id
		where e.universe_id = ${universeId}
		order by e.slug
	`;
	for await (const rows of query.cursor(EXPORT_CURSOR_BATCH_SIZE)) {
		for (const row of rows) {
			yield {
				name: row.name,
				type: row.type,
				aliases: readAliases(row.aliases),
				slug: row.slug,
				visibility: row.visibility,
				body: row.body,
				createdAt: new Date(row.created_at),
				updatedAt: new Date(row.updated_at)
			};
		}
	}
}
