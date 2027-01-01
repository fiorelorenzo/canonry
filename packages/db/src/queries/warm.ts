/**
 * SPEC.md §4.5 and §8. The DB-layer half of the warm cache: raw reads and writes against
 * `warm_artifact` and `session_context`, plus the graph reads that feed both. Fingerprint
 * computation and the five triggers' policy (what to warm, in what order, within what
 * budget) live in @canonry/warm, which calls the functions here - this file never decides
 * *whether* to regenerate anything, only stores and reads what it is told to.
 */
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { Db } from '../client.js';
import { entity } from '../schema/entity.js';
import { entityKind } from '../schema/entity-kind.js';
import type { WarmArtifactKind } from '../schema/enums.js';
import type { EntityKindKey } from '../schema/entity-kind.js';
import { claim } from '../schema/claim.js';
import { uuidArray } from './off-screen.js';
import { relationType, relationTypeLabel } from '../schema/relation.js';
import { revision } from '../schema/revision.js';
import { sessionContext, warmArtifact } from '../schema/table.js';
import { work, workNode } from '../schema/work.js';

export type WarmArtifactRow = typeof warmArtifact.$inferSelect;
export type SessionContextRow = typeof sessionContext.$inferSelect;

// ---------------------------------------------------------------------------------------
// Fingerprint sources: entity revision ids
// ---------------------------------------------------------------------------------------

/** The latest revision id per entity, which is what a fingerprint is built from (entity
 * revision ids + prompt version + model id, per SPEC §4.5). An entity with no revision row
 * yet (nothing has been through the revise path for it) maps to `null` rather than being
 * omitted, so a caller building a fingerprint over a fixed set of source entities always
 * gets one entry back per id it asked for. One round trip regardless of how many entity
 * ids are asked for, via `DISTINCT ON` picking each entity's newest row. */
export async function latestRevisionIds(
	db: Db,
	entityIds: string[]
): Promise<Map<string, string | null>> {
	const result = new Map<string, string | null>();
	for (const id of entityIds) result.set(id, null);
	if (entityIds.length === 0) return result;

	const rows = await db
		.selectDistinctOn([revision.entityId], { entityId: revision.entityId, revisionId: revision.id })
		.from(revision)
		.where(inArray(revision.entityId, entityIds))
		.orderBy(revision.entityId, desc(revision.createdAt));

	for (const row of rows) result.set(row.entityId, row.revisionId);
	return result;
}

// ---------------------------------------------------------------------------------------
// warm_artifact
// ---------------------------------------------------------------------------------------

function subjectPredicate(subjectEntityId: string | null) {
	return subjectEntityId === null
		? isNull(warmArtifact.subjectEntityId)
		: eq(warmArtifact.subjectEntityId, subjectEntityId);
}

/** Issue #76's "a lookup that is a single indexed query": an exact match on the same
 * columns as `warm_artifact_fingerprint_key` (kind, subject_entity_id, fingerprint), which
 * the unique index covers directly - this never scans. Used both to detect "we already
 * generated exactly this" (idempotent regeneration) and by `putArtifact`'s race backstop. */
export async function findByFingerprint(
	db: Db,
	input: { kind: WarmArtifactKind; subjectEntityId: string | null; fingerprint: string }
): Promise<WarmArtifactRow | null> {
	const rows = await db
		.select()
		.from(warmArtifact)
		.where(
			and(
				eq(warmArtifact.kind, input.kind),
				subjectPredicate(input.subjectEntityId),
				eq(warmArtifact.fingerprint, input.fingerprint)
			)
		)
		.limit(1);
	return rows[0] ?? null;
}

/** Whatever currently sits in this (kind, subject) slot, fresh or stale, or null if it has
 * never been generated. This is what lazy invalidation compares a freshly computed
 * fingerprint against: a mismatch means "mark stale", never "regenerate now". */
export async function latestArtifact(
	db: Db,
	input: { universeId: string; kind: WarmArtifactKind; subjectEntityId: string | null }
): Promise<WarmArtifactRow | null> {
	const rows = await db
		.select()
		.from(warmArtifact)
		.where(
			and(
				eq(warmArtifact.universeId, input.universeId),
				eq(warmArtifact.kind, input.kind),
				subjectPredicate(input.subjectEntityId)
			)
		)
		.orderBy(desc(warmArtifact.createdAt))
		.limit(1);
	return rows[0] ?? null;
}

/** The newest artifact of `kind` of each subject that has one, in one read for a screen of
 * several subjects. */
export async function latestArtifacts(
	db: Db,
	input: { universeId: string; kind: WarmArtifactKind; subjectEntityIds: readonly string[] }
): Promise<Map<string, WarmArtifactRow>> {
	if (input.subjectEntityIds.length === 0) return new Map();
	const rows = await db
		.selectDistinctOn([warmArtifact.subjectEntityId])
		.from(warmArtifact)
		.where(
			and(
				eq(warmArtifact.universeId, input.universeId),
				eq(warmArtifact.kind, input.kind),
				inArray(warmArtifact.subjectEntityId, [...input.subjectEntityIds])
			)
		)
		.orderBy(warmArtifact.subjectEntityId, desc(warmArtifact.createdAt));
	return new Map(rows.map((row) => [row.subjectEntityId!, row]));
}

/** Stores a freshly generated artifact. Non-null subjects are protected by the unique
 * index; losing a race against a concurrent identical regeneration is not an error, it
 * just means the winner's row is returned instead of a duplicate. A null subject (a
 * ring-spanning context pack with no single anchor entity) has no such backstop, because
 * Postgres never treats two nulls as equal in a unique index - callers with a null subject
 * are expected to have already checked `findByFingerprint` themselves. */
export async function putArtifact(
	db: Db,
	input: {
		universeId: string;
		kind: WarmArtifactKind;
		subjectEntityId: string | null;
		payload: unknown;
		fingerprint: string;
		credits: number;
	}
): Promise<WarmArtifactRow> {
	try {
		const [row] = await db
			.insert(warmArtifact)
			.values({
				universeId: input.universeId,
				kind: input.kind,
				subjectEntityId: input.subjectEntityId,
				payload: input.payload,
				fingerprint: input.fingerprint,
				credits: input.credits,
				stale: false
			})
			.returning();
		if (!row) throw new Error('putArtifact: insert returned no row');
		return row;
	} catch (error) {
		const cause = error && typeof error === 'object' && 'cause' in error ? error.cause : undefined;
		const isUniqueViolation =
			cause && typeof cause === 'object' && 'code' in cause && cause.code === '23505';
		if (input.subjectEntityId !== null && isUniqueViolation) {
			const existing = await findByFingerprint(db, input);
			if (existing) return existing;
		}
		throw error;
	}
}

/** Rewrites what an artifact holds, for one that is filled a part at a time (a place's sound,
 * LOR-72). */
export async function updateArtifact(
	db: Db,
	artifactId: string,
	input: { payload: unknown; credits: number }
): Promise<void> {
	await db.update(warmArtifact).set(input).where(eq(warmArtifact.id, artifactId));
}

/** Makes an artifact written earlier the newest of its slot again, and current. */
export async function restoreArtifact(db: Db, artifactId: string): Promise<WarmArtifactRow> {
	const [row] = await db
		.update(warmArtifact)
		.set({ stale: false, createdAt: sql`now()` })
		.where(eq(warmArtifact.id, artifactId))
		.returning();
	return row!;
}

/** Lazy invalidation's write half (SPEC §8.1): flips `stale` without touching payload or
 * fingerprint, and without regenerating anything. A no-op if it is already stale, so
 * repeated freshness checks against the same drifted artifact do not keep writing. */
export async function markStale(db: Db, artifactId: string): Promise<void> {
	await db
		.update(warmArtifact)
		.set({ stale: true })
		.where(and(eq(warmArtifact.id, artifactId), eq(warmArtifact.stale, false)));
}

// ---------------------------------------------------------------------------------------
// session_context
// ---------------------------------------------------------------------------------------

export class SessionContextEntityError extends Error {
	constructor(entityId: string) {
		super(`no entry "${entityId}" in this universe`);
		this.name = 'SessionContextEntityError';
	}
}

export interface DeclareSessionContextInput {
	universeId: string;
	placeEntityId?: string | null;
	sessionEntityId?: string | null;
	/** The scene the table was opened from. Left out, the running evening keeps its own for
	 * as long as it stays on the same session. */
	workNodeId?: string | null;
	moment?: string;
	situation?: string;
}

/** SPEC §8 / issue #72: the GM declares where the party is. `session_context_running_key`
 * enforces "exactly one running context per universe" at the schema level; this function
 * is the application half of that guarantee, ending whichever context was running (if any)
 * in the same transaction that starts the new one, so the invariant holds even for the
 * caller that only ever calls `declareSessionContext` and never `endSessionContext`
 * directly.
 *
 * LOR-1684: the place and the session have to be entries of this universe, because the lane
 * pins their neighbours and every quick action reads them back from the context. */
export async function declareSessionContext(
	db: Db,
	input: DeclareSessionContextInput
): Promise<SessionContextRow> {
	return db.transaction(async (tx) => {
		// Every id that is given is checked, whatever its type: these come from a request body.
		const named = [input.placeEntityId, input.sessionEntityId].filter((id) => id != null);
		const malformed = named.find((id) => typeof id !== 'string');
		if (malformed !== undefined) throw new SessionContextEntityError(String(malformed));
		if (named.length > 0) {
			const own = await tx
				.select({ id: entity.id })
				.from(entity)
				.where(and(inArray(entity.id, named), eq(entity.universeId, input.universeId)));
			const foreign = named.find((id) => !own.some((row) => row.id === id));
			if (foreign) throw new SessionContextEntityError(foreign);
		}

		const { workNodeId } = input;
		if (workNodeId != null) {
			const [own] =
				typeof workNodeId === 'string'
					? await tx
							.select({ id: workNode.id })
							.from(workNode)
							.innerJoin(work, eq(work.id, workNode.workId))
							.where(and(eq(workNode.id, workNodeId), eq(work.universeId, input.universeId)))
					: [];
			if (!own) throw new SessionContextEntityError(String(workNodeId));
		}

		const [ended] = await tx
			.update(sessionContext)
			.set({ endedAt: sql`now()` })
			.where(and(eq(sessionContext.universeId, input.universeId), isNull(sessionContext.endedAt)))
			.returning({
				workNodeId: sessionContext.workNodeId,
				sessionEntityId: sessionContext.sessionEntityId
			});
		// Another session is another evening's plan.
		const kept =
			ended && ended.sessionEntityId === (input.sessionEntityId ?? null) ? ended.workNodeId : null;

		const [row] = await tx
			.insert(sessionContext)
			.values({
				universeId: input.universeId,
				placeEntityId: input.placeEntityId ?? null,
				sessionEntityId: input.sessionEntityId ?? null,
				workNodeId: workNodeId === undefined ? kept : workNodeId,
				moment: input.moment ?? '',
				situation: input.situation ?? ''
			})
			.returning();
		if (!row) throw new Error('declareSessionContext: insert returned no row');
		return row;
	});
}

/** The one context §8 says everything else reads, or null between sessions. */
export async function runningSessionContext(
	db: Db,
	universeId: string
): Promise<SessionContextRow | null> {
	const rows = await db
		.select()
		.from(sessionContext)
		.where(and(eq(sessionContext.universeId, universeId), isNull(sessionContext.endedAt)))
		.limit(1);
	return rows[0] ?? null;
}

/** When the evening of a running context began, as Postgres writes the instant. Moving the party
 * ends one context and starts the next in one transaction, so the two carry the same instant and
 * the evening is that unbroken chain; closing the evening leaves a gap (LOR-2253). */
export async function eveningStartedAt(db: Db, contextId: string): Promise<string> {
	const [row] = await db.execute<{ started_at: string }>(sql`
		with recursive evening as (
			select universe_id, started_at from ${sessionContext} where id = ${contextId}
			union
			select before.universe_id, before.started_at
			from ${sessionContext} before
			join evening on before.universe_id = evening.universe_id
				and before.ended_at = evening.started_at
		)
		select min(started_at)::text as started_at from evening
	`);
	if (!row) throw new Error(`eveningStartedAt: no session context ${contextId}`);
	return row.started_at;
}

/** Puts a scene of the world on the running evening's table. */
export async function setRunningScene(
	db: Db,
	universeId: string,
	workNodeId: string
): Promise<void> {
	const [own] = await db
		.select({ id: workNode.id })
		.from(workNode)
		.innerJoin(work, eq(work.id, workNode.workId))
		.where(and(eq(workNode.id, workNodeId), eq(work.universeId, universeId)));
	if (!own) throw new SessionContextEntityError(workNodeId);
	await db
		.update(sessionContext)
		.set({ workNodeId })
		.where(and(eq(sessionContext.universeId, universeId), isNull(sessionContext.endedAt)));
}

/** Closes the running context (the table breaks), if there is one. */
export async function endSessionContext(
	db: Db,
	universeId: string
): Promise<SessionContextRow | null> {
	const [row] = await db
		.update(sessionContext)
		.set({ endedAt: sql`now()` })
		.where(and(eq(sessionContext.universeId, universeId), isNull(sessionContext.endedAt)))
		.returning();
	return row ?? null;
}

// ---------------------------------------------------------------------------------------
// Instant lane: the 2-hop graph query
// ---------------------------------------------------------------------------------------

export interface PinnedNeighbor {
	entity: { id: string; name: string; type: EntityKindKey; slug: string };
	hopDistance: number;
	/** The claim joining this entry to the one before it on the path, read from **this** entry:
	 * `direction` is `from` when this entry is the claim's subject, and `label` is the word for
	 * that side, so "this entry `label` `entityName`" is the sentence (as `RelationView`). */
	via: {
		key: string;
		direction: 'from' | 'to';
		label: string;
		entityId: string;
		entityName: string;
		/** The edge is one a reading found and nobody asserted (guardrail 2). */
		read: boolean;
	} | null;
}

/** SPEC §8's instant lane: "pins the main characters of that place (a 2-hop graph query,
 * instant lane)". One round trip - a recursive CTE walks the claims between entries (a relation is an active claim whose object is an entry) in either direction up
 * to `hops` steps from `placeEntityId`, then joins `entity` and `relation_type` once for
 * the whole result. `hopDistance` is the *shortest* path length to each neighbor (a node
 * reachable both at hop 1 and hop 2 is reported once, at hop 1), and `via` names the edge
 * that reaches it along that shortest path, for a UI that wants to say why an NPC is
 * pinned rather than just that it is. */
export async function pinnedNeighbors(
	db: Db,
	placeEntityId: string,
	opts?: {
		hops?: number;
		atSession?: number | null;
		locale?: string | undefined;
		/** Claims not walked: the table pins nobody through a secret (`offScreenClaimIds`). */
		without?: ReadonlySet<string> | undefined;
	}
): Promise<PinnedNeighbor[]> {
	const hops = opts?.hops ?? 2;
	const without = opts?.without?.size ? sql`r.id <> all(${uuidArray(opts.without)})` : sql`true`;
	// LOR-1234 (B22): table mode walks the claims that hold at the session the table is
	// running, so a neighbour whose only edge ended at session 5 is not pinned at session 6.
	// Without a session (the GM declared none) every active claim is walked, as before. A derived
	// claim is not: it shortens a path the stated claims already make, and what the table pins is
	// what the canon says (LOR-1236, B76).
	const atSession = opts?.atSession ?? null;
	const holds =
		atSession === null
			? sql`true`
			: sql`(r.valid_from is null or r.valid_from <= ${atSession}) and (r.valid_to is null or r.valid_to >= ${atSession})`;
	// A universe's own predicate has its saved translation for `locale`; a shipped one has no
	// row here and the caller words it from its catalogue by `key`.
	const locale = opts?.locale ?? null;
	const rows = await db.execute<{
		entity_id: string;
		name: string;
		type: EntityKindKey;
		slug: string;
		hop_distance: number;
		relation_key: string | null;
		direction: 'from' | 'to';
		relation_label: string | null;
		via_entity_id: string | null;
		via_entity_name: string | null;
		read: boolean | null;
	}>(sql`
		with recursive ring as (
			select ${placeEntityId}::uuid as entity_id, 0 as depth,
				null::uuid as relation_id, null::uuid as via_entity_id
			union all
			select
				case when r.subject_entity_id = ring.entity_id then r.object_entity_id else r.subject_entity_id end,
				ring.depth + 1,
				r.id,
				ring.entity_id
			from ${claim} r
			join ring on r.subject_entity_id = ring.entity_id or r.object_entity_id = ring.entity_id
			where ring.depth < ${hops} and r.status = 'active' and r.source_kind <> 'derived' and r.object_entity_id is not null and ${holds} and ${without}
		),
		nearest as (
			-- Of the edges that reach an entry in the fewest steps, one somebody asserted before one
			-- that was read.
			select distinct on (ring.entity_id) ring.entity_id, depth, relation_id, via_entity_id
			from ring
			left join ${claim} edge on edge.id = ring.relation_id
			where ring.entity_id <> ${placeEntityId}::uuid
			order by ring.entity_id, depth asc, edge.source_kind = 'reading' asc
		)
		select
			e.id as entity_id, e.name, k.key as type, e.slug,
			nearest.depth as hop_distance,
			rt.key as relation_key,
			case when r.subject_entity_id = nearest.entity_id then 'from' else 'to' end as direction,
			case when r.subject_entity_id = nearest.entity_id
				then coalesce(tl.label, rt.label)
				else coalesce(tl.inverse_label, rt.inverse_label)
			end as relation_label,
			via.id as via_entity_id, via.name as via_entity_name,
			r.source_kind = 'reading' as read
		from nearest
		join ${entity} e on e.id = nearest.entity_id
		join ${entityKind} k on k.id = e.kind_id
		left join ${claim} r on r.id = nearest.relation_id
		left join ${relationType} rt on rt.id = r.predicate_id
		left join ${relationTypeLabel} tl on tl.relation_type_id = rt.id and tl.locale = ${locale}
		left join ${entity} via on via.id = nearest.via_entity_id
		order by nearest.depth asc, e.name asc
	`);

	return rows.map((row) => ({
		entity: { id: row.entity_id, name: row.name, type: row.type, slug: row.slug },
		hopDistance: Number(row.hop_distance),
		via:
			row.via_entity_id && row.relation_key && row.relation_label
				? {
						key: row.relation_key,
						direction: row.direction,
						label: row.relation_label,
						entityId: row.via_entity_id,
						entityName: row.via_entity_name ?? '',
						read: row.read === true
					}
				: null
	}));
}
