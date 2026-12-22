/**
 * SPEC.md §17 / issue #122: `entity.language` is detected at write time, overridable by the
 * GM, and null when it is unknown or genuinely mixed - and a GM's explicit choice, including
 * that null "not sure / mixed" answer, is sticky forever. `entity.languageSource` is what
 * makes that possible (migration 0020): a 'detected' row is free to change on every save,
 * including down to null when an edit makes the body shorter or genuinely mixed, while a
 * 'human' row is never touched by detection again, because re-guessing a value the GM
 * already set is a fight with the software rather than a helpful default.
 *
 * Issue #145 (I7 = C, "one page, two modes") adds the browser this file never had: a
 * type-scoped, recency-sorted list plus per-type counts for the filter row, and
 * `createEntity` for the browser's "New entry" dialog. `createEntity` deliberately writes
 * nothing to `revision` - guardrail 2's one write path (`saveEntityBody`) is what a body
 * actually landing in canon goes through, and a freshly created entity has no body yet.
 * The dialog's whole job is establishing a name, a type and therefore a slug, then handing
 * off to the real editor at `/e/[slug]/edit`, which already calls `saveEntityBody` and
 * `scheduleCanonSaveJob` on its own first save - no second write path invented here.
 */
import { and, count, desc, eq, getTableColumns, inArray, sql } from 'drizzle-orm';
import {
	aliasTexts,
	detectLanguage,
	normalizeAliases,
	toLocale,
	type EntityAlias,
	type Locale
} from '@canonry/lang';
import type { Db } from '../client.js';
import { entity } from '../schema/entity.js';
import { entityKind, SHIPPED_ENTITY_KIND_KEYS } from '../schema/entity-kind.js';
import { entityKindIsUnder, resolveEntityKindId } from './entity-kinds.js';
import { claim } from '../schema/claim.js';
import { revision } from '../schema/revision.js';
import type { EntityVisibility, LanguageSource } from '../schema/enums.js';
import type { EntityKindKey } from '../schema/entity-kind.js';
import { withdrawHiddenText } from './revealed.js';

export interface EntityLanguageState {
	language: Locale | null;
	languageSource: LanguageSource;
}

export function slugifyEntityName(name: string): string {
	const base = name
		.normalize('NFKD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
	return base.length > 0 ? base : 'entry';
}

export type EntityRow = typeof entity.$inferSelect;

/** An entity row with the key of its kind, which the row itself no longer carries (it holds
 * `kind_id`). The shape every reader that used to read `entity.type` wants. */
export type EntityWithKind = EntityRow & { type: EntityKindKey };

const ENTITY_WITH_KIND_COLUMNS = { ...getTableColumns(entity), type: entityKind.key } as const;

/** One entry of a universe by slug, with its kind's key. */
export async function entityWithKindBySlug(
	db: Db,
	universeId: string,
	slug: string
): Promise<EntityWithKind | undefined> {
	const [row] = await db
		.select(ENTITY_WITH_KIND_COLUMNS)
		.from(entity)
		.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
		.where(and(eq(entity.universeId, universeId), eq(entity.slug, slug)))
		.limit(1);
	return row;
}

/** Entries by id, with their kind's keys. Ids that match nothing are simply absent. */
export async function entitiesWithKindByIds(
	db: Pick<Db, 'select'>,
	ids: readonly string[]
): Promise<EntityWithKind[]> {
	if (ids.length === 0) return [];
	return db
		.select(ENTITY_WITH_KIND_COLUMNS)
		.from(entity)
		.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
		.where(inArray(entity.id, [...ids]));
}

export interface CreateEntityInput {
	universeId: string;
	/** The kind's key: a shipped kind or one of the universe's own (`entity_kind.key`).
	 * Throws `UnknownEntityKindError` for a key the universe cannot see. */
	type: EntityKindKey;
	name: string;
}

/** The slug a new entry named `name` gets in `universeId`: the name's own, or the first free
 * `-2`, `-3`... after it, read across every entry of the universe (`entity_universe_slug_key` is
 * namespaced the same way). Two entries both named "Aldric" is a name typed twice, not a race
 * worth a bare insert-and-catch. Bounded, so a universe that somehow holds ninety-eight of them
 * gets the last suffix and the unique index is what refuses it. */
export async function uniqueEntitySlug(
	db: Pick<Db, 'query'>,
	universeId: string,
	name: string
): Promise<string> {
	const base = slugifyEntityName(name);
	let slug = base;
	for (let suffix = 2; suffix < 100; suffix += 1) {
		const existing = await db.query.entity.findFirst({
			where: (row, { and, eq: eqOp }) => and(eqOp(row.universeId, universeId), eqOp(row.slug, slug))
		});
		if (!existing) break;
		slug = `${base}-${suffix}`;
	}
	return slug;
}

/** The browser's "New entry" dialog (I7 = C): the smallest honest write that gets a GM
 * from a name and a type to a slug they can open in the real editor. Mirrors
 * `createWork`'s bounded-suffix slug loop, namespaced the same way `entity`'s own unique
 * index is (`entity_universe_slug_key`), for the same reason: two characters both named
 * "Aldric" is a GM typing the same name twice, not a race worth a bare insert-and-catch. */
export async function createEntity(db: Db, input: CreateEntityInput): Promise<EntityRow> {
	const slug = await uniqueEntitySlug(db, input.universeId, input.name);
	const kindId = await resolveEntityKindId(db, input.universeId, input.type);
	const [row] = await db
		.insert(entity)
		.values({ universeId: input.universeId, kindId, name: input.name, slug })
		.returning();
	if (!row) throw new Error('createEntity: insert did not return a row');
	return row;
}

/** Everything indexing an entity needs, read at the moment it runs rather than carried on
 * the job row that scheduled it (issue #703): the name, aliases and type the entity-level
 * point embeds, plus the body its chunks embed. Null when the entity has been deleted since,
 * which a background worker has to expect and which is not an error.
 *
 * `canon_save_job` denormalises `entity_name` so a finished job still reads as something a
 * human recognises after a rename; that is history, and history is the wrong thing to index.
 * A run that read a name from a row written four seconds ago would write a stale vector for
 * every rename, and it could not see the aliases or the type at all, because the row has
 * never carried them. */
export interface EntityIndexTarget {
	id: string;
	universeId: string;
	name: string;
	aliases: string[];
	type: EntityKindKey;
	body: string;
}

/** The alias *texts*: the index embeds names, and an alias's language says nothing the vector
 * has to know (LOR-1232). */
function toIndexTarget(row: Omit<EntityIndexTarget, 'aliases'> & { aliases: EntityAlias[] }) {
	return { ...row, aliases: aliasTexts(row.aliases) } satisfies EntityIndexTarget;
}

const ENTITY_INDEX_TARGET_COLUMNS = {
	id: entity.id,
	universeId: entity.universeId,
	name: entity.name,
	aliases: entity.aliases,
	type: entityKind.key,
	body: entity.body
} as const;

export async function entityIndexTargetById(
	db: Db,
	entityId: string
): Promise<EntityIndexTarget | null> {
	const [row] = await db
		.select(ENTITY_INDEX_TARGET_COLUMNS)
		.from(entity)
		.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
		.where(eq(entity.id, entityId))
		.limit(1);
	return row ? toIndexTarget(row) : null;
}

/** The same target, reached from a revision instead of an entity id (issue #703). An
 * accepted import proposal names the entity it wrote only through its `appliedRevisionId` -
 * `acceptProposal` creates the entity inside its own transaction and never writes the new id
 * back onto the proposal row - so this is the one read that turns an accept's return value
 * into something the index job can be scheduled for. Null for a revision that does not
 * exist, and callers pass `appliedRevisionId` which is null for a relation or a
 * relation-type-vocabulary accept, neither of which writes an entity at all. */
export async function entityIndexTargetByRevisionId(
	db: Db,
	revisionId: string
): Promise<EntityIndexTarget | null> {
	const [row] = await db
		.select(ENTITY_INDEX_TARGET_COLUMNS)
		.from(revision)
		.innerJoin(entity, eq(entity.id, revision.entityId))
		.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
		.where(eq(revision.id, revisionId))
		.limit(1);
	return row ? toIndexTarget(row) : null;
}

/** Just enough of an entity to schedule an index job for it (issue #709): the id the job
 * keys on and the name the row denormalises so a finished job still reads as something a
 * human recognises.
 *
 * Deliberately not `listEntitiesForUniverse`, which is the browser's query: that one pulls
 * every `body` in the universe across the wire to cut a 160-character excerpt out of it, and
 * a backfill enumerating two thousand entries has no use for two thousand bodies. It also
 * caps at 500 by default, which for this caller would silently mean "backfill the first five
 * hundred and call it complete".
 *
 * Newest change first, so a backfill returns the entries a GM has touched most recently to
 * retrieval soonest - the ones a question is most likely to be about while the rest of the
 * fan-out is still draining. */
export interface EntityIndexCandidate {
	id: string;
	name: string;
}

export async function entityIndexCandidatesForUniverse(
	db: Db,
	universeId: string
): Promise<EntityIndexCandidate[]> {
	return db
		.select({ id: entity.id, name: entity.name })
		.from(entity)
		.where(eq(entity.universeId, universeId))
		.orderBy(desc(entity.updatedAt));
}

export interface EntityBrowserRow {
	id: string;
	name: string;
	type: EntityKindKey;
	slug: string;
	excerpt: string;
	updatedAt: Date;
	/** O2 (#284), read by O1's home cards (#283): the entry's chosen cover, or null. A
	 * caller turns it into `/w/<slug>/e/<entry>/media/<id>`; nothing here knows a URL. */
	coverAssetId: string | null;
}

export interface ListEntitiesOptions {
	type?: EntityKindKey;
	limit?: number;
}

const BROWSER_EXCERPT_LENGTH = 160;

function browserExcerpt(body: string): string {
	const firstParagraph = (body.split('\n\n')[0] ?? '').trim();
	return firstParagraph.length > BROWSER_EXCERPT_LENGTH
		? `${firstParagraph.slice(0, BROWSER_EXCERPT_LENGTH)}…`
		: firstParagraph;
}

/** I7 = C's browser with no search box in play: every entry in a universe (or every entry
 * of one filtered type), newest change first (the decided default sort - a ranked-by-
 * staleness sort was rejected in the artifact as a model's judgment steering what a GM
 * reads before they've read anything). `searchEntitiesByNameOrAlias` (`table-search.ts`)
 * is the other half, for when there is a query to rank against. */
export async function listEntitiesForUniverse(
	db: Db,
	universeId: string,
	opts?: ListEntitiesOptions
): Promise<EntityBrowserRow[]> {
	const rows = await db
		.select({
			id: entity.id,
			name: entity.name,
			slug: entity.slug,
			type: entityKind.key,
			body: entity.body,
			updatedAt: entity.updatedAt,
			coverAssetId: entity.coverAssetId
		})
		.from(entity)
		.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
		.where(
			opts?.type
				? and(eq(entity.universeId, universeId), entityKindIsUnder(entity.kindId, opts.type))
				: eq(entity.universeId, universeId)
		)
		.orderBy(desc(entity.updatedAt))
		.limit(opts?.limit ?? 500);
	return rows.map((row) => ({
		id: row.id,
		name: row.name,
		type: row.type,
		slug: row.slug,
		excerpt: browserExcerpt(row.body),
		updatedAt: row.updatedAt,
		coverAssetId: row.coverAssetId
	}));
}

/** O1 = C (#283): which column the entry table is sorted by. Exactly the five columns the
 * table draws, so a header is the only thing that can order it - a hidden sixth order
 * (search relevance, say) would make the caret in the header a lie about what a reader is
 * looking at. */
export type EntityBrowserSort = 'name' | 'type' | 'relations' | 'facts' | 'changed';

export interface EntityBrowserPageOptions {
	type?: EntityKindKey;
	/** Narrows by name, alias or body - unlike `searchEntitiesByNameOrAlias`'s ranked
	 * name/alias match for the palette (#149), a word only the prose uses still has to
	 * find its entry here. It filters and never reorders: see `EntityBrowserSort`. */
	query?: string;
	/** The reader's locale, which orders kinds of the same shipped root by their name in it.
	 * Without it they order by the name as authored. */
	locale?: string;
	sort?: EntityBrowserSort;
	direction?: 'asc' | 'desc';
	/** Page size. */
	limit?: number;
	offset?: number;
}

export interface EntityBrowserPageRow extends EntityBrowserRow {
	/** Both directions of a relation, which is how the relations panel counts them too: the
	 * active claims of an entity predicate that name the entry at either end, once per
	 * predicate, direction, other entry and interval however many sources say it
	 * (`relationsFor`'s key: a relationship that held twice is two rows there, so two here). */
	relationCount: number;
	factCount: number;
}

export interface EntityBrowserPage {
	rows: EntityBrowserPageRow[];
	/** Rows matching `type` and `query`, ignoring `limit`/`offset` - the denominator the
	 * table's footer divides into pages. Counted rather than inferred from `rows.length`,
	 * so an offset past the end still reports the true total instead of zero. */
	total: number;
}

const ORDER_BY: Record<EntityBrowserSort, { asc: string; desc: string }> = {
	// Ordering on the output alias rather than repeating each expression: Postgres allows
	// it, and the alternative is writing the two count subqueries twice each.
	name: { asc: 'lower(e.name) asc', desc: 'lower(e.name) desc' },
	// Replaced by `orderBy` in `entityBrowserPage`: a kind's place in the order depends on its shipped root and
	// on the reader's locale, neither of which a fixed string can say.
	type: { asc: '', desc: '' },
	relations: { asc: 'relation_count asc', desc: 'relation_count desc' },
	facts: { asc: 'fact_count asc', desc: 'fact_count desc' },
	changed: { asc: 'e.updated_at asc', desc: 'e.updated_at desc' }
};

/**
 * O1 = C (#283): the entry browser at `/w/<slug>/entries`, with the pagination the flat
 * list never had. The page this replaces took up to 500 rows and drew no pages, which was
 * already wrong for a world bigger than the sample one and becomes a visible lie the moment
 * a footer says "page 1 of 3".
 *
 * The two counts are correlated subqueries rather than joins: a `group by` over a join to
 * a claim's two ends at once multiplies the rows of one by the other before counting, and
 * getting that right needs two separate aggregates anyway. Both read an indexed column
 * (`claim_subject_idx` and `claim_object_entity_idx`).
 */
export async function entityBrowserPage(
	db: Db,
	universeId: string,
	opts?: EntityBrowserPageOptions
): Promise<EntityBrowserPage> {
	const q = opts?.query?.trim() ?? '';
	const typeFilter = opts?.type ? sql`and entity_kind_is_under(e.kind_id, ${opts.type})` : sql``;
	const queryFilter = q
		? sql`and (
				e.name ilike ${'%' + q + '%'}
				or exists (select 1 from jsonb_array_elements(e.aliases) a where a ->> 'text' ilike ${'%' + q + '%'})
				or e.body ilike ${'%' + q + '%'}
			)`
		: sql``;
	const where = sql`where e.universe_id = ${universeId} ${typeFilter} ${queryFilter}`;
	const direction = opts?.direction ?? 'desc';
	const sort = opts?.sort ?? 'changed';
	// Sorting by type follows the order the product lists its kinds in (character, place,
	// faction, item, event, session) by each entry's shipped root, a root before the kinds
	// under it, then by the kind's name in the reader's language.
	const dir = sql.raw(direction === 'asc' ? 'asc' : 'desc');
	const rootOrder = sql.join(
		SHIPPED_ENTITY_KIND_KEYS.map((key) => sql`${key}`),
		sql`, `
	);
	const orderBy =
		sort === 'type'
			? sql`array_position(array[${rootOrder}]::text[], entity_kind_root_key(e.kind_id)) ${dir},
				(k.parent_id is not null) asc,
				lower(coalesce(
					(select l.label from entity_kind_label l where l.entity_kind_id = k.id and l.locale = ${opts?.locale ?? ''}),
					k.label
				)) ${dir}`
			: sql.raw(ORDER_BY[sort][direction]);
	const limit = opts?.limit ?? 25;
	const offset = opts?.offset ?? 0;

	const [rows, totals] = await Promise.all([
		db.execute<{
			id: string;
			name: string;
			type: EntityKindKey;
			slug: string;
			body: string;
			// `db.execute`'s raw sql tag skips the query builder's type mapping, so
			// timestamptz comes back as text and the counts as strings (bigint).
			updated_at: string;
			cover_asset_id: string | null;
			relation_count: string;
			fact_count: string;
		}>(sql`
			select
				e.id, e.name, k.key as type, e.slug, e.body, e.updated_at, e.cover_asset_id,
				(
					select count(distinct (c.predicate_id, c.subject_entity_id = e.id, case when c.subject_entity_id = e.id then c.object_entity_id else c.subject_entity_id end, c.valid_from, c.valid_to))
					from ${claim} c
					where c.status = 'active' and c.object_entity_id is not null and c.source_kind <> 'derived'
						and (c.subject_entity_id = e.id or c.object_entity_id = e.id)
				) as relation_count,
				(
					select count(*) from ${claim} f
					where f.subject_entity_id = e.id and f.status = 'active' and f.source_kind <> 'derived'
						and f.object_literal is not null and f.span_start is not null
				) as fact_count
			from ${entity} e
			join ${entityKind} k on k.id = e.kind_id
			${where}
			order by ${orderBy}, lower(e.name) asc, e.id asc
			limit ${limit} offset ${offset}
		`),
		db.execute<{ total: string }>(sql`
			select count(*) as total from ${entity} e
			${where}
		`)
	]);

	return {
		rows: rows.map((row) => ({
			id: row.id,
			name: row.name,
			type: row.type,
			slug: row.slug,
			excerpt: browserExcerpt(row.body),
			updatedAt: new Date(row.updated_at),
			coverAssetId: row.cover_asset_id,
			relationCount: Number(row.relation_count),
			factCount: Number(row.fact_count)
		})),
		total: Number(totals[0]?.total ?? 0)
	};
}

/** The filter row's "real counts": entries per kind key, exactly (a tavern counts as a
 * tavern here, not also as a place) - the roll-up through the hierarchy is the caller's,
 * because only the caller knows which kinds it draws a chip for. Never a hardcoded map: a
 * universe with no items yet still shows a real zero, which the caller reads as a missing
 * key. */
export async function entityCountsByType(
	db: Db,
	universeId: string
): Promise<Record<EntityKindKey, number>> {
	const rows = await db
		.select({ type: entityKind.key, count: count() })
		.from(entity)
		.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
		.where(eq(entity.universeId, universeId))
		.groupBy(entityKind.key);
	const counts: Record<EntityKindKey, number> = {};
	for (const row of rows) counts[row.type] = row.count;
	return counts;
}

export interface EntityLanguageState {
	language: Locale | null;
	languageSource: LanguageSource;
}

/** What a caller reads off the `entity` row: `language` is a plain `text` column at the
 * schema level (drizzle has no way to know it only ever holds a `Locale`), so this is
 * `toLocale`-narrowed here rather than trusted at every call site. */
export interface StoredEntityLanguage {
	language: string | null;
	languageSource: LanguageSource;
}

/**
 * The pure decision, kept separate from any I/O so it is trivial to unit-test: a 'human'
 * row passes through untouched (narrowed, never re-guessed), a 'detected' row is replaced
 * by whatever the heuristic says right now (including null, which is an honest downgrade,
 * not a bug).
 */
export function nextEntityLanguage(
	current: StoredEntityLanguage,
	body: string
): EntityLanguageState {
	if (current.languageSource === 'human') {
		return { language: toLocale(current.language), languageSource: 'human' };
	}
	return { language: detectLanguage(body), languageSource: 'detected' };
}

/**
 * The accept-time counterpart to `nextEntityLanguage`, for guardrail 1's own writer
 * (`acceptProposal`, `packages/db/src/queries/proposals.ts`): an import's per-document
 * detection (`patch.language`, a signal read over the whole source document rather than a
 * short merged entity summary) is more reliable than re-running the heuristic over the
 * patch's own body, so it wins when present. Still never touches a 'human' row, and still
 * falls back to `detectLanguage` on the resulting body when the patch carries nothing.
 */
export function languageFromAcceptedPatch(
	current: StoredEntityLanguage,
	patchLanguage: string | undefined,
	body: string
): EntityLanguageState {
	if (current.languageSource === 'human') {
		return { language: toLocale(current.language), languageSource: 'human' };
	}
	return { language: toLocale(patchLanguage) ?? detectLanguage(body), languageSource: 'detected' };
}

export interface SaveEntityBodyInput {
	universeId: string;
	entityId: string;
	entityName: string;
	entityAliases: EntityAlias[];
	parentRevisionId?: string;
	authorUserId: string;
	body: string;
	/** The entity's language state before this save, so detection can refuse to run over a
	 * human's choice. Callers already have this from the row they loaded to get here. */
	current: StoredEntityLanguage;
}

export interface SaveEntityBodyResult extends EntityLanguageState {
	revisionId: string;
}

/** Keeps a whole entry to the GM, or lets it be revealed again (LOR-1679). Keeping it takes it off
 * every players' page at once, since every players' query reads this column; what was revealed of
 * it is kept, so allowing it again gives players back exactly what they last read and nothing
 * since. False when the universe has no such entry. */
export async function setEntityVisibility(
	db: Db,
	input: { universeId: string; entityId: string; visibility: EntityVisibility }
): Promise<boolean> {
	const rows = await db
		.update(entity)
		.set({ visibility: input.visibility, updatedAt: new Date() })
		.where(and(eq(entity.id, input.entityId), eq(entity.universeId, input.universeId)))
		.returning({ id: entity.id });
	return rows.length > 0;
}

/**
 * The one write path for a human edit to an entry's body: a `revision` row and the
 * entity's own body move together (issue #86, guardrail 2), and `entity.language` is
 * recomputed in the same transaction so nothing ever reads a committed entity whose
 * language disagrees with the body that produced it.
 */
export async function saveEntityBody(
	db: Db,
	input: SaveEntityBodyInput
): Promise<SaveEntityBodyResult> {
	const next = nextEntityLanguage(input.current, input.body);
	return db.transaction(async (tx) => {
		const [rev] = await tx
			.insert(revision)
			.values({
				universeId: input.universeId,
				entityId: input.entityId,
				parentRevisionId: input.parentRevisionId,
				authorKind: 'human',
				authorUserId: input.authorUserId,
				name: input.entityName,
				aliases: input.entityAliases,
				body: input.body
			})
			.returning({ id: revision.id });
		if (!rev) throw new Error('revision insert returned no row');
		await tx
			.update(entity)
			.set({
				body: input.body,
				language: next.language,
				languageSource: next.languageSource,
				updatedAt: new Date()
			})
			.where(eq(entity.id, input.entityId));
		await withdrawHiddenText(tx, input.entityId, input.body);
		return { revisionId: rev.id, ...next };
	});
}

export interface SetEntityAliasesInput {
	universeId: string;
	entityId: string;
	/** The whole list as the GM wants it, in order. Normalised here against the entry's own name. */
	aliases: EntityAlias[];
	authorUserId: string;
}

/**
 * LOR-1232: the GM sets an entry's aliases and each one's language. A human edit of the entry's
 * own words, so it is a `revision` (guardrail 2: history stays true to what the entry said, and an
 * undo of a later proposal restores these aliases rather than the ones from before) and it moves
 * `entity.updated_at`, in one transaction. Not an AI write and not a proposal: the GM is the author.
 * Returns the list as stored, after normalisation. Null for an entry that is not in the universe.
 */
export async function setEntityAliases(
	db: Db,
	input: SetEntityAliasesInput
): Promise<EntityAlias[] | null> {
	return db.transaction(async (tx) => {
		const [current] = await tx
			.select({ name: entity.name, body: entity.body, aliases: entity.aliases })
			.from(entity)
			.where(and(eq(entity.id, input.entityId), eq(entity.universeId, input.universeId)))
			.for('update');
		if (!current) return null;
		const aliases = normalizeAliases(input.aliases, current.name);
		// Nothing changed: no revision, no new `updated_at`.
		if (JSON.stringify(aliases) === JSON.stringify(current.aliases)) return aliases;
		const [parent] = await tx
			.select({ id: revision.id })
			.from(revision)
			.where(eq(revision.entityId, input.entityId))
			.orderBy(desc(revision.createdAt))
			.limit(1);
		await tx.insert(revision).values({
			universeId: input.universeId,
			entityId: input.entityId,
			parentRevisionId: parent?.id,
			authorKind: 'human',
			authorUserId: input.authorUserId,
			name: current.name,
			aliases,
			body: current.body
		});
		await tx
			.update(entity)
			.set({ aliases, updatedAt: new Date() })
			.where(eq(entity.id, input.entityId));
		return aliases;
	});
}

/**
 * The GM's explicit choice from the entry's own language control, including "not sure /
 * mixed" (`language: null`) - always recorded as 'human', so it is never revisited by a
 * later save's detection pass.
 */
export async function setEntityLanguage(
	db: Db,
	input: { entityId: string; language: Locale | null }
): Promise<EntityLanguageState> {
	const next: EntityLanguageState = { language: input.language, languageSource: 'human' };
	await db
		.update(entity)
		.set({ language: next.language, languageSource: next.languageSource })
		.where(eq(entity.id, input.entityId));
	return next;
}

/**
 * "Auto-detect" on the control: reverts a human override back to automatic and, rather than
 * leaving a stale value sitting under the new 'detected' provenance until the entry's next
 * save, immediately re-runs the heuristic against the body as it stands right now.
 */
export async function resetEntityLanguageToDetected(
	db: Db,
	input: { entityId: string }
): Promise<EntityLanguageState> {
	const [current] = await db
		.select({ body: entity.body })
		.from(entity)
		.where(eq(entity.id, input.entityId));
	if (!current) throw new Error(`entity ${input.entityId} does not exist`);
	const next: EntityLanguageState = {
		language: detectLanguage(current.body),
		languageSource: 'detected'
	};
	await db
		.update(entity)
		.set({ language: next.language, languageSource: next.languageSource })
		.where(eq(entity.id, input.entityId));
	return next;
}

/**
 * O2 (#284): the one function anywhere that writes `entity.cover_asset_id`, kept alone the
 * same way `setMediaAssetGmOnly` is the only writer of `media_asset.gm_only` and for the
 * same reason. "Use as cover" in the Images panel is an accept (guardrail 1): a picture
 * a model generated becomes the entry's face because a person pressed something that says
 * so, so there must be exactly one place that write can come from, and no code path may
 * reach it as a side effect of generating, attaching, uploading or marking gm_only.
 *
 * `mediaAssetId: null` clears the cover, which is the same deliberate act in reverse rather
 * than a separate undo surface. Whether the asset belongs to this entry, and whether it is
 * an image at all, is the caller's check: this module only reads and writes Postgres.
 */
export async function setEntityCover(
	db: Db,
	input: { entityId: string; mediaAssetId: string | null }
): Promise<{ coverAssetId: string | null }> {
	const [updated] = await db
		.update(entity)
		.set({ coverAssetId: input.mediaAssetId })
		.where(eq(entity.id, input.entityId))
		.returning({ coverAssetId: entity.coverAssetId });
	if (!updated) throw new Error(`entity ${input.entityId} does not exist`);
	return updated;
}
