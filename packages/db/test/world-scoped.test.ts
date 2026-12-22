/** LOR-1686: the reads and writes a world's pages make by id are scoped by that world in the
 * query, so another world's row is not found, whatever the caller checks. */
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	attachMediaAsset,
	closeDb,
	createMediaAsset,
	createProposalPlan,
	createWork,
	createWorkNode,
	deleteMediaAsset,
	getProposal,
	getProposalPlan,
	listProposalsForPlan,
	mediaAssetById,
	moveWorkNode,
	setMediaAssetGmOnly,
	setWorkNodeEntities,
	updateWorkNode,
	workNodeById,
	type Db
} from '../src/index.js';
import { entity } from '../src/schema/entity.js';
import { SHIPPED_ENTITY_KIND_ID } from '../src/schema/entity-kind.js';
import { mediaAsset } from '../src/schema/media.js';
import { workNode, workNodeEntity } from '../src/schema/work.js';
import { insertHomebrewUniverse, testDb, unique } from './helpers.js';

describe('another world’s ids (LOR-1686)', () => {
	let db: Db;

	beforeAll(() => {
		db = testDb();
	});

	afterAll(async () => {
		await closeDb(db);
	});

	async function world() {
		const u = await insertHomebrewUniverse(db);
		const [entry] = await db
			.insert(entity)
			.values({
				universeId: u.id,
				kindId: SHIPPED_ENTITY_KIND_ID.place,
				name: 'Inn',
				slug: unique('inn')
			})
			.returning();
		const asset = await createMediaAsset(db, {
			universeId: u.id,
			kind: 'image',
			path: unique('p'),
			mimeType: 'image/png',
			bytes: 1
		});
		const work = await createWork(db, { universeId: u.id, type: 'campaign', name: 'Debts' });
		const act = (title: string) =>
			createWorkNode(db, { workId: work.id, parentId: null, kind: 'act', title });
		const [first, second] = [await act('One'), await act('Two')];
		const { plan, proposals } = await createProposalPlan(db, {
			universeId: u.id,
			trigger: 'save',
			summary: 's',
			candidateCap: 1,
			estimatedCredits: 0,
			candidates: [
				{ kind: 'update', targetEntityId: entry!.id, rationale: 'r', evidence: [], rank: 0 }
			]
		});
		return { id: u.id, entry: entry!, asset, first, second, plan, proposal: proposals[0]! };
	}

	it('finds no picture of another world, and writes none', async () => {
		const [mine, theirs] = [await world(), await world()];

		expect(await mediaAssetById(db, mine.id, theirs.asset.id)).toBeUndefined();
		await expect(attachMediaAsset(db, mine.id, theirs.asset.id, mine.entry.id)).rejects.toThrow();
		await expect(setMediaAssetGmOnly(db, mine.id, theirs.asset.id, true)).rejects.toThrow();
		await expect(deleteMediaAsset(db, mine.id, theirs.asset.id)).rejects.toThrow();

		const [row] = await db.select().from(mediaAsset).where(eq(mediaAsset.id, theirs.asset.id));
		expect([row?.entityId, row?.gmOnly]).toEqual([null, false]);
		expect(await mediaAssetById(db, theirs.id, theirs.asset.id)).toBeDefined();
	});

	it('finds no scene of another world, and writes none', async () => {
		const [mine, theirs] = [await world(), await world()];
		const node = theirs.second.id;

		expect(await workNodeById(db, mine.id, node)).toBeNull();
		await expect(updateWorkNode(db, mine.id, node, { title: 'Taken' })).rejects.toThrow();
		await expect(moveWorkNode(db, mine.id, node, 'up')).rejects.toThrow();
		await expect(setWorkNodeEntities(db, mine.id, node, [mine.entry.id])).rejects.toThrow();
		// Its own scene takes no entry of another world either.
		await setWorkNodeEntities(db, mine.id, mine.first.id, [theirs.entry.id, mine.entry.id]);

		const [row] = await db.select().from(workNode).where(eq(workNode.id, node));
		expect([row?.title, row?.position]).toEqual(['Two', 1]);
		const uses = await db.select().from(workNodeEntity);
		expect(uses.filter((use) => use.nodeId === node)).toEqual([]);
		expect(uses.filter((use) => use.nodeId === mine.first.id).map((use) => use.entityId)).toEqual([
			mine.entry.id
		]);
	});

	it('finds no proposal or plan of another world', async () => {
		const [mine, theirs] = [await world(), await world()];

		expect(await getProposal(db, mine.id, theirs.proposal.id)).toBeNull();
		expect(await getProposalPlan(db, mine.id, theirs.plan.id)).toBeNull();
		expect(await listProposalsForPlan(db, mine.id, theirs.plan.id)).toEqual([]);
		expect(await getProposal(db, theirs.id, theirs.proposal.id)).not.toBeNull();
	});
});
