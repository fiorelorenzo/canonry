/**
 * LOR-1972: a document a model read is charged once, whatever it proposed; its price is held
 * before it is read; and a run that could not be paid for reads nothing.
 */
import { randomUUID } from 'node:crypto';
import { zipSync } from 'fflate';
import {
	closeDb,
	createDb,
	eq,
	getBalance,
	getImportJob,
	importQuotaForUser,
	priceOf,
	resumeImportJob,
	settleImportJob,
	sql,
	type Db
} from '@canonry/db';
import {
	creditHold,
	creditTransaction,
	importJob,
	proposal,
	proposalPlan,
	universe,
	user,
	userBilling
} from '@canonry/db/schema';
import { ownKeyModel } from '@canonry/ai';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ImportDriver, JobEvent } from './driver.js';
import {
	acceptImportProposal,
	admitAndCreateImportJob,
	ImportJobRunner,
	importPagesToPay,
	quoteImport,
	type RunImportJobParams
} from './job-runner.js';
import { ArchiveSourceReader } from './archive.js';
import { countImportDocuments } from './file-history.js';
import { GatewayDriver } from './gateway-driver.js';
import { parseOutcomeNote } from './outcome-note.js';
import { loadBuiltinPlaybook } from './playbook.js';
import { InMemoryImageStore } from './images.js';
import { InMemorySourceReader } from './sources.js';
import { TEST_CONCURRENCY_LIMIT, TEST_DATABASE_URL } from './test-db.js';
import { textlessPdf } from './test-pdf.js';

// Read once, by the first call that asks: the operator's switch for a GM's own text keys.
process.env.BYO_TEXT_KEYS = 'on';

describe('what an import costs (LOR-1972)', () => {
	let db: Db;
	let price: number;
	const userIds: string[] = [];

	beforeAll(async () => {
		db = createDb(TEST_DATABASE_URL, { max: 4 });
		price = (await priceOf(db, 'import.document')).credits;
	});

	afterAll(async () => {
		for (const id of userIds) await db.delete(user).where(eq(user.id, id));
		await closeDb(db);
	});

	/** An account with `credits` and, when the test is about them, free imported pages. */
	async function account(credits: number, freeImportPages = 0): Promise<string> {
		const id = `import-charge-${randomUUID().slice(0, 8)}`;
		userIds.push(id);
		await db
			.insert(user)
			.values({ id, name: 'Import', email: `${id}@canonry.invalid`, emailVerified: true });
		await getBalance(db, id);
		await db
			.update(userBilling)
			.set({ subscriptionCredits: credits, purchasedCredits: 0, freeImportPages })
			.where(eq(userBilling.userId, id));
		return id;
	}

	async function job(
		userId: string,
		documentIds: string[],
		into?: string,
		texts: Record<string, string> = {}
	) {
		const universeId =
			into ??
			(
				await db
					.insert(universe)
					.values({
						ownerUserId: userId,
						name: 'Charged',
						slug: `charged-${randomUUID().slice(0, 8)}`,
						kind: 'homebrew'
					})
					.returning()
			)[0]!.id;
		const playbook = await loadBuiltinPlaybook('generic');
		const { jobId } = await admitAndCreateImportJob(db, {
			universeId,
			createdBy: userId,
			sourceType: 'obsidian',
			playbook: playbook.id,
			playbookVersion: playbook.version,
			artefactPath: 'test-fixture://charge',
			artefactBytes: 0,
			artefactSha256: 'c'.repeat(64),
			documentCount: documentIds.length,
			budgetCredits: 1000,
			estimate: { documentCount: documentIds.length, estimatedMinutes: 1, estimatedCredits: 0 },
			concurrencyLimit: TEST_CONCURRENCY_LIMIT
		});
		await db.update(importJob).set({ leaseHolder: 'first' }).where(eq(importJob.id, jobId));
		const params: Omit<RunImportJobParams, 'driver'> = {
			db,
			dbJobId: jobId,
			universeId,
			sourceSystem: 'obsidian',
			userId,
			playbook,
			documents: documentIds.map((id) => ({ id, sourcePath: `notes/${id}.md` })),
			sources: new InMemorySourceReader({
				files: Object.fromEntries(
					documentIds.map((id) => [`notes/${id}.md`, texts[id] ?? `Note ${id}.`])
				)
			}),
			images: new InMemoryImageStore(),
			similarity: () => 0,
			thresholds: { matchAbove: 0.85, newBelow: 0.5 },
			embedRelationLabel: async (texts) => texts.map(() => [0, 0, 0]),
			timeoutMs: 30_000,
			budget: { maxCredits: 1000 },
			leaseHolder: 'first'
		};
		return { jobId, params };
	}

	type End = Extract<JobEvent, { type: 'progress' }>['status'];

	/** A model reads each document and proposes nothing. */
	function reads(
		options: {
			status?: End;
			answered?: boolean;
			before?: () => Promise<void>;
			/** The pages of each document the model looks at. */
			looks?: number;
		} = {}
	): ImportDriver & { read: string[] } {
		const { status = 'finished', answered = true, before, looks = 0 } = options;
		const read: string[] = [];
		return {
			read,
			cancel: () => {},
			startJob(running) {
				async function* events(): AsyncGenerator<JobEvent> {
					for (const document of running.documents) {
						read.push(document.id);
						const event = { jobId: running.id, documentId: document.id, step: 1 };
						if (answered) {
							yield {
								...event,
								type: 'usage',
								purpose: 'cheap',
								provider: 'test-provider',
								modelId: 'test-model',
								inputTokens: 10,
								outputTokens: 1,
								credits: 0.01,
								costEur: 0.0001,
								ownKey: false,
								latencyMs: 1
							};
						}
						for (let page = 1; page <= looks; page++) {
							yield { ...event, type: 'page_looked', page };
						}
						await before?.();
						yield {
							...event,
							type: 'progress',
							status,
							entityCount: 0,
							relationCount: 0,
							detail: status === 'cancelled' ? 'cancelled mid-step' : ''
						};
					}
				}
				return Object.assign(events(), { jobId: running.id });
			}
		};
	}

	const charges = async (userId: string) =>
		(await db.select().from(creditTransaction).where(eq(creditTransaction.userId, userId))).map(
			(row) => (row.credits === 0 ? 0 : -row.credits)
		);
	const freeLeft = async (userId: string) => (await getBalance(db, userId)).freeImportPages;
	const spent = async (userId: string) =>
		(await charges(userId)).reduce((sum, credits) => sum + credits, 0);
	/** What the GM is quoted for a job not yet run. */
	async function quoted(userId: string, params: Omit<RunImportJobParams, 'driver'>) {
		const { documentPages } = await countImportDocuments(db, {
			universeId: params.universeId,
			sourceSystem: params.sourceSystem,
			playbook: params.playbook.id,
			sources: params.sources,
			documents: params.documents,
			reading: 'model'
		});
		const pages = Object.values(documentPages)
			.filter((document) => !document.unchanged)
			.reduce((sum, document) => sum + document.pages, 0);
		return quoteImport(db, { userId, pages });
	}
	const holds = (userId: string) =>
		db.select().from(creditHold).where(eq(creditHold.userId, userId));
	const left = async (userId: string) => (await getBalance(db, userId)).totalCredits;

	it('charges a document that proposed nothing, once', async () => {
		const userId = await account(10);
		const { params } = await job(userId, ['a']);
		await new ImportJobRunner().run({ ...params, driver: reads() });

		expect(await charges(userId)).toEqual([price]);
		expect(await left(userId)).toBeCloseTo(10 - price, 4);
		expect(await holds(userId)).toEqual([]);
	});

	it.each([
		['after an answer', true],
		['with the first call still in flight', false]
	])('charges a document the GM cancelled mid-read, %s', async (_name, answered) => {
		const userId = await account(10);
		const { jobId, params } = await job(userId, ['a', 'b']);
		const driver = reads({
			status: 'cancelled',
			answered,
			before: async () => {
				await settleImportJob(db, jobId, {
					status: 'cancelled',
					outcomeNote: '',
					proposalsEmitted: 0
				});
			}
		});
		// The job was settled under the run, which therefore cannot record the document.
		await expect(new ImportJobRunner().run({ ...params, driver })).rejects.toThrow();

		expect(await charges(userId)).toEqual([price]);
		expect(await holds(userId)).toEqual([]);
	});

	it('records every call of a job cancelled under a write, and nothing as read', async () => {
		const userId = await account(10);
		const { jobId, params } = await job(userId, ['a', 'b']);
		const driver: ImportDriver = {
			cancel: () => {},
			startJob(running) {
				async function* events(): AsyncGenerator<JobEvent> {
					const [at, ahead] = running.documents;
					const call = {
						jobId: running.id,
						step: 1,
						type: 'usage' as const,
						purpose: 'cheap',
						provider: 'test-provider',
						modelId: 'test-model',
						inputTokens: 10,
						outputTokens: 1,
						credits: 0.01,
						costEur: 0.0001,
						ownKey: false,
						latencyMs: 1
					};
					yield { ...call, documentId: at!.id };
					await settleImportJob(db, jobId, {
						status: 'cancelled',
						outcomeNote: '',
						proposalsEmitted: 0
					});
					yield {
						jobId: running.id,
						step: 1,
						documentId: at!.id,
						type: 'progress',
						status: 'finished',
						entityCount: 0,
						relationCount: 0,
						detail: ''
					};
					yield { ...call, documentId: ahead!.id };
				}
				return Object.assign(events(), { jobId: running.id });
			}
		};
		await expect(new ImportJobRunner().run({ ...params, driver })).rejects.toThrow();

		const row = await getImportJob(db, jobId);
		expect(row.spentCredits).toBeCloseTo(0.02, 6);
		expect(row.checkpoint).toEqual({ documents: {} });
		expect(await charges(userId)).toEqual([price]);
	});

	it('charges nothing for a document whose reading failed', async () => {
		const userId = await account(10);
		const { params } = await job(userId, ['a']);
		await new ImportJobRunner().run({ ...params, driver: reads({ status: 'failed' }) });

		expect(await charges(userId)).toEqual([]);
		expect(await left(userId)).toBe(10);
		expect(await holds(userId)).toEqual([]);
	});

	it('holds for the unpaid documents alone when a call of ours takes the hold again', async () => {
		const userId = await account(10);
		const { params } = await job(userId, ['a', 'b']);
		const ours = ownKeyModel(
			new MockLanguageModelV4({
				provider: 'test',
				modelId: 'test-cheap',
				doGenerate: async () => ({
					content: [],
					finishReason: { unified: 'stop', raw: undefined },
					usage: {
						inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
						outputTokens: { total: 1, text: 1, reasoning: undefined }
					},
					warnings: []
				})
			}),
			'test'
		);
		const held: number[] = [];
		let reading = 0;
		const driver = reads({
			before: async () => {
				reading += 1;
				if (reading < 2) return;
				// With text keys on, a call with no key of the GM's asks for cover first.
				await ours.doGenerate({ prompt: [] });
				held.push(...(await holds(userId)).map((hold) => hold.credits));
			}
		});
		await new ImportJobRunner().run({ ...params, driver });

		expect(held).toEqual([price]);
		expect(await charges(userId)).toEqual([price, price]);
		expect(await holds(userId)).toEqual([]);
	});

	it('reads only the documents the balance covers, and says why it stopped', async () => {
		const userId = await account(price);
		const { jobId, params } = await job(userId, ['a', 'b']);
		const driver = reads();
		const result = await new ImportJobRunner().run({ ...params, driver });

		expect(driver.read).toEqual(['a']);
		expect(result.finalStatus).toBe('stopped_at_ceiling');
		expect((await getImportJob(db, jobId)).outcomeNote).toContain('no_credits');
		expect(await left(userId)).toBeCloseTo(0, 4);
	});

	it('reads one document across parallel jobs on credit for one', async () => {
		const userId = await account(price);
		const jobs = [await job(userId, ['a']), await job(userId, ['b'])];
		const drivers = jobs.map(() =>
			reads({ before: () => new Promise((resolve) => setTimeout(resolve, 200)) })
		);
		await Promise.all(
			jobs.map(({ params }, i) => new ImportJobRunner().run({ ...params, driver: drivers[i]! }))
		);

		expect(drivers.flatMap((driver) => driver.read)).toHaveLength(1);
		expect(await charges(userId)).toEqual([price]);
		expect(await left(userId)).toBeCloseTo(0, 4);
	});

	it('charges the pages beyond the free ones, and every page beyond 200', async () => {
		const userId = await account(10, 200);
		const ids = Array.from({ length: 201 }, (_, i) => `p${i}`);
		const { params } = await job(userId, ids);
		const quote = await quoted(userId, params);
		expect(quote).toMatchObject({ pages: 201, freePages: 200, credits: price });

		await new ImportJobRunner().run({ ...params, driver: reads() });

		expect(await spent(userId)).toBe(quote.credits);
		expect(await charges(userId)).toHaveLength(201);
		expect(await freeLeft(userId)).toBe(0);
		expect(await left(userId)).toBeCloseTo(10 - price, 4);
		expect(await holds(userId)).toEqual([]);
	}, 120_000);

	it('counts a page for every 10,000 characters, and frees part of a document', async () => {
		const userId = await account(10, 2);
		const { jobId, params } = await job(userId, ['long'], undefined, { long: 'a'.repeat(25_000) });
		const quote = await quoted(userId, params);
		expect(quote).toMatchObject({ pages: 3, freePages: 2, credits: price });

		await new ImportJobRunner().run({ ...params, driver: reads() });

		expect(await charges(userId)).toEqual([price]);
		expect(await freeLeft(userId)).toBe(0);
		expect(await left(userId)).toBeCloseTo(10 - price, 4);
		expect((await getImportJob(db, jobId)).documentPages).toEqual({ long: { pages: 3 } });
		expect(await holds(userId)).toEqual([]);
	});

	it('charges a scan stopped at its step ceiling for the pages looked at', async () => {
		const userId = await account(100);
		const { jobId, params } = await job(userId, ['scan']);
		// 40 scanned pages, which admission counted as 10.
		await db
			.update(importJob)
			.set({ documentPages: { scan: { pages: 10, scan: { textChars: 0, scanned: 40 } } } })
			.where(eq(importJob.id, jobId));

		await new ImportJobRunner().run({
			...params,
			driver: reads({ status: 'stopped_at_ceiling', looks: 6 })
		});

		// Six pages of 2,500 characters are two.
		expect(await spent(userId)).toBe(2 * price);
		expect(await holds(userId)).toEqual([]);
	});

	it('charges a re-import what it quoted, the unchanged pages left out', async () => {
		const userId = await account(100);
		const first = await job(userId, ['a', 'b']);
		await new ImportJobRunner().run({ ...first.params, driver: reads() });

		const again = await job(userId, ['a', 'b', 'c'], first.params.universeId);
		const quote = await quoted(userId, again.params);
		expect(quote).toMatchObject({ pages: 1, credits: price });
		const before = await spent(userId);
		await new ImportJobRunner().run({ ...again.params, driver: reads() });

		expect((await spent(userId)) - before).toBe(quote.credits);
	});

	it('charges Continue what it quotes, and nothing again for a page cut short', async () => {
		// One free page and credit for one more: two of the four documents are read.
		const userId = await account(price, 1);
		const { jobId, params } = await job(userId, ['a', 'b', 'c', 'd']);
		const cut = await new ImportJobRunner().run({
			...params,
			driver: reads({ status: 'stopped_at_ceiling' })
		});
		expect(cut.finalStatus).toBe('stopped_at_ceiling');
		expect(await spent(userId)).toBe(price);
		expect(await freeLeft(userId)).toBe(0);

		await db
			.update(userBilling)
			.set({ purchasedCredits: 100 })
			.where(eq(userBilling.userId, userId));
		// The two cut short are read again and are paid for already.
		const pages = await importPagesToPay(db, await getImportJob(db, jobId));
		const quote = await quoteImport(db, { userId, pages });
		expect(quote).toMatchObject({ pages: 2, credits: 2 * price });
		await resumeImportJob(db, jobId, {
			remainingBudgetCredits: 1000,
			runBy: userId,
			locale: 'en',
			reading: 'model'
		});
		await db
			.update(importJob)
			.set({ status: 'running', leaseHolder: 'first' })
			.where(eq(importJob.id, jobId));
		const before = await spent(userId);
		await new ImportJobRunner().run({ ...params, driver: reads() });

		expect((await spent(userId)) - before).toBe(quote.credits);
		expect((await getImportJob(db, jobId)).status).toBe('finished');
	});

	it('gives the free pages once to two imports running at once', async () => {
		const userId = await account(100, 3);
		const jobs = [await job(userId, ['a', 'b', 'c']), await job(userId, ['d', 'e', 'f'])];
		// Neither charges its first page before both have set aside what they will take.
		let meet!: () => void;
		const bothReading = new Promise<void>((resolve) => (meet = resolve));
		let reading = 0;
		const together = () => {
			if (++reading === 2) meet();
			return bothReading;
		};
		await Promise.all(
			jobs.map(({ params }) =>
				new ImportJobRunner().run({ ...params, driver: reads({ before: together }) })
			)
		);

		expect((await charges(userId)).toSorted()).toEqual([0, 0, 0, price, price, price]);
		expect(await freeLeft(userId)).toBe(0);
		expect(await left(userId)).toBeCloseTo(100 - 3 * price, 4);
		expect(await holds(userId)).toEqual([]);
	});

	it('keeps the free pages a cancelled import did not use', async () => {
		const userId = await account(10, 5);
		const { jobId, params } = await job(userId, ['a', 'b', 'c']);
		const driver = reads({
			status: 'cancelled',
			before: async () => {
				await settleImportJob(db, jobId, {
					status: 'cancelled',
					outcomeNote: '',
					proposalsEmitted: 0
				});
			}
		});
		await expect(new ImportJobRunner().run({ ...params, driver })).rejects.toThrow();

		expect(await charges(userId)).toEqual([0]);
		expect(await freeLeft(userId)).toBe(4);
		expect(await holds(userId)).toEqual([]);
	});

	it('gives a new account a finite import quota', async () => {
		const userId = await account(10);
		expect(await importQuotaForUser(db, userId)).toMatchObject({
			jobsQuota: 100,
			documentsQuota: 20_000
		});
	});

	/** A model that looks at one page of a scan a call, from the first one no run has looked at,
	 * and proposes who it finds on pages 1, 85 and 90 once it has been given them. */
	function pageByPage(path: string, pages: number): MockLanguageModelV4 {
		const found: Record<number, [localId: string, name: string, summary: string][]> = {
			1: [
				['a', 'Aldric Voss', 'Commands the harbour watch.'],
				['w', 'Harbour Watch', 'Guards the docks.']
			],
			85: [['a', 'Aldric Voss', 'Sold the harbour keys to smugglers.']],
			90: [['m', 'Mira Sable', 'Keeps the lighthouse.']]
		};
		let calls = 0;
		return new MockLanguageModelV4({
			provider: 'test-provider',
			modelId: 'test-model',
			doGenerate: async ({ prompt }) => {
				const seen = prompt.flatMap((message) =>
					message.role === 'assistant'
						? message.content.flatMap((part) => (part.type === 'tool-call' ? [part] : []))
						: []
				);
				const looked = seen.filter((call) => call.toolName === 'page_image');
				// The first page to look at is the one after those the driver says were read.
				const before = /hold: (?:\d+-)?(\d+)\./.exec(JSON.stringify(prompt))?.[1];
				const next = (before ? Number(before) + 1 : 1) + looked.length;
				const content: [name: string, input: unknown][] = [];
				if (!seen.some((call) => call.toolName === 'source_read')) {
					content.push(['source_read', { path }]);
				} else {
					for (const [localId, name, summary] of looked.length ? (found[next - 1] ?? []) : []) {
						content.push([
							'entity_propose',
							{
								localId,
								type: 'character',
								name,
								aliases: [],
								summary,
								sourceRef: { documentId: 'scan' },
								evidenceSpan: { start: 0, end: 14 },
								page: next - 1,
								quote: summary,
								images: []
							}
						]);
					}
					content.push(
						next <= pages
							? ['page_image', { path, page: next }]
							: ['job_finish', { outcome: 'completed', summary: 'done' }]
					);
				}
				return {
					content: content.map(([toolName, input]) => ({
						type: 'tool-call' as const,
						toolCallId: `call-${++calls}`,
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

	async function goOn(jobId: string, userId: string): Promise<void> {
		await resumeImportJob(db, jobId, {
			remainingBudgetCredits: 1000,
			runBy: userId,
			locale: 'en',
			reading: 'model'
		});
		await db
			.update(importJob)
			.set({ status: 'running', leaseHolder: 'first' })
			.where(eq(importJob.id, jobId));
	}

	it('charges nothing again for a scan paid before the job recorded its pages', async () => {
		const userId = await account(100);
		const { jobId, params } = await job(userId, ['scan']);
		await db
			.update(importJob)
			.set({ documentPages: { scan: { pages: 10, scan: { textChars: 0, scanned: 40 } } } })
			.where(eq(importJob.id, jobId));
		const stopsAt = (looks: number) =>
			new ImportJobRunner().run({
				...params,
				driver: reads({ status: 'stopped_at_ceiling', looks })
			});

		await stopsAt(24);
		expect(await spent(userId)).toBe(6 * price);
		// As a job stopped before LOR-2087 is: a spend, and no record of the pages.
		await db.execute(
			sql`update import_job set checkpoint = checkpoint - 'scans' where id = ${jobId}`
		);
		expect(await importPagesToPay(db, await getImportJob(db, jobId))).toBe(0);
		// A shorter run, and then a longer one.
		for (const looks of [8, 40]) {
			await goOn(jobId, userId);
			await stopsAt(looks);
			expect(await importPagesToPay(db, await getImportJob(db, jobId))).toBe(0);
		}
		expect(await spent(userId)).toBe(6 * price);
		expect(await holds(userId)).toEqual([]);
	});

	it("does not append to a waiting card what a text page's second reading says", async () => {
		const userId = await account(100);
		const { jobId, params: notes } = await job(userId, ['scan']);
		const written = '--- page 1 ---\nAldric Voss commands the harbour watch.';
		const params = {
			...notes,
			documents: [{ id: 'scan', sourcePath: 'mixed.pdf' }],
			sources: new InMemorySourceReader({
				files: { 'mixed.pdf': `${written}\n\n--- page 2 ---\n\n\n\n--- page 3 ---\n\n` }
			})
		};
		await db
			.update(importJob)
			.set({ documentPages: { scan: { pages: 1, scan: { textChars: 40, scanned: 2 } } } })
			.where(eq(importJob.id, jobId));
		/** A run that looks at one page and says these things of one character, each at the page
		 * it is on. */
		const says = (
			status: 'finished' | 'stopped_at_ceiling',
			page: number,
			said: [summary: string, at: number][]
		) => {
			const driver: ImportDriver = {
				cancel: () => {},
				startJob: (running) => {
					async function* events(): AsyncGenerator<JobEvent> {
						const event = { jobId: running.id, documentId: 'scan', step: 1 };
						for (const [index, [summary, start]] of said.entries()) {
							yield {
								...event,
								type: 'proposal',
								proposal: {
									kind: 'entity',
									payload: {
										localId: `e${index}`,
										type: 'character',
										name: 'Aldric Voss',
										aliases: [],
										summary,
										sourceRef: { documentId: 'scan', path: 'mixed.pdf' },
										evidenceSpan: { start, end: start + 10 },
										images: [],
										language: null
									}
								}
							};
						}
						yield { ...event, type: 'page_looked', page };
						yield {
							...event,
							type: 'progress',
							status,
							entityCount: said.length,
							relationCount: 0,
							detail: ''
						};
					}
					return Object.assign(events(), { jobId: running.id });
				}
			};
			return new ImportJobRunner().run({ ...params, driver });
		};
		const bodies = async () =>
			(
				await db
					.select({ patch: proposal.patch })
					.from(proposal)
					.innerJoin(proposalPlan, eq(proposalPlan.id, proposal.planId))
					.where(eq(proposalPlan.importJobId, jobId))
			).map(({ patch }) => (patch as { body: string }).body);

		await says('stopped_at_ceiling', 2, [['Commands the harbour watch.', 0]]);
		await goOn(jobId, userId);
		const { content } = await params.sources.read('mixed.pdf');
		// The first is said of the scanned page 3, the second of page 1 again in other words.
		await says('finished', 3, [
			['Sold the harbour keys.', content.indexOf('--- page 3 ---')],
			['Leads the guard of the harbour.', 16]
		]);
		expect(await bodies()).toEqual(['Commands the harbour watch.\n\nSold the harbour keys.']);
	});

	it('counts only the pages of a scan not yet paid for among those still waiting', async () => {
		const userId = await account(100);
		const { jobId, params } = await job(userId, ['scan', 'later']);
		await db
			.update(importJob)
			.set({
				documentPages: {
					scan: { pages: 10, scan: { textChars: 0, scanned: 40 } },
					later: { pages: 1, waits: true }
				}
			})
			.where(eq(importJob.id, jobId));

		await new ImportJobRunner().run({
			...params,
			driver: reads({ status: 'stopped_at_ceiling', looks: 24 })
		});

		// Six pages of the scan are paid: four of it are left, and the one document waiting.
		expect(parseOutcomeNote((await getImportJob(db, jobId)).outcomeNote)).toMatchObject({
			kind: 'waiting',
			documents: 2,
			pages: 5
		});
	});

	it('reads a 100-page scan whole over one Continue, charging no page twice', async () => {
		const userId = await account(100);
		const { jobId, params: notes } = await job(userId, ['scan']);
		const params = {
			...notes,
			sourceSystem: 'pdf',
			playbook: await loadBuiltinPlaybook('pdf'),
			documents: [{ id: 'scan', sourcePath: 'scan.pdf' }],
			sources: ArchiveSourceReader.open(zipSync({ 'scan.pdf': textlessPdf(100) }))
		};
		const run = () => {
			const model = pageByPage('scan.pdf', 100);
			const driver = new GatewayDriver({
				gateway: (languageModel) => languageModel,
				models: {
					resolve: async () => ({
						languageModel: model,
						provider: 'test-provider',
						modelId: 'test-model',
						params: { pricePerInputMTok: 1, pricePerOutputMTok: 2, creditsPerEur: 100 }
					})
				}
			});
			return new ImportJobRunner().run({ ...params, driver });
		};
		const cards = async () =>
			(
				await db
					.select({ row: proposal })
					.from(proposal)
					.innerJoin(proposalPlan, eq(proposalPlan.id, proposal.planId))
					.where(eq(proposalPlan.importJobId, jobId))
			).map(({ row }) => ({
				id: row.id,
				patch: row.patch as { name: string; body: string },
				evidence: row.evidence as { sourceRef: { path: string }; contentHash: string }
			}));
		const note = async () => parseOutcomeNote((await getImportJob(db, jobId)).outcomeNote);

		// Eighty steps, forty of them for the pages looked at: the file read, pages 1 to 78 given to
		// the model, page 79 rendered, not sent.
		const first = await run();
		expect(first.finalStatus).toBe('stopped_at_ceiling');
		// 78 pages of 2,500 characters are twenty of the twenty-five quoted.
		expect(await spent(userId)).toBe(20 * price);
		expect(await note()).toMatchObject({ pagesLeft: { path: 'scan.pdf', count: 22 } });

		// A card of the first pages is accepted before Continue: the file is then on record.
		const watch = (await cards()).find((card) => card.patch.name === 'Harbour Watch')!;
		await acceptImportProposal(db, {
			proposalId: watch.id,
			sourceSystem: 'pdf',
			externalId: watch.evidence.sourceRef.path,
			sourceUrl: null,
			contentHash: watch.evidence.contentHash,
			importJobId: jobId
		});
		expect(await importPagesToPay(db, await getImportJob(db, jobId))).toBe(5);
		await resumeImportJob(db, jobId, {
			remainingBudgetCredits: 1000,
			runBy: userId,
			locale: 'en',
			reading: 'model'
		});
		await db
			.update(importJob)
			.set({ status: 'running', leaseHolder: 'first' })
			.where(eq(importJob.id, jobId));

		const second = await run();
		expect(second.finalStatus).toBe('finished');
		expect(await spent(userId)).toBe(25 * price);
		expect(await importPagesToPay(db, await getImportJob(db, jobId))).toBe(0);
		expect(await note()).not.toHaveProperty('pagesLeft');
		const after = await cards();
		expect(after.map((card) => card.patch.name).sort()).toEqual([
			'Aldric Voss',
			'Harbour Watch',
			'Mira Sable'
		]);
		// What the later pages say of an entry still waiting joins its card.
		const aldric = after.find((card) => card.patch.name === 'Aldric Voss')!;
		expect(aldric.patch.body).toContain('Commands the harbour watch.');
		expect(aldric.patch.body).toContain('Sold the harbour keys to smugglers.');
		expect(await holds(userId)).toEqual([]);
	}, 60_000);
});
