/**
 * LOR-1591: "a save's background plan is running", which the Loremaster's face reads as
 * "reading". Every row here is scheduled an hour out, so no worker another file starts
 * claims it.
 */
import { randomUUID } from 'node:crypto';
import { closeDb, createDb, eq, type Db } from '@canonry/db';
import { canonSaveJob, entity, SHIPPED_ENTITY_KIND_ID, universe, user } from '@canonry/db/schema';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
	canonSaveRunning,
	latestSaveJob,
	scheduleCanonSaveJobRow,
	scheduleEntityIndexJobRow
} from './store.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';

const LATER = 3_600_000;

describe('canonSaveRunning', () => {
	let db: Db;
	const userId = `running-${randomUUID()}`;
	let universeId: string;
	let entityId: string;

	beforeAll(async () => {
		db = createDb(DATABASE_URL);
		await db.insert(user).values({ id: userId, name: 'GM', email: `${userId}@canonry.invalid` });
		const [world] = await db
			.insert(universe)
			.values({ ownerUserId: userId, name: 'Running', slug: userId, kind: 'homebrew' })
			.returning();
		universeId = world!.id;
		const [entry] = await db
			.insert(entity)
			.values({
				universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.place,
				name: 'The Gilded Rat',
				slug: 'gilded-rat',
				body: 'A tavern.'
			})
			.returning();
		entityId = entry!.id;
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
		await db.delete(user).where(eq(user.id, userId));
		await closeDb(db);
	});

	beforeEach(async () => {
		await db.delete(canonSaveJob).where(eq(canonSaveJob.universeId, universeId));
	});

	const save = () =>
		scheduleCanonSaveJobRow(
			db,
			{
				universeId,
				entityId,
				entityName: 'The Gilded Rat',
				userId,
				oldBody: 'A tavern.',
				newBody: 'A tavern by the gate.',
				triggerRevisionId: null,
				locale: 'en'
			},
			LATER
		);

	it('is true while a save is queued, and false once it is done', async () => {
		expect(await canonSaveRunning(db, universeId)).toBe(false);
		const id = await save();
		expect(await canonSaveRunning(db, universeId)).toBe(true);
		await db.update(canonSaveJob).set({ status: 'done' }).where(eq(canonSaveJob.id, id));
		expect(await canonSaveRunning(db, universeId)).toBe(false);
	});

	it('does not count an index-only schedule, which plans nothing', async () => {
		await scheduleEntityIndexJobRow(
			db,
			{ universeId, entityId, entityName: 'The Gilded Rat', userId, locale: 'en' },
			LATER
		);
		expect(await canonSaveRunning(db, universeId)).toBe(false);
	});

	it('gives up on a row nothing has touched for ten minutes', async () => {
		const id = await save();
		await db
			.update(canonSaveJob)
			.set({ updatedAt: new Date(Date.now() - 11 * 60_000) })
			.where(eq(canonSaveJob.id, id));
		expect(await canonSaveRunning(db, universeId)).toBe(false);
	});

	it('tells what became of one entry’s latest save, never calling a failed plan done', async () => {
		const latest = () => latestSaveJob(db, universeId, entityId);
		expect(await latest()).toBeNull();
		const id = await save();
		expect(await latest()).toEqual({ revisionId: null, revisionAt: null, state: 'running' });

		const finish = (status: string) =>
			db
				.update(canonSaveJob)
				.set({ status: 'done', propagationOutcome: { status } })
				.where(eq(canonSaveJob.id, id));
		await finish('ok');
		expect((await latest())?.state).toBe('done');
		await finish('error');
		expect((await latest())?.state).toBe('failed');

		// A later index-only schedule is not a save, so it does not hide what the save did.
		await scheduleEntityIndexJobRow(
			db,
			{ universeId, entityId, entityName: 'The Gilded Rat', userId, locale: 'en' },
			LATER
		);
		expect((await latest())?.state).toBe('failed');
	});

	it('says when a check of the save was refused for the balance', async () => {
		const id = await save();
		await db
			.update(canonSaveJob)
			.set({
				status: 'done',
				propagationOutcome: { status: 'ok' },
				auditOutcome: { status: 'error', errorName: 'InsufficientCreditsError' }
			})
			.where(eq(canonSaveJob.id, id));
		expect(await latestSaveJob(db, universeId, entityId)).toMatchObject({
			outOfCredits: true,
			partlyChecked: true
		});
		await db
			.update(canonSaveJob)
			.set({ propagationOutcome: { status: 'error', errorName: 'InsufficientCreditsError' } })
			.where(eq(canonSaveJob.id, id));
		expect(await latestSaveJob(db, universeId, entityId)).toMatchObject({ partlyChecked: false });
	});
});
