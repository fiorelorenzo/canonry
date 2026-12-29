/**
 * LOR-1318: the part of a universe's graph that a change to one entry can reach, in the shape
 * `candidates.ts` scores (issue #49), read with bounded queries so a save costs what the entry's
 * neighbourhood holds and not what the world does: the entry, its neighbours two relations out,
 * the entries its new text names and the entries whose text names it.
 */
import {
	and,
	eq,
	entriesNamedIn,
	entriesRuledAgainst,
	entriesWriting,
	inArray,
	ne,
	or,
	sql,
	type Db
} from '@canonry/db';
import { claim, entity, entityKind, relationType, revision } from '@canonry/db/schema';
import { aliasTexts } from '@canonry/lang';
import { PREDICATE_WEIGHTS, DEFAULT_PREDICATE_WEIGHT } from './candidates.js';
import type { CandidateGraph, GraphRelationEdge } from './candidates.js';
import type { ClaimPair } from './audit.js';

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
	/** Read of the entry's own claims only (LOR-1307). */
	ended?: boolean;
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
		const ended = row.ended === true;
		const known = edges.get(identity);
		if (!known) {
			const edge = { fromId: row.fromId, toId: row.toId, key: row.key, read, derived, ended };
			edges.set(identity, edge);
		} else if (!derived) {
			known.read = known.derived ? read : known.read && read;
			known.derived = false;
			known.ended = known.ended && ended;
		}
	}
	return [...edges.values()].sort(
		(a, b) => Number(a.derived) - Number(b.derived) || Number(a.read) - Number(b.read)
	);
}

/** How many claims of the edit's own sentences are looked at, and how many of other entries'
 * beside them. */
const FRESH_CLAIM_LIMIT = 20;
const OTHER_CLAIM_LIMIT = 100;

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** Whether an object of this predicate takes one subject, so that two subjects of one object are
 * worth a question: six members of one faction, or a city's residents, are not. */
const oneSubject = (cardinality: string): boolean =>
	cardinality === 'one_to_one' || cardinality === 'one_to_many';

/** What the claim graph gives an audit of one edit (LOR-1307). */
export interface AuditClaims {
	/** Sentences of claims that could disagree, the likeliest first. */
	pairs: ClaimPair[];
	/** Entries a rule flag already asks the GM about against what the edit wrote. */
	ruled: ReadonlySet<string>;
}

/**
 * The claims read from what an edit wrote, each beside a claim from another entry's sentence
 * that it could disagree with and that no rule judges: two subjects of an object that takes one,
 * or the two same entries tied another way. A second object of a predicate that allows several is
 * compatible by definition, and a second value of a one-valued predicate, or a second place of one
 * entry, is the rules' and is left to them. Claims that never hold in the same session are no pair. The nearest kind
 * comes first, and is picked first when there are more claims than are read.
 */
export async function loadClaimPairs(
	db: Db,
	universeId: string,
	entityId: string,
	fresh: readonly string[]
): Promise<AuditClaims> {
	const none: AuditClaims = { pairs: [], ruled: new Set() };
	if (fresh.length === 0) return none;
	const written = new Map(fresh.map((sentence) => [oneLine(sentence), sentence]));
	const sourced = () =>
		db
			.select({
				id: claim.id,
				subjectId: claim.subjectEntityId,
				predicateId: claim.predicateId,
				objectId: claim.objectEntityId,
				validFrom: claim.validFrom,
				validTo: claim.validTo,
				spanStart: claim.spanStart,
				spanEnd: claim.spanEnd,
				revisionId: revision.id,
				sourceId: revision.entityId,
				key: relationType.key,
				cardinality: relationType.cardinality
			})
			.from(claim)
			.innerJoin(revision, eq(revision.id, claim.sourceRevisionId))
			.innerJoin(relationType, eq(relationType.id, claim.predicateId));
	type Sourced = Awaited<ReturnType<typeof sourced>>[number];
	/** Each revision's body read once, however many claims were read from it. */
	const sentencesOf = async (rows: readonly Sourced[]) => {
		const ids = [...new Set(rows.map((row) => row.revisionId))];
		const bodies = new Map(
			ids.length === 0
				? []
				: (
						await db
							.select({ id: revision.id, body: revision.body })
							.from(revision)
							.where(inArray(revision.id, ids))
					).map((row) => [row.id, row.body])
		);
		return (row: Sourced): string =>
			row.spanStart === null || row.spanEnd === null
				? ''
				: (bodies.get(row.revisionId)?.slice(row.spanStart, row.spanEnd) ?? '');
	};
	const active = and(eq(claim.universeId, universeId), eq(claim.status, 'active'));

	const edited = await sourced()
		.where(and(active, eq(revision.entityId, entityId)))
		.orderBy(claim.id);
	const editedSentence = await sentencesOf(edited);
	const wrote = edited.flatMap((row) => {
		const sentence = written.get(oneLine(editedSentence(row)));
		return sentence === undefined ? [] : [{ ...row, sentence }];
	});
	if (wrote.length === 0) return none;
	const flagged = await entriesRuledAgainst(
		db,
		universeId,
		wrote,
		// A flag is filed under the entry it is about, which may be either end of the claim.
		[...new Set(wrote.flatMap((row) => [row.subjectId, ...(row.objectId ? [row.objectId] : [])]))]
	);
	const ruled = flagged.entryIds;
	ruled.delete(entityId);
	const own = wrote
		.flatMap((row) => (row.objectId === null ? [] : [{ ...row, objectId: row.objectId }]))
		.slice(0, FRESH_CLAIM_LIMIT);
	if (own.length === 0) return { pairs: [], ruled };

	/** The other claim holds in some session this one does. */
	const during = (c: (typeof own)[number]) =>
		and(
			c.validTo === null ? undefined : sql`coalesce(${claim.validFrom}, 0) <= ${c.validTo}`,
			c.validFrom === null
				? undefined
				: sql`coalesce(${claim.validTo}, 2147483647) >= ${c.validFrom}`
		);
	const tiers = [
		own
			.filter((c) => oneSubject(c.cardinality))
			.map((c) =>
				and(
					eq(claim.predicateId, c.predicateId),
					eq(claim.objectEntityId, c.objectId),
					ne(claim.subjectEntityId, c.subjectId),
					during(c)
				)
			),
		own.map((c) =>
			and(
				ne(claim.predicateId, c.predicateId),
				or(
					and(eq(claim.subjectEntityId, c.subjectId), eq(claim.objectEntityId, c.objectId)),
					and(eq(claim.subjectEntityId, c.objectId), eq(claim.objectEntityId, c.subjectId))
				),
				during(c)
			)
		)
	].map((conditions) => or(...conditions) ?? sql`false`);
	const others = await sourced()
		.where(and(active, ne(revision.entityId, entityId), or(...tiers)))
		// Ranked here too, so the limit never drops a nearer kind for a farther one.
		.orderBy(sql`case when ${tiers[0]} then 0 else 1 end`, claim.id)
		.limit(OTHER_CLAIM_LIMIT);
	const otherSentence = await sentencesOf(others);

	const pairs: (ClaimPair & { rank: number })[] = [];
	for (const mine of own) {
		for (const theirs of others) {
			const overlap =
				(mine.validFrom ?? 0) <= (theirs.validTo ?? Number.MAX_SAFE_INTEGER) &&
				(theirs.validFrom ?? 0) <= (mine.validTo ?? Number.MAX_SAFE_INTEGER);
			const same = theirs.predicateId === mine.predicateId;
			const rank = !same
				? [mine.subjectId, mine.objectId].every(
						(id) => id === theirs.subjectId || id === theirs.objectId
					)
					? 1
					: null
				: theirs.objectId === mine.objectId &&
					  theirs.subjectId !== mine.subjectId &&
					  oneSubject(mine.cardinality)
					? 0
					: null;
			const sentence = otherSentence(theirs);
			// Two people at the head of one group are the rules' (LOR-2172), like the rest they judge.
			const holders = flagged.holders.get(mine.objectId);
			const ruledPair =
				flagged.claimIds.has(theirs.id) ||
				(same && holders?.has(mine.subjectId) === true && holders.has(theirs.subjectId));
			if (!overlap || rank === null || sentence === '' || ruledPair) continue;
			pairs.push({ edited: mine.sentence, entityId: theirs.sourceId, other: sentence, rank });
		}
	}
	return { pairs: pairs.sort((a, b) => a.rank - b.rank), ruled };
}

/** `fresh` is the text an edit added or changed, whose names are looked up. `also` are entries to
 * read beside the neighbourhood, such as the sources of `loadClaimPairs`. */
export async function loadNeighbourhood(
	db: Db,
	universeId: string,
	entityId: string,
	fresh: readonly string[] = [],
	also: readonly string[] = []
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

	// A tie that ran out before the latest session the world has says nothing about now.
	const ended = sql<boolean>`coalesce(${claim.validTo} < (select max(${entity.sessionOrdinal}) from ${entity} where ${entity.universeId} = ${universeId}), false)`;
	const direct: ClaimEdge[] = (
		await db
			.select({
				fromId: claim.subjectEntityId,
				toId: claim.objectEntityId,
				key: relationType.key,
				sourceKind: claim.sourceKind,
				ended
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
			...writing,
			...also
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
