/**
 * LOR-1318: the graph a change to one entry is scored on is its neighbourhood, not the world:
 * its neighbours two relations out, the entries the new text names and the ones whose text names
 * it. A derived claim (LOR-1236) is followed and marked as one.
 */
import { and, closeDb, eq, isNull, refreshDerivedClaims, type Db } from '@canonry/db';
import { relationType } from '@canonry/db/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadNeighbourhood } from './db-graph.js';
import { openTestDb } from './test-db.js';
import { insertEntity, insertHomebrewUniverse, insertRelation } from './test-helpers.js';

describe('loadNeighbourhood', () => {
	let db: Db;

	beforeAll(() => {
		db = openTestDb();
	});

	afterAll(async () => {
		await closeDb(db);
	});

	async function predicate(key: string): Promise<string> {
		const [row] = await db
			.select({ id: relationType.id })
			.from(relationType)
			.where(and(eq(relationType.key, key), isNull(relationType.universeId)));
		return row!.id;
	}

	it('reads two relations out, what the new text names and who names the entry, no further', async () => {
		const universe = await insertHomebrewUniverse(db);
		const entry = async (name: string, body = '') =>
			(await insertEntity(db, universe.id, { type: 'faction', name, body })).id;
		const watch = await entry('Il Registro Cenere');
		const [one, two, three, mentioner, named, unrelated] = await Promise.all([
			entry('One'),
			entry('Two'),
			entry('Three'),
			// Writes the entry's name without its article (LOR-1711).
			entry('Mentioner', 'Debiti registrati dal Registro Cenere.'),
			entry('Named'),
			entry('Unrelated', 'Nothing to do with it.')
		]);
		const ally = await predicate('ally_of');
		for (const [from, to] of [
			[watch, one],
			[one, two],
			[two, three]
		]) {
			await insertRelation(db, universe.id, {
				relationTypeId: ally,
				fromEntityId: from!,
				toEntityId: to!
			});
		}

		const graph = await loadNeighbourhood(db, universe.id, watch, ['Named arrived at dawn.']);

		expect(graph.entities.map((e) => e.id).sort()).toEqual(
			[watch, one, two, mentioner, named].sort()
		);
		expect(graph.entities.map((e) => e.id)).not.toContain(three);
		expect(graph.entities.map((e) => e.id)).not.toContain(unrelated);
	});

	it('finds a name wrapped over two lines, and a short one only as a word of its own', async () => {
		const universe = await insertHomebrewUniverse(db);
		const entry = async (name: string, body = '') =>
			(await insertEntity(db, universe.id, { type: 'faction', name, body })).id;
		const edited = await entry('Aldric Vane');
		const short = await entry('Bo');
		const wrapped = await entry('Wrapped', 'The toll is kept by Aldric\nVane, nobody else.');
		await entry('Aboard', 'Nothing about anybody, only a boat.');
		const named = await entry('Named', 'Bo keeps the door.');

		const of = async (id: string) =>
			(await loadNeighbourhood(db, universe.id, id)).entities.map((e) => e.id).sort();

		expect(await of(edited)).toEqual([edited, wrapped].sort());
		expect(await of(short)).toEqual([short, named].sort());
	});

	it('follows a derived claim and says that it is one', async () => {
		const universe = await insertHomebrewUniverse(db);
		const [room, tavern, city] = await Promise.all(
			['Room', 'Tavern', 'City'].map((name) =>
				insertEntity(db, universe.id, { type: 'place', name })
			)
		);
		const partOf = await predicate('part_of');
		for (const [from, to] of [
			[room!, tavern!],
			[tavern!, city!]
		] as const) {
			await insertRelation(db, universe.id, {
				relationTypeId: partOf,
				fromEntityId: from.id,
				toEntityId: to.id
			});
		}
		await refreshDerivedClaims(db, universe.id);

		const graph = await loadNeighbourhood(db, universe.id, city!.id);

		expect(
			graph.relations
				.filter((r) => r.fromId === room!.id && r.toId === city!.id)
				.map((r) => r.derived)
		).toEqual([true]);
		expect(
			graph.relations
				.filter((r) => r.fromId === tavern!.id && r.toId === city!.id)
				.map((r) => r.derived)
		).toEqual([false]);
	});
});
