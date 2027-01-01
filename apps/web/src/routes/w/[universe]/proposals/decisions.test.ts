/**
 * LOR-1387: a GM (an editor too) decides a proposal, and the review route accepts a vocabulary
 * proposal instead of throwing "unhandled kind". Who else is turned away is the gate's test
 * (`../viewer-gate.test.ts`).
 */
import { randomUUID } from 'node:crypto';
import { closeDb, createDb, eq, proposeGmRelationType, type Db } from '@canonry/db';
import { entity, proposal, relationType, universe, universeMember, user } from '@canonry/db/schema';
import { SHIPPED_ENTITY_KIND_ID } from '@canonry/db/schema';
import { isHttpError } from '@sveltejs/kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { POST as reviewPost } from '../review/[proposal]/+server.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

const unique = (p: string) => `${p}-${randomUUID().slice(0, 8)}`;

async function statusOf(p: unknown): Promise<number> {
	try {
		await p;
	} catch (err) {
		if (isHttpError(err)) return err.status;
		throw err;
	}
	return 200;
}

describe('proposal decisions (LOR-1387)', () => {
	let db: Db;
	let universeId: string;
	let slug: string;
	let entityId: string;
	let gmLocals: App.Locals;
	let ownerId: string;
	let gmId: string;
	const userIds: string[] = [];

	async function mkUser(label: string) {
		const email = `${unique(label)}@canonry.invalid`;
		const [u] = await db
			.insert(user)
			.values({ id: unique(label), name: label, email })
			.returning();
		if (!u) throw new Error('user insert');
		userIds.push(u.id);
		return {
			id: u.id,
			locals: { user: { id: u.id, name: label, email }, locale: 'en' } as App.Locals
		};
	}

	async function mkProposal(): Promise<string> {
		const [row] = await db
			.insert(proposal)
			.values({
				universeId,
				trigger: 'complete',
				kind: 'update',
				targetEntityId: entityId,
				patch: { summary: 's', after: 'New body.' },
				rationale: 'r',
				evidence: [],
				provider: 'test',
				modelId: 'm',
				credits: 0
			})
			.returning();
		if (!row) throw new Error('proposal insert');
		return row.id;
	}

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 3 });
		const owner = await mkUser('gate-owner');
		const gm = await mkUser('gate-gm');
		ownerId = owner.id;
		gmId = gm.id;
		gmLocals = gm.locals;
		const [world] = await db
			.insert(universe)
			.values({
				name: 'Gate World',
				slug: unique('gate-world'),
				ownerUserId: owner.id,
				kind: 'homebrew'
			})
			.returning();
		if (!world) throw new Error('universe insert');
		universeId = world.id;
		slug = world.slug;
		await db.insert(universeMember).values([
			{ universeId, userId: owner.id, role: 'owner' },
			{ universeId, userId: gm.id, role: 'editor' }
		]);
		const [e] = await db
			.insert(entity)
			.values({
				universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'Gate Subject',
				slug: unique('gate-entry'),
				body: 'Old body.'
			})
			.returning();
		if (!e) throw new Error('entity insert');
		entityId = e.id;
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
		for (const id of userIds) await db.delete(user).where(eq(user.id, id));
		await closeDb(db);
	});

	it('lets an editor accept, and keeps who decided', async () => {
		const id = await mkProposal();
		const res = await reviewPost({
			params: { universe: slug, proposal: id },
			locals: gmLocals,
			request: new Request('http://localhost/r', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ action: 'accept' })
			})
		} as never);
		expect(res.status).toBe(200);
		const [row] = await db.select().from(proposal).where(eq(proposal.id, id));
		expect(row?.outcome).toBe('accepted');
		expect(row?.decidedBy).toBe(gmId);
	});

	it('accepts a vocabulary proposal through the review route without a 500', async () => {
		const { proposalId } = await proposeGmRelationType(db, {
			universeId,
			userId: ownerId,
			locale: 'en',
			label: unique('guards'),
			inverseLabel: unique('guarded by'),
			cardinality: 'one_to_many',
			objectKind: 'entity',
			valueType: null,
			allowedFrom: ['character'],
			allowedTo: ['place'],
			symmetric: false,
			transitive: false,
			functional: false,
			temporal: false,
			inverseOfTypeId: null,
			why: 'test'
		});
		const res = await reviewPost({
			params: { universe: slug, proposal: proposalId },
			locals: gmLocals,
			request: new Request('http://localhost/r', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ action: 'accept' })
			})
		} as never);
		expect(res.status).toBe(200);
		const [row] = await db.select().from(proposal).where(eq(proposal.id, proposalId));
		expect(row?.outcome).toBe('accepted');
	});

	it('undoes only the decision the client says it is undoing', async () => {
		const proposalId = await mkProposal();
		const post = (body: object) =>
			reviewPost({
				params: { universe: slug, proposal: proposalId },
				locals: gmLocals,
				request: new Request('http://localhost/r', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify(body)
				})
			} as never);
		const outcome = async () =>
			(await db.select().from(proposal).where(eq(proposal.id, proposalId)))[0]!.outcome;

		await post({ action: 'reject' });
		// An accept taken back, asked of what was since turned down.
		expect(await statusOf(post({ action: 'undo' }))).toBe(409);
		expect(await outcome()).toBe('rejected');
		await post({ action: 'undo', undoing: 'rejected' });
		expect(await outcome()).toBe('pending');
	});

	it('answers 409, not 500, when a vocabulary accept finds its label taken meanwhile', async () => {
		const label = unique('hunts');
		const propose = () =>
			proposeGmRelationType(db, {
				universeId,
				userId: ownerId,
				locale: 'en',
				label,
				inverseLabel: unique('hunted by'),
				cardinality: 'one_to_many',
				objectKind: 'entity',
				valueType: null,
				allowedFrom: ['character'],
				allowedTo: ['place'],
				symmetric: false,
				transitive: false,
				functional: false,
				temporal: false,
				inverseOfTypeId: null,
				why: 'test'
			});
		const pending = await propose();
		// A literal predicate takes the label while the question waits.
		await db.insert(relationType).values({
			universeId,
			key: label,
			label,
			inverseLabel: unique('taken inverse'),
			cardinality: 'one_to_many',
			allowedFrom: ['character'],
			allowedTo: ['place']
		});
		const post = (id: string) =>
			reviewPost({
				params: { universe: slug, proposal: id },
				locals: gmLocals,
				request: new Request('http://localhost/r', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ action: 'accept' })
				})
			} as never);
		expect(await statusOf(post(pending.proposalId))).toBe(409);
	});
});
