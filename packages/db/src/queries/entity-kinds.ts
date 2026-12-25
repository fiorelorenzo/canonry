/**
 * The entity kind catalogue, LOR-1230: what `relation-types.ts` is for relation types,
 * for the kinds an entry can be (character, place, a GM's own "tavern" under place). The
 * shipped rows (`universe_id` null) are never written by anything here; every mutation
 * filters on `entity_kind.universe_id = universeId`, so a shipped row structurally cannot
 * match and be renamed, translated or deleted. Adding to the shipped six stays a
 * migration's job, and `SHIPPED_ENTITY_KINDS` (schema) is the list a test holds that
 * migration to.
 *
 * Nothing here is a proposal and none of it touches guardrail 1: a GM adding a kind, or
 * naming it in another language, is a direct human action in the same family as
 * renaming a relation type. `authorKind` is on the label input for the day a model's
 * translation could be accepted through this path; nothing drafts one now.
 */
import { and, asc, count, eq, isNull, or, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import type { Db } from '../client.js';
import { entity } from '../schema/entity.js';
import {
	buildEntityKindIndex,
	entityKind,
	entityKindLabel,
	isShippedEntityKind,
	SHIPPED_ENTITY_KIND_KEYS,
	type EntityKindIndex,
	type EntityKindKey,
	type ShippedEntityKind
} from '../schema/entity-kind.js';
import type { AuthorKind } from '../schema/enums.js';
import { proposal } from '../schema/proposal.js';
import { relationType } from '../schema/relation.js';

export type EntityKindRow = typeof entityKind.$inferSelect;
export type EntityKindLabelRow = typeof entityKindLabel.$inferSelect;

/** A `where` fragment: the kind in `kindIdColumn` is `key` or sits anywhere below it.
 * This is what makes "filter by place" include a tavern, and "not a session" exclude a GM's
 * own kind of session, without the caller first reading the catalogue to expand a list of
 * ids. The kinds below are listed once by the statement itself: the SQL function
 * `entity_kind_is_under` says the same, and called on every entry it walked the parent chain
 * once per row (230 ms on a 3000-entry world, 6 ms this way). An array and not `in (select)`,
 * so it stays a plain filter the planner applies before a costlier one beside it. */
export function entityKindIsUnder(kindIdColumn: SQLWrapper, key: EntityKindKey): SQL<boolean> {
	return sql<boolean>`${kindIdColumn} = any(array(
		with recursive below(id) as (
			select id from entity_kind where key = ${key}
			union all
			select k.id from entity_kind k join below b on k.parent_id = b.id
		)
		select id from below
	))`;
}

/** The key of the shipped kind a kind sits under. A shipped kind, which is what most entries
 * have, is read straight from its row; only a GM's own kind calls `entity_kind_root_key`,
 * which walks the parent chain and costs too much to call on every entry. */
export function entityKindRootKey(kindIdColumn: SQLWrapper): SQL<string> {
	return sql<string>`coalesce(
		(select k.key from entity_kind k where k.id = ${kindIdColumn} and k.parent_id is null),
		entity_kind_root_key(${kindIdColumn})
	)`;
}

export class UnknownEntityKindError extends Error {
	constructor(
		readonly key: string,
		universeId: string
	) {
		super(`universe "${universeId}" has no entity kind "${key}"`);
		this.name = 'UnknownEntityKindError';
	}
}

export class EntityKindNotOwnedError extends Error {
	constructor(kindId: string, universeId: string) {
		super(`entity_kind "${kindId}" is not a kind universe "${universeId}" owns`);
		this.name = 'EntityKindNotOwnedError';
	}
}

/** A universe already has a kind with this label, or one whose derived key would collide. */
export class EntityKindLabelConflictError extends Error {
	constructor(universeId: string, label: string) {
		super(`universe "${universeId}" already has an entity kind labelled "${label}"`);
		this.name = 'EntityKindLabelConflictError';
	}
}

/** The label would derive the key of a shipped kind ("Place" -> `place`), which is the
 * one thing a universe's own kind may not be: the key is what code holds, and "which
 * place" has to have one answer. */
export class EntityKindShippedKeyError extends Error {
	constructor(label: string) {
		super(`"${label}" would take the key of a kind Canonry ships`);
		this.name = 'EntityKindShippedKeyError';
	}
}

/** Deleting a kind that still has entries or kinds under it would orphan them. */
export class EntityKindInUseError extends Error {
	constructor(
		kindId: string,
		readonly entryCount: number,
		readonly childCount: number,
		readonly relationTypeCount: number,
		readonly proposalCount: number
	) {
		super(
			`entity_kind "${kindId}" is still used by ${entryCount} entries, ${childCount} child kinds, ${relationTypeCount} relation types and ${proposalCount} pending proposals`
		);
		this.name = 'EntityKindInUseError';
	}
}

function pgCause(err: unknown): { code?: string; constraint_name?: string } {
	const cause = err instanceof Error ? err.cause : err;
	return typeof cause === 'object' && cause !== null ? cause : {};
}

/** Every kind a universe can use: the shipped catalogue plus its own, unordered. The
 * read the web layer and the copilot build their `EntityKindIndex` from. */
export async function entityKindsForUniverse(
	db: Pick<Db, 'select'>,
	universeId: string
): Promise<EntityKindRow[]> {
	return db
		.select()
		.from(entityKind)
		.where(or(isNull(entityKind.universeId), eq(entityKind.universeId, universeId)));
}

export interface EntityKindCatalogueRow extends EntityKindRow {
	/** The key of this kind's parent, or null for a shipped root. */
	parentKey: EntityKindKey | null;
	/** The shipped kind this one ultimately renders as. A shipped kind is its own root. */
	rootKey: ShippedEntityKind;
	/** Entries of exactly this kind in this universe (not counting kinds below it); null
	 * unless the caller asked for it (`withUsage`), because counting is a subquery per kind
	 * that only the catalogue page has any use for. */
	usageCount: number | null;
	/** This kind's own per-locale labels, `null` for a shipped kind (a trigger makes a row
	 * for one impossible) and for an own kind nobody translated. */
	labels: Record<string, { label: string; authorKind: AuthorKind }> | null;
}

/** The kind catalogue for the settings page and every picker: shipped kinds first, then
 * the universe's own, each group in tree order (a kind directly after its parent) so a
 * flat list reads as an outline. */
export async function listEntityKindsForUniverse(
	db: Db,
	universeId: string,
	opts?: { withUsage?: boolean }
): Promise<EntityKindCatalogueRow[]> {
	const usageCount = opts?.withUsage
		? sql<number | null>`(
		select count(*)::int from ${entity}
		where ${entity.kindId} = "entity_kind"."id"
		and ${entity.universeId} = ${universeId}
	)`
		: sql<number | null>`null`;
	const labels = sql<Record<string, { label: string; authorKind: AuthorKind }> | null>`(
		select jsonb_object_agg(
			${entityKindLabel.locale},
			jsonb_build_object('label', ${entityKindLabel.label}, 'authorKind', ${entityKindLabel.authorKind})
		)
		from ${entityKindLabel}
		where ${entityKindLabel.entityKindId} = "entity_kind"."id"
	)`;
	const rows = await db
		.select({
			id: entityKind.id,
			universeId: entityKind.universeId,
			parentId: entityKind.parentId,
			key: entityKind.key,
			label: entityKind.label,
			createdAt: entityKind.createdAt,
			usageCount,
			labels
		})
		.from(entityKind)
		.where(or(isNull(entityKind.universeId), eq(entityKind.universeId, universeId)))
		.orderBy(sql`${entityKind.universeId} is null desc`, asc(entityKind.label));

	const keyById = new Map(rows.map((row) => [row.id, row.key]));
	const withParent = rows.map((row) => ({
		...row,
		parentKey: row.parentId ? (keyById.get(row.parentId) ?? null) : null
	}));
	const index = buildEntityKindIndex(withParent);

	// Tree order: each root, then everything below it depth first, siblings by label.
	const children = new Map<string | null, typeof withParent>();
	for (const row of withParent) {
		const siblings = children.get(row.parentKey) ?? [];
		siblings.push(row);
		children.set(row.parentKey, siblings);
	}
	const ordered: EntityKindCatalogueRow[] = [];
	const visit = (parentKey: string | null): void => {
		const siblings = (children.get(parentKey) ?? []).slice().sort((a, b) => {
			// The shipped six keep the order `SHIPPED_ENTITY_KINDS` lists them in, a
			// universe's own kinds sort by label.
			if (a.universeId === null && b.universeId === null) {
				return (
					SHIPPED_ENTITY_KIND_KEYS.indexOf(a.key as ShippedEntityKind) -
					SHIPPED_ENTITY_KIND_KEYS.indexOf(b.key as ShippedEntityKind)
				);
			}
			return a.label.localeCompare(b.label);
		});
		for (const row of siblings) {
			const rootKey = index.rootKey(row.key);
			if (rootKey === null) continue;
			ordered.push({ ...row, rootKey });
			visit(row.key);
		}
	};
	visit(null);
	return ordered;
}

/** The index for a universe, from a read. */
export async function entityKindIndexForUniverse(
	db: Pick<Db, 'select'>,
	universeId: string
): Promise<EntityKindIndex> {
	const rows = await entityKindsForUniverse(db, universeId);
	const keyById = new Map(rows.map((row) => [row.id, row.key]));
	return buildEntityKindIndex(
		rows.map((row) => ({
			key: row.key,
			parentKey: row.parentId ? (keyById.get(row.parentId) ?? null) : null
		}))
	);
}

/** The row id of the kind `key` names in this universe: a shipped kind's fixed id without
 * a read, otherwise the universe's own row. Throws `UnknownEntityKindError` for a key the
 * universe cannot see, which is the check that stops an entry being filed under another
 * universe's kind. */
export async function resolveEntityKindId(
	db: Pick<Db, 'select'>,
	universeId: string,
	key: EntityKindKey
): Promise<string> {
	const [row] = await db
		.select({ id: entityKind.id })
		.from(entityKind)
		.where(
			and(
				eq(entityKind.key, key),
				or(isNull(entityKind.universeId), eq(entityKind.universeId, universeId))
			)
		)
		.limit(1);
	if (!row) throw new UnknownEntityKindError(key, universeId);
	return row.id;
}

export interface CreateEntityKindInput {
	label: string;
	/** The key of the kind this one sits under: a shipped kind or one of the universe's own. */
	parentKey: EntityKindKey;
	/** Optional per-locale readings, written with the row (`authorKind` is always 'human'). */
	labels?: Record<string, string>;
}

/** Adds a kind under an existing one. The key is derived from the label by
 * `entity_kind_derive_key_trigger` and kept through renames. */
export async function createEntityKind(
	db: Db,
	universeId: string,
	input: CreateEntityKindInput
): Promise<EntityKindRow> {
	return db.transaction(async (tx) => {
		const parentId = await resolveEntityKindId(tx, universeId, input.parentKey);
		let created: EntityKindRow | undefined;
		try {
			[created] = await tx
				.insert(entityKind)
				.values({ universeId, parentId, label: input.label })
				.returning();
		} catch (err) {
			const cause = pgCause(err);
			if (cause.code === '23505') throw new EntityKindLabelConflictError(universeId, input.label);
			if (cause.code === '23514' && cause.constraint_name === 'entity_kind_key_not_shipped') {
				throw new EntityKindShippedKeyError(input.label);
			}
			throw err;
		}
		if (!created) throw new Error('createEntityKind: insert did not return a row');
		const labelRows = Object.entries(input.labels ?? {}).filter(([, text]) => text.trim() !== '');
		if (labelRows.length > 0) {
			await tx.insert(entityKindLabel).values(
				labelRows.map(([locale, text]) => ({
					entityKindId: created.id,
					locale,
					label: text.trim(),
					authorKind: 'human' as const
				}))
			);
		}
		return created;
	});
}

/** The key `entity_kind_derive_key` gives a label, in TypeScript, for the one question a
 * caller has to answer before a write reaches the trigger: would this name take a shipped
 * kind's key. `entity-kinds.test.ts` holds the two to agree on real labels. */
export function deriveEntityKindKey(label: string): string {
	const key = label
		.trim()
		.toLowerCase()
		.replace(/[àáâãäå]/g, 'a')
		.replace(/[èéêë]/g, 'e')
		.replace(/[ìíîï]/g, 'i')
		.replace(/[òóôõö]/g, 'o')
		.replace(/[ùúûü]/g, 'u')
		.replace(/[ýÿ]/g, 'y')
		.replace(/ñ/g, 'n')
		.replace(/ç/g, 'c')
		.replace(/[^a-z0-9]+/g, '_')
		.replace(/^_+|_+$/g, '');
	return key;
}

/** Renames a universe's own kind. Writes `label` only, never `key`: identity lives on the
 * key, so every entry, proposal patch and vector payload naming the kind keeps pointing at
 * it. A name that would derive a shipped kind's key is refused, as creating one is: the
 * kind keeps its own key, but two kinds a GM cannot tell apart by name ("Place" the
 * shipped one and "Place" a tavern renamed) is the confusion that rule exists to stop. */
export async function renameEntityKind(
	db: Db,
	universeId: string,
	kindId: string,
	label: string
): Promise<EntityKindRow> {
	if (isShippedEntityKind(deriveEntityKindKey(label))) throw new EntityKindShippedKeyError(label);
	try {
		const [updated] = await db
			.update(entityKind)
			.set({ label })
			.where(and(eq(entityKind.id, kindId), eq(entityKind.universeId, universeId)))
			.returning();
		if (!updated) throw new EntityKindNotOwnedError(kindId, universeId);
		return updated;
	} catch (err) {
		if (err instanceof EntityKindNotOwnedError) throw err;
		if (pgCause(err).code === '23505') throw new EntityKindLabelConflictError(universeId, label);
		throw err;
	}
}

export interface SetEntityKindLabelInput {
	locale: string;
	label: string;
	authorKind: AuthorKind;
}

/** Writes or revises one locale's reading of a universe's own kind. */
export async function setEntityKindLabel(
	db: Db,
	universeId: string,
	kindId: string,
	input: SetEntityKindLabelInput
): Promise<EntityKindLabelRow> {
	const [owned] = await db
		.select({ id: entityKind.id })
		.from(entityKind)
		.where(and(eq(entityKind.id, kindId), eq(entityKind.universeId, universeId)))
		.limit(1);
	if (!owned) throw new EntityKindNotOwnedError(kindId, universeId);

	const [row] = await db
		.insert(entityKindLabel)
		.values({
			entityKindId: kindId,
			locale: input.locale,
			label: input.label,
			authorKind: input.authorKind
		})
		.onConflictDoUpdate({
			target: [entityKindLabel.entityKindId, entityKindLabel.locale],
			set: { label: input.label, authorKind: input.authorKind, updatedAt: sql`now()` }
		})
		.returning();
	if (!row) throw new EntityKindNotOwnedError(kindId, universeId);
	return row;
}

/** Clears one locale's reading, back to the authored label. A locale never translated is
 * a no-op, which is the ordinary case for most locales on most submits of the form. */
export async function clearEntityKindLabel(
	db: Db,
	universeId: string,
	kindId: string,
	locale: string
): Promise<void> {
	const [owned] = await db
		.select({ id: entityKind.id })
		.from(entityKind)
		.where(and(eq(entityKind.id, kindId), eq(entityKind.universeId, universeId)))
		.limit(1);
	if (!owned) throw new EntityKindNotOwnedError(kindId, universeId);
	await db
		.delete(entityKindLabel)
		.where(and(eq(entityKindLabel.entityKindId, kindId), eq(entityKindLabel.locale, locale)));
}

/** Pending proposals of a universe that name each kind key: a `create` or `draft_entity`
 * declaring it as its type, a relation-type vocabulary proposal widening to it or listing it
 * in the allowed ends. Accepting any of them would file an entry or an allowance under the
 * kind, so none may be left waiting on a kind that is about to go. Keys nothing names are
 * absent. */
export async function pendingProposalCountsByKind(
	db: Pick<Db, 'execute'>,
	universeId: string
): Promise<Record<EntityKindKey, number>> {
	const rows = await db.execute<{ key: string; n: number }>(sql`
		select k as key, count(*)::int as n from (
			select ${proposal.patch}->>'type' as k from ${proposal}
				where ${proposal.universeId} = ${universeId} and ${proposal.outcome} = 'pending'
				and ${proposal.kind} in ('create', 'draft_entity')
			union all
			select ${proposal.patch}->>'addFrom' from ${proposal}
				where ${proposal.universeId} = ${universeId} and ${proposal.outcome} = 'pending'
				and ${proposal.kind} = 'relation_type_widen'
			union all
			select ${proposal.patch}->>'addTo' from ${proposal}
				where ${proposal.universeId} = ${universeId} and ${proposal.outcome} = 'pending'
				and ${proposal.kind} = 'relation_type_widen'
			union all
			select jsonb_array_elements_text(${proposal.patch}->'allowedFrom') from ${proposal}
				where ${proposal.universeId} = ${universeId} and ${proposal.outcome} = 'pending'
				and ${proposal.kind} = 'relation_type_new'
			union all
			select jsonb_array_elements_text(${proposal.patch}->'allowedTo') from ${proposal}
				where ${proposal.universeId} = ${universeId} and ${proposal.outcome} = 'pending'
				and ${proposal.kind} = 'relation_type_new'
		) named where k is not null group by k
	`);
	return Object.fromEntries(rows.map((row) => [row.key, Number(row.n)]));
}

/** Deletes a universe's own kind, refusing while anything still depends on it: entries of
 * the kind, kinds under it, a relation type of the universe that names its key, or a pending
 * proposal that names it. The refusal carries the counts, so the caller can say what blocks
 * it. */
export async function deleteEntityKind(db: Db, universeId: string, kindId: string): Promise<void> {
	await db.transaction(async (tx) => {
		const [kind] = await tx
			.select()
			.from(entityKind)
			.where(and(eq(entityKind.id, kindId), eq(entityKind.universeId, universeId)))
			.limit(1);
		if (!kind) throw new EntityKindNotOwnedError(kindId, universeId);

		const [[entries], [children], [relationTypes]] = await Promise.all([
			tx.select({ n: count() }).from(entity).where(eq(entity.kindId, kindId)),
			tx.select({ n: count() }).from(entityKind).where(eq(entityKind.parentId, kindId)),
			tx
				.select({ n: count() })
				.from(relationType)
				.where(
					and(
						eq(relationType.universeId, universeId),
						sql`(${kind.key} = any(${relationType.allowedFrom}) or ${kind.key} = any(${relationType.allowedTo}))`
					)
				)
		]);
		const entryCount = entries?.n ?? 0;
		const childCount = children?.n ?? 0;
		const relationTypeCount = relationTypes?.n ?? 0;
		const proposalCount = (await pendingProposalCountsByKind(tx, universeId))[kind.key] ?? 0;
		if (entryCount + childCount + relationTypeCount + proposalCount > 0) {
			throw new EntityKindInUseError(
				kindId,
				entryCount,
				childCount,
				relationTypeCount,
				proposalCount
			);
		}
		await tx.delete(entityKind).where(eq(entityKind.id, kindId));
	});
}
