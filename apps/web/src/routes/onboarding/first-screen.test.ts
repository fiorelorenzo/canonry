/**
 * LOR-1598: the first screen and an import's progress against a real Postgres. A sentence
 * makes a world with its first entry, written as typed; nothing is made without what it
 * needs; a world for notes exists only once the job was admitted; a job stopped at its
 * ceiling goes on, and a cancelled one stays cancelled. Its jobs have to run here, so this
 * file has a database of its own.
 */
import { randomUUID } from 'node:crypto';
import { createImportJob, eq, getBalance, priceOf, settleImportJob, type Db } from '@canonry/db';
import {
	entity,
	importJob,
	revision,
	universe,
	universeMember,
	user,
	userBilling
} from '@canonry/db/schema';
import { isActionFailure, isHttpError, isRedirect } from '@sveltejs/kit';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { runningImports, storeUpload, tempUploadPath } from '#lib/server/onboarding.ts';
import { actions } from './+page.server.js';
import { actions as jobActions } from '../w/[universe]/import/[job]/+page.server.js';
import { createOwnDatabase } from '../../test-own-database.ts';

const held = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock('#lib/server/db.ts', () => ({ db: () => held.db }));
// Its worker would go on polling the database after this file drops it.
vi.mock('#lib/server/jobs/canon-save.ts', () => ({ scheduleCanonSaveJob: vi.fn() }));

const NOTES = new TextEncoder().encode('# Mill Row\n\nA street of water mills by the river.\n');

describe('the first screen and import progress', () => {
	let db: Db;
	let dropDatabase: () => Promise<void>;

	async function account(name = 'Ada') {
		const id = `first-${randomUUID().slice(0, 8)}`;
		await db.insert(user).values({ id, name, email: `${id}@example.test` });
		return id;
	}

	beforeAll(async () => {
		({ db, drop: dropDatabase } = await createOwnDatabase('firstscreen'));
		held.db = db;
	}, 120_000);

	afterAll(async () => {
		// An import a test started may still be running.
		try {
			await vi.waitFor(() => expect(runningImports().jobIds).toEqual([]), { timeout: 20_000 });
		} finally {
			await dropDatabase();
		}
	}, 30_000);

	const worlds = (userId: string) =>
		db.select().from(universe).where(eq(universe.ownerUserId, userId));

	async function run(
		action: unknown,
		userId: string,
		fields: Record<string, string> = {},
		extra: { query?: string; params?: Record<string, string> } = {}
	) {
		const url = new URL(`http://localhost/onboarding${extra.query ?? ''}`);
		const form = new FormData();
		for (const [key, value] of Object.entries(fields)) form.append(key, value);
		try {
			const result = await (action as (event: never) => Promise<unknown>)({
				request: new Request(url, { method: 'POST', body: form }),
				url,
				params: extra.params ?? {},
				locals: { user: { id: userId, name: 'Ada' }, locale: 'en' }
			} as never);
			return {
				result: result as { status?: number; data?: Record<string, unknown> },
				location: null
			};
		} catch (err) {
			if (isRedirect(err)) return { result: null, location: err.location };
			if (isHttpError(err)) return { result: { status: err.status }, location: null };
			throw err;
		}
	}

	it('makes a world whose first entry holds the sentence word for word', async () => {
		const userId = await account();
		const sentence = 'Valdoria is a free port where the Watch goes unpaid.';
		const { location } = await run(actions.open, userId, {
			sentence,
			name: 'Valdoria',
			kind: 'place'
		});

		const [world] = await worlds(userId);
		expect(location).toBe(`/w/${world!.slug}/e/valdoria`);
		const [entry] = await db.select().from(entity).where(eq(entity.universeId, world!.id));
		expect(entry).toMatchObject({ name: 'Valdoria', body: sentence });
		const revisions = await db.select().from(revision).where(eq(revision.entityId, entry!.id));
		expect(revisions).toMatchObject([{ authorUserId: userId }]);
	});

	it('makes nothing without a name or a sentence', async () => {
		const userId = await account();
		for (const fields of [
			{ sentence: 'A port.', name: '  ', kind: 'place' },
			{ sentence: '  ', name: 'Valdoria', kind: 'place' },
			{ sentence: 'A port.', name: 'Valdoria', kind: 'session' }
		]) {
			const { result } = await run(actions.open, userId, fields);
			expect(isActionFailure(result)).toBe(true);
		}
		expect(await worlds(userId)).toEqual([]);
	});

	it('writes into a world that exists, and refuses a viewer', async () => {
		const owner = await account();
		const viewer = await account();
		const slug = `first-${randomUUID().slice(0, 8)}`;
		const [world] = await db
			.insert(universe)
			.values({ ownerUserId: owner, name: 'Kept World', slug, kind: 'homebrew' })
			.returning();
		await db
			.insert(universeMember)
			.values({ universeId: world!.id, userId: viewer, role: 'viewer' });
		const fields = { sentence: 'It rains here.', kind: 'place' };
		const query = `?universe=${slug}&/open`;

		const refused = await run(actions.open, viewer, fields, { query });
		expect(refused.result?.status).toBe(403);
		const { location } = await run(actions.open, owner, fields, { query });
		expect(location).toBe(`/w/${slug}/e/kept-world`);
		expect(await worlds(owner)).toHaveLength(1);
	});

	it('creates a world for notes only when the job is admitted', async () => {
		const userId = await account();
		await getBalance(db, userId);
		await db
			.update(userBilling)
			.set({ subscriptionCredits: 0, purchasedCredits: 0, freeImportPages: 0 })
			.where(eq(userBilling.userId, userId));
		const { tempId } = await storeUpload(NOTES, 'mill-row.md', userId);

		const { result } = await run(actions.start, userId, {
			tempId,
			playbookId: 'generic',
			fileName: 'mill-row.md',
			fileBytes: String(NOTES.byteLength),
			worldName: 'Mill Row'
		});

		expect(isActionFailure(result)).toBe(true);
		expect(result?.data).toMatchObject({ stage: 'preview' });
		expect(await worlds(userId)).toEqual([]);
	});

	it('starts nothing that costs more than its button said', async () => {
		const userId = await account();
		await getBalance(db, userId);
		await db.update(userBilling).set({ freeImportPages: 0 }).where(eq(userBilling.userId, userId));
		const { credits: price } = await priceOf(db, 'import.document');
		const { tempId } = await storeUpload(NOTES, 'mill-row.md', userId);
		// The button said no credits: another import took the free pages since.
		const fields = {
			tempId,
			playbookId: 'generic',
			fileName: 'mill-row.md',
			fileBytes: String(NOTES.byteLength),
			worldName: 'Mill Row',
			quoted: '0'
		};

		const refused = await run(actions.start, userId, fields);

		expect(refused.result?.data).toMatchObject({ stage: 'preview', estimatedCredits: price });
		expect(await worlds(userId)).toEqual([]);

		const accepted = await run(actions.start, userId, { ...fields, quoted: String(price) });
		expect(accepted.location).toMatch(/^\/w\/[^/]+\/import\//);
	});

	async function jobFixture(userId: string, state: Partial<typeof importJob.$inferInsert>) {
		const [world] = await db
			.insert(universe)
			.values({
				ownerUserId: userId,
				name: 'Job World',
				slug: `job-${randomUUID().slice(0, 8)}`,
				kind: 'homebrew'
			})
			.returning();
		const { tempId } = await storeUpload(NOTES, 'mill-row.md', userId);
		// Never seen queued: an earlier test's run, ending, would start it first.
		return db.transaction(async (tx) => {
			const created = await createImportJob(tx as unknown as Db, {
				universeId: world!.id,
				createdBy: userId,
				sourceType: 'generic',
				playbook: 'generic',
				playbookVersion: 1,
				artefactPath: tempUploadPath(tempId),
				artefactBytes: NOTES.byteLength,
				artefactSha256: randomUUID(),
				documentCount: 1,
				budgetCredits: 1
			});
			await tx.update(importJob).set(state).where(eq(importJob.id, created.id));
			return created;
		});
	}

	const job = async (id: string) =>
		(await db.select().from(importJob).where(eq(importJob.id, id)))[0]!;

	it('continues a job stopped at its ceiling and runs it to the end', async () => {
		const userId = await account();
		const { id } = await jobFixture(userId, {
			status: 'stopped_at_ceiling',
			finishedAt: new Date(),
			outcomeNote: ''
		});

		const { result } = await run(jobActions.resume, userId, {}, { params: { job: id } });

		expect(result).toEqual({ resumed: true });
		await vi.waitFor(async () => expect((await job(id)).status).toBe('finished'), {
			timeout: 20_000,
			interval: 100
		});
	}, 30_000);

	it('keeps a cancelled job cancelled: it cannot be continued or settled again', async () => {
		const userId = await account();
		const { id } = await jobFixture(userId, {
			status: 'running',
			startedAt: new Date(),
			leaseHolder: 'elsewhere',
			leaseExpiresAt: new Date(Date.now() + 60_000)
		});

		await run(jobActions.cancel, userId, {}, { params: { job: id } });
		expect((await job(id)).status).toBe('cancelled');

		const { result } = await run(jobActions.resume, userId, {}, { params: { job: id } });
		expect(result?.status).toBe(409);
		await settleImportJob(db, id, { status: 'finished', outcomeNote: '', proposalsEmitted: 9 });
		expect(await job(id)).toMatchObject({ status: 'cancelled', proposalsEmitted: 0 });
	});
});
