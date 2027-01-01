/**
 * The invariant the queue has to keep: what it lists is what the rail counts. A proposal with
 * no plan (the warm cache's NPC draft) was once counted and listed nowhere, so the GM was told
 * something waited and offered nowhere to see it.
 */
import { randomUUID } from 'node:crypto';
import { closeDb, createDb, entityBrowserPage, eq, waitingCount, type Db } from '@canonry/db';
import { entity, proposal, proposalPlan, universe, universeMember, user } from '@canonry/db/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decisionQueue } from './decision-queue';
import { listedRows } from '#lib/components/proposals/queue.js';
import { SHIPPED_ENTITY_KIND_ID } from '@canonry/db/schema';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

function unique(prefix: string): string {
	return `${prefix}-${randomUUID().slice(0, 8)}`;
}

describe('the inbox reconciles with the sidebar count', () => {
	let db: Db;
	let ownerId: string;
	let universeId: string;
	let entityId: string;

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 3 });

		const ownerKey = unique('inbox-reconcile-owner');
		const [owner] = await db
			.insert(user)
			.values({ id: ownerKey, name: 'Inbox Owner', email: `${ownerKey}@example.test` })
			.returning({ id: user.id });
		if (!owner) throw new Error('user insert did not return a row');
		ownerId = owner.id;

		const [uni] = await db
			.insert(universe)
			.values({
				ownerUserId: ownerId,
				name: 'Inbox Reconcile Universe',
				slug: unique('inbox-reconcile'),
				kind: 'homebrew'
			})
			.returning({ id: universe.id });
		if (!uni) throw new Error('universe insert did not return a row');
		universeId = uni.id;
		await db.insert(universeMember).values({ universeId, userId: ownerId, role: 'owner' });

		const [ent] = await db
			.insert(entity)
			.values({
				universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'Harrow the Tollman',
				slug: unique('harrow-the-tollman'),
				body: 'A warden of the marsh road.'
			})
			.returning({ id: entity.id });
		if (!ent) throw new Error('entity insert did not return a row');
		entityId = ent.id;
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
		await db.delete(user).where(eq(user.id, ownerId));
		await closeDb(db);
	});

	it('counts the cards the queue lists, and not what another card decides', async () => {
		const [own] = await db
			.insert(universe)
			.values({
				ownerUserId: ownerId,
				name: 'Card Count Universe',
				slug: unique('card-count'),
				kind: 'homebrew'
			})
			.returning({ id: universe.id });
		const world = own!.id;
		const written = await db
			.insert(entity)
			.values(
				['Brumaferro', 'Corvo'].map((name) => ({
					universeId: world,
					kindId: SHIPPED_ENTITY_KIND_ID.character,
					name,
					slug: unique('card-count')
				}))
			)
			.returning({ id: entity.id });
		const [city, corvo] = written.map((row) => row.id);
		const add = async (values: Record<string, unknown>) => {
			const [row] = await db
				.insert(proposal)
				.values({
					universeId: world,
					trigger: 'import',
					kind: 'create',
					patch: {},
					rationale: 'r',
					evidence: {},
					...values
				} as typeof proposal.$inferInsert)
				.returning({ id: proposal.id });
			return row!.id;
		};
		const card = await add({ patch: { type: 'character', name: 'Nives', body: 'x' } });
		const other = await add({ patch: { type: 'character', name: 'Ysra', body: 'x' } });
		// Held: a link to a waiting entry, and a link type whose every link is one.
		await add({ kind: 'relation', targetEntityId: city, relatedEntityProposalId: card });
		await add({
			kind: 'relation_type_new',
			patch: { relations: [{ fromProposalId: card }, { toProposalId: other }] }
		});
		// Listed: a link between two written entries, a type asking about one such link too.
		await add({ kind: 'relation', targetEntityId: city, relatedEntityId: corvo });
		await add({
			kind: 'relation_type_new',
			patch: { relations: [{ fromProposalId: card }, {}] }
		});
		// Two drafted changes to one entry are one card.
		for (const after of ['One.', 'Two.']) {
			await add({ kind: 'update', targetEntityId: city, patch: { before: '', after } });
		}

		const listed = listedRows((await decisionQueue(db, world)).items);
		expect(listed).toHaveLength(5);
		expect(await waitingCount(db, world)).toBe(listed.length);
		await db.delete(universe).where(eq(universe.id, world));
	});

	it('an empty universe reconciles at zero', async () => {
		expect(await waitingCount(db, universeId)).toBe(0);
		expect((await decisionQueue(db, universeId)).items).toEqual([]);
	});

	it('a plan-less pending proposal is rendered, not counted and hidden', async () => {
		// Exactly the row `packages/warm/src/store.ts` writes: no `planId` at all.
		await db.insert(proposal).values({
			universeId,
			trigger: 'table',
			kind: 'draft_entity',
			patch: { name: 'Harrow the Tollman', type: 'character', body: 'A warden.', aliases: [] },
			rationale: 'Drafted from the warm cache while preparing the table.',
			evidence: {}
		});

		expect(await waitingCount(db, universeId)).toBe(1);
		// Before the fix this was 0 while the sidebar said 1.
		expect((await decisionQueue(db, universeId)).items).toHaveLength(1);
	});

	it('stays reconciled with a plan in the mix, diffed candidate and awaiting one alike', async () => {
		const [plan] = await db
			.insert(proposalPlan)
			.values({ universeId, trigger: 'save', triggerEntityId: entityId, summary: 'A save' })
			.returning({ id: proposalPlan.id });
		if (!plan) throw new Error('plan insert did not return a row');

		await db.insert(proposal).values([
			{
				universeId,
				planId: plan.id,
				trigger: 'save',
				kind: 'update',
				targetEntityId: entityId,
				patch: { summary: 'the toll doubled', before: 'a', after: 'b' },
				rationale: 'the road changed hands',
				evidence: {}
			},
			{
				universeId,
				planId: plan.id,
				trigger: 'save',
				kind: 'update',
				targetEntityId: entityId,
				// `patch: {}` is #468's awaiting-diff state, which the queue frames differently
				// and still has to count: it is pending, and the badge counts it.
				patch: {},
				rationale: 'no diff written yet',
				evidence: {}
			}
		]);

		const counted = await waitingCount(db, universeId);
		expect(counted).toBe(3);
		expect((await decisionQueue(db, universeId)).items).toHaveLength(counted);
	});

	it('counts two saves that list the same other entry as the one thing to decide', async () => {
		const [other] = await db
			.insert(entity)
			.values({
				universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.place,
				name: 'The Marsh Road',
				slug: unique('marsh-road'),
				body: 'A road.'
			})
			.returning({ id: entity.id });
		const before = await waitingCount(db, universeId);
		const listed: string[] = [];
		for (const at of ['2026-12-01T10:00:00Z', '2026-12-02T10:00:00Z']) {
			const [plan] = await db
				.insert(proposalPlan)
				.values({
					universeId,
					trigger: 'save',
					triggerEntityId: entityId,
					summary: 'A save',
					createdAt: new Date(at)
				})
				.returning({ id: proposalPlan.id });
			const [row] = await db
				.insert(proposal)
				.values({
					universeId,
					planId: plan!.id,
					trigger: 'save',
					kind: 'update',
					targetEntityId: other!.id,
					patch: {},
					rationale: 'still names the old toll',
					evidence: {}
				})
				.returning({ id: proposal.id });
			listed.push(row!.id);
		}

		expect(await waitingCount(db, universeId)).toBe(before + 1);
		const ids = (await decisionQueue(db, universeId)).items.map((item) => item.id);
		expect(ids).toContain(listed[1]);
		expect(ids).not.toContain(listed[0]);
		// The entry list's waiting filter counts the same set.
		const page = await entityBrowserPage(db, universeId, {
			waiting: true,
			sort: 'name',
			direction: 'asc'
		});
		expect(page.rows.map((entry) => [entry.name, entry.waitingCount])).toContainEqual([
			'The Marsh Road',
			1
		]);
	});
});
