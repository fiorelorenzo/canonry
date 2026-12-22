import {
	chainOrder,
	claimKey,
	derive,
	planChanges,
	type ChainNode,
	type DerivationRule,
	type DerivedClaim,
	type RulePredicate,
	type StatedClaim
} from '@canonry/canon';
import {
	and,
	asc,
	eq,
	inArray,
	isNotNull,
	isNull,
	ne,
	or,
	sql,
	type AnyColumn,
	type SQL
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Db } from '../client.js';
import { claim, claimPremise } from '../schema/claim.js';
import type { ClaimSourceKind } from '../schema/enums.js';
import { buildEntityKindIndex } from '../schema/entity-kind.js';
import { entity } from '../schema/entity.js';
import { entityKind } from '../schema/entity-kind.js';
import { relationType, relationTypeLabel } from '../schema/relation.js';
import { refreshConstraintFlags } from './constraint-flags.js';
import { entityKindsForUniverse } from './entity-kinds.js';

// LOR-1236 (decisions B70 to B80), design "The rule engine" and "What happens on create, edit and
// delete": the one writer of derived claims. `@canonry/canon` decides what is derivable from the
// claims of a universe; this reads them in, writes the difference and keeps each derived claim's
// premises, which is what lets one show its chain and be retracted when a premise goes.
//
// Two things keep derived claims right, and they are different on purpose. The database is the
// guarantee that none is ever wrong: a trigger (`claim_drop_derived_dependents`, migration 0008)
// deletes every derived claim standing on a claim that is deleted, retracted, superseded or that
// says something else, so a writer that never calls this is late and never wrong. This function is
// what makes them complete: it derives what the claims a save changed now allow, and what a
// deleted premise took away that is still derivable another way. Every writer of claims calls it,
// inside the transaction that wrote them. It ends by bringing the constraint flags over the same
// entries up to date (`refreshConstraintFlags`, LOR-1306), so each writer that derives also flags;
// the one writer that derives nothing, a value claim, calls that itself.

/** What a transaction or the database itself offers: a nested call opens a savepoint, and the
 * advisory lock below is held to the end of the outermost transaction. */
export type DerivedClaimsDb = Pick<Db, 'transaction'>;

export interface RefreshDerivedResult {
	inserted: number;
	removed: number;
	kept: number;
	/** Kept claims whose chain changed (a stated premise went and another one carries it). */
	rechained: number;
	/** The entries the run read, a measure of how local a save was. */
	region: number;
	/** Set when a limit of the rule library stopped the closure. */
	truncated: 'depth' | 'size' | null;
}

/** Above this many entries in a region the stored derived claims are read for the whole
 * universe instead of by an `in` list. */
const REGION_IN_LIST_LIMIT = 5000;
/** Rows per statement: Postgres takes 65534 parameters in one, and a first derivation of a big
 * world writes tens of thousands of claims and premises. */
const WRITE_BATCH = 2000;

function* batches<T>(list: readonly T[]): Generator<T[]> {
	for (let at = 0; at < list.length; at += WRITE_BATCH) yield list.slice(at, at + WRITE_BATCH);
}

/**
 * The one lock that orders every writer of claims between entries, taken first. A writer that
 * will add, move or delete a claim, or change a predicate's rules, calls this before its first
 * write and then `refreshDerivedClaims`, which takes it again at no cost: the lock is held to the
 * end of the outermost transaction, so a second writer waits here, holding nothing, instead of
 * waiting inside `refreshDerivedClaims` while holding the row locks of its own claim writes
 * (which a refresh that is writing derived premises over the same claim would then be waiting
 * for: that is a deadlock, reproduced in `derived-claims-writers.test.ts`).
 *
 * Lock order, everywhere: the derivation lock first, then the session-ordinal lock
 * (`entity_session_ordinal`, `claim_interval_lock`, LOR-1234), which a claim with an interval
 * takes inside its own insert. Nothing takes them the other way round.
 */
export async function lockDerivation(db: Pick<Db, 'execute'>, universeId: string): Promise<void> {
	await db.execute(
		sql`select pg_advisory_xact_lock(hashtextextended(${'canonry:derive:' + universeId}::text, 0))`
	);
}

/** The predicates the rules read: those whose object is an entry and that have a rule. */
export async function rulePredicates(
	db: Pick<Db, 'select'>,
	universeId: string
): Promise<RulePredicate[]> {
	const rows = await db
		.select()
		.from(relationType)
		.where(
			and(
				or(isNull(relationType.universeId), eq(relationType.universeId, universeId)),
				eq(relationType.objectKind, 'entity'),
				or(
					eq(relationType.symmetric, true),
					eq(relationType.transitive, true),
					isNotNull(relationType.inverseOf)
				)
			)
		);
	return rows.map((row) => ({
		id: row.id,
		inverseOf: row.inverseOf,
		symmetric: row.symmetric,
		transitive: row.transitive,
		allowedFrom: row.allowedFrom,
		allowedTo: row.allowedTo
	}));
}

/** The universe's kind hierarchy, which a predicate's domain and range are read against. */
export async function kindIndex(db: Pick<Db, 'select'>, universeId: string) {
	const rows = await entityKindsForUniverse(db, universeId);
	const keyById = new Map(rows.map((row) => [row.id, row.key]));
	return buildEntityKindIndex(
		rows.map((row) => ({
			key: row.key,
			parentKey: row.parentId ? (keyById.get(row.parentId) ?? null) : null
		}))
	);
}

/** True where `column` is joined to one of `ids` by a chain of the stated claims a rule reads,
 * walked either way. Derived claims only join claims that share an entry, so a run over this
 * region derives what a run over the whole world would for it (`@canonry/canon`'s `derive`). */
function connectedTo(
	column: AnyColumn,
	universeId: string,
	ids: readonly string[],
	predicateIds: readonly string[]
): SQL {
	const list = (values: readonly string[]) =>
		sql`array[${sql.join(
			values.map((value) => sql`${value}`),
			sql`, `
		)}]::uuid[]`;
	const joined = (from: SQL, to: SQL) => sql`
		select ${to} as id from claim as edge
		where ${from} = region.id and edge.object_entity_id is not null
			and edge.universe_id = ${universeId} and edge.status = 'active'
			and edge.source_kind <> 'derived' and edge.predicate_id = any(${list(predicateIds)})`;
	return sql`${column} in (
		with recursive region(id) as (
			select unnest(${list(ids)})
			union
			select next.id from region cross join lateral (
				${joined(sql`edge.subject_entity_id`, sql`edge.object_entity_id`)}
				union all
				${joined(sql`edge.object_entity_id`, sql`edge.subject_entity_id`)}
			) as next
		)
		select id from region
	)`;
}

/**
 * Brings the derived claims around `entityIds` (or, without them, in the whole universe) to what
 * the rules derive from the claims there now. Incremental by region: the connected part of the
 * claim graph that touches an entry a save changed is derived again from its stated claims, in a
 * fixed order, and compared with what is stored, so the result is the same as a run over the
 * whole universe and only claims that differ are written. A claim the run derives again is kept,
 * with its id.
 *
 * Pass the entries a write touched: the two ends of every claim it added, removed or moved in
 * time, and the ends of every claim whose predicate changed. A change to a predicate's
 * characteristics, a kind's place in the hierarchy or a merge has no such list: omit `entityIds`.
 */
export async function refreshDerivedClaims(
	db: DerivedClaimsDb,
	universeId: string,
	scope?: { entityIds: readonly string[] }
): Promise<RefreshDerivedResult> {
	if (scope && scope.entityIds.length === 0) {
		return { inserted: 0, removed: 0, kept: 0, rechained: 0, region: 0, truncated: null };
	}
	return db.transaction(async (tx) => {
		// One writer per universe at a time. Held to the end of the outermost transaction, so a
		// second save derives from the claims the first one committed. A caller that wrote claims
		// has taken it before its first write (`lockDerivation`); this is for the one that did not.
		await lockDerivation(tx, universeId);

		const predicates = await rulePredicates(tx, universeId);

		const subjectEntity = alias(entity, 'derive_subject');
		const objectEntity = alias(entity, 'derive_object');
		const subjectKind = alias(entityKind, 'derive_subject_kind');
		const objectKind = alias(entityKind, 'derive_object_kind');
		const statedRows =
			predicates.length === 0
				? []
				: await tx
						.select({
							id: claim.id,
							predicateId: claim.predicateId,
							subjectId: claim.subjectEntityId,
							objectId: claim.objectEntityId,
							validFrom: claim.validFrom,
							validTo: claim.validTo,
							subjectKind: subjectKind.key,
							objectKind: objectKind.key
						})
						.from(claim)
						.innerJoin(subjectEntity, eq(subjectEntity.id, claim.subjectEntityId))
						.innerJoin(subjectKind, eq(subjectKind.id, subjectEntity.kindId))
						.innerJoin(objectEntity, eq(objectEntity.id, claim.objectEntityId))
						.innerJoin(objectKind, eq(objectKind.id, objectEntity.kindId))
						.where(
							and(
								eq(claim.universeId, universeId),
								eq(claim.status, 'active'),
								ne(claim.sourceKind, 'derived'),
								inArray(
									claim.predicateId,
									predicates.map((p) => p.id)
								),
								// A save reads the chains its entries are on, not the world (LOR-1318).
								scope && scope.entityIds.length <= REGION_IN_LIST_LIMIT
									? connectedTo(
											claim.subjectEntityId,
											universeId,
											scope.entityIds,
											predicates.map((p) => p.id)
										)
									: undefined
							)
						);
		const kindByEntity = new Map<string, string>();
		const claims: StatedClaim[] = [];
		for (const row of statedRows) {
			if (row.objectId === null) continue;
			kindByEntity.set(row.subjectId, row.subjectKind);
			kindByEntity.set(row.objectId, row.objectKind);
			claims.push({
				id: row.id,
				predicateId: row.predicateId,
				subjectId: row.subjectId,
				objectId: row.objectId,
				validFrom: row.validFrom,
				validTo: row.validTo
			});
		}

		const kinds = await kindIndex(tx, universeId);

		const result = derive({
			predicates,
			claims,
			kindOf: (entityId) => kindByEntity.get(entityId),
			kinds,
			...(scope ? { entityIds: scope.entityIds } : {})
		});

		// What is stored of what the run covers: a derived claim with an end in the region.
		const regionIds = [...new Set([...result.region, ...(scope?.entityIds ?? [])])];
		const bounded = scope !== undefined && regionIds.length <= REGION_IN_LIST_LIMIT;
		const storedRows = await tx
			.select({
				id: claim.id,
				predicateId: claim.predicateId,
				subjectId: claim.subjectEntityId,
				objectId: claim.objectEntityId,
				validFrom: claim.validFrom,
				validTo: claim.validTo
			})
			.from(claim)
			.where(
				and(
					eq(claim.universeId, universeId),
					eq(claim.sourceKind, 'derived'),
					bounded
						? or(
								inArray(claim.subjectEntityId, regionIds),
								inArray(claim.objectEntityId, regionIds)
							)
						: undefined
				)
			);
		const stored = storedRows
			.filter(
				(row) =>
					row.objectId !== null &&
					result.covers({
						predicateId: row.predicateId,
						subjectId: row.subjectId,
						objectId: row.objectId
					})
			)
			.map((row) => ({
				id: row.id,
				key: claimKey({
					predicateId: row.predicateId,
					subjectId: row.subjectId,
					objectId: row.objectId!,
					validFrom: row.validFrom,
					validTo: row.validTo
				})
			}));

		const plan = planChanges(stored, result.claims);
		const idByKey = new Map(stored.map((row) => [row.key, row.id]));

		// Premises first: a depth at a time, each level written in one statement, so that a claim
		// always finds the premise it names.
		const premiseIdsOf = (derived: DerivedClaim): string[] =>
			derived.premises.map((premise) => {
				const premiseId = 'claimId' in premise ? premise.claimId : idByKey.get(premise.key);
				if (premiseId === undefined) {
					throw new Error(`derived claim ${derived.key} names a premise that was not written`);
				}
				return premiseId;
			});
		const premiseRows = (claimId: string, premiseIds: string[]) =>
			premiseIds.map((premiseId, position) => ({ claimId, premiseId, position }));

		const newPremises: ReturnType<typeof premiseRows> = [];
		for (let from = 0; from < plan.insert.length;) {
			const depth = plan.insert[from]!.depth;
			let to = from;
			while (to < plan.insert.length && plan.insert[to]!.depth === depth) to++;
			const level = plan.insert.slice(from, to);
			for (const batch of batches(level)) {
				const created = await tx
					.insert(claim)
					.values(
						batch.map((derived) => ({
							universeId,
							subjectEntityId: derived.subjectId,
							predicateId: derived.predicateId,
							objectEntityId: derived.objectId,
							sourceKind: 'derived' as const,
							authorKind: 'human' as const,
							rule: derived.rule,
							validFrom: derived.validFrom,
							validTo: derived.validTo
						}))
					)
					.returning({
						id: claim.id,
						predicateId: claim.predicateId,
						subjectId: claim.subjectEntityId,
						objectId: claim.objectEntityId,
						validFrom: claim.validFrom,
						validTo: claim.validTo
					});
				for (const row of created) {
					idByKey.set(
						claimKey({
							predicateId: row.predicateId,
							subjectId: row.subjectId,
							objectId: row.objectId!,
							validFrom: row.validFrom,
							validTo: row.validTo
						}),
						row.id
					);
				}
			}
			for (const derived of level) {
				newPremises.push(...premiseRows(idByKey.get(derived.key)!, premiseIdsOf(derived)));
			}
			from = to;
		}
		for (const batch of batches(newPremises)) await tx.insert(claimPremise).values(batch);

		// A kept claim keeps its id and its identity, and follows its chain: a premise that went
		// and was replaced by an equivalent one is a change of premises, not of claim.
		let rechained = 0;
		if (plan.keep.length > 0) {
			const before = new Map<string, string[]>();
			for (const batch of batches(plan.keep)) {
				const storedPremises = await tx
					.select({ claimId: claimPremise.claimId, premiseId: claimPremise.premiseId })
					.from(claimPremise)
					.where(
						inArray(
							claimPremise.claimId,
							batch.map((row) => row.id)
						)
					)
					.orderBy(asc(claimPremise.position));
				for (const row of storedPremises) {
					(before.get(row.claimId) ?? before.set(row.claimId, []).get(row.claimId)!).push(
						row.premiseId
					);
				}
			}
			const changedIds: string[] = [];
			const changedRows: ReturnType<typeof premiseRows> = [];
			for (const { id, claim: derived } of plan.keep) {
				const wanted = premiseIdsOf(derived);
				const had = before.get(id) ?? [];
				if (
					wanted.length === had.length &&
					wanted.every((premiseId, at) => premiseId === had[at])
				) {
					continue;
				}
				changedIds.push(id);
				changedRows.push(...premiseRows(id, wanted));
			}
			rechained = changedIds.length;
			for (const batch of batches(changedIds)) {
				await tx.delete(claimPremise).where(inArray(claimPremise.claimId, batch));
			}
			for (const batch of batches(changedRows)) await tx.insert(claimPremise).values(batch);
		}

		// Last, so that a kept claim never loses a premise to the trigger before it has moved off it.
		for (const batch of batches(plan.remove)) {
			await tx.delete(claim).where(inArray(claim.id, batch));
		}

		// LOR-1306: the claims are now what the rules derive, so the flags over them are brought up
		// to date in the same transaction, over the entries this run read (a change to who is part of
		// whom reaches every entry whose claims point at one of them).
		await refreshConstraintFlags(tx, universeId, scope ? { entityIds: regionIds } : undefined);

		return {
			inserted: plan.insert.length,
			removed: plan.remove.length,
			kept: plan.keep.length,
			rechained,
			region: result.region.size,
			truncated: result.truncated
		};
	});
}

/** The entries a write is about to disturb when it removes or moves `claimIds`: their two ends.
 * Read before the write, because afterwards the claims may be gone. */
export async function claimEndpoints(
	db: Pick<Db, 'select'>,
	claimIds: readonly string[]
): Promise<string[]> {
	if (claimIds.length === 0) return [];
	const rows = await db
		.select({ subjectId: claim.subjectEntityId, objectId: claim.objectEntityId })
		.from(claim)
		.where(inArray(claim.id, [...claimIds]));
	const ends = new Set<string>();
	for (const row of rows) {
		ends.add(row.subjectId);
		if (row.objectId !== null) ends.add(row.objectId);
	}
	return [...ends];
}

/** The entries an entry's own claims join it to: what a refresh has to be told when the entry
 * is deleted, because the claims that named it go with it. */
export async function entityNeighbourIds(
	db: Pick<Db, 'select'>,
	entityId: string
): Promise<string[]> {
	const rows = await db
		.select({ subjectId: claim.subjectEntityId, objectId: claim.objectEntityId })
		.from(claim)
		.where(
			and(
				ne(claim.sourceKind, 'derived'),
				or(eq(claim.subjectEntityId, entityId), eq(claim.objectEntityId, entityId))
			)
		);
	const ends = new Set<string>();
	for (const row of rows) {
		ends.add(row.subjectId);
		if (row.objectId !== null) ends.add(row.objectId);
	}
	ends.delete(entityId);
	return [...ends];
}

// ---------------------------------------------------------------------------------------------
// The chain
// ---------------------------------------------------------------------------------------------

export interface DerivationEntry {
	id: string;
	slug: string;
	name: string;
}

/** One claim of a chain, as a reader needs to show it. */
export interface DerivationStep {
	claimId: string;
	/** Null for a claim somebody wrote, the rule for one a rule produced. */
	rule: DerivationRule | null;
	sourceKind: ClaimSourceKind;
	subject: DerivationEntry;
	/** The predicate's key and the words it reads with, `locale`'s translation first when the
	 * universe has one, as `relationsFor` resolves them. */
	predicate: { key: string; label: string; inverseLabel: string; shipped: boolean };
	object: DerivationEntry;
	validFrom: number | null;
	validTo: number | null;
	/** The claims this one was derived from, in the order its rule reads them. */
	premiseIds: string[];
}

/** The claims a derived claim stands on, read in order: each after its own premises, the derived
 * claim itself last. Guardrail 3: a derived claim shows its chain. */
export type DerivationChain = DerivationStep[];

/** The chain of each derived claim in `claimIds`; a claim that is not derived has none and is
 * left out of the map. One recursive read down the premises of all of them. */
export async function derivationChains(
	db: Pick<Db, 'execute'>,
	claimIds: readonly string[],
	locale?: string
): Promise<Map<string, DerivationChain>> {
	const chains = new Map<string, DerivationChain>();
	if (claimIds.length === 0) return chains;
	const roots = sql.join(
		claimIds.map((id) => sql`${id}::uuid`),
		sql`, `
	);
	const label =
		locale === undefined
			? sql`rt.label`
			: sql`coalesce((select l.label from ${relationTypeLabel} l where l.relation_type_id = rt.id and l.locale = ${locale}), rt.label)`;
	const inverseLabel =
		locale === undefined
			? sql`rt.inverse_label`
			: sql`coalesce((select l.inverse_label from ${relationTypeLabel} l where l.relation_type_id = rt.id and l.locale = ${locale}), rt.inverse_label)`;
	const rows = await db.execute<{
		root_id: string;
		id: string;
		rule: DerivationRule | null;
		source_kind: ClaimSourceKind;
		predicate_key: string;
		predicate_shipped: boolean;
		label: string;
		inverse_label: string;
		subject_id: string;
		subject_slug: string;
		subject_name: string;
		object_id: string;
		object_slug: string;
		object_name: string;
		valid_from: number | null;
		valid_to: number | null;
		premise_ids: string[] | null;
	}>(sql`
		with recursive chain(root_id, claim_id) as (
			select c.id, c.id from ${claim} c where c.id in (${roots}) and c.source_kind = 'derived'
			union
			select chain.root_id, p.premise_id
			from chain join ${claimPremise} p on p.claim_id = chain.claim_id
		)
		select distinct chain.root_id, c.id, c.rule, c.source_kind,
			rt.key as predicate_key, rt.universe_id is null as predicate_shipped, ${label} as label, ${inverseLabel} as inverse_label,
			s.id as subject_id, s.slug as subject_slug, s.name as subject_name,
			o.id as object_id, o.slug as object_slug, o.name as object_name,
			c.valid_from, c.valid_to,
			(select array_agg(p.premise_id order by p.position) from ${claimPremise} p where p.claim_id = c.id) as premise_ids
		from chain
		join ${claim} c on c.id = chain.claim_id
		join ${relationType} rt on rt.id = c.predicate_id
		join ${entity} s on s.id = c.subject_entity_id
		join ${entity} o on o.id = c.object_entity_id
	`);

	const byRoot = new Map<string, DerivationStep[]>();
	for (const row of rows) {
		const step: DerivationStep = {
			claimId: row.id,
			rule: row.rule,
			sourceKind: row.source_kind,
			subject: { id: row.subject_id, slug: row.subject_slug, name: row.subject_name },
			predicate: {
				key: row.predicate_key,
				label: row.label,
				inverseLabel: row.inverse_label,
				shipped: row.predicate_shipped
			},
			object: { id: row.object_id, slug: row.object_slug, name: row.object_name },
			validFrom: row.valid_from,
			validTo: row.valid_to,
			premiseIds: row.premise_ids ?? []
		};
		(byRoot.get(row.root_id) ?? byRoot.set(row.root_id, []).get(row.root_id)!).push(step);
	}
	for (const [rootId, steps] of byRoot) {
		const nodes = new Map<string, ChainNode>(
			steps.map((step) => [
				step.claimId,
				{ id: step.claimId, rule: step.rule, premiseIds: step.premiseIds }
			])
		);
		const byClaim = new Map(steps.map((step) => [step.claimId, step]));
		chains.set(
			rootId,
			chainOrder(rootId, nodes).flatMap((id) => byClaim.get(id) ?? [])
		);
	}
	return chains;
}
