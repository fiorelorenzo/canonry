/** LOR-1603: renaming a world keeps its address, and deleting one takes exactly that world. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	and,
	closeDb,
	deleteUniverse,
	eq,
	isNull,
	renameUniverse,
	universeContents,
	UniverseHasDerivedWorldsError,
	type Db
} from '../src/index.js';
import { claim } from '../src/schema/claim.js';
import { entity } from '../src/schema/entity.js';
import { SHIPPED_ENTITY_KIND_ID } from '../src/schema/entity-kind.js';
import { proposal } from '../src/schema/proposal.js';
import { relationType } from '../src/schema/relation.js';
import { importJob } from '../src/schema/source.js';
import { universe } from '../src/schema/universe.js';
import { insertHomebrewUniverse, insertUser, testDb, unique } from './helpers.js';

describe('a world’s name and its end', () => {
	let db: Db;

	beforeAll(() => {
		db = testDb();
	});

	afterAll(async () => {
		await closeDb(db);
	});

	async function world(ownerUserId: string, artefactPath: string) {
		const u = await insertHomebrewUniverse(db, { ownerUserId });
		const names = ['Tam', 'Toll Company'];
		const [tam, company] = await db
			.insert(entity)
			.values(
				names.map((name, index) => ({
					universeId: u.id,
					kindId: SHIPPED_ENTITY_KIND_ID[index === 0 ? 'character' : 'faction'],
					name,
					slug: unique('slug'),
					body: name
				}))
			)
			.returning();
		const [memberOf] = await db
			.select({ id: relationType.id })
			.from(relationType)
			.where(and(isNull(relationType.universeId), eq(relationType.key, 'member_of')));
		await db.insert(claim).values({
			universeId: u.id,
			subjectEntityId: tam!.id,
			predicateId: memberOf!.id,
			objectEntityId: company!.id,
			sourceKind: 'gm',
			authorKind: 'human'
		});
		await db.insert(importJob).values({
			universeId: u.id,
			createdBy: ownerUserId,
			sourceType: 'generic',
			playbook: 'generic',
			playbookVersion: 1,
			artefactPath,
			artefactSha256: unique('sha')
		});
		return u;
	}

	it('renames a world and leaves its address alone', async () => {
		const u = await insertHomebrewUniverse(db);
		await renameUniverse(db, u.id, 'The Reach');
		const [row] = await db.select().from(universe).where(eq(universe.id, u.id));
		expect(row).toMatchObject({ name: 'The Reach', slug: u.slug });
	});

	it('takes one world whole, counts it first, and touches no other', async () => {
		const owner = await insertUser(db);
		const shared = `/imports/${unique('shared')}.upload`;
		const gone = await world(owner.id, `/imports/${unique('mine')}.upload`);
		const kept = await world(owner.id, shared);
		await db.insert(importJob).values({
			universeId: gone.id,
			createdBy: owner.id,
			sourceType: 'generic',
			playbook: 'generic',
			playbookVersion: 1,
			artefactPath: shared,
			artefactSha256: unique('sha')
		});
		expect(await universeContents(db, gone.id)).toMatchObject({
			entities: 2,
			pendingProposals: 0,
			media: 0
		});

		const { artefactPaths } = await deleteUniverse(db, gone.id);

		expect(artefactPaths).toHaveLength(1);
		expect(artefactPaths).not.toContain(shared);
		expect(await db.select().from(universe).where(eq(universe.id, gone.id))).toEqual([]);
		expect(await db.select().from(claim).where(eq(claim.universeId, gone.id))).toEqual([]);
		expect(await db.select().from(entity).where(eq(entity.universeId, kept.id))).toHaveLength(2);
		expect(await db.select().from(claim).where(eq(claim.universeId, kept.id))).toHaveLength(1);
	});

	it('counts what is still to decide, which a rule flag is not', async () => {
		const u = await insertHomebrewUniverse(db);
		const [tam] = await db
			.insert(entity)
			.values({
				universeId: u.id,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'Tam',
				slug: unique('slug'),
				body: 'Tam'
			})
			.returning();
		const pending = { universeId: u.id, targetEntityId: tam!.id, patch: {} };
		await db.insert(proposal).values([
			{ ...pending, trigger: 'save', kind: 'update' },
			{ ...pending, trigger: 'rules', kind: 'flag', flagKey: 'k' }
		]);

		expect(await universeContents(db, u.id)).toMatchObject({ pendingProposals: 1 });
	});

	it('refuses while another world is derived from it', async () => {
		const base = await insertHomebrewUniverse(db);
		await insertHomebrewUniverse(db, { kind: 'derived', baseUniverseId: base.id });

		await expect(deleteUniverse(db, base.id)).rejects.toThrow(UniverseHasDerivedWorldsError);
		expect(await db.select().from(universe).where(eq(universe.id, base.id))).toHaveLength(1);
	});
});
