/**
 * Loads one universe into the `CandidateGraph` shape `candidates.ts` scores (issue #49).
 * Whole-universe on purpose: reverse-mention retrieval (candidates.ts's source 3) has to
 * check every other entity's body for a mention of the one that changed, and there is no
 * way to know which entities are "nearby" for that check without first having all of them
 * - the graph-hop pass needs the full relation set for the same reason (2-hop reachability
 * cannot be computed from a partial graph). For a GM's homebrew world this is a few dozen
 * to a few hundred rows, not the kind of scale that needs a bounded query; if that stops
 * being true, this is the file to add a real mention/embedding index in front of.
 */
import { and, eq, isNotNull, ne, type Db } from '@canonry/db';
import { claim, entity, entityKind, relationType } from '@canonry/db/schema';
import { aliasTexts } from '@canonry/lang';
import type { CandidateGraph, GraphRelationEdge } from './candidates.js';

export async function loadCandidateGraph(db: Db, universeId: string): Promise<CandidateGraph> {
	const [entityRows, relationRows] = await Promise.all([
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
			.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
			.where(eq(entity.universeId, universeId)),
		db
			.select({
				fromId: claim.subjectEntityId,
				toId: claim.objectEntityId,
				// Decision L1, #195: identity, not the display word - candidates.ts and
				// everything downstream of it (propagate.ts, reject-signal.ts) compares this
				// against other keys, never against a label a translated UI might show.
				key: relationType.key,
				sourceKind: claim.sourceKind
			})
			.from(claim)
			.innerJoin(relationType, eq(relationType.id, claim.predicateId))
			.where(
				and(
					eq(claim.universeId, universeId),
					eq(claim.status, 'active'),
					// Stated edges only: a derived one (LOR-1236) repeats or shortcuts a path the stated
					// edges already make, and the graph is scored by how many edges join two entries.
					ne(claim.sourceKind, 'derived'),
					isNotNull(claim.objectEntityId)
				)
			)
	]);

	// Two sources for one edge are one edge to the graph the candidates are scored on: a
	// duplicate would count the same neighbour twice. It is a read one (LOR-1299) only when
	// nobody asserted it, and asserted edges come first so a path takes one where it can.
	const edges = new Map<string, GraphRelationEdge>();
	for (const row of relationRows) {
		if (row.toId === null) continue;
		const identity = `${row.key}|${row.fromId}|${row.toId}`;
		const read = row.sourceKind === 'reading';
		const known = edges.get(identity);
		if (known) known.read &&= read;
		else edges.set(identity, { fromId: row.fromId, toId: row.toId, key: row.key, read });
	}
	const relations = [...edges.values()].sort((a, b) => Number(a.read) - Number(b.read));

	return {
		// A candidate is found by the names it goes by; which language each is in changes nothing here.
		entities: entityRows.map((row) => ({ ...row, aliases: aliasTexts(row.aliases) })),
		relations
	};
}
