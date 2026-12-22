/**
 * LOR-1318: the part of a universe's graph that a change to one entry can reach, in the shape
 * `candidates.ts` scores (issue #49), read with bounded queries so a save costs what the entry's
 * neighbourhood holds and not what the world does: the entry, its neighbours two relations out,
 * the entries its new text names and the entries whose text names it.
 */
import { and, eq, entriesNamedIn, entriesWriting, inArray, or, sql, type Db } from '@canonry/db';
import { claim, entity, entityKind, relationType } from '@canonry/db/schema';
import { aliasTexts } from '@canonry/lang';
import { PREDICATE_WEIGHTS, DEFAULT_PREDICATE_WEIGHT } from './candidates.js';
import type { CandidateGraph, GraphRelationEdge } from './candidates.js';

/** How many further relations are read of each direct neighbour, stated ones first and then the
 * heaviest: enough to reach
 * everything a plan has room for, and a bound on what a neighbour that everything is attached to
 * costs. */
export const SECOND_HOP_LIMIT = 50;

interface ClaimEdge {
	fromId: string;
	toId: string;
	/** Decision L1, #195: identity, not the display word. */
	key: string;
	sourceKind: string;
}

/** The claims that join a direct neighbour to anything but the entry itself, at most
 * `SECOND_HOP_LIMIT` from each end of each neighbour. */
async function secondHop(
	db: Db,
	universeId: string,
	entityId: string,
	neighbours: readonly string[]
): Promise<ClaimEdge[]> {
	if (neighbours.length === 0) return [];
	const weight = sql`case r.key ${sql.join(
		Object.entries(PREDICATE_WEIGHTS).map(([key, value]) => sql`when ${key} then ${value}::float8`),
		sql` `
	)} else ${DEFAULT_PREDICATE_WEIGHT}::float8 end`;
	const from = (end: 'subject_entity_id' | 'object_entity_id', other: typeof end) => sql`(
		select c.subject_entity_id, c.object_entity_id, c.source_kind, r.key
		from claim c join relation_type r on r.id = c.predicate_id
		where c.${sql.raw(end)} = node.id and c.universe_id = ${universeId} and c.status = 'active'
			and c.object_entity_id is not null and c.${sql.raw(other)} <> ${entityId}
		order by c.source_kind = 'derived', ${weight} desc, c.id
		limit ${SECOND_HOP_LIMIT}
	)`;
	const rows = await db.execute(sql`
		select edge.subject_entity_id as "fromId", edge.object_entity_id as "toId", edge.key,
			edge.source_kind as "sourceKind"
		from unnest(array[${sql.join(
			neighbours.map((id) => sql`${id}`),
			sql`, `
		)}]::uuid[]) as node(id)
		cross join lateral (
			${from('subject_entity_id', 'object_entity_id')}
			union all
			${from('object_entity_id', 'subject_entity_id')}
		) as edge
	`);
	return rows as unknown as ClaimEdge[];
}

/** Two sources for one edge are one edge. It is a read one (LOR-1299) only when nobody asserted
 * it, a derived one (LOR-1236) only when nothing states it, and edges come in that order so a
 * path takes a stated one where it can. */
function edgesOf(rows: readonly ClaimEdge[]): GraphRelationEdge[] {
	const edges = new Map<string, Required<GraphRelationEdge>>();
	for (const row of rows) {
		const identity = `${row.key}|${row.fromId}|${row.toId}`;
		const read = row.sourceKind === 'reading';
		const derived = row.sourceKind === 'derived';
		const known = edges.get(identity);
		if (!known) {
			edges.set(identity, { fromId: row.fromId, toId: row.toId, key: row.key, read, derived });
		} else if (!derived) {
			known.read = known.derived ? read : known.read && read;
			known.derived = false;
		}
	}
	return [...edges.values()].sort(
		(a, b) => Number(a.derived) - Number(b.derived) || Number(a.read) - Number(b.read)
	);
}

/** `fresh` is the text an edit added or changed, whose names are looked up. */
export async function loadNeighbourhood(
	db: Db,
	universeId: string,
	entityId: string,
	fresh: readonly string[] = []
): Promise<CandidateGraph> {
	const entries = () =>
		db
			.select({
				id: entity.id,
				type: entityKind.key,
				name: entity.name,
				aliases: entity.aliases,
				body: entity.body,
				language: entity.language
			})
			.from(entity)
			.innerJoin(entityKind, eq(entityKind.id, entity.kindId));
	const [edited] = await entries().where(
		and(eq(entity.universeId, universeId), eq(entity.id, entityId))
	);
	if (!edited) return { entities: [], relations: [] };

	const direct: ClaimEdge[] = (
		await db
			.select({
				fromId: claim.subjectEntityId,
				toId: claim.objectEntityId,
				key: relationType.key,
				sourceKind: claim.sourceKind
			})
			.from(claim)
			.innerJoin(relationType, eq(relationType.id, claim.predicateId))
			.where(
				and(
					eq(claim.universeId, universeId),
					eq(claim.status, 'active'),
					or(eq(claim.subjectEntityId, entityId), eq(claim.objectEntityId, entityId))
				)
			)
			.orderBy(claim.id)
	).flatMap((row) => (row.toId === null ? [] : [{ ...row, toId: row.toId }]));
	const neighbours = [
		...new Set(direct.map((edge) => (edge.fromId === entityId ? edge.toId : edge.fromId)))
	].filter((id) => id !== entityId);

	const [further, named, writing] = await Promise.all([
		secondHop(db, universeId, entityId, neighbours),
		entriesNamedIn(db, universeId, fresh),
		entriesWriting(db, universeId, [edited.name, ...aliasTexts(edited.aliases)], entityId)
	]);
	const relations = edgesOf([...direct, ...further]);

	const others = [
		...new Set([
			...neighbours,
			...further.flatMap((edge) => [edge.fromId, edge.toId]),
			...named.map((entry) => entry.id),
			...writing
		])
	].filter((id) => id !== entityId);
	const rows =
		others.length > 0 ? await entries().where(inArray(entity.id, others)).orderBy(entity.id) : [];

	return {
		// A candidate is found by the names it goes by; which language each is in changes nothing here.
		entities: [edited, ...rows].map((row) => ({ ...row, aliases: aliasTexts(row.aliases) })),
		relations
	};
}
