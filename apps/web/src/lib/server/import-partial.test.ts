/**
 * LOR-2077: a vault larger than the free pages and credits cover is read in part, when the GM
 * asks for that, and the rest when there are credits for it. The real upload, start, queue,
 * runner and Continue; only the model is replaced, by one that reads each document and proposes
 * nothing. The queue acts on every import job of its database, so this file has its own.
 */
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
	closeDb,
	createDb,
	eq,
	getBalance,
	getImportJob,
	recordEntitySourceRef,
	runMigrations,
	type Db
} from '@canonry/db';
import {
	creditTransaction,
	entity,
	entitySourceRef,
	importJob,
	SHIPPED_ENTITY_KIND_ID,
	universe,
	user,
	userBilling
} from '@canonry/db/schema';
import {
	ImportJobRunner,
	type ImportDriver,
	type JobEvent,
	type RunImportJobParams
} from '@canonry/import';
import { zipSync } from 'fflate';
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { actions, load } from '../../routes/onboarding/import/[job]/+page.server.ts';
import { previewUpload, startImport, type ImportPreview } from './import-flow.ts';
import { runningImports } from './onboarding.ts';
import { testDatabaseUrl } from '../../test-database-url.ts';

const held = vi.hoisted(() => ({ db: undefined as unknown, root: '' }));

vi.setConfig({ testTimeout: 180_000, hookTimeout: 120_000 });

vi.mock('#lib/server/db.ts', () => ({ db: () => held.db }));
vi.mock('#lib/server/runtime-env.ts', () => ({
	env: {
		get IMPORT_ROOT() {
			return held.root;
		}
	}
}));

const url = new URL(testDatabaseUrl());
const name = `canonry_test_importpartial_${process.env.TEST_DB_SUFFIX ?? 'local'}`;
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
/** The files the model was given, by path, over one test. */
let read: string[] = [];
/** The model waits on this before its first document. */
let gate: Promise<void> = Promise.resolve();
/** A path whose reading fails, once. */
let failing = '';

const model: ImportDriver = {
	cancel: () => {},
	startJob(job) {
		async function* events(): AsyncGenerator<JobEvent> {
			await gate;
			for (const document of job.documents) {
				read.push(document.sourcePath);
				const event = { jobId: job.id, documentId: document.id, step: 1 };
				yield {
					...event,
					type: 'usage',
					purpose: 'cheap',
					provider: 'test-provider',
					modelId: 'test-model',
					inputTokens: 10,
					outputTokens: 1,
					credits: 0.001,
					costEur: 0.0001,
					ownKey: false,
					latencyMs: 1
				};
				const fails = document.sourcePath === failing;
				if (fails) failing = '';
				yield {
					...event,
					type: 'progress',
					status: fails ? 'failed' : 'finished',
					entityCount: 0,
					relationCount: 0,
					detail: ''
				};
			}
		}
		return Object.assign(events(), { jobId: job.id });
	}
};

beforeAll(async () => {
	held.root = await mkdtemp(path.join(tmpdir(), 'import-partial-'));
	await recreateDatabase(true);
	db = createDb(url.toString(), { max: 6 });
	await runMigrations(db);
	held.db = db;
	const run = ImportJobRunner.prototype.run;
	vi.spyOn(ImportJobRunner.prototype, 'run').mockImplementation(function (
		this: ImportJobRunner,
		params: RunImportJobParams
	) {
		return run.call(this, { ...params, driver: model });
	});
});

afterAll(async () => {
	vi.restoreAllMocks();
	await closeDb(db);
	await recreateDatabase(false);
	await rm(held.root, { recursive: true, force: true });
});

beforeEach(() => {
	read = [];
	gate = Promise.resolve();
	failing = '';
});

interface Account {
	userId: string;
	universeId: string;
}

async function world(userId: string): Promise<string> {
	const slug = `partial-${randomUUID().slice(0, 8)}`;
	const [row] = await db
		.insert(universe)
		.values({ ownerUserId: userId, name: slug, slug, kind: 'homebrew' })
		.returning();
	return row!.id;
}

/** A new free account, with what the test sets of its balance, and a world. */
async function account(billing?: {
	subscriptionCredits: number;
	freeImportPages: number;
}): Promise<Account> {
	const userId = `p-${randomUUID().slice(0, 8)}`;
	await db.insert(user).values({ id: userId, name: userId, email: `${userId}@example.test` });
	await getBalance(db, userId);
	if (billing) {
		await db.update(userBilling).set(billing).where(eq(userBilling.userId, userId));
	}
	return { userId, universeId: await world(userId) };
}

/** The first of a month has passed, so a free account's credits start again. */
const newMonth = (who: Account) =>
	db
		.update(userBilling)
		.set({ linesResetAt: new Date(Date.UTC(2020, 0, 1)) })
		.where(eq(userBilling.userId, who.userId));

const noteName = (n: number) => `n${String(n).padStart(3, '0')}.md`;

/** A vault of `count` one-page notes, or of the given files. */
function vault(files: number | Record<string, string>): File {
	const entries =
		typeof files === 'number'
			? Object.fromEntries(
					Array.from({ length: files }, (_, i) => [noteName(i + 1), `# Note ${i + 1}\n\nText.\n`])
				)
			: files;
	const zipped = zipSync(
		Object.fromEntries(
			Object.entries(entries).map(([file, text]) => [file, new TextEncoder().encode(text)])
		)
	);
	return new File([new Uint8Array(zipped)], 'vault.zip');
}

const importer = (who: Account) => ({
	userId: who.userId,
	locale: 'en' as const,
	generation: true,
	universeId: who.universeId
});

async function preview(who: Account, file: File): Promise<ImportPreview> {
	const form = new FormData();
	form.set('file', file);
	const step = await previewUpload(form, importer(who));
	if (!step.ok) throw new Error(step.error);
	return step.preview;
}

/** Presses the start button the preview draws: the part's when there is one and `part` asks. */
function press(who: Account, shown: ImportPreview, part = true) {
	const asked = part ? shown.short?.part : undefined;
	const form = new FormData();
	for (const [key, value] of Object.entries({
		tempId: shown.tempId,
		playbookId: shown.playbookId,
		fileName: shown.fileName,
		fileBytes: String(shown.fileBytes),
		quoted: String(asked ? asked.credits : shown.estimatedCredits),
		...(asked ? { partial: '1', pages: String(asked.pages) } : {})
	})) {
		form.set(key, value);
	}
	return startImport(form, {
		...importer(who),
		target: async () => ({ universeId: who.universeId })
	});
}

async function started(who: Account, shown: ImportPreview, part = true): Promise<string> {
	const result = await press(who, shown, part);
	if (!result.ok) throw new Error(result.error);
	return result.jobId;
}

async function settled(jobId: string) {
	await vi.waitFor(
		async () => {
			expect(['queued', 'running']).not.toContain((await getImportJob(db, jobId)).status);
			expect(runningImports().jobIds).not.toContain(jobId);
		},
		{ timeout: 150_000, interval: 100 }
	);
	const job = await getImportJob(db, jobId);
	return { ...job, note: JSON.parse(job.outcomeNote) as Record<string, unknown> };
}

const event = (who: Account, jobId: string) => ({
	params: { job: jobId },
	locals: { user: { id: who.userId }, locale: 'en' as const }
});

/** What the job page offers. */
async function offer(who: Account, jobId: string) {
	const data = await load(event(who, jobId) as unknown as Parameters<typeof load>[0]);
	return (data as Exclude<typeof data, void>).resume!;
}

/** Presses Continue as the page draws it, or as it drew it earlier (`drawn`). */
async function goOn(
	who: Account,
	jobId: string,
	over: { partial?: boolean; drawn?: Awaited<ReturnType<typeof offer>> } = {}
) {
	const shown = over.drawn ?? (await offer(who, jobId));
	const form = new FormData();
	form.set('quoted', String(shown.credits));
	if (over.partial ?? Boolean(shown.short?.part)) form.set('partial', '1');
	if (shown.short?.part) form.set('pages', String(shown.short.part.pages));
	return actions.resume!({
		...event(who, jobId),
		request: new Request('http://localhost', { method: 'POST', body: form })
	} as unknown as Parameters<NonNullable<typeof actions.resume>>[0]);
}

/** What each charge of the account took, free pages counting as 0. */
async function charges(who: Account) {
	const rows = await db
		.select()
		.from(creditTransaction)
		.where(eq(creditTransaction.userId, who.userId));
	return {
		count: rows.length,
		keys: new Set(rows.map((row) => row.idempotencyKey)).size,
		credits: rows.reduce((sum, row) => sum - (row.credits || 0), 0)
	};
}

describe('a vault larger than what is covered (LOR-2077)', () => {
	it('is read in part when asked, and Continue reads the rest, each page charged once', async () => {
		const who = await account();
		// Two records of an earlier import: of a page that will wait, and of one gone since.
		for (const file of [noteName(300), 'gone.md']) {
			const [made] = await db
				.insert(entity)
				.values({
					universeId: who.universeId,
					kindId: SHIPPED_ENTITY_KIND_ID.character,
					name: file,
					slug: file.replace('.', '-')
				})
				.returning();
			await recordEntitySourceRef(db, {
				entityId: made!.id,
				sourceSystem: 'obsidian',
				externalId: file,
				sourceUrl: null,
				contentHash: 'as it was',
				lastImportJobId: null
			});
		}
		const gone = async () =>
			(
				await db
					.select()
					.from(entitySourceRef)
					.where(eq(entitySourceRef.universeId, who.universeId))
			)
				.filter((ref) => ref.missingInSource)
				.map((ref) => ref.externalId);

		const shown = await preview(who, vault(300));
		expect(shown.playbookId).toBe('obsidian');
		expect(shown.estimatedCredits).toBe(200);
		expect(shown.short).toMatchObject({
			creditsLeft: 100,
			part: { pages: 250, credits: 100 },
			waiting: { documents: 50, pages: 50, credits: 100 },
			passed: []
		});
		expect(shown.short!.restartsOn).toBeInstanceOf(Date);

		// The whole of it is refused as before, and nothing is read.
		expect(await press(who, shown, false)).toMatchObject({
			ok: false,
			error: 'This import was refused: not enough credits for what it costs.'
		});

		const jobId = await started(who, shown);
		const first = await settled(jobId);
		expect(first.status).toBe('stopped_at_ceiling');
		expect(first.note).toEqual({ v: 1, kind: 'waiting', documents: 50, pages: 50 });
		expect(read).toEqual(Array.from({ length: 250 }, (_, i) => noteName(i + 1)));
		expect(await charges(who)).toEqual({ count: 250, keys: 250, credits: 100 });
		expect(await gone()).toEqual([]);

		// Nothing left to spend: the offer says so, and pressing charges and reads nothing.
		expect(await offer(who, jobId)).toMatchObject({
			credits: 100,
			all: { pages: 50, credits: 100 },
			short: { creditsLeft: 0, part: null }
		});
		expect(await goOn(who, jobId)).toMatchObject({
			status: 400,
			data: { error: 'You do not have enough credits to continue this import.' }
		});
		expect(await charges(who)).toEqual({ count: 250, keys: 250, credits: 100 });
		expect((await getImportJob(db, jobId)).status).toBe('stopped_at_ceiling');

		// Credits for some of the rest: that part again, by the button that says so.
		await db
			.update(userBilling)
			.set({ subscriptionCredits: 60 })
			.where(eq(userBilling.userId, who.userId));
		expect(await offer(who, jobId)).toMatchObject({
			credits: 60,
			short: { part: { pages: 30 }, waiting: { pages: 20, credits: 40 } }
		});
		expect(await goOn(who, jobId, { partial: false })).toMatchObject({ status: 400 });
		read = [];
		expect(await goOn(who, jobId)).toEqual({ resumed: true });
		expect((await settled(jobId)).note).toMatchObject({ kind: 'waiting', documents: 20 });
		expect(read).toEqual(Array.from({ length: 30 }, (_, i) => noteName(i + 251)));

		// A new month covers the 20 left, so no part is offered.
		await newMonth(who);
		expect(await offer(who, jobId)).toMatchObject({ credits: 40, short: null });
		read = [];
		expect(await goOn(who, jobId)).toEqual({ resumed: true });
		expect((await settled(jobId)).status).toBe('finished');
		expect(read).toEqual(Array.from({ length: 20 }, (_, i) => noteName(i + 281)));
		expect(await charges(who)).toEqual({ count: 300, keys: 300, credits: 200 });
		// Only now, with everything read, is what the export no longer holds marked.
		expect(await gone()).toEqual(['gone.md']);
	});

	it('offers no part when the first document is larger than what is covered', async () => {
		const who = await account({ subscriptionCredits: 4, freeImportPages: 0 });
		const shown = await preview(
			who,
			vault({ 'a.md': `# Long\n\n${'word '.repeat(5000)}`, 'b.md': '# Short\n\nText.\n' })
		);
		expect(shown.short).toMatchObject({ creditsLeft: 4, part: null });

		expect(await press(who, shown)).toMatchObject({ ok: false });
		const forged = { ...shown, short: { ...shown.short!, part: { credits: 4 } } } as ImportPreview;
		expect(await press(who, forged)).toMatchObject({
			ok: false,
			error: 'This import was refused: not enough credits for what it costs.'
		});
		expect(read).toEqual([]);
		expect((await charges(who)).count).toBe(0);
	});

	it('offers no part when the credits fit exactly', async () => {
		const who = await account({ subscriptionCredits: 6, freeImportPages: 0 });
		const shown = await preview(who, vault(3));
		expect(shown).toMatchObject({ estimatedCredits: 6, short: null });
		expect((await settled(await started(who, shown))).status).toBe('finished');
		expect(await charges(who)).toEqual({ count: 3, keys: 3, credits: 6 });
	});

	it('keeps a job read in part to continue when a document it read failed', async () => {
		const who = await account({ subscriptionCredits: 4, freeImportPages: 0 });
		failing = noteName(1);
		const jobId = await started(who, await preview(who, vault(3)));
		const job = await settled(jobId);
		expect(job.status).toBe('stopped_at_ceiling');
		expect(job.note).toEqual({ v: 1, kind: 'waiting', documents: 2, pages: 2 });
	});

	it('counts the pages of a job from before they were counted, and Continue goes on', async () => {
		const who = await account({ subscriptionCredits: 2, freeImportPages: 0 });
		const jobId = await started(
			who,
			await preview(who, vault({ 'a.md': 'Short.\n', 'b.md': 'word '.repeat(5000) }))
		);
		await settled(jobId);
		await db.update(importJob).set({ documentPages: {} }).where(eq(importJob.id, jobId));
		await db
			.update(userBilling)
			.set({ subscriptionCredits: 100 })
			.where(eq(userBilling.userId, who.userId));

		// One page a document is all the job knows of; the press reads the upload and finds three.
		const before = await offer(who, jobId);
		expect(before.credits).toBe(2);
		expect(await goOn(who, jobId)).toMatchObject({ status: 409 });
		expect((await offer(who, jobId)).credits).toBe(6);
		expect(await goOn(who, jobId)).toEqual({ resumed: true });
		expect((await settled(jobId)).status).toBe('finished');
		expect((await charges(who)).credits).toBe(8);
	});

	it('reads nothing when fewer pages fit than the button said', async () => {
		const who = await account({ subscriptionCredits: 4, freeImportPages: 4 });
		const freeGone = () =>
			db.update(userBilling).set({ freeImportPages: 0 }).where(eq(userBilling.userId, who.userId));
		const shown = await preview(who, vault(12));
		expect(shown.short!.part).toEqual({ pages: 6, credits: 4 });

		// Another import takes the free pages: the same credits now read two.
		await freeGone();
		expect(await press(who, shown)).toMatchObject({
			ok: false,
			error:
				'Only 2 pages can be read now, fewer than the button said, so nothing was started. Press again to accept it.'
		});
		expect(read).toEqual([]);

		const jobId = await started(who, await preview(who, vault(12)));
		await settled(jobId);
		await db
			.update(userBilling)
			.set({ subscriptionCredits: 4, freeImportPages: 4 })
			.where(eq(userBilling.userId, who.userId));
		const drawn = await offer(who, jobId);
		expect(drawn.short!.part).toEqual({ pages: 6, credits: 4 });
		await freeGone();
		read = [];
		expect(await goOn(who, jobId, { drawn })).toMatchObject({ status: 409 });
		expect((await getImportJob(db, jobId)).status).toBe('stopped_at_ceiling');
		expect(read).toEqual([]);
	});

	it('reads no file a later import has read, and marks nothing gone', async () => {
		const who = await account({ subscriptionCredits: 4, freeImportPages: 0 });
		const notes = { 'n001.md': 'One.\n', 'n002.md': 'Two.\n' };
		const older = await started(
			who,
			await preview(who, vault({ ...notes, 'n003.md': 'Three.\n', 'n004.md': 'Four.\n' }))
		);
		await settled(older);

		// The GM edits a waiting note, drops another, adds one, and imports again.
		await db
			.update(userBilling)
			.set({ subscriptionCredits: 100 })
			.where(eq(userBilling.userId, who.userId));
		const later = vault({ ...notes, 'n003.md': 'Three, rewritten.\n', 'n005.md': 'Five.\n' });
		expect((await settled(await started(who, await preview(who, later)))).status).toBe('finished');
		const [made] = await db
			.insert(entity)
			.values({
				universeId: who.universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'Five',
				slug: 'five'
			})
			.returning();
		await recordEntitySourceRef(db, {
			entityId: made!.id,
			sourceSystem: 'obsidian',
			externalId: 'n005.md',
			sourceUrl: null,
			contentHash: 'of the later one',
			lastImportJobId: null
		});

		read = [];
		expect(await goOn(who, older)).toEqual({ resumed: true });
		const job = await settled(older);
		expect(job.status).toBe('finished');
		expect(read).toEqual(['n004.md']);
		expect(job.note).toMatchObject({ readSince: { path: 'n003.md', count: 1 } });
		const refs = await db
			.select()
			.from(entitySourceRef)
			.where(eq(entitySourceRef.universeId, who.universeId));
		expect(refs.map((ref) => ref.missingInSource)).toEqual([false]);
		// Two, then the two the later import read, then the one it did not hold.
		expect((await charges(who)).credits).toBe(10);
	});

	it('passes over a document the plan never covers, and reads the rest', async () => {
		// 51 pages: 102 credits, and the free plan gives 100 a month.
		const huge = 'word '.repeat(102_000);
		const files = { 'n001.md': 'One.\n', 'n002.md': huge, 'n003.md': 'Three.\n' };

		const free = await account();
		expect((await preview(free, vault(files))).short).toBeNull();

		const who = await account({ subscriptionCredits: 2, freeImportPages: 0 });
		const shown = await preview(who, vault(files));
		expect(shown.short).toMatchObject({
			part: { pages: 1, credits: 2 },
			waiting: { documents: 1, pages: 1 },
			passed: ['n002.md']
		});
		const jobId = await started(who, shown);
		const first = await settled(jobId);
		expect(first.note).toMatchObject({
			kind: 'waiting',
			documents: 1,
			passedOver: { path: 'n002.md', count: 1 }
		});

		await newMonth(who);
		expect(await offer(who, jobId)).toMatchObject({
			credits: 2,
			short: { part: { pages: 1 }, waiting: { documents: 0 }, passed: ['n002.md'] }
		});
		read = [];
		expect(await goOn(who, jobId)).toEqual({ resumed: true });
		const done = await settled(jobId);
		expect(done.status).toBe('finished');
		expect(done.note).toMatchObject({ passedOver: { path: 'n002.md', count: 1 } });
		expect(read).toEqual(['n003.md']);
		expect(await charges(who)).toEqual({ count: 2, keys: 2, credits: 4 });
	});

	it('does not let two imports take the same credits', async () => {
		const who = await account({ subscriptionCredits: 14, freeImportPages: 0 });
		const other = { userId: who.userId, universeId: await world(who.userId) };
		const notes = (from: number) =>
			vault(
				Object.fromEntries(
					Array.from({ length: 10 }, (_, i) => [noteName(from + i), `Text ${from + i}.\n`])
				)
			);
		// Both offered the same 7 pages before either was pressed.
		const [one, two] = [await preview(who, notes(1)), await preview(other, notes(101))];
		expect([one.short?.part?.pages, two.short?.part?.pages]).toEqual([7, 7]);
		const { promise, resolve } = Promise.withResolvers<void>();
		gate = promise;
		const first = await started(who, one);

		// Offered while the first holds them: there is nothing left to take.
		expect((await preview(other, notes(201))).short).toMatchObject({
			creditsLeft: 0,
			part: null
		});
		const second = await press(other, two);
		resolve();
		expect((await settled(first)).status).toBe('stopped_at_ceiling');
		if (second.ok) await settled(second.jobId);
		expect(read).toHaveLength(7);
		expect(await charges(who)).toEqual({ count: 7, keys: 7, credits: 14 });
		expect((await getBalance(db, who.userId)).totalCredits).toBe(0);
	});

	it('reads nothing twice when the vault is imported again while some of it waits', async () => {
		const who = await account();
		const file = vault(300);
		const jobId = await started(who, await preview(who, file));
		await settled(jobId);

		await newMonth(who);
		const again = await preview(who, file);
		expect(again).toMatchObject({ unchangedCount: 250, pages: 50, short: null });
		read = [];
		expect((await settled(await started(who, again))).status).toBe('finished');
		expect(read).toHaveLength(50);

		// The first job finds every page read, and finishes for nothing.
		read = [];
		expect(await goOn(who, jobId, { partial: false })).toEqual({ resumed: true });
		expect((await settled(jobId)).status).toBe('finished');
		expect(read).toEqual([]);
		expect(await charges(who)).toEqual({ count: 300, keys: 300, credits: 200 });
	});
});
