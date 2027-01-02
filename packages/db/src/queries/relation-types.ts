/**
 * SPEC.md §4.2's catalogue, decision K1 (DECISIONS.md "Round six"): relation types are
 * free labels, reconciled. This file is shared by agreement between two issues: #189's
 * resolver read path (`relationTypesForUniverse`, added alongside this comment) and
 * #192's settings page below it - the plain GM-initiated CRUD behind the catalogue a GM
 * can see: list with usage counts, rename, merge, widen. Nothing below is a proposal and
 * none of it touches guardrail 1 - a GM reading the catalogue directly and renaming,
 * merging or widening their own universe's types is a direct human action, the same kind
 * of write accepting an import proposal already is, not a model output landing unreviewed.
 *
 * The shipped catalogue (`relation_type.universe_id` null) is never written by anything
 * here. Every mutation below filters on `relation_type.universe_id = universeId`, so a
 * shipped row structurally cannot match and be renamed, widened or merged away - that is
 * enforced by the query shape, not left to a caller to remember. Adding to the shipped
 * ten stays a migration's job (0001_seed_relation_type_catalogue.sql,
 * 0029_containment_and_protects_relations.sql).
 *
 * #198 adds one more direct human write of the same kind: `setRelationTypeLabel` /
 * `clearRelationTypeLabel` let a GM author a per-locale reading of their own type, from
 * the catalogue page, right next to rename/widen/merge above. Ownership-checked the
 * same way, and not a proposal either - the model-authored half of #198 (a copilot
 * proposing a translation, accepted or rejected like any other queue item) is
 * deliberately not built here; see #198's own tracking note for what that would need.
 */
import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { Db } from '../client.js';
import type { AuthorKind, RelationCardinality } from '../schema/enums.js';
import type { EntityKindKey } from '../schema/entity-kind.js';
import { widenPredicateEnds } from '../schema/predicate.js';
import { claim } from '../schema/claim.js';
import { entity } from '../schema/entity.js';
import { relationType, relationTypeLabel } from '../schema/relation.js';
import { syncKeptCopies } from './link-marks.js';
import { lockDerivation, refreshDerivedClaims } from './derived-claims.js';
import { moveReadingCorrections } from './reading-corrections.js';
import { proposal } from '../schema/proposal.js';
import { readingCorrection } from '../schema/reading-correction.js';
import { noteClaimSuccessor } from './revealed.js';

export type RelationTypeRow = typeof relationType.$inferSelect;

export type RelationTypeLabelRow = typeof relationTypeLabel.$inferSelect;

/** #189's own read: every relation type a label proposed in `universeId` could
 * legitimately match - the shipped catalogue plus this universe's own types, in one
 * unordered set. Deliberately no usage count and no ordering guarantee (unlike
 * `listRelationTypesForUniverse` below, #192's settings-page read) - the resolver
 * (packages/copilot/src/relation-types.ts) decides preference among candidates itself,
 * this call is only the read.
 *
 * LOR-1231: entity predicates only. A literal predicate holds a value rather than pointing at
 * an entry, so a relation label the resolver is matching can never be one, and offering it as a
 * candidate would let a model's "dead" resolve onto `status`. */
export async function relationTypesForUniverse(
	db: Db,
	universeId: string
): Promise<RelationTypeRow[]> {
	const rows = await db
		.select()
		.from(relationType)
		.where(
			and(
				or(isNull(relationType.universeId), eq(relationType.universeId, universeId)),
				eq(relationType.objectKind, 'entity')
			)
		);
	return withoutShadowed(rows);
}

// ---------------------------------------------------------------------------
// #192's settings page: every type a universe can use, with a real usage count, then
// rename, merge and widen for a universe's own types.
// ---------------------------------------------------------------------------

/** The ties shipped by migration 0043, which a world may already have had a type of its own for. */
const SHIPPED_LATER: ReadonlySet<string> = new Set([
	'lives_in',
	'works_at',
	'keeps',
	'born_in',
	'died_in'
]);

/** A universe's predicates without the later shipped ties it has a type of its own under the same
 * key for (LOR-2277): the key outlives a rename, and the GM's type may mean something else. */
export function withoutShadowed<T extends { key: string; universeId: string | null }>(
	rows: T[]
): T[] {
	const own = new Set(rows.flatMap((row) => (row.universeId === null ? [] : [row.key])));
	return rows.filter(
		(row) => row.universeId !== null || !SHIPPED_LATER.has(row.key) || !own.has(row.key)
	);
}

export interface RelationTypeCatalogueRow extends RelationTypeRow {
	/** Active claims in *this* universe using this type - a shipped type is counted per
	 * universe, not globally, since two universes both using "commands" do not share a
	 * count any more than they share canon. */
	usageCount: number;
	/** #198: this type's own per-locale translations, keyed by locale. `null` for a
	 * universe's own type nobody has translated yet, and always `null` for a shipped
	 * type - the migration's `relation_type_label_owned_only_trigger` makes a row here
	 * for one structurally impossible, so this column needs no separate "is this
	 * shipped" branch to stay empty for the shipped ten.
	 * `relationTypeDisplayLabel`/`relationTypeDisplayInverseLabel`
	 * (apps/web's `components/relations/types.ts`) read this, for the active locale,
	 * before falling back to `label`/`inverseLabel` above. */
	labels: Record<string, { label: string; inverseLabel: string; authorKind: AuthorKind }> | null;
}

/** Every type a universe can use: the shipped catalogue plus its own, each carrying its
 * usage count. Shipped rows sort first (so the read-only half of the page renders as one
 * block), then alphabetically by label within each half. */
export async function listRelationTypesForUniverse(
	db: Db,
	universeId: string
): Promise<RelationTypeCatalogueRow[]> {
	// `"relation_type"."id"` is written as a literal rather than `${relationType.id}`
	// interpolated: drizzle renders an unaliased column reference as a bare
	// `"id"`, and `claim` has its own `id` column in scope inside this
	// subquery, so an interpolated reference here silently correlates against the
	// wrong table (every count came back 0 before this was qualified explicitly -
	// caught by driving the page against valdoria-reach's real relations, #192).
	const usageCount = sql<number>`(
		select count(*)::int from ${claim}
		where ${claim.predicateId} = "relation_type"."id"
		and ${claim.universeId} = ${universeId}
		and ${claim.status} = 'active'
		and ${claim.sourceKind} <> 'derived'
	)`;
	// #198: every locale this type has been translated into, as one JSON object keyed
	// by locale. `jsonb_object_agg` returns null over zero rows, which is exactly
	// "nothing translated yet" and matches `labels`'s `| null` type - a shipped row
	// (structurally impossible to have any, per the migration's trigger) and an
	// untranslated own type read identically, with no separate branch for either. Same
	// unaliased `"relation_type"."id"` correlation as `usageCount` above, for the same
	// reason.
	const labels = sql<Record<
		string,
		{ label: string; inverseLabel: string; authorKind: AuthorKind }
	> | null>`(
		select jsonb_object_agg(
			${relationTypeLabel.locale},
			jsonb_build_object(
				'label', ${relationTypeLabel.label},
				'inverseLabel', ${relationTypeLabel.inverseLabel},
				'authorKind', ${relationTypeLabel.authorKind}
			)
		)
		from ${relationTypeLabel}
		where ${relationTypeLabel.relationTypeId} = "relation_type"."id"
	)`;
	const rows = await db
		.select({
			id: relationType.id,
			universeId: relationType.universeId,
			key: relationType.key,
			label: relationType.label,
			inverseLabel: relationType.inverseLabel,
			cardinality: relationType.cardinality,
			allowedFrom: relationType.allowedFrom,
			allowedTo: relationType.allowedTo,
			inverseOf: relationType.inverseOf,
			symmetric: relationType.symmetric,
			transitive: relationType.transitive,
			functional: relationType.functional,
			temporal: relationType.temporal,
			objectKind: relationType.objectKind,
			valueType: relationType.valueType,
			createdAt: relationType.createdAt,
			usageCount,
			labels
		})
		.from(relationType)
		.where(or(isNull(relationType.universeId), eq(relationType.universeId, universeId)))
		.orderBy(sql`${relationType.universeId} is null desc`, relationType.label);
	return withoutShadowed(rows);
}

export class RelationTypeNotOwnedError extends Error {
	constructor(typeId: string, universeId: string) {
		super(`relation_type "${typeId}" is not a type universe "${universeId}" owns`);
		this.name = 'RelationTypeNotOwnedError';
	}
}

export class RelationTypeLabelConflictError extends Error {
	constructor(universeId: string, label: string) {
		super(`universe "${universeId}" already has a relation type labelled "${label}"`);
		this.name = 'RelationTypeLabelConflictError';
	}
}

function isUniqueViolation(err: unknown): boolean {
	const cause = err instanceof Error ? err.cause : err;
	if (typeof cause !== 'object' || cause === null || !('code' in cause)) return false;
	return cause.code === '23505';
}

export interface RenameRelationTypeInput {
	label: string;
	inverseLabel: string;
}

/** Renames a universe's own type. One row holds both labels (SPEC.md §4.2's "one row,
 * never two, so the two sides cannot drift apart"), so this is the only place either one
 * changes, and every relation using the type shows the new wording immediately - nothing
 * else stores a label copy. `.set()` below only ever writes `label`/`inverseLabel`, never
 * `key` - issue #195's whole point: renaming a type must not orphan it from its own
 * history (its relations, its evidence paths, its rejection history), and identity lives
 * on `key` now, not on the words being renamed. Scoped by `universe_id = universeId` in
 * the same query as the id match, so a shipped row or another universe's row can never
 * match: this throws `RelationTypeNotOwnedError` rather than silently updating nothing. */
export async function renameRelationType(
	db: Db,
	universeId: string,
	typeId: string,
	input: RenameRelationTypeInput
): Promise<RelationTypeRow> {
	try {
		const [updated] = await db
			.update(relationType)
			.set({ label: input.label, inverseLabel: input.inverseLabel })
			.where(and(eq(relationType.id, typeId), eq(relationType.universeId, universeId)))
			.returning();
		if (!updated) throw new RelationTypeNotOwnedError(typeId, universeId);
		return updated;
	} catch (err) {
		if (err instanceof RelationTypeNotOwnedError) throw err;
		if (isUniqueViolation(err)) throw new RelationTypeLabelConflictError(universeId, input.label);
		throw err;
	}
}

export interface WidenRelationTypeInput {
	addFrom?: EntityKindKey[];
	addTo?: EntityKindKey[];
}

/** Adds entity types to a universe's own type's `allowed_from`/`allowed_to` - the manual
 * half of the resolver's `widen-proposed` (#189), and #191's constraint made real: these
 * arrays are read at the write (packages/copilot's accept path) rather than only seeded
 * and ignored. Only ever grows the arrays - reads the row first and unions in JS rather
 * than a blind array append, so asking to add a type that is already there is a no-op
 * instead of a duplicate entry. */
export async function widenRelationType(
	db: Db,
	universeId: string,
	typeId: string,
	input: WidenRelationTypeInput
): Promise<RelationTypeRow> {
	return db.transaction(async (tx) => {
		await lockDerivation(tx, universeId);
		const [existing] = await tx
			.select()
			.from(relationType)
			.where(and(eq(relationType.id, typeId), eq(relationType.universeId, universeId)))
			.for('update')
			.limit(1);
		if (!existing) throw new RelationTypeNotOwnedError(typeId, universeId);
		return widenWithPartner(tx, existing, input.addFrom ?? [], input.addTo ?? []);
	});
}

/** A predicate whose object is a value has no range to add kinds to. */
export class RelationTypeLiteralRangeError extends Error {
	constructor(typeId: string) {
		super(`relation_type "${typeId}" has a literal object, so it has no range to widen`);
		this.name = 'RelationTypeLiteralRangeError';
	}
}

/** Widens `current` and returns it. A symmetric predicate widens both ends (see
 * `widenPredicateEnds`); one paired with another predicate widens the partner too, swapped,
 * because a valid inverse has the other's domain for its range and the database refuses a pair
 * that stops reading as each other's inverse. Both rows are written in the caller's transaction,
 * and the pair is judged once, at its end. The caller has locked `current`. */
export async function widenWithPartner(
	tx: Pick<Db, 'select' | 'update' | 'transaction' | 'execute'>,
	current: RelationTypeRow,
	addFrom: readonly EntityKindKey[],
	addTo: readonly EntityKindKey[]
): Promise<RelationTypeRow> {
	if (current.objectKind === 'literal' && addTo.length > 0) {
		throw new RelationTypeLiteralRangeError(current.id);
	}
	if (current.universeId !== null) await lockDerivation(tx, current.universeId);
	const widened = widenPredicateEnds(current, addFrom, addTo);
	const [updated] = await tx
		.update(relationType)
		.set(widened)
		.where(eq(relationType.id, current.id))
		.returning();
	if (!updated) throw new RelationTypeNotOwnedError(current.id, current.universeId ?? '');
	if (current.inverseOf !== null && current.inverseOf !== current.id) {
		const [partner] = await tx
			.select()
			.from(relationType)
			.where(eq(relationType.id, current.inverseOf))
			.limit(1);
		if (partner) {
			await tx
				.update(relationType)
				.set(widenPredicateEnds(partner, addTo, addFrom))
				.where(eq(relationType.id, partner.id));
		}
	}
	// LOR-1236: a wider domain or range admits claims it did not, derived ones included.
	if (updated.universeId !== null) await refreshDerivedClaims(tx, updated.universeId);
	return updated;
}

export class RelationTypeNotShippedError extends Error {
	constructor(typeId: string) {
		super(`relation_type "${typeId}" is not a shipped catalogue row, so there is nothing to fork`);
		this.name = 'RelationTypeNotShippedError';
	}
}

export interface ForkShippedRelationTypeInput {
	addFrom?: EntityKindKey[];
	addTo?: EntityKindKey[];
}

/** Issue #648: the manual half of `resolveAdmissionGap`'s shipped branch. A shipped row
 * cannot be widened at all - `widenRelationType` above filters on `universe_id =
 * universeId` and a null row never matches, on purpose, because a shipped key is API
 * surface (decision L1, #195) and the ten only change through a migration. What a GM can
 * do instead is have their own version of that type, wider than the shipped one, which is
 * exactly what the resolver already proposes at *propose* time: `resolveAdmissionGap`
 * returns `new-proposed` under the shipped type's own label, inverse label and
 * cardinality rather than the model's phrasing, so the fork reads as "the same 'member
 * of', just wider here" instead of a fourth synonym. This is that same write, taken by
 * hand from the catalogue page (#192's "a universe can add its own types"), for the case
 * the resolver cannot reach: a gap only visible at accept time, once the endpoints are
 * real entities.
 *
 * Copies the shipped row's three display facts verbatim and unions the pair the GM asked
 * for into the arrays, so the fork admits everything the shipped type did plus what this
 * universe needs. `key` is left to `relation_type_derive_key_trigger`, which derives it
 * from the label: the fork lands on the shipped type's own key, under this universe's id,
 * and `relation_type_universe_key_key` is `nullsNotDistinct` on (universe_id, key) so the
 * shipped row and the fork never collide. That is what makes the fork read in the i18n
 * bundle's words (#196) rather than as untranslated English.
 *
 * A universe that already has a type by that label gets `RelationTypeLabelConflictError`
 * rather than a second row: the answer there is to widen the one it has. */
export async function forkShippedRelationType(
	db: Db,
	universeId: string,
	typeId: string,
	input: ForkShippedRelationTypeInput
): Promise<RelationTypeRow> {
	const [shipped] = await db
		.select()
		.from(relationType)
		.where(and(eq(relationType.id, typeId), isNull(relationType.universeId)))
		.limit(1);
	if (!shipped) throw new RelationTypeNotShippedError(typeId);

	const { allowedFrom, allowedTo } = widenPredicateEnds(
		shipped,
		input.addFrom ?? [],
		input.addTo ?? []
	);

	try {
		const [created] = await db
			.insert(relationType)
			.values({
				universeId,
				label: shipped.label,
				inverseLabel: shipped.inverseLabel,
				cardinality: shipped.cardinality,
				allowedFrom,
				allowedTo,
				// The fork reads as the same predicate, just wider here, so it carries the shipped
				// one's characteristics. Its inverse is the one thing it cannot copy: the shipped
				// partner is another scope's row. A symmetric one is its own inverse, which the
				// database fills in from `symmetric`.
				symmetric: shipped.symmetric,
				transitive: shipped.transitive,
				functional: shipped.functional,
				temporal: shipped.temporal,
				objectKind: shipped.objectKind,
				valueType: shipped.valueType
			})
			.returning();
		if (!created) throw new RelationTypeLabelConflictError(universeId, shipped.label);
		return created;
	} catch (err) {
		if (err instanceof RelationTypeLabelConflictError) throw err;
		if (isUniqueViolation(err)) throw new RelationTypeLabelConflictError(universeId, shipped.label);
		throw err;
	}
}

export interface MergeRelationTypesInput {
	/** The losing type. Must be a type this universe owns - the shipped catalogue can
	 * never be merged away through this function. */
	fromTypeId: string;
	/** The surviving type. May be shipped or the universe's own: merging *into* a type
	 * never writes to that type's own row, only to the relations that move onto it, so
	 * the "shipped catalogue is read-only from here" rule is not broken by using one as
	 * a merge target. */
	intoTypeId: string;
}

export class RelationTypeInUseError extends Error {
	constructor(typeId: string) {
		super(`relation_type "${typeId}" is still said by a link or waited on by a proposal`);
		this.name = 'RelationTypeInUseError';
	}
}

/** Deletes a universe's own type nothing is said with: no claim of any status and no proposal
 * waiting on it. Its partner, if it had one, is left on its own. */
export async function deleteRelationType(
	db: Db,
	universeId: string,
	typeId: string
): Promise<void> {
	await db.transaction(async (tx) => {
		await lockDerivation(tx, universeId);
		const [type] = await tx
			.select({ id: relationType.id })
			.from(relationType)
			.where(and(eq(relationType.id, typeId), eq(relationType.universeId, universeId)))
			.for('update');
		if (!type) throw new RelationTypeNotOwnedError(typeId, universeId);
		const [used] = await tx.execute<{ n: number }>(sql`
			select (
				select count(*) from ${claim}
				where ${claim.predicateId} = ${typeId} and ${claim.sourceKind} <> 'derived'
			) + (
				select count(*) from ${proposal}
				where ${proposal.relationTypeId} = ${typeId} and ${proposal.outcome} = 'pending'
			) as n
		`);
		if (Number(used?.n) > 0) throw new RelationTypeInUseError(typeId);
		await tx.delete(claim).where(eq(claim.predicateId, typeId));
		// A correction about a type that is going has nothing left to correct.
		await tx.delete(readingCorrection).where(eq(readingCorrection.predicateId, typeId));
		await tx
			.update(relationType)
			.set({ inverseOf: null })
			.where(and(eq(relationType.inverseOf, typeId), sql`${relationType.id} <> ${typeId}`));
		await tx.delete(relationType).where(eq(relationType.id, typeId));
	});
}

export class RelationTypeNotMergeableError extends Error {
	constructor(typeId: string) {
		super(`relation_type "${typeId}" has a literal object, so relations cannot be merged onto it`);
		this.name = 'RelationTypeNotMergeableError';
	}
}

/** LOR-1233: the claims that would move do not all satisfy the surviving predicate's domain
 * and range, which a claim must (`claim_check_trigger`). Nothing was moved. */
export class RelationTypeMergeNotAdmittedError extends Error {
	constructor(
		readonly intoTypeId: string,
		readonly intoLabel: string,
		readonly claimCount: number
	) {
		super(
			`relation_type "${intoTypeId}" does not admit the kinds of ${claimCount} claim(s) that would move onto it`
		);
		this.name = 'RelationTypeMergeNotAdmittedError';
	}
}

export interface MergeRelationTypesResult {
	movedCount: number;
	dedupedCount: number;
	intoType: RelationTypeRow;
}

/** Merges `fromTypeId` into `intoTypeId`: every claim using the losing type is
 * repointed at the surviving one, then the losing type is deleted. A claim that would
 * collide with one `intoTypeId` already has for the same pair of entities from the same
 * source over the same interval (`claim_entity_active_key`'s unique index, which since LOR-1234
 * includes `valid_from` and `valid_to`) cannot move without violating it - those
 * are counted as `dedupedCount` and removed rather than erroring, because the same source
 * already says it under the label being merged onto, so nothing is lost, only
 * consolidated. A claim from another source moves: two sources are two claims; so does one over
 * another interval, which is a different claim (king until session 5 is not king from session 8). `movedCount + dedupedCount` always equals the losing type's usage count
 * going in, which is what a caller shows *before* calling this, and gets back confirmed
 * after. Runs in one transaction: a GM never sees a losing type deleted with its
 * relations still pointing at a row that no longer exists. */
export async function mergeRelationTypes(
	db: Db,
	universeId: string,
	input: MergeRelationTypesInput
): Promise<MergeRelationTypesResult> {
	if (input.fromTypeId === input.intoTypeId) {
		throw new Error('mergeRelationTypes: fromTypeId and intoTypeId must differ');
	}
	return db.transaction(async (tx) => {
		await lockDerivation(tx, universeId);
		const [fromType] = await tx
			.select()
			.from(relationType)
			.where(and(eq(relationType.id, input.fromTypeId), eq(relationType.universeId, universeId)))
			.limit(1);
		if (!fromType) throw new RelationTypeNotOwnedError(input.fromTypeId, universeId);

		const [intoType] = await tx
			.select()
			.from(relationType)
			.where(
				and(
					eq(relationType.id, input.intoTypeId),
					or(isNull(relationType.universeId), eq(relationType.universeId, universeId))
				)
			)
			.limit(1);
		if (!intoType) throw new RelationTypeNotOwnedError(input.intoTypeId, universeId);
		// A relation joins two entries, which a literal predicate's rows never do.
		if (intoType.objectKind !== 'entity') throw new RelationTypeNotMergeableError(intoType.id);

		// LOR-1236: a derived claim is a function of the claims and of the predicates' rules, so
		// the ones of the two types are dropped before anything moves and derived again from what
		// is left, never repointed. (A derived claim that stands on a claim that moves is dropped
		// by the database, whichever predicate it has.)
		await tx
			.delete(claim)
			.where(
				and(
					eq(claim.universeId, universeId),
					eq(claim.sourceKind, 'derived'),
					inArray(claim.predicateId, [fromType.id, intoType.id])
				)
			);

		const [losingAll, survivingRows] = await Promise.all([
			tx
				.select({
					id: claim.id,
					from: claim.subjectEntityId,
					to: claim.objectEntityId,
					source: claim.sourceKind,
					revisionId: claim.sourceRevisionId,
					spanStart: claim.spanStart,
					validFrom: claim.validFrom,
					validTo: claim.validTo,
					status: claim.status,
					gmOnly: claim.gmOnly
				})
				.from(claim)
				.where(and(eq(claim.predicateId, fromType.id), eq(claim.universeId, universeId))),
			tx
				.select({
					id: claim.id,
					from: claim.subjectEntityId,
					to: claim.objectEntityId,
					source: claim.sourceKind,
					revisionId: claim.sourceRevisionId,
					spanStart: claim.spanStart,
					validFrom: claim.validFrom,
					validTo: claim.validTo
				})
				.from(claim)
				.where(
					and(
						eq(claim.predicateId, intoType.id),
						eq(claim.universeId, universeId),
						eq(claim.status, 'active')
					)
				)
		]);
		// An entry-to-entry predicate has no claim with a value, so a losing type that has
		// any (of any status: they all repoint) is a literal one: its claims have nothing to
		// become on the surviving type.
		if (losingAll.some((r) => r.to === null)) throw new RelationTypeNotMergeableError(fromType.id);

		// Two sources for one edge are two claims, and so are two intervals (`claim_entity_active_key`),
		// so only a claim the surviving type already holds from the same source over the same
		// interval collides and is dropped; a GM's
		// claim on the losing type is never traded away for an AI's on the surviving one.
		const losingRows = losingAll.filter((r) => r.status === 'active');
		const inactiveIds = losingAll.filter((r) => r.status !== 'active').map((r) => r.id);
		// A reading's source is its sentence, so two sentences that say one edge both move.
		const keyOf = (r: {
			from: string;
			to: string | null;
			source: string;
			revisionId: string | null;
			spanStart: number | null;
			validFrom: number | null;
			validTo: number | null;
		}) =>
			`${r.from}:${r.to}:${r.source}:${r.source === 'reading' ? `${r.revisionId}:${r.spanStart}` : ''}:${r.validFrom ?? ''}:${r.validTo ?? ''}`;
		const survivingKeys = new Map(survivingRows.map((r) => [keyOf(r), r.id]));
		const duplicateIds = losingRows.filter((r) => survivingKeys.has(keyOf(r))).map((r) => r.id);
		// LOR-1583: players told the dropped one read the surviving one at the next reveal.
		for (const row of losingRows.filter((r) => survivingKeys.has(keyOf(r)))) {
			await noteClaimSuccessor(tx, row.id, survivingKeys.get(keyOf(row))!);
		}
		const movableIds = losingRows.filter((r) => !survivingKeys.has(keyOf(r))).map((r) => r.id);

		// What moves, active or not, has to satisfy the surviving type like any claim
		// (`claim_check_trigger`), and a refusal names it here, before anything is written,
		// rather than as a constraint error halfway through.
		const repointed = [...movableIds, ...inactiveIds];
		if (repointed.length > 0) {
			const movable = sql.join(
				repointed.map((id) => sql`${id}::uuid`),
				sql`, `
			);
			const [unadmitted] = await tx.execute<{ n: number }>(sql`
				select count(*)::int as n
				from ${claim} c
				join ${entity} s on s.id = c.subject_entity_id
				join ${entity} o on o.id = c.object_entity_id
				join ${relationType} rt on rt.id = ${intoType.id}::uuid
				where c.id in (${movable})
					and (
						not exists (select 1 from unnest(rt.allowed_from) k(key) where entity_kind_is_under(s.kind_id, k.key))
						or not exists (select 1 from unnest(rt.allowed_to) k(key) where entity_kind_is_under(o.kind_id, k.key))
					)
			`);
			if (unadmitted && unadmitted.n > 0) {
				throw new RelationTypeMergeNotAdmittedError(intoType.id, intoType.label, unadmitted.n);
			}
		}

		// LOR-1895: a kept link stays kept when its claim gives way to the surviving type's.
		const keptSurvivors = losingRows
			.filter((r) => r.gmOnly && survivingKeys.has(keyOf(r)))
			.map((r) => survivingKeys.get(keyOf(r))!);
		if (keptSurvivors.length > 0) {
			await tx.update(claim).set({ gmOnly: true }).where(inArray(claim.id, keptSurvivors));
		}
		if (duplicateIds.length > 0) {
			await tx.delete(claim).where(inArray(claim.id, duplicateIds));
		}
		if (movableIds.length > 0) {
			await tx.update(claim).set({ predicateId: intoType.id }).where(inArray(claim.id, movableIds));
		}
		// Claims that are no longer active (superseded, retracted) go with the type's id too,
		// uncounted: they cannot collide, and the losing type is about to be deleted.
		if (inactiveIds.length > 0) {
			await tx
				.update(claim)
				.set({ predicateId: intoType.id })
				.where(inArray(claim.id, inactiveIds));
		}
		// A claim that moved may now say a kept link, or keep the one it now shares: the players'
		// copies follow every kept claim of the surviving type.
		const nowKept = await tx
			.select({ id: claim.id })
			.from(claim)
			.where(
				and(
					eq(claim.universeId, universeId),
					eq(claim.predicateId, intoType.id),
					eq(claim.gmOnly, true)
				)
			);
		await syncKeptCopies(
			tx,
			nowKept.map((row) => row.id)
		);

		await moveReadingCorrections(tx, fromType.id, intoType.id);

		await tx.delete(relationType).where(eq(relationType.id, fromType.id));
		await refreshDerivedClaims(tx, universeId);

		return { movedCount: movableIds.length, dedupedCount: duplicateIds.length, intoType };
	});
}

// ---------------------------------------------------------------------------
// #198: a universe's own type's per-locale translations. The GM-written half only -
// `authorKind` is exposed on the input so an accepted copilot proposal could call this
// same function with `'ai_accepted'` the day that half exists, but nothing here drafts
// or accepts a proposal itself. See this file's module doc for why that half is not
// built yet.
// ---------------------------------------------------------------------------

export interface SetRelationTypeLabelInput {
	locale: string;
	label: string;
	inverseLabel: string;
	authorKind: AuthorKind;
}

/** Writes (or revises) one locale's translation of a universe's own type - the whole of
 * #198's interactive path, called once per locale the catalogue page's translate form
 * submits. Ownership-checked the same way rename/widen/merge are: scoped to
 * `relation_type.universe_id = universeId` before the write, so neither a shipped type
 * nor another universe's type can gain a row here (the migration's
 * `relation_type_label_owned_only_trigger` is the second, unconditional guard against
 * the shipped half specifically - this check exists so a mismatched write reports
 * `RelationTypeNotOwnedError` instead of a raw trigger exception). `onConflictDoUpdate`
 * on the `(relation_type_id, locale)` unique constraint makes a second save for the
 * same locale a revision of the one row, never a duplicate next to it. */
export async function setRelationTypeLabel(
	db: Db,
	universeId: string,
	typeId: string,
	input: SetRelationTypeLabelInput
): Promise<RelationTypeLabelRow> {
	const [owned] = await db
		.select({ id: relationType.id })
		.from(relationType)
		.where(and(eq(relationType.id, typeId), eq(relationType.universeId, universeId)))
		.limit(1);
	if (!owned) throw new RelationTypeNotOwnedError(typeId, universeId);

	const [row] = await db
		.insert(relationTypeLabel)
		.values({
			relationTypeId: typeId,
			locale: input.locale,
			label: input.label,
			inverseLabel: input.inverseLabel,
			authorKind: input.authorKind
		})
		.onConflictDoUpdate({
			target: [relationTypeLabel.relationTypeId, relationTypeLabel.locale],
			set: {
				label: input.label,
				inverseLabel: input.inverseLabel,
				authorKind: input.authorKind,
				updatedAt: sql`now()`
			}
		})
		.returning();
	if (!row) throw new RelationTypeNotOwnedError(typeId, universeId);
	return row;
}

/** Clears one locale's translation - a GM emptying both fields back to "no translation
 * here", which is display fallback to the authored label, never a translation of the
 * empty string. Ownership-checked the same way `setRelationTypeLabel` is. Deleting a
 * locale that was never translated is a no-op, not an error: the catalogue page's
 * translate form always submits every shipped locale's pair, whether or not each one
 * has a saved row yet, so "nothing to delete" is the ordinary case for most locales on
 * most submits. */
export async function clearRelationTypeLabel(
	db: Db,
	universeId: string,
	typeId: string,
	locale: string
): Promise<void> {
	const [owned] = await db
		.select({ id: relationType.id })
		.from(relationType)
		.where(and(eq(relationType.id, typeId), eq(relationType.universeId, universeId)))
		.limit(1);
	if (!owned) throw new RelationTypeNotOwnedError(typeId, universeId);

	await db
		.delete(relationTypeLabel)
		.where(and(eq(relationTypeLabel.relationTypeId, typeId), eq(relationTypeLabel.locale, locale)));
}
