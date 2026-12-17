/**
 * LOR-1236: the candidate graph is scored by how many edges join two entries, so it is made of
 * the claims somebody wrote. A derived claim repeats or shortcuts a path those already make, and
 * would count the same neighbour twice.
 */
import { closeDb, refreshDerivedClaims, type Db } from '@canonry/db';
import { and, eq, isNull } from '@canonry/db';
import { relationType } from '@canonry/db/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadCandidateGraph } from './db-graph.js';
import { openTestDb } from './test-db.js';
import { insertEntity, insertHomebrewUniverse, insertRelation } from './test-helpers.js';

describe('loadCandidateGraph', () => {
	let db: Db;

	beforeAll(() => {
		db = openTestDb();
	});

	afterAll(async () => {
		await closeDb(db);
	});

	it('holds the claims somebody wrote and none a rule derived', async () => {
		const universe = await insertHomebrewUniverse(db);
		const [a, b, c] = await Promise.all(
			['A', 'B', 'C'].map((name) => insertEntity(db, universe.id, { type: 'place', name }))
		);
		const [partOf] = await db
			.select()
			.from(relationType)
			.where(and(eq(relationType.key, 'part_of'), isNull(relationType.universeId)));
		await insertRelation(db, universe.id, {
			relationTypeId: partOf!.id,
			fromEntityId: a!.id,
			toEntityId: b!.id
		});
		await insertRelation(db, universe.id, {
			relationTypeId: partOf!.id,
			fromEntityId: b!.id,
			toEntityId: c!.id
		});
		await refreshDerivedClaims(db, universe.id);

		const graph = await loadCandidateGraph(db, universe.id);
		expect(graph.relations.map((r) => [r.fromId, r.toId]).sort()).toEqual(
			[
				[a!.id, b!.id],
				[b!.id, c!.id]
			].sort()
		);
	});
});
