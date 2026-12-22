/**
 * LOR-1600: what a pin knows at the table is its links and facts as they hold at the declared
 * session, read from both ends of a link.
 */
import { closeDb, createDb, eq, refreshDerivedClaims, type Db } from '@canonry/db';
import {
	claim,
	entity,
	relationType,
	SHIPPED_ENTITY_KIND_ID,
	universe,
	user
} from '@canonry/db/schema';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testDatabaseUrl } from '../../../../../test-database-url.js';
import { knowledgeFor } from './pin-knowledge.js';

describe('knowledgeFor', () => {
	let db: Db;
	let universeId: string;
	const ids: Record<string, string> = {};

	beforeAll(async () => {
		db = createDb(testDatabaseUrl(), { max: 2 });
		const userId = `lor-1600-${randomUUID()}`;
		await db.insert(user).values({ id: userId, name: 'GM', email: `${userId}@example.test` });
		const [row] = await db
			.insert(universe)
			.values({ ownerUserId: userId, name: 'Knowledge', slug: userId, kind: 'homebrew' })
			.returning();
		universeId = row!.id;

		for (const [name, kind] of [
			['Sennah', 'character'],
			['Guild', 'faction'],
			['Circle', 'faction'],
			['One', 'session'],
			['Two', 'session']
		] as const) {
			const [made] = await db
				.insert(entity)
				.values({
					universeId,
					kindId: SHIPPED_ENTITY_KIND_ID[kind],
					name,
					slug: randomUUID()
				})
				.returning();
			ids[name] = made!.id;
		}

		const [memberOf] = await db
			.select()
			.from(relationType)
			.where(eq(relationType.key, 'member_of'));
		const membership = {
			universeId,
			subjectEntityId: ids.Sennah!,
			predicateId: memberOf!.id,
			sourceKind: 'gm',
			authorKind: 'human'
		} as const;
		// Guild in the first session, Circle from the second on.
		await db.insert(claim).values([
			{ ...membership, objectEntityId: ids.Guild!, validTo: 1 },
			{ ...membership, objectEntityId: ids.Circle!, validFrom: 2 }
		]);
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
		await closeDb(db);
	});

	async function said(name: string, atSession: number | null) {
		const known = await knowledgeFor(db, universeId, [ids[name]!], { atSession });
		return (known.get(ids[name]!) ?? []).map((line) =>
			line.kind === 'link' ? `${line.direction} ${line.other}` : line.value
		);
	}

	it('reads only what holds at the session', async () => {
		expect(await said('Sennah', 1)).toEqual(['from Guild']);
		expect(await said('Sennah', 2)).toEqual(['from Circle']);
	});

	it('reads a link from its far end too', async () => {
		expect(await said('Circle', 2)).toEqual(['to Sennah']);
		expect(await said('Circle', 1)).toEqual([]);
	});

	it('says a link stated one way once, not again as its derived twin', async () => {
		const [allyOf] = await db.select().from(relationType).where(eq(relationType.key, 'ally_of'));
		await db.insert(claim).values({
			universeId,
			subjectEntityId: ids.Guild!,
			predicateId: allyOf!.id,
			objectEntityId: ids.Circle!,
			sourceKind: 'gm',
			authorKind: 'human'
		});
		await refreshDerivedClaims(db, universeId, { entityIds: [ids.Guild!, ids.Circle!] });
		const rows = await db.select().from(claim).where(eq(claim.universeId, universeId));
		expect(rows.some((row) => row.sourceKind === 'derived')).toBe(true);

		const known = await knowledgeFor(db, universeId, [ids.Guild!, ids.Circle!], {
			atSession: 2
		});
		for (const [name, other] of [
			['Guild', 'Circle'],
			['Circle', 'Guild']
		] as const) {
			const allies = known
				.get(ids[name]!)!
				.filter((line) => line.key === 'ally_of' && line.kind === 'link' && line.other === other);
			expect(allies).toEqual([expect.objectContaining({ derived: false })]);
		}
	});
});
