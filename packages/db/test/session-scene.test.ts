/**
 * LOR-1599: the scene a table was opened from is kept for the evening, so the table can show
 * it and the campaign can say where the next one restarts.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	closeDb,
	createEntity,
	createWork,
	createWorkNode,
	declareSessionContext,
	endSessionContext,
	SessionContextEntityError,
	type Db
} from '../src/index.js';
import { insertHomebrewUniverse, testDb } from './helpers.js';

describe('the scene of an evening', () => {
	let db: Db;
	let universeId: string;
	let sceneId: string;
	let foreignSceneId: string;

	async function sceneOf(world: string) {
		const work = await createWork(db, { universeId: world, type: 'campaign', name: 'Debts' });
		const node = await createWorkNode(db, {
			workId: work.id,
			parentId: null,
			kind: 'scene',
			title: 'A drink'
		});
		return node.id;
	}

	beforeAll(async () => {
		db = testDb();
		universeId = (await insertHomebrewUniverse(db)).id;
		sceneId = await sceneOf(universeId);
		foreignSceneId = await sceneOf((await insertHomebrewUniverse(db)).id);
	});

	afterAll(async () => {
		await closeDb(db);
	});

	it('refuses a scene of another world', async () => {
		await expect(
			declareSessionContext(db, { universeId, workNodeId: foreignSceneId })
		).rejects.toThrow(SessionContextEntityError);
	});

	it('drops the scene when the table changes session without ending', async () => {
		const [one, two] = await Promise.all(
			['One', 'Two'].map((name) =>
				createEntity(db, { universeId, type: 'session', name }).then((row) => row.id)
			)
		);
		await declareSessionContext(db, { universeId, sessionEntityId: one!, workNodeId: sceneId });
		const same = await declareSessionContext(db, { universeId, sessionEntityId: one! });
		expect(same.workNodeId).toBe(sceneId);
		const next = await declareSessionContext(db, { universeId, sessionEntityId: two! });
		expect(next.workNodeId).toBeNull();
		await endSessionContext(db, universeId);
	});

	it('keeps the scene while the party moves, and forgets it when the evening ends', async () => {
		await declareSessionContext(db, { universeId, workNodeId: sceneId });
		const moved = await declareSessionContext(db, { universeId });
		expect(moved.workNodeId).toBe(sceneId);

		await endSessionContext(db, universeId);
		expect((await declareSessionContext(db, { universeId })).workNodeId).toBeNull();
	});
});
