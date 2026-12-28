/**
 * LOR-2093: a job stopped by the GM, or by generation being switched off, under a page that is
 * asked for more is stopped as under a page being read: nothing of the page is written, and it is
 * charged as main charges it. Only the job's own clock and ceiling keep what was read. The upload
 * is read by the real reader, which a GM's cancel closes (`cancelImportRun`).
 */
import { randomUUID } from 'node:crypto';
import {
	closeDb,
	eq,
	getImportJob,
	importChargeKey,
	priceOf,
	settleImportJob,
	type Db
} from '@canonry/db';
import {
	creditTransaction,
	importJob,
	proposal,
	proposalPlan,
	universe,
	user,
	userBilling
} from '@canonry/db/schema';
import { MockLanguageModelV4 } from 'ai/test';
import { strToU8, zipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GatewayDriver, type ImportModel } from './gateway-driver.js';
import { InMemoryImageStore } from './images.js';
import { admitAndCreateImportJob, ImportJobRunner } from './job-runner.js';
import { loadBuiltinPlaybook, type LoadedPlaybook } from './playbook.js';
import { openUploadReader } from './reader-process.js';
import { openTestDb, TEST_CONCURRENCY_LIMIT } from './test-db.js';

/** The second page has a sentence its first card does not say, which is what is asked for. */
const PAGES = [
	{
		text: 'A band of thieves works the roads around Greyhollow.',
		card: { name: 'Band of thieves', summary: 'They work the roads around Greyhollow.' }
	},
	{
		text: 'The ferry of Cairnmouth crosses at dawn. Ysra is really the duchess.',
		card: { name: 'Cairnmouth ferry', summary: 'The ferry crosses at dawn.' }
	},
	{
		text: 'The mill of Harrowgate burned last spring.',
		card: { name: 'Harrowgate mill', summary: 'It burned last spring.' }
	}
];

interface Job {
	userId: string;
	universeId: string;
	jobId: string;
	playbook: LoadedPlaybook;
}

/** What one call answers: the page's card, that the page is done, both, or neither. */
interface Turn {
	propose?: boolean;
	finish?: boolean;
	/** Before answering. */
	first?: () => Promise<unknown>;
	inputTokens?: number;
}

describe('a job stopped under a page (LOR-2093)', () => {
	let db: Db;
	const userIds: string[] = [];

	beforeAll(async () => {
		db = openTestDb();
		await priceOf(db, 'import.document');
	});

	afterAll(async () => {
		for (const id of userIds) await db.delete(user).where(eq(user.id, id));
		await closeDb(db);
	});

	async function job(pages: number): Promise<Job> {
		const userId = `import-stopped-${randomUUID().slice(0, 8)}`;
		userIds.push(userId);
		await db.insert(user).values({
			id: userId,
			name: 'Import',
			email: `${userId}@canonry.invalid`,
			emailVerified: true
		});
		await db.insert(userBilling).values({ userId, subscriptionCredits: 100, freeImportPages: 0 });
		const [world] = await db
			.insert(universe)
			.values({
				ownerUserId: userId,
				name: 'Stopped',
				slug: `stopped-${randomUUID().slice(0, 8)}`,
				kind: 'homebrew'
			})
			.returning();
		const playbook = await loadBuiltinPlaybook('generic');
		const { jobId } = await admitAndCreateImportJob(db, {
			universeId: world!.id,
			createdBy: userId,
			sourceType: 'obsidian',
			playbook: playbook.id,
			playbookVersion: playbook.version,
			artefactPath: 'test-fixture://stopped',
			artefactBytes: 0,
			artefactSha256: 'e'.repeat(64),
			documentCount: pages,
			budgetCredits: 1000,
			estimate: { documentCount: pages, estimatedMinutes: 1, estimatedCredits: 0 },
			concurrencyLimit: TEST_CONCURRENCY_LIMIT
		});
		await db.update(importJob).set({ leaseHolder: 'test' }).where(eq(importJob.id, jobId));
		return { userId, universeId: world!.id, jobId, playbook };
	}

	/** Runs the job over its pages, answering each page's calls with its turns in order. */
	async function run(
		at: Job,
		turns: Turn[][],
		options: {
			parallel?: number;
			timeoutMs?: number;
			driver?: (driver: GatewayDriver) => void;
			/** Told what the GM's cancel has in hand. */
			cancel?: (cancel: () => Promise<void>) => void;
		} = {}
	) {
		const calls = turns.map(() => 0);
		const errors: string[] = [];
		const model = new MockLanguageModelV4({
			provider: 'test',
			modelId: 'test',
			doGenerate: async ({ abortSignal, prompt }) => {
				const documentId = /id \\?"(doc-\d+)/.exec(JSON.stringify(prompt))![1]!;
				const page = Number(documentId.slice(4)) - 1;
				const turn = turns[page]![calls[page]!] ?? { finish: true };
				calls[page]! += 1;
				await turn.first?.();
				if (!turn.propose && !turn.finish && !turn.inputTokens) {
					await new Promise((_, reject) =>
						abortSignal!.addEventListener('abort', () => reject(abortSignal!.reason))
					);
				}
				const asked = [
					...(turn.propose
						? [
								{
									toolName: 'entity_propose',
									input: {
										localId: 'e1',
										type: 'character',
										aliases: [],
										...PAGES[page]!.card,
										sourceRef: { documentId },
										evidenceSpan: { start: 0, end: 20 },
										images: []
									}
								}
							]
						: []),
					turn.finish
						? { toolName: 'job_finish', input: { outcome: 'completed', summary: '' } }
						: { toolName: 'checkpoint', input: { note: `call ${calls[page]}` } }
				];
				const inputTokens = turn.inputTokens ?? 10;
				return {
					content: asked.map(({ toolName, input }, index) => ({
						type: 'tool-call' as const,
						toolCallId: `${documentId}-${calls[page]}-${index}`,
						toolName,
						input: JSON.stringify(input)
					})),
					finishReason: { unified: 'tool-calls' as const, raw: undefined },
					usage: {
						inputTokens: {
							total: inputTokens,
							noCache: inputTokens,
							cacheRead: undefined,
							cacheWrite: undefined
						},
						outputTokens: { total: 5, text: 5, reasoning: undefined }
					},
					warnings: []
				};
			}
		});
		const resolved: ImportModel = {
			languageModel: model,
			provider: 'test',
			modelId: 'test',
			params: { pricePerInputMTok: 1, pricePerOutputMTok: 2, creditsPerEur: 100 }
		};
		// Neither question a finished page brings, which would take turns of their own.
		const driver = Object.assign(
			new GatewayDriver({
				gateway: (wrapped) => wrapped,
				models: { resolve: async () => resolved },
				parallel: options.parallel ?? 1
			}),
			{ plotSentences: undefined, newStatements: undefined }
		);
		const pages = PAGES.slice(0, turns.length);
		const paths = pages.map((_, index) => `notes/page-${index + 1}.md`);
		const upload = new AbortController();
		const sources = await openUploadReader(
			zipSync(Object.fromEntries(paths.map((path, index) => [path, strToU8(pages[index]!.text)]))),
			'export.zip',
			{ signal: upload.signal }
		);
		const runner = new ImportJobRunner();
		let cancelled = false;
		options.cancel?.(async () => {
			cancelled = true;
			await settleImportJob(db, at.jobId, {
				status: 'cancelled',
				outcomeNote: '',
				proposalsEmitted: 0
			});
			runner.cancel(driver, at.jobId);
			upload.abort();
		});
		try {
			await runner.run({
				db,
				dbJobId: at.jobId,
				universeId: at.universeId,
				sourceSystem: 'obsidian',
				userId: at.userId,
				playbook: at.playbook,
				documents: paths.map((sourcePath, index) => ({ id: `doc-${index + 1}`, sourcePath })),
				sources,
				leaseHolder: 'test',
				images: new InMemoryImageStore(),
				similarity: () => 0,
				thresholds: { matchAbove: 0.85, newBelow: 0.5 },
				embedRelationLabel: async (texts) => texts.map(() => [0]),
				timeoutMs: options.timeoutMs ?? 30_000,
				budget: { maxCredits: 1000 },
				driver
			});
		} catch (error) {
			// A cancelled run ends as it may (`startImportRun`): its job is settled already.
			if (!cancelled) throw error;
			errors.push(error instanceof Error ? error.name : String(error));
		} finally {
			sources.close();
		}
		const done = await getImportJob(db, at.jobId);
		const cards = await db
			.select({ patch: proposal.patch })
			.from(proposal)
			.innerJoin(proposalPlan, eq(proposalPlan.id, proposal.planId))
			.where(eq(proposalPlan.importJobId, at.jobId));
		const keys = (
			await db.select().from(creditTransaction).where(eq(creditTransaction.userId, at.userId))
		)
			.filter((row) => row.credits < 0)
			.map((row) => row.idempotencyKey);
		// The runner's own checkpoint, as it keeps it.
		const checkpoint = done.checkpoint as {
			documents?: Record<string, { status: string }>;
		} | null;
		if (process.env.STOP_REPORT) console.log('STOP', errors.join(','));
		return {
			status: done.status,
			cards: cards
				.map(({ patch }) =>
					patch && typeof patch === 'object' && 'name' in patch ? String(patch.name) : ''
				)
				.sort(),
			charged: paths
				.map((_, index) => `doc-${index + 1}`)
				.filter((id) => keys.includes(importChargeKey(at.jobId, id))),
			/** What a continued job would not read again. */
			read: Object.entries(checkpoint?.documents ?? {})
				.filter(([, document]) => document.status === 'finished')
				.map(([id]) => id)
		};
	}

	const DONE: Turn = { propose: true, finish: true };

	/** A first page read and written, a second stopped under its second call, and a third. */
	async function stoppedUnderSecond(
		stop: 'cancel' | 'off',
		where: 'mid-reading' | 'extra question',
		parallel: number
	) {
		const at = await job(3);
		let cancel = async () => {};
		let thirdAnswered = () => {};
		const third = new Promise<void>((resolve) => (thirdAnswered = resolve));
		const first: Turn = { propose: true, finish: where === 'extra question' };
		const under: Turn = {
			finish: true,
			first: async () => {
				// With a page read ahead, the stop comes once that page has been answered.
				if (parallel > 1) await third;
				if (stop === 'cancel') await cancel();
				else {
					await db.update(universe).set({ aiEnabled: false }).where(eq(universe.id, at.universeId));
				}
			}
		};
		return run(at, [[DONE], [first, under], [{ ...DONE, first: async () => thirdAnswered() }]], {
			parallel,
			cancel: (given) => (cancel = given)
		});
	}

	describe.each(['mid-reading', 'extra question'] as const)('%s', (where) => {
		it.each([
			['cancel', 1, 'cancelled'],
			['cancel', 2, 'cancelled'],
			['off', 1, 'stopped_at_ceiling'],
			['off', 2, 'stopped_at_ceiling']
		] as const)('%s, %i read at once', async (stop, parallel, status) => {
			expect(await stoppedUnderSecond(stop, where, parallel)).toEqual({
				status,
				cards: ['Band of thieves'],
				charged: ['doc-1', 'doc-2'],
				read: ['doc-1']
			});
		});
	});

	describe('extra question', () => {
		/** The second page's text, as the only one. */
		const only = async (under: Turn, timeoutMs?: number) => {
			const at = await job(2);
			return run(at, [[DONE], [DONE, under]], timeoutMs ? { timeoutMs } : {});
		};
		const WHOLE = {
			status: 'finished',
			cards: ['Band of thieves', 'Cairnmouth ferry'],
			charged: ['doc-1', 'doc-2'],
			read: ['doc-1', 'doc-2']
		};

		it('keeps the page read when the job runs out of time', { timeout: 60_000 }, async () => {
			// A call that answers nothing until it is aborted.
			const result = await only({}, 8000);

			expect(result).toMatchObject({
				cards: WHOLE.cards,
				charged: WHOLE.charged,
				read: WHOLE.read
			});
		});

		it('keeps the page read when the job reaches its ceiling', async () => {
			const result = await only({ inputTokens: 40_000_000 });

			expect(result).toMatchObject({
				cards: WHOLE.cards,
				charged: WHOLE.charged,
				read: WHOLE.read
			});
		});
	});
});
