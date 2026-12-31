/** LV1: the entries the overview's map draws. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, strongestEntries, type Db } from '../src/index.js';
import { claim } from '../src/schema/claim.js';
import { entity } from '../src/schema/entity.js';
import { SHIPPED_ENTITY_KIND_ID } from '../src/schema/entity-kind.js';
import { relationType } from '../src/schema/relation.js';
import { insertHomebrewUniverse, testDb, unique } from './helpers.js';

describe('the most linked entries of a world', () => {
	let db: Db;

	beforeAll(() => {
		db = testDb();
	});

	afterAll(async () => {
		await closeDb(db);
	});

	it('answers at most the limit, the most linked first, with the links among them only', async () => {
		const u = await insertHomebrewUniverse(db);
		const place = async (name: string) => {
			const [row] = await db
				.insert(entity)
				.values({ universeId: u.id, kindId: SHIPPED_ENTITY_KIND_ID.place, name, slug: unique('p') })
				.returning();
			return row!.id;
		};
		const [predicate] = await db
			.insert(relationType)
			.values({
				universeId: u.id,
				label: 'faces',
				inverseLabel: 'faced by',
				cardinality: 'many_to_many',
				allowedFrom: ['place'],
				allowedTo: ['place']
			})
			.returning();
		const link = (from: string, to: string, more: { validFrom?: number; validTo?: number } = {}) =>
			db.insert(claim).values({
				universeId: u.id,
				subjectEntityId: from,
				predicateId: predicate!.id,
				objectEntityId: to,
				sourceKind: 'gm',
				authorKind: 'human',
				...more
			});
		for (const name of ['Session 1', 'Session 2']) {
			await db.insert(entity).values({
				universeId: u.id,
				kindId: SHIPPED_ENTITY_KIND_ID.session,
				name,
				slug: unique('s')
			});
		}

		const hub = await place('Hub');
		const near = await place('Near');
		const far = await place('Far');
		const gone = await place('Gone');
		await link(hub, near);
		await link(far, hub);
		// Said twice, it is still one link and counts once.
		await link(far, hub, { validFrom: 1 });
		// Ties that ended before the latest session are neither drawn nor counted.
		await link(gone, hub, { validTo: 1 });
		await link(gone, near, { validTo: 1 });
		await link(gone, far, { validTo: 1 });

		const two = await strongestEntries(db, u.id, 2);

		expect(two.map((entry) => entry.name)).toHaveLength(2);
		expect(two[0]).toMatchObject({ id: hub, name: 'Hub', kind: 'place' });
		// Far and Near have one link each, so either may be second; only the link to it stays.
		const second = two[1]!.id;
		expect([near, far]).toContain(second);
		const among = two.flatMap((entry) => entry.links.map((l) => [entry.id, l.to]));
		expect(among).toEqual(second === near ? [[hub, near]] : [[far, hub]]);

		// Around one entry: it first, then only who it is linked to.
		const around = await strongestEntries(db, u.id, 10, [near]);
		expect(around.map((entry) => entry.id)).toEqual([near, hub]);
	});
});
