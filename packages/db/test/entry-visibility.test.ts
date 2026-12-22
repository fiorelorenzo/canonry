/** LOR-1679: the GM keeps a whole entry to themselves, and allows it again. */
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	closeDb,
	confirmSessionLog,
	EntryHiddenError,
	publicEntityBySlug,
	publicSessionDiary,
	queueEntityForSessionLog,
	revealClaimLive,
	revealedDrift,
	revealEntityLive,
	setEntityVisibility,
	type Db
} from '../src/index.js';
import { claim } from '../src/schema/claim.js';
import { entity } from '../src/schema/entity.js';
import { SHIPPED_ENTITY_KIND_ID } from '../src/schema/entity-kind.js';
import { revelation } from '../src/schema/players.js';
import { relationType } from '../src/schema/relation.js';
import { insertHomebrewUniverse, testDb, unique } from './helpers.js';

describe('an entry the GM keeps to themselves (LOR-1679)', () => {
	let db: Db;

	beforeAll(() => {
		db = testDb();
	});

	afterAll(async () => {
		await closeDb(db);
	});

	async function world() {
		const u = await insertHomebrewUniverse(db);
		const make = async (
			kind: 'session' | 'character' | 'place',
			name: string,
			body = '',
			extra: Partial<typeof entity.$inferInsert> = {}
		) => {
			const [row] = await db
				.insert(entity)
				.values({
					universeId: u.id,
					kindId: SHIPPED_ENTITY_KIND_ID[kind],
					name,
					slug: unique('e'),
					body,
					...extra
				})
				.returning();
			return row!;
		};
		const [locatedIn] = await db
			.select()
			.from(relationType)
			.where(eq(relationType.key, 'located_in'));
		const link = async (from: { id: string }, to: { id: string }) => {
			const [row] = await db
				.insert(claim)
				.values({
					universeId: u.id,
					subjectEntityId: from.id,
					predicateId: locatedIn!.id,
					objectEntityId: to.id,
					sourceKind: 'gm',
					authorKind: 'human'
				})
				.returning();
			return row!;
		};
		const set = (row: { id: string }, visibility: 'gm_only' | 'revealable') =>
			setEntityVisibility(db, { universeId: u.id, entityId: row.id, visibility });
		return { u, make, link, set };
	}

	const page = async (universeId: string, row: { slug: string }) => {
		const found = await publicEntityBySlug(db, universeId, row.slug);
		return found?.status === 'full' ? found : found?.status;
	};

	it('leaves the players wiki at once, and comes back as they last read it', async () => {
		const w = await world();
		const night = await w.make('session', 'Session 1');
		const aldric = await w.make('character', 'Aldric', 'A captain.');
		const inn = await w.make('place', 'The Inn', 'Home of [[Aldric]].');
		const stays = await w.link(aldric, inn);
		const reveal = { universeId: w.u.id, sessionEntityId: night.id };
		await revealEntityLive(db, { ...reveal, entityId: aldric.id });
		await revealEntityLive(db, { ...reveal, entityId: inn.id });
		await revealClaimLive(db, { ...reveal, claimId: stays.id });

		expect(await w.set(aldric, 'gm_only')).toBe(true);

		expect(await page(w.u.id, aldric)).toBeUndefined();
		const other = await page(w.u.id, inn);
		if (typeof other !== 'object') throw new Error('the inn is revealed');
		expect([other.relations, other.mentionTargets]).toEqual([[], []]);
		expect(JSON.stringify(await publicSessionDiary(db, w.u.id))).not.toContain('Aldric.');
		await db.update(entity).set({ body: 'A traitor.' }).where(eq(entity.id, aldric.id));

		await w.set(aldric, 'revealable');

		expect(await page(w.u.id, aldric)).toMatchObject({ body: 'A captain.' });
		const [waiting] = await revealedDrift(db, w.u.id, aldric.id);
		expect(waiting!.after.text).toBe('A traitor.');
	});

	it('cannot be revealed while it is kept, by a tap, a session log or a claim about it', async () => {
		const w = await world();
		const night = await w.make('session', 'Session 1');
		const cellar = await w.make('place', 'The Cellar', 'Below.');
		const aldric = await w.make('character', 'Aldric');
		const hides = await w.link(aldric, cellar);
		const reveal = { universeId: w.u.id, sessionEntityId: night.id };
		await w.set(cellar, 'gm_only');
		await queueEntityForSessionLog(db, { ...reveal, entityId: cellar.id });

		await expect(revealEntityLive(db, { ...reveal, entityId: cellar.id })).rejects.toBeInstanceOf(
			EntryHiddenError
		);
		await expect(revealClaimLive(db, { ...reveal, claimId: hides.id })).rejects.toBeInstanceOf(
			EntryHiddenError
		);
		expect(await confirmSessionLog(db, { sessionEntityId: night.id })).toEqual([]);

		await w.set(cellar, 'revealable');
		expect(await page(w.u.id, cellar)).toBe('gap');
		const confirmed = await db
			.select()
			.from(revelation)
			.where(and(eq(revelation.universeId, w.u.id), eq(revelation.kind, 'claim')));
		expect(confirmed).toEqual([]);
	});

	it('does not copy the recap of a kept session into the diary', async () => {
		const w = await world();
		const night = await w.make('session', 'The secret night', 'What really happened.', {
			visibility: 'gm_only'
		});
		const aldric = await w.make('character', 'Aldric');
		await revealEntityLive(db, {
			universeId: w.u.id,
			sessionEntityId: night.id,
			entityId: aldric.id
		});
		expect(await publicSessionDiary(db, w.u.id)).toEqual([]);

		await w.set(night, 'revealable');

		const [shown] = await publicSessionDiary(db, w.u.id);
		expect([shown!.name, shown!.body]).toEqual(['The secret night', '']);
	});

	it('is changed only within its own world', async () => {
		const w = await world();
		const aldric = await w.make('character', 'Aldric');
		const elsewhere = await insertHomebrewUniverse(db);

		expect(
			await setEntityVisibility(db, {
				universeId: elsewhere.id,
				entityId: aldric.id,
				visibility: 'gm_only'
			})
		).toBe(false);
	});
});
