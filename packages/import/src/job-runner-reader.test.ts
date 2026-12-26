/**
 * LOR-1983: the upload is read in another process, and that process can fail between the
 * model's reading of a document and the writing of its cards, or under the model, where its
 * error goes back to the model. No card may then be written on a file taken for empty or for
 * hiding nothing, and the document is not remembered as read.
 */
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { zipSync, strToU8 } from 'fflate';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { closeDb, eq, getImportJob, type Db } from '@canonry/db';
import { proposal as proposalTable, universe, user } from '@canonry/db/schema';
import type { ImportDriver, JobEvent } from './driver.js';
import { GatewayDriver } from './gateway-driver.js';
import { InMemoryImageStore } from './images.js';
import { admitAndCreateImportJob, ImportJobRunner } from './job-runner.js';
import { loadBuiltinPlaybook } from './playbook.js';
import {
	openUploadReader,
	UploadReaderCrashedError,
	UploadReaderStartError,
	type UploadReader
} from './reader-process.js';
import { openTestDb, TEST_CONCURRENCY_LIMIT } from './test-db.js';

const fixture = (name: string) =>
	fileURLToPath(new URL(`../test/fixtures/reader/${name}`, import.meta.url));

const NOTE = 'Mill Row is a street of mills.';

describe('a reader that fails during an import (LOR-1983)', () => {
	let db: Db;

	beforeAll(() => {
		db = openTestDb();
	});

	afterAll(async () => {
		vi.unstubAllEnvs();
		await closeDb(db);
	});

	/** A model that reads its document, lets `between` happen, and proposes one entry. */
	function reads(reader: UploadReader, between: () => Promise<unknown>): ImportDriver {
		return {
			cancel: () => {},
			startJob(running) {
				async function* events(): AsyncGenerator<JobEvent> {
					for (const document of running.documents) {
						await reader.read(document.sourcePath);
						await between();
						const event = { jobId: running.id, documentId: document.id, step: 1 };
						yield {
							...event,
							type: 'proposal',
							proposal: {
								kind: 'entity',
								payload: {
									localId: 'mill-row',
									type: 'place',
									name: 'Mill Row',
									aliases: [],
									summary: 'A street of mills.',
									language: 'en',
									sourceRef: { documentId: document.id, path: document.sourcePath },
									evidenceSpan: { start: 0, end: 8 },
									images: []
								}
							}
						};
						yield {
							...event,
							type: 'progress',
							status: 'finished',
							entityCount: 1,
							relationCount: 0,
							detail: ''
						};
					}
				}
				return Object.assign(events(), { jobId: running.id });
			}
		};
	}

	/** A model that asks for a file that ends the reader, is told so, and finishes all the same. */
	function carriesOn(): ImportDriver {
		const call = (toolName: string, input: unknown) => ({
			content: [
				{
					type: 'tool-call' as const,
					toolCallId: toolName,
					toolName,
					input: JSON.stringify(input)
				}
			],
			finishReason: { unified: 'tool-calls' as const, raw: undefined },
			usage: {
				inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
				outputTokens: { total: 5, text: 5, reasoning: undefined }
			},
			warnings: []
		});
		const model = new MockLanguageModelV4({
			doGenerate: [
				call('source_read', { path: 'crash.md' }),
				call('job_finish', { outcome: 'completed', summary: '' })
			]
		});
		return new GatewayDriver({
			gateway: (wrapped) => wrapped,
			models: {
				resolve: async () => ({
					languageModel: model,
					provider: 'test',
					modelId: 'test',
					params: { pricePerInputMTok: 1, pricePerOutputMTok: 2, creditsPerEur: 100 }
				})
			}
		});
	}

	/** One job over one note, run with a real reader whose process is the faulty one. */
	async function run(path: string, driving: (reader: UploadReader) => ImportDriver) {
		const userId = `i1983-${randomUUID().slice(0, 8)}`;
		await db
			.insert(user)
			.values({ id: userId, name: 'GM', email: `${userId}@canonry.invalid`, emailVerified: true });
		const [world] = await db
			.insert(universe)
			.values({ ownerUserId: userId, name: 'W', slug: userId, kind: 'homebrew' })
			.returning();
		const playbook = await loadBuiltinPlaybook('obsidian');
		const { jobId } = await admitAndCreateImportJob(db, {
			universeId: world!.id,
			createdBy: userId,
			sourceType: 'obsidian',
			playbook: playbook.id,
			playbookVersion: playbook.version,
			artefactPath: 'test-fixture://reader',
			artefactBytes: 0,
			artefactSha256: 'r'.repeat(64),
			documentCount: 1,
			budgetCredits: 1000,
			estimate: { documentCount: 1, estimatedMinutes: 1, estimatedCredits: 0 },
			concurrencyLimit: TEST_CONCURRENCY_LIMIT
		});
		vi.stubEnv('UPLOAD_READER_ENTRY', fixture('faulty-reader.mjs'));
		const reader = await openUploadReader(
			zipSync({ [path]: strToU8(NOTE), 'crash.md': strToU8('x') }),
			'export.zip'
		);
		const result = new ImportJobRunner().run({
			db,
			dbJobId: jobId,
			universeId: world!.id,
			sourceSystem: 'obsidian',
			userId: null,
			playbook,
			documents: [{ id: 'doc-1', sourcePath: path }],
			sources: reader,
			images: new InMemoryImageStore(),
			driver: driving(reader),
			similarity: () => 0,
			thresholds: { matchAbove: 0.85, newBelow: 0.5 },
			embedRelationLabel: async (texts) => texts.map(() => [0, 0, 0]),
			timeoutMs: 30_000,
			budget: { maxCredits: 1000 }
		});
		const written = async () => ({
			cards: (await db.select().from(proposalTable).where(eq(proposalTable.universeId, world!.id)))
				.length,
			checkpoint: (await getImportJob(db, jobId)).checkpoint
		});
		return { result: result.finally(() => reader.close()), written };
	}

	it('writes no card when the reader exits reading the file again', async () => {
		const { result, written } = await run('exits-on-third.md', (reader) =>
			reads(reader, async () => {})
		);

		await expect(result).rejects.toThrow(UploadReaderCrashedError);
		expect(await written()).toMatchObject({ cards: 0 });
	}, 60_000);

	it('writes no card when the reader cannot be started again', async () => {
		const { result, written } = await run('note.md', (reader) =>
			reads(reader, async () => {
				const pid = Number((await reader.read('pid.txt')).content);
				process.kill(pid, 'SIGKILL');
				await expect.poll(() => isAlive(pid), { timeout: 5000 }).toBe(false);
				vi.stubEnv('UPLOAD_READER_ENTRY', fixture('gone.mjs'));
			})
		);

		await expect(result).rejects.toThrow(UploadReaderStartError);
		expect(await written()).toMatchObject({ cards: 0 });
	}, 60_000);

	it('takes a failure the model was told of for a document not read', async () => {
		const { result, written } = await run('note.md', () => carriesOn());

		expect((await result).documents).toMatchObject([{ status: 'failed', proposalsCreated: 0 }]);
		const { cards, checkpoint } = await written();
		expect(cards).toBe(0);
		expect(JSON.stringify(checkpoint)).not.toContain('"hash"');
	}, 60_000);
});

function isAlive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}
