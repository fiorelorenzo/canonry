/**
 * LOR-1714: which import runs when, and what becomes of one a restart left `running`. The queue
 * acts on every import job of its database, so this file has one of its own; the runner is
 * replaced by one that holds each run until the test ends it.
 */
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
	claimNextImportJob,
	closeDb,
	createDb,
	createImportJob,
	eq,
	getImportJob,
	holdCredits,
	releaseHold,
	resumeImportJob,
	runMigrations,
	settleImportJob,
	sql,
	type Db,
	type ImportJobRow
} from '@canonry/db';
import { universe, user, userBilling, importJob } from '@canonry/db/schema';
import { ImportJobRunner, importPagesToPay, type RunImportJobParams } from '@canonry/import';
import postgres from 'postgres';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startImport } from './import-flow.ts';
import {
	interrupted,
	startQueuedImports,
	tendImportQueue,
	IMPORT_LEASE_MS,
	MAX_IMPORT_RESTARTS
} from './import-queue.ts';
import { cancelImportRun, resumePlan, runningImports, storeUpload } from './onboarding.ts';
import { testDatabaseUrl } from '../../test-database-url.ts';

const held = vi.hoisted(() => ({ db: undefined as unknown, root: '' }));

/** A run reads its upload in a process it starts first, which takes a while on a busy box. */
const READING = { timeout: 15_000 };
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

vi.mock('#lib/server/db.ts', () => ({ db: () => held.db }));
vi.mock('#lib/server/runtime-env.ts', () => ({
	env: {
		get IMPORT_ROOT() {
			return held.root;
		}
	}
}));

const url = new URL(testDatabaseUrl());
const name = `canonry_test_importqueue_${process.env.TEST_DB_SUFFIX ?? 'local'}`;
url.pathname = `/${name}`;
const admin = new URL(url);
admin.pathname = '/postgres';

async function recreateDatabase(create: boolean): Promise<void> {
	const client = postgres(admin.toString(), { max: 1, onnotice: () => {} });
	try {
		await client.unsafe(`drop database if exists "${name}" with (force)`);
		if (create) await client.unsafe(`create database "${name}"`);
	} finally {
		await client.end();
	}
}

let db: Db;
/** The runs the replaced runner holds, by job id: ending one settles its job as finished. */
const runs = new Map<string, { params: RunImportJobParams; end: () => Promise<void> }>();
/** The jobs run over one test. Two started together reach the runner in either order. */
let started: string[] = [];

beforeAll(async () => {
	held.root = await mkdtemp(path.join(tmpdir(), 'import-queue-'));
	await recreateDatabase(true);
	db = createDb(url.toString(), { max: 6 });
	await runMigrations(db);
	held.db = db;
}, 120_000);

afterAll(async () => {
	await closeDb(db);
	await recreateDatabase(false);
	await rm(held.root, { recursive: true, force: true });
});

beforeEach(() => {
	started = [];
	vi.spyOn(ImportJobRunner.prototype, 'run').mockImplementation(async (params) => {
		const { promise, resolve } = Promise.withResolvers<void>();
		started.push(params.dbJobId);
		runs.set(params.dbJobId, {
			params,
			end: async () => {
				await settleImportJob(db, params.dbJobId, {
					status: 'finished',
					outcomeNote: '',
					proposalsEmitted: 0
				});
				runs.delete(params.dbJobId);
				resolve();
			}
		});
		await promise;
		return { jobId: params.dbJobId, finalStatus: 'finished', documents: [], proposalsEmitted: 0 };
	});
});

afterEach(async () => {
	// Ended jobs free places, which would start whatever is left: nothing is left queued first.
	await db.update(importJob).set({ status: 'failed' }).where(eq(importJob.status, 'queued'));
	await Promise.all([...runs.values()].map((run) => run.end()));
	await vi.waitFor(() => expect(runningImports().jobIds).toEqual([]), READING);
	await db.delete(importJob);
	vi.restoreAllMocks();
});

/** An account and a world of its own, generation off, so a run reads by rules and costs nothing. */
async function account(aiEnabled = false) {
	const userId = `q-${randomUUID().slice(0, 8)}`;
	await db.insert(user).values({ id: userId, name: userId, email: `${userId}@example.test` });
	const [world] = await db
		.insert(universe)
		.values({ ownerUserId: userId, name: userId, slug: userId, kind: 'homebrew', aiEnabled })
		.returning();
	return { userId, universeId: world!.id };
}

let clock = 0;

/** A job as the start left it, queued, older than the ones made after it. */
async function queued(
	who: { userId: string; universeId: string },
	fields: Partial<typeof importJob.$inferInsert> = {}
): Promise<ImportJobRow> {
	const { tempId } = await storeUpload(
		new TextEncoder().encode('# Mill Row\n\nA street of mills.\n'),
		'mill-row.md',
		who.userId
	);
	// Inserted and given its fields in one transaction, so that no queue ever sees it half made:
	// the run a test just ended starts whatever is queued after that test is over, and took a job
	// meant to be stopped at its ceiling while it was still queued with its first budget.
	return db.transaction(async (handle) => {
		const tx = handle as unknown as Db;
		const job = await createImportJob(tx, {
			universeId: who.universeId,
			createdBy: who.userId,
			sourceType: 'generic',
			playbook: 'generic',
			playbookVersion: 1,
			artefactPath: path.join(held.root, `${tempId}.upload`),
			artefactBytes: 30,
			artefactSha256: 'x',
			documentCount: 1,
			budgetCredits: 10,
			reading: 'rules'
		});
		const [row] = await tx
			.update(importJob)
			.set({ createdAt: new Date(Date.UTC(2026, 0, 1) + clock++ * 1000), ...fields })
			.where(eq(importJob.id, job.id))
			.returning();
		return row!;
	});
}

const status = async (job: ImportJobRow) => (await getImportJob(db, job.id)).status;
const start = async (...jobs: ImportJobRow[]) =>
	vi.waitFor(
		() => expect(started.toSorted()).toEqual(jobs.map((job) => job.id).toSorted()),
		READING
	);

/** A `running` job whose process is gone. */
const orphan = (
	holder: string | null,
	expiredMsAgo = 1000
): Partial<typeof importJob.$inferInsert> => ({
	status: 'running',
	startedAt: new Date(Date.now() - IMPORT_LEASE_MS - expiredMsAgo),
	leaseHolder: holder,
	leaseExpiresAt: holder ? new Date(Date.now() - expiredMsAgo) : null
});

describe('the import queue', () => {
	it('starts oldest first, two at once and one per account', async () => {
		const [one, two, three, four] = [
			await account(),
			await account(),
			await account(),
			await account()
		];
		const first = await queued(one);
		const sameAccount = await queued(one);
		const second = await queued(two);
		const third = await queued(three);
		const fourth = await queued(four);

		await startQueuedImports(db);
		await start(first, second);
		for (const job of [sameAccount, third, fourth]) expect(await status(job)).toBe('queued');

		// `sameAccount` is older than what takes the place the second frees, but its account is
		// still running.
		await runs.get(second.id)!.end();
		await start(first, second, third);
		await runs.get(first.id)!.end();
		await start(first, second, third, sameAccount);
		expect(await status(fourth)).toBe('queued');
	});

	it('lets one of two processes take a job, and one job per account between them', async () => {
		const other = createDb(url.toString(), { max: 1 });
		try {
			// Both connected, so the two claims of a round overlap.
			await Promise.all([db, other].map((client) => client.execute(sql`select 1`)));
			for (let round = 0; round < 20; round++) {
				const who = await account();
				// One job in the odd rounds, two of one account in the even ones.
				const jobs = [await queued(who), ...(round % 2 ? [] : [await queued(who)])];
				const claims = await Promise.all(
					[db, other].map((client, i) =>
						claimNextImportJob(client, { holder: `p${i}`, leaseMs: 60_000, busyAccounts: [] })
					)
				);
				expect(claims.filter(Boolean).map((claim) => claim!.id)).toEqual([jobs[0]!.id]);
				await db.delete(importJob);
			}
		} finally {
			await closeDb(other);
		}
	}, 60_000);

	it('never starts a job cancelled while it waited', async () => {
		const [one, two, three] = [await account(), await account(), await account()];
		const first = await queued(one);
		const second = await queued(two);
		const third = await queued(three);
		await startQueuedImports(db);
		await start(first, second);

		expect(await cancelImportRun(db, third.id)).toBe(true);
		await runs.get(first.id)!.end();
		await startQueuedImports(db);
		await start(first, second);
		expect(await status(third)).toBe('cancelled');
	});

	it('takes a third import at once and leaves it waiting', async () => {
		const jobs: string[] = [];
		for (const who of [await account(), await account(), await account()]) {
			const { tempId } = await storeUpload(
				new TextEncoder().encode('# Mill Row\n\nA street of mills.\n'),
				'mill-row.md',
				who.userId
			);
			const form = new FormData();
			for (const [key, value] of Object.entries({
				tempId,
				playbookId: 'generic',
				fileName: 'mill-row.md'
			})) {
				form.set(key, value);
			}
			const result = await startImport(form, {
				userId: who.userId,
				locale: 'it',
				generation: false,
				target: async () => ({ universeId: who.universeId })
			});
			if (!result.ok) throw new Error(result.error);
			jobs.push(result.jobId);
		}
		const rows = await Promise.all(jobs.map((id) => getImportJob(db, id)));
		expect(rows.map((row) => row.status)).toEqual(['running', 'running', 'queued']);

		await vi.waitFor(() => expect(started).toHaveLength(2), READING);
		await runs.get(jobs[0]!)!.end();
		await vi.waitFor(() => expect(started).toContain(jobs[2]), READING);
		expect(runs.get(jobs[2]!)!.params.locale).toBe('it');
		expect(rows.map((row) => row.reading)).toEqual(['rules', 'rules', 'rules']);
	});
});

describe('a queued job when its turn comes', () => {
	it('stays a parser’s, and free, when generation was switched on while it waited', async () => {
		const job = await queued(await account(true));

		await startQueuedImports(db);
		await start(job);
		expect(runs.get(job.id)!.params).toMatchObject({ reading: 'rules', userId: null });
	});

	it('is paused, and not parsed instead, when generation was switched off while it waited', async () => {
		const job = await queued(await account(false), { reading: 'model' });

		await startQueuedImports(db);
		await vi.waitFor(async () => expect(await status(job)).toBe('stopped_at_ceiling'), READING);
		expect(started).toEqual([]);
		expect(JSON.parse((await getImportJob(db, job.id)).outcomeNote)).toMatchObject({
			kind: 'generation_off'
		});
	});

	it('charges nobody else when whoever continued it is gone', async () => {
		const job = await queued(await account(true), { reading: 'model', runBy: null });

		await startQueuedImports(db);
		expect(started).toEqual([]);
		expect(await status(job)).toBe('failed');
	});

	it('is failed, not started, when it was queued before the queue existed', async () => {
		const job = await queued(await account(true), { reading: null, runBy: null });

		await startQueuedImports(db);
		expect(started).toEqual([]);
		expect(await getImportJob(db, job.id)).toMatchObject({
			status: 'failed',
			outcomeNote: JSON.stringify({ v: 1, kind: 'interrupted' })
		});
	});
});

describe('an import a restart left running', () => {
	it('goes back in the queue once its lease has expired, and runs again', async () => {
		const job = await queued(await account(), orphan('gone'));

		await tendImportQueue(db);
		await start(job);
		const row = await getImportJob(db, job.id);
		expect(row).toMatchObject({ status: 'running', restarts: 1 });
		expect(row.leaseHolder).not.toBe('gone');
		expect(runs.get(job.id)!.params.afterRestart).toBe(true);
	});

	it('is called interrupted once a heartbeat is missed, and not while it is renewed', async () => {
		const job = await queued(await account(), {
			status: 'running',
			leaseHolder: 'gone',
			leaseExpiresAt: new Date(Date.now() + IMPORT_LEASE_MS - 30_000)
		});
		const late = { ...job, leaseExpiresAt: new Date(Date.now() + 30_000) };
		expect(interrupted(job)).toBeNull();
		expect(interrupted(late)).toBe('resumes');
		// At the restart limit the sweep ends it instead.
		expect(interrupted({ ...late, restarts: MAX_IMPORT_RESTARTS })).toBe('stops');
		expect(interrupted({ ...late, status: 'queued' })).toBeNull();
	});

	it('is left to its process while the lease lasts', async () => {
		const job = await queued(await account(), {
			status: 'running',
			startedAt: new Date(),
			leaseHolder: 'alive',
			leaseExpiresAt: new Date(Date.now() + IMPORT_LEASE_MS)
		});

		await tendImportQueue(db);
		expect(started).toEqual([]);
		expect(await getImportJob(db, job.id)).toMatchObject({
			status: 'running',
			leaseHolder: 'alive'
		});
	});

	it('keeps the lease of what this process runs, however late the heartbeat', async () => {
		const job = await queued(await account());
		await startQueuedImports(db);
		await start(job);
		await db
			.update(importJob)
			.set({ leaseExpiresAt: new Date(0) })
			.where(eq(importJob.id, job.id));

		await tendImportQueue(db);
		const row = await getImportJob(db, job.id);
		expect(row).toMatchObject({ status: 'running', restarts: 0 });
		expect(row.leaseExpiresAt!.getTime()).toBeGreaterThan(Date.now());
	});

	it('stops, in words, when it started before leases or was restarted too often', async () => {
		const legacy = await queued(await account(), orphan(null));
		const worn = await queued(await account(), { ...orphan('gone'), restarts: 3 });

		await tendImportQueue(db);
		expect(started).toEqual([]);
		for (const job of [legacy, worn]) {
			expect(await getImportJob(db, job.id)).toMatchObject({
				status: 'failed',
				outcomeNote: JSON.stringify({ v: 1, kind: 'interrupted' })
			});
		}
	});

	it('does not block its account once recovered', async () => {
		const who = await account();
		const stranded = await queued(who, orphan(null));
		const next = await queued(who);
		await startQueuedImports(db);
		expect(started).toEqual([]);

		await tendImportQueue(db);
		await start(next);
		expect(await status(stranded)).toBe('failed');
	});
});

describe('a job continued from its ceiling', () => {
	it('waits in the queue, keeps what was done and adds the new ceiling to what was spent', async () => {
		const who = await account();
		const job = await queued(who, {
			status: 'stopped_at_ceiling',
			spentCredits: 7,
			restarts: 2,
			checkpoint: {
				documents: { 'doc-1': { status: 'finished' }, 'doc-2': { status: 'stopped_at_ceiling' } }
			}
		});

		const { resumed, job: row } = await resumeImportJob(db, job.id, {
			remainingBudgetCredits: 5,
			runBy: who.userId,
			locale: 'en',
			reading: 'rules'
		});
		expect(resumed).toBe(true);
		expect(row).toMatchObject({ status: 'queued', budgetCredits: 12, restarts: 0 });
		expect(row.checkpoint).toEqual({ documents: { 'doc-1': { status: 'finished' } } });

		await startQueuedImports(db);
		await start(job);
		expect(runs.get(job.id)!.params.budget).toEqual({ maxCredits: 5 });
	});

	it('waits, still queued, while the credits it needs are held for other work', async () => {
		const who = await account(true);
		await db.insert(userBilling).values({
			userId: who.userId,
			subscriptionCredits: 2,
			warmBudgetCredits: 0,
			freeImportPages: 0,
			plan: 'free'
		});
		// An answer being written at the moment the job's turn comes.
		const hold = await holdCredits(db, who.userId, 'ask.answer', 2);
		const job = await queued(who, { reading: 'model' });

		await startQueuedImports(db);
		expect(started).toEqual([]);
		expect(await getImportJob(db, job.id)).toMatchObject({
			status: 'queued',
			leaseHolder: null,
			outcomeNote: ''
		});

		await releaseHold(db, hold);
		await startQueuedImports(db);
		await start(job);
	});

	it('is not started when the credits left no longer cover it', async () => {
		const who = await account(true);
		await db.insert(userBilling).values({
			userId: who.userId,
			subscriptionCredits: 0,
			warmBudgetCredits: 0,
			freeImportPages: 0,
			plan: 'free'
		});
		const job = await queued(who, { reading: 'model' });

		await startQueuedImports(db);
		expect(started).toEqual([]);
		expect(await getImportJob(db, job.id)).toMatchObject({
			status: 'stopped_at_ceiling',
			outcomeNote: JSON.stringify({ v: 1, kind: 'no_credits' })
		});
	});
});

describe('what continuing a job costs', () => {
	it('budgets the pages still to be asked about, and charges nothing for them', async () => {
		const who = await account(true);
		const { tempId } = await storeUpload(
			new TextEncoder().encode('# Mill Row\n\nA street of mills.\n'),
			'mill-row.md',
			who.userId
		);
		const job = await queued(who, {
			sourceType: 'generic',
			playbook: 'generic',
			artefactPath: path.join(held.root, `${tempId}.upload`),
			checkpoint: { documents: { 'doc-1': { status: 'finished', unasked: {} } } }
		});
		const plan = await resumePlan(db, job);
		expect(plan).toMatchObject({ remaining: 0 });
		expect(await importPagesToPay(db, job)).toBe(0);
		expect(plan.budgetCredits).toBeGreaterThan(0);
	});
});
