/**
 * LOR-1387: deciding a proposal is a GM's call. A viewer is refused (403) on every route
 * that accepts, rejects, undoes or annotates one, a GM (editor) still decides, and the
 * review route accepts a vocabulary proposal instead of throwing "unhandled kind".
 */
import { randomUUID } from 'node:crypto';
import { closeDb, createDb, eq, proposeGmRelationType, type Db } from '@canonry/db';
import {
	entity,
	importJob,
	proposal,
	proposalPlan,
	relationType,
	universe,
	universeMember,
	user
} from '@canonry/db/schema';
import { SHIPPED_ENTITY_KIND_ID } from '@canonry/db/schema';
import { isHttpError } from '@sveltejs/kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { POST as reviewPost } from '../review/[proposal]/+server.js';
import { actions as inbox } from './+page.server.js';
import { actions as plan } from './[plan]/+page.server.js';
import { actions as importReview } from '../import/[job]/review/+page.server.js';
import { actions as onboarding } from '../../../onboarding/import/[job]/+page.server.js';
import { actions as entry } from '../e/[slug]/+page.server.js';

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

describe('proposal decisions require an owner or GM (LOR-1387)', () => {
	let db: Db;
	let universeId: string;
	let slug: string;
	let entityId: string;
	let entitySlug: string;
	let planId: string;
	let jobId: string;
	let viewerLocals: App.Locals;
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

	function form(proposalId: string, extra: Record<string, string> = {}) {
		const fd = new FormData();
		fd.set('proposalId', proposalId);
		for (const [k, v] of Object.entries(extra)) fd.set(k, v);
		return fd;
	}

	function ev(locals: App.Locals, params: Record<string, string>, fd: FormData) {
		return {
			params: { universe: slug, ...params },
			locals,
			request: new Request('http://localhost/x', { method: 'POST', body: fd })
		} as never;
	}

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 3 });
		const owner = await mkUser('gate-owner');
		const gm = await mkUser('gate-gm');
		const viewer = await mkUser('gate-viewer');
		ownerId = owner.id;
		gmId = gm.id;
		gmLocals = gm.locals;
		viewerLocals = viewer.locals;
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
			{ universeId, userId: gm.id, role: 'editor' },
			{ universeId, userId: viewer.id, role: 'viewer' }
		]);
		entitySlug = unique('gate-entry');
		const [e] = await db
			.insert(entity)
			.values({
				universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'Gate Subject',
				slug: entitySlug,
				body: 'Old body.'
			})
			.returning();
		if (!e) throw new Error('entity insert');
		entityId = e.id;
		const [p] = await db
			.insert(proposalPlan)
			.values({ universeId, trigger: 'save', summary: 's', status: 'spent', estimatedCredits: 0 })
			.returning({ id: proposalPlan.id });
		const [j] = await db
			.insert(importJob)
			.values({
				universeId,
				sourceType: 'obsidian',
				playbook: 'obsidian',
				playbookVersion: 1,
				artefactPath: '/tmp/viewer-gate.upload',
				artefactSha256: 'b'.repeat(64),
				documentCount: 1,
				status: 'finished'
			})
			.returning({ id: importJob.id });
		if (!p || !j) throw new Error('fixture insert');
		planId = p.id;
		jobId = j.id;
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
		for (const id of userIds) await db.delete(user).where(eq(user.id, id));
		await closeDb(db);
	});

	it('refuses a viewer with 403 on every review-route action, and decides nothing', async () => {
		const id = await mkProposal();
		for (const body of [
			{ action: 'accept' },
			{ action: 'reject' },
			{ action: 'reason', reason: 'nope' },
			{ action: 'undo' }
		]) {
			const status = await statusOf(
				reviewPost({
					params: { universe: slug, proposal: id },
					locals: viewerLocals,
					request: new Request('http://localhost/r', {
						method: 'POST',
						headers: { 'content-type': 'application/json' },
						body: JSON.stringify(body)
					})
				} as never)
			);
			expect(status).toBe(403);
		}
		const [row] = await db.select().from(proposal).where(eq(proposal.id, id));
		expect(row?.outcome).toBe('pending');
	});

	it('refuses a viewer with 403 on every inbox, plan, import-review and entry action', async () => {
		const id = await mkProposal();
		const fd = () => form(id, { reason: 'x' });
		const calls: Array<[string, () => unknown]> = [
			...(['accept', 'reject', 'setRejectReason', 'undo'] as const).map(
				(k): [string, () => unknown] => [
					`inbox.${k}`,
					() =>
						(inbox as never as Record<string, (e: never) => unknown>)[k]!(
							ev(viewerLocals, {}, fd())
						)
				]
			),
			...(['drop', 'generateDiffs', 'accept', 'reject', 'setRejectReason', 'undo'] as const).map(
				(k): [string, () => unknown] => [
					`plan.${k}`,
					() =>
						(plan as never as Record<string, (e: never) => unknown>)[k]!(
							ev(viewerLocals, { plan: planId }, fd())
						)
				]
			),
			...(['accept', 'widenAndAccept', 'reject', 'setRejectReason', 'undo'] as const).map(
				(k): [string, () => unknown] => [
					`import.${k}`,
					() =>
						(importReview as never as Record<string, (e: never) => unknown>)[k]!(
							ev(viewerLocals, { job: jobId }, fd())
						)
				]
			),
			[
				'onboarding.accept',
				() =>
					(onboarding as never as Record<string, (e: never) => unknown>).accept!({
						params: { job: jobId },
						locals: viewerLocals,
						request: new Request('http://localhost/x', { method: 'POST', body: fd() })
					} as never)
			],
			[
				'entry.complete',
				() =>
					(entry as never as Record<string, (e: never) => unknown>).complete!(
						ev(viewerLocals, { slug: entitySlug }, fd())
					)
			],
			[
				'entry.dismissFlag',
				() =>
					(entry as never as Record<string, (e: never) => unknown>).dismissFlag!(
						ev(viewerLocals, { slug: entitySlug }, fd())
					)
			]
		];
		for (const [name, call] of calls) expect(await statusOf(call()), name).toBe(403);
		const [row] = await db.select().from(proposal).where(eq(proposal.id, id));
		expect(row?.outcome).toBe('pending');
	});

	it('lets a GM accept from the inbox', async () => {
		const id = await mkProposal();
		const result = await (inbox as never as Record<string, (e: never) => Promise<unknown>>).accept!(
			ev(gmLocals, {}, form(id))
		);
		expect(result).toMatchObject({ id });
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
