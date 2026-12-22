/**
 * LOR-1240: the world as the canon says it stood at a session, stated claims and derived ones.
 */
import { and, eq, isNull } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { claimsHoldingAt, closeDb, type Db, type WorldClaim } from '../src/index.js';
import { claimHoldsAt } from '../src/schema/claim-interval.js';
import { claim } from '../src/schema/claim.js';
import { entity } from '../src/schema/entity.js';
import { SHIPPED_ENTITY_KIND_ID } from '../src/schema/entity-kind.js';
import { relationType } from '../src/schema/relation.js';
import { insertHomebrewUniverse, testDb, unique } from './helpers.js';

describe('the world at a session (LOR-1240)', () => {
	let db: Db;
	let universeId: string;
	const ids: Record<string, string> = {};
	const names = new Map<string, string>();

	beforeAll(async () => {
		db = testDb();
		universeId = (await insertHomebrewUniverse(db)).id;
		const add = async (name: string, kindId: string) => {
			const [row] = await db
				.insert(entity)
				.values({ universeId, kindId, name, slug: unique(name.toLowerCase()) })
				.returning();
			ids[name] = row!.id;
			names.set(row!.id, name);
		};
		for (let ordinal = 1; ordinal <= 7; ordinal++) {
			await add(`Session ${ordinal}`, SHIPPED_ENTITY_KIND_ID.session);
		}
		for (const name of ['Cellar', 'Inn', 'Harbour']) {
			await add(name, SHIPPED_ENTITY_KIND_ID.place);
		}
		await add('Aldric', SHIPPED_ENTITY_KIND_ID.character);
		await add('Watch', SHIPPED_ENTITY_KIND_ID.faction);

		const predicate = async (key: string) => {
			const [row] = await db
				.select()
				.from(relationType)
				.where(and(eq(relationType.key, key), isNull(relationType.universeId)));
			return row!.id;
		};
		// Written past the writer, so nothing derived is ever stored for this world.
		const state = async (
			subject: string,
			key: string,
			object: string,
			validFrom: number | null,
			validTo: number | null
		) =>
			db.insert(claim).values({
				universeId,
				subjectEntityId: ids[subject]!,
				predicateId: await predicate(key),
				objectEntityId: ids[object]!,
				sourceKind: 'gm',
				authorKind: 'human',
				validFrom,
				validTo
			});
		await state('Aldric', 'commands', 'Watch', null, 5);
		await state('Cellar', 'part_of', 'Inn', 1, 5);
		await state('Inn', 'part_of', 'Harbour', 3, null);
		await state('Aldric', 'ally_of', 'Watch', 4, null);
	});

	afterAll(async () => {
		await closeDb(db);
	});

	const saying = (claims: WorldClaim[]) =>
		claims
			.map(
				(c) =>
					`${names.get(c.subjectEntityId)} ${c.predicateKey} ${names.get(c.objectEntityId!)}` +
					(c.derivation ? ` (${c.derivation.rule})` : '')
			)
			.sort();
	const at = async (session: number) => saying(await claimsHoldingAt(db, universeId, session));

	it('has a claim that ends at session 5 at session 4 and not at session 6', async () => {
		expect(await at(4)).toContain('Aldric commands Watch');
		expect(await at(5)).toContain('Aldric commands Watch');
		expect(await at(6)).not.toContain('Aldric commands Watch');
	});

	it('derives only from the claims that hold then', async () => {
		const derived = 'Cellar part_of Harbour (transitive)';
		expect(await at(2)).not.toContain(derived);
		expect(await at(3)).toContain(derived);
		expect(await at(5)).toContain(derived);
		expect(await at(6)).not.toContain(derived);
		// A symmetric predicate reads both ways from the session it starts.
		expect(await at(3)).not.toContain('Watch ally_of Aldric (symmetric)');
		expect(await at(4)).toContain('Watch ally_of Aldric (symmetric)');
	});

	it('names what a derived claim stands on, and writes nothing', async () => {
		const world = await claimsHoldingAt(db, universeId, 4);
		const derived = world.find((c) => c.derivation?.rule === 'transitive')!;
		const byId = new Map(world.map((c) => [c.id, c]));
		expect(saying(derived.derivation!.premiseIds.map((id) => byId.get(id)!))).toEqual([
			'Cellar part_of Inn',
			'Inn part_of Harbour'
		]);
		const stored = await db
			.select()
			.from(claim)
			.where(and(eq(claim.universeId, universeId), eq(claim.sourceKind, 'derived')));
		expect(stored).toEqual([]);
	});

	it('gives with no session every claim, which filtered by a session is that session', async () => {
		const everything = await claimsHoldingAt(db, universeId, null);
		for (let session = 1; session <= 7; session++) {
			expect(saying(everything.filter((c) => claimHoldsAt(c, session))), `at ${session}`).toEqual(
				await at(session)
			);
		}
	});
});
