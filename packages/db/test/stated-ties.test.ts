import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq, isNull } from 'drizzle-orm';
import { closeDb, statedTies, type Db } from '../src/index.js';
import { claim } from '../src/schema/claim.js';
import { entity } from '../src/schema/entity.js';
import { SHIPPED_ENTITY_KIND_ID } from '../src/schema/entity-kind.js';
import { relationType } from '../src/schema/relation.js';
import { insertHomebrewUniverse, insertUser, testDb, unique } from './helpers.js';

describe('statedTies: what canon says now (LOR-1965)', () => {
	let db: Db;

	beforeAll(() => {
		db = testDb();
	});

	afterAll(async () => {
		await closeDb(db);
	});

	it('counts a tie that holds, and not one that has ended', async () => {
		const owner = await insertUser(db);
		const world = await insertHomebrewUniverse(db, { ownerUserId: owner.id });
		const make = async (kind: keyof typeof SHIPPED_ENTITY_KIND_ID, name: string) => {
			const [row] = await db
				.insert(entity)
				.values({
					universeId: world.id,
					kindId: SHIPPED_ENTITY_KIND_ID[kind],
					name,
					slug: unique(name.toLowerCase()),
					aliases: [],
					body: ''
				})
				.returning({ id: entity.id });
			return row!.id;
		};
		await make('session', 'Session 1');
		const [aldric, watch, ledger] = [
			await make('character', 'Aldric'),
			await make('faction', 'Watch'),
			await make('faction', 'Ledger')
		];
		const [memberOf] = await db
			.select({ id: relationType.id })
			.from(relationType)
			.where(and(isNull(relationType.universeId), eq(relationType.key, 'member_of')));
		await db.insert(claim).values(
			[
				{ objectEntityId: watch, validTo: 1 },
				{ objectEntityId: ledger, validTo: null }
			].map((row) => ({
				...row,
				universeId: world.id,
				subjectEntityId: aldric,
				predicateId: memberOf!.id,
				sourceKind: 'gm' as const,
				authorKind: 'human' as const
			}))
		);

		const stated = await statedTies(db, {
			universeId: world.id,
			importJobId: '00000000-0000-0000-0000-000000000000',
			entityIds: [aldric, watch, ledger],
			proposalIds: []
		});

		expect([...stated.keys()]).toEqual([`${memberOf!.id} ${aldric} ${ledger}`]);
	});
});
