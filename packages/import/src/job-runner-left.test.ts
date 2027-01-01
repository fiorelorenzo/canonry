/**
 * LOR-2093: what an import does not carry is said. The passages of a document that no card holds
 * are kept on the job for the GM, and reading to the end changes nothing of what a document costs.
 */
import { randomUUID } from 'node:crypto';
import { closeDb, eq, getImportJob, ImportLeaseLostError, priceOf, type Db } from '@canonry/db';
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
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GatewayDriver, type ImportModel } from './gateway-driver.js';
import { InMemoryImageStore } from './images.js';
import { admitAndCreateImportJob, ImportJobRunner, importJobLeftPassages } from './job-runner.js';
import { parseOutcomeNote } from './outcome-note.js';
import { loadBuiltinPlaybook } from './playbook.js';
import { InMemorySourceReader } from './sources.js';
import { openTestDb, TEST_CONCURRENCY_LIMIT } from './test-db.js';

const FIRST = 'A band of thieves works the roads around Greyhollow.';
const SECOND = 'Their leader is Ysra Vane, who is really the duchess.';

interface Proposed {
	name: string;
	summary: string;
}

const THIEVES: Proposed = {
	name: 'Band of thieves',
	summary: 'They work the roads around Greyhollow.'
};

describe('what an import does not carry is said (LOR-2093)', () => {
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

	async function world() {
		const userId = `import-left-${randomUUID().slice(0, 8)}`;
		userIds.push(userId);
		await db.insert(user).values({
			id: userId,
			name: 'Import',
			email: `${userId}@canonry.invalid`,
			emailVerified: true
		});
		await db.insert(userBilling).values({ userId, subscriptionCredits: 100, freeImportPages: 0 });
		const [row] = await db
			.insert(universe)
			.values({
				ownerUserId: userId,
				name: 'Left',
				slug: `left-${randomUUID().slice(0, 8)}`,
				kind: 'homebrew'
			})
			.returning();
		return { userId, universeId: row!.id };
	}

	/** A model that answers each call with the next turn: what to propose, after which it says
	 * the page is done. A turn of `null` waits until the run is stopped, one of `cancel` is the
	 * GM cancelling the job under the call. */
	function model(turns: (Proposed[] | null | 'cancel')[], cancel: () => Promise<unknown>) {
		let call = 0;
		return new MockLanguageModelV4({
			provider: 'test',
			modelId: 'test',
			doGenerate: async ({ abortSignal, prompt }) => {
				const turn = call < turns.length ? turns[call]! : [];
				call += 1;
				if (turn === 'cancel') await cancel();
				if (turn === null) {
					await new Promise((_, reject) =>
						abortSignal!.addEventListener('abort', () => reject(abortSignal!.reason))
					);
				}
				const documentId = /id \\?"(doc-\d+)/.exec(JSON.stringify(prompt))![1]!;
				const calls = [
					...(Array.isArray(turn) ? turn : []).map(({ name, summary }, at) => ({
						toolName: 'entity_propose',
						input: {
							localId: `e${call}-${at}`,
							type: 'character',
							name,
							aliases: [],
							summary,
							sourceRef: { documentId },
							evidenceSpan: { start: 0, end: 20 }
						}
					})),
					{ toolName: 'job_finish', input: { outcome: 'completed', summary: '' } }
				];
				return {
					content: calls.map(({ toolName, input }, at) => ({
						type: 'tool-call' as const,
						toolCallId: `${call}-${at}`,
						toolName,
						input: JSON.stringify(input)
					})),
					finishReason: { unified: 'tool-calls' as const, raw: undefined },
					usage: {
						inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
						outputTokens: { total: 5, text: 5, reasoning: undefined }
					},
					warnings: []
				};
			}
		});
	}

	async function run(
		at: { userId: string; universeId: string },
		text: string | string[],
		turns: (Proposed[] | null | 'cancel')[],
		timeoutMs = 30_000,
		before?: (jobId: string) => Promise<unknown>
	) {
		let jobId = '';
		const languageModel = model(turns, () =>
			db.update(importJob).set({ status: 'cancelled' }).where(eq(importJob.id, jobId))
		);
		const resolved: ImportModel = {
			languageModel,
			provider: 'test',
			modelId: 'test',
			params: { pricePerInputMTok: 1, pricePerOutputMTok: 2, creditsPerEur: 100 }
		};
		const playbook = await loadBuiltinPlaybook('generic');
		const pages = typeof text === 'string' ? [text] : text;
		const paths = pages.map((_, index) => `notes/${index === 0 ? 'thieves' : `page-${index}`}.md`);
		({ jobId } = await admitAndCreateImportJob(db, {
			universeId: at.universeId,
			createdBy: at.userId,
			sourceType: 'obsidian',
			playbook: playbook.id,
			playbookVersion: playbook.version,
			artefactPath: 'test-fixture://left',
			artefactBytes: 0,
			artefactSha256: 'd'.repeat(64),
			documentCount: pages.length,
			budgetCredits: 1000,
			estimate: { documentCount: pages.length, estimatedMinutes: 1, estimatedCredits: 0 },
			concurrencyLimit: TEST_CONCURRENCY_LIMIT
		}));
		await db.update(importJob).set({ leaseHolder: 'test' }).where(eq(importJob.id, jobId));
		await before?.(jobId);
		const running = new ImportJobRunner().run({
			db,
			dbJobId: jobId,
			universeId: at.universeId,
			sourceSystem: 'obsidian',
			userId: at.userId,
			playbook,
			documents: paths.map((sourcePath, index) => ({ id: `doc-${index + 1}`, sourcePath })),
			sources: new InMemorySourceReader({
				files: Object.fromEntries(paths.map((path, index) => [path, pages[index]!]))
			}),
			leaseHolder: 'test',
			images: new InMemoryImageStore(),
			similarity: () => 0,
			thresholds: { matchAbove: 0.85, newBelow: 0.5 },
			embedRelationLabel: async (texts) => texts.map(() => [0, 0, 0]),
			timeoutMs,
			budget: { maxCredits: 1000 },
			// The question of what gives a plot away would take a scripted turn.
			driver: Object.assign(
				new GatewayDriver({
					gateway: (wrapped) => wrapped,
					models: { resolve: async () => resolved },
					// One page after another, so that a turn belongs to a known page.
					parallel: 1
				}),
				{ plotSentences: undefined }
			)
		});
		if (turns.includes('cancel')) await expect(running).rejects.toThrow(ImportLeaseLostError);
		else await running;
		const job = await getImportJob(db, jobId);
		const cards = await db
			.select({ patch: proposal.patch })
			.from(proposal)
			.innerJoin(proposalPlan, eq(proposalPlan.id, proposal.planId))
			.where(eq(proposalPlan.importJobId, jobId));
		const charges = (
			await db.select().from(creditTransaction).where(eq(creditTransaction.userId, at.userId))
		).filter((row) => row.credits < 0);
		return {
			calls: languageModel.doGenerateCalls.length,
			left: importJobLeftPassages(job.checkpoint),
			note: parseOutcomeNote(job.outcomeNote),
			cards: cards.map(({ patch }) => (patch as { name: string }).name).sort(),
			charges: charges.length
		};
	}

	it('lists the sentence of a note that no card carries, after asking for it once', async () => {
		const result = await run(await world(), `${FIRST} ${SECOND}`, [[THIEVES], []]);

		expect(result.calls).toBe(2);
		expect(result.left).toEqual([
			{
				id: 'doc-1',
				title: 'thieves',
				file: 'notes/thieves.md',
				passages: [{ text: SECOND }],
				more: 0,
				entryIds: []
			}
		]);
		expect(result.note).toMatchObject({ uncarried: { path: 'notes/thieves.md', count: 1 } });
		expect(result.charges).toBe(1);
	});

	it('lists nothing once the second sentence is on a card, and charges the page once', async () => {
		const result = await run(await world(), `${FIRST} ${SECOND}`, [
			[THIEVES],
			[{ name: 'Ysra Vane', summary: 'Leads the band of thieves; really the duchess.' }]
		]);

		expect(result.cards).toEqual(['Band of thieves', 'Ysra Vane']);
		expect(result.left).toEqual([]);
		expect(result.note).not.toHaveProperty('uncarried');
		expect(result.charges).toBe(1);
	});

	it('reads an unchanged file no more, proposing and listing nothing', async () => {
		const at = await world();
		await run(at, `${FIRST} ${SECOND}`, [[THIEVES], []]);

		const again = await run(at, `${FIRST} ${SECOND}`, [[THIEVES], []]);

		expect(again.calls).toBe(0);
		expect(again.cards).toEqual([]);
		expect(again.left).toEqual([]);
		expect(again.charges).toBe(1);
	});

	it('lists the passage of a proposal a guard turned away', async () => {
		const text = 'The marsh road runs east to [[Cairnmouth]].';
		const result = await run(await world(), text, [
			[
				{ name: 'The marsh road', summary: 'The marsh road runs east.' },
				{ name: 'Cairnmouth', summary: 'Referenced in passing.' }
			],
			[]
		]);

		expect(result.cards).toEqual(['The marsh road']);
		expect(result.left.flatMap((page) => page.passages)).toEqual([
			{ text: 'The marsh road runs east to Cairnmouth.' }
		]);
	});

	it('marks a passage players do not see', async () => {
		const text = `${FIRST}\n\n:::gmnote\n${SECOND}\n:::`;
		const result = await run(await world(), text, [[THIEVES], [], []]);

		expect(result.left.flatMap((page) => page.passages)).toEqual([{ text: SECOND, gm: true }]);
	});

	it('leaves off a page what the card of another page says', async () => {
		const result = await run(
			await world(),
			['The mill of Harrowgate burned last spring.', `${FIRST} ${SECOND}`],
			[
				[{ name: 'Harrowgate mill', summary: 'It burned last spring.' }],
				[THIEVES, { name: 'Ysra Vane', summary: 'Their leader, really the duchess.' }]
			]
		);
		const retold = await run(
			await world(),
			[SECOND, 'Notes on Ysra Vane and the duchess.'],
			[
				[{ name: 'The thieves', summary: 'They have a leader.' }],
				[],
				[{ name: 'Ysra Vane', summary: 'Their leader is really the duchess.' }]
			]
		);

		expect(result.left).toEqual([]);
		expect(retold.left.flatMap((page) => page.passages)).toEqual([]);
		expect(retold.note).not.toHaveProperty('uncarried');
	});

	it('still lists and charges what it wrote of a page before the GM cancelled', async () => {
		const result = await run(
			await world(),
			[`${FIRST} ${SECOND}`, 'The mill of Harrowgate burned last spring.'],
			[[THIEVES], [], 'cancel']
		);

		expect(result.cards).toEqual(['Band of thieves']);
		expect(result.left.flatMap((page) => page.passages)).toEqual([{ text: SECOND }]);
		// The cancelled page was with a model, so both are charged, as before.
		expect(result.charges).toBe(2);
	});

	it('keeps and charges a document that ran out of time while asked for more', async () => {
		const result = await run(await world(), `${FIRST} ${SECOND}`, [[THIEVES], null], 1500);

		expect(result.cards).toEqual(['Band of thieves']);
		expect(result.charges).toBe(1);
		expect(result.left.flatMap((page) => page.passages)).toEqual([{ text: SECOND }]);
	});

	it('saves a list another page shortened past what is shown', async () => {
		const names = 'Aldo Bruna Carlo Dina Elio Fosca Gino Ilda Lapo Mira Nilo Olga Piero Rina'.split(
			' '
		);
		const long = names.map((name) => `The ferry landing is watched by ${name} at dusk.`);

		const result = await run(
			await world(),
			[long.join(' '), 'Rina has a boat moored nearby.'],
			[[THIEVES], [], [{ name: 'Rina', summary: 'The ferry landing is watched by Rina at dusk.' }]]
		);

		const [page] = result.left;
		expect(page!.passages).toHaveLength(12);
		expect(page!.more).toBe(1);
	});

	it('keeps in a continued job’s note what an earlier run of it listed', async () => {
		const left = { title: 'thieves', path: 'notes/thieves.md', passages: [{ text: SECOND }] };
		const result = await run(
			await world(),
			[`${FIRST} ${SECOND}`, 'The mill of Harrowgate burned last spring.'],
			[[{ name: 'Harrowgate mill', summary: 'It burned last spring.' }]],
			30_000,
			(jobId) =>
				db
					.update(importJob)
					.set({
						checkpoint: {
							documents: { 'doc-1': { status: 'finished', left: { ...left, more: 0 } } }
						}
					})
					.where(eq(importJob.id, jobId))
		);

		expect(result.note).toMatchObject({ uncarried: { path: 'notes/thieves.md', count: 1 } });
	});

	it('says of a page it cannot check that it did not', async () => {
		const result = await run(
			await world(),
			'Der Müller ist nicht mehr in dem Dorf, und die Mühle ist mit dem Haus verbrannt.',
			[[{ name: 'Der Müller', summary: 'Er ist fort.' }]]
		);

		expect(result.calls).toBe(1);
		expect(result.left).toEqual([]);
		expect(result.note).toMatchObject({ unlisted: { path: 'notes/thieves.md', count: 1 } });
	});
});
