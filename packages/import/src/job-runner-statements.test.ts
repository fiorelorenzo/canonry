/**
 * LOR-2011: what a page says about an entry that has its own page, and neither that page nor the
 * entry says, reaches the GM in the page's words.
 */
import { stripSecretsForPlayers } from '@canonry/lang';
import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MockLanguageModelV4 } from 'ai/test';
import { strToU8, zipSync } from 'fflate';
import { and, closeDb, eq, rejectProposal, resumeImportJob, type Db } from '@canonry/db';
import {
	creditTransaction,
	entity,
	importJob,
	operationPrice,
	proposal as proposalTable,
	proposalPlan,
	universe,
	user
} from '@canonry/db/schema';
import { importRationaleOf, type Embedder } from '@canonry/copilot';
import { openTestDb, TEST_CONCURRENCY_LIMIT } from './test-db.js';
import { readingOnly } from './test-driver.js';
import { GatewayDriver, type ImportModel } from './gateway-driver.js';
import { loadBuiltinPlaybook } from './playbook.js';
import { ArchiveSourceReader } from './archive.js';
import { documentsForPlaybook } from './documents.js';
import { InMemoryImageStore } from './images.js';
import { deriveJobBudget } from './estimate.js';
import {
	acceptImportProposal,
	admitAndCreateImportJob,
	ImportJobRunner,
	importJobWorkLeft,
	PAGE_ENTRIES
} from './job-runner.js';
import { PART_CHARS } from './statements.js';
import { EMBEDDING_MATCH_THRESHOLDS } from './matching.js';

const embed: Embedder = async (texts) => texts.map(() => [0, 0, 0]);

interface Page {
	path: string;
	text: string;
	entries: { name: string; summary: string }[];
}

let switchOff: Promise<unknown>;

type Judge = (asked: string) => { entry: number; sentences: number[] }[];

/** Says every candidate is new. */
const everyCandidate: Judge = (asked) =>
	[...asked.matchAll(/^ENTRY (\d+):[\s\S]*?^CANDIDATES: (.*)$/gm)].map(([, entry, list]) => ({
		entry: Number(entry),
		sentences: list!.split(', ').map(Number)
	}));

/** A model that reads each page, proposes what it names and finishes, and that answers what a page
 * adds through `judge`. */
function scripted(
	pages: (Page & { id: string })[],
	judge: Judge,
	asked: string[],
	held?: () => Promise<unknown>,
	reading?: (path: string) => Promise<unknown>
) {
	const steps = pages.flatMap((page) => [
		{ name: 'source_read', input: { path: page.path } },
		...page.entries.map((entry, index) => ({
			name: 'entity_propose',
			input: {
				localId: `e${index}`,
				type: 'character',
				name: entry.name,
				aliases: [],
				summary: entry.summary,
				sourceRef: { documentId: page.id },
				evidenceSpan: { start: 0, end: 10 },
				images: []
			}
		})),
		{ name: 'job_finish', input: { outcome: 'completed', summary: '' } }
	]);
	let index = 0;
	const usage = {
		inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
		outputTokens: { total: 5, text: 5, reasoning: undefined }
	};
	return new MockLanguageModelV4({
		provider: 'test',
		modelId: 'test-cheap',
		doGenerate: async ({ prompt, responseFormat }) => {
			if (responseFormat?.type === 'json') {
				const text = JSON.stringify(prompt);
				const question = prompt
					.flatMap((message) =>
						message.role === 'user'
							? message.content.flatMap((part) => (part.type === 'text' ? [part.text] : []))
							: []
					)
					.join('\n');
				asked.push(question || text);
				const entries = judge(question);
				await held?.();
				return {
					content: [{ type: 'text' as const, text: JSON.stringify({ entries }) }],
					finishReason: { unified: 'stop' as const, raw: undefined },
					usage,
					warnings: []
				};
			}
			const call = steps[index++]!;
			if (call.name === 'source_read') await reading?.((call.input as { path: string }).path);
			return {
				content: [
					{
						type: 'tool-call' as const,
						toolCallId: `c${index}`,
						toolName: call.name,
						input: JSON.stringify(call.input)
					}
				],
				finishReason: { unified: 'tool-calls' as const, raw: undefined },
				usage,
				warnings: []
			};
		}
	});
}

const page = (path: string, text: string, entries: Page['entries']): Page => ({
	path,
	text,
	entries
});

const scardo = page('Vito Scardo.md', 'Vito Scardo is a smuggler of the harbour.', [
	{ name: 'Vito Scardo', summary: 'A smuggler of the harbour.' }
]);
const death = 'Vito Scardo died at the salt bridge.';
/** Read before the character's page, so that its sighting makes the card first. */
const session = page('Session 3.md', `# Session 3\n\n${death}\n`, [
	{ name: 'Vito Scardo', summary: 'He died at the salt bridge.' }
]);
/** Read after it. */
const later = { ...session, path: 'Zz session.md' };

describe('LOR-2011: what another page says of an entry with its own page', () => {
	let db: Db;

	beforeAll(async () => {
		db = openTestDb();
		await db
			.insert(operationPrice)
			.values({
				operation: 'import.document',
				label: 'Import extraction per document',
				credits: 1,
				kind: 'import'
			})
			.onConflictDoNothing({ target: operationPrice.operation });
	});

	afterAll(async () => {
		await closeDb(db);
	});

	async function world() {
		const userId = `i2004-${randomUUID().slice(0, 8)}`;
		await db.insert(user).values({
			id: userId,
			name: 'Valdoria GM',
			email: `${userId}@canonry.invalid`,
			emailVerified: true
		});
		const [u] = await db
			.insert(universe)
			.values({
				ownerUserId: userId,
				name: 'Valdoria Reach',
				slug: `valdoria-${randomUUID().slice(0, 8)}`,
				kind: 'homebrew'
			})
			.returning();
		return { universeId: u!.id, userId };
	}

	interface Run {
		accept?: boolean;
		judge?: Judge;
		/** Those of `pages` the export changed: the others are not read again. */
		read?: Page[];
		/** Awaited before the model's answer on what a page adds is returned. */
		held?: () => Promise<unknown>;
		/** Awaited as the model starts on a page. */
		reading?: (path: string) => Promise<unknown>;
		/** The run holds the job's lease, as the app's does: a cancel refuses its writes. */
		leased?: boolean;
	}

	async function vault(pages: Page[]) {
		const reader = ArchiveSourceReader.open(
			zipSync(Object.fromEntries(pages.map((page) => [page.path, strToU8(page.text)])))
		);
		return { reader, documents: await documentsForPlaybook('obsidian', reader) };
	}

	/** Runs, or continues, one job over a vault holding `pages`. */
	async function runJob(
		at: { universeId: string; userId: string },
		jobId: string,
		pages: Page[],
		{ judge = everyCandidate, read = pages, held, reading, leased }: Run = {}
	) {
		const asked: string[] = [];
		const playbook = await loadBuiltinPlaybook('obsidian');
		const { reader, documents } = await vault(pages);
		const inOrder = documents.flatMap((doc) =>
			read.flatMap((page) => (page.path === doc.sourcePath ? [{ ...page, id: doc.id }] : []))
		);
		const model: ImportModel = {
			languageModel: scripted(inOrder, judge, asked, held, reading),
			provider: 'test',
			modelId: 'test-cheap',
			params: { pricePerInputMTok: 1, pricePerOutputMTok: 2, creditsPerEur: 100 }
		};
		const [row] = await db.select().from(importJob).where(eq(importJob.id, jobId));
		if (leased) {
			await db.update(importJob).set({ leaseHolder: 'test' }).where(eq(importJob.id, jobId));
		}
		const result = await new ImportJobRunner().run({
			db,
			driver: readingOnly(
				new GatewayDriver({
					parallel: 1,
					gateway: (inner) => inner,
					models: { resolve: async () => model }
				})
			),
			dbJobId: jobId,
			universeId: at.universeId,
			sourceSystem: 'obsidian',
			userId: at.userId,
			playbook,
			documents,
			sources: reader,
			images: new InMemoryImageStore(),
			budget: { maxCredits: row!.budgetCredits - row!.spentCredits },
			thresholds: EMBEDDING_MATCH_THRESHOLDS,
			similarity: () => 0.1,
			embedRelationLabel: embed,
			timeoutMs: 60_000,
			...(leased ? { leaseHolder: 'test' } : {})
		});
		return { asked, result, documents };
	}

	async function admit(at: { universeId: string; userId: string }, pages: Page[]) {
		const playbook = await loadBuiltinPlaybook('obsidian');
		const { documents } = await vault(pages);
		const admission = await admitAndCreateImportJob(db, {
			universeId: at.universeId,
			createdBy: at.userId,
			sourceType: 'obsidian',
			playbook: playbook.id,
			playbookVersion: playbook.version,
			artefactPath: '/tmp/export.zip',
			artefactBytes: 1024,
			artefactSha256: createHash('sha256').update(JSON.stringify(pages)).digest('hex'),
			documentCount: documents.length,
			budgetCredits: 1000,
			estimate: { documentCount: documents.length, estimatedMinutes: 1, estimatedCredits: 10 },
			concurrencyLimit: TEST_CONCURRENCY_LIMIT
		});
		return admission.jobId;
	}

	const jobOf = async (jobId: string) =>
		(await db.select().from(importJob).where(eq(importJob.id, jobId)))[0]!;

	/** How many documents the account has paid for. */
	const charged = async (userId: string) =>
		(await db.select().from(creditTransaction).where(eq(creditTransaction.userId, userId))).filter(
			(row) => row.operation === 'import.document'
		).length;

	/** Imports a vault holding `pages`; the model reads those it has not read. */
	async function importExport(
		at: { universeId: string; userId: string },
		pages: Page[],
		options: Run = {}
	) {
		const jobId = await admit(at, pages);
		const { asked } = await runJob(at, jobId, pages, options);
		const proposals = await db
			.select({
				id: proposalTable.id,
				kind: proposalTable.kind,
				patch: proposalTable.patch,
				evidence: proposalTable.evidence
			})
			.from(proposalTable)
			.innerJoin(proposalPlan, eq(proposalPlan.id, proposalTable.planId))
			.where(eq(proposalPlan.importJobId, jobId));
		if (options.accept) {
			for (const row of proposals) {
				const evidence = row.evidence as {
					sourceRef: { path: string; externalId?: string };
					contentHash: string;
				};
				await acceptImportProposal(db, {
					proposalId: row.id,
					sourceSystem: 'obsidian',
					externalId: evidence.sourceRef.externalId ?? evidence.sourceRef.path,
					sourceUrl: null,
					contentHash: evidence.contentHash,
					importJobId: jobId
				});
			}
		}
		const done = await jobOf(jobId);
		return { asked, status: done.status, jobId, note: done.outcomeNote };
	}

	const cardsOf = (universeId: string) =>
		db
			.select()
			.from(proposalTable)
			.where(eq(proposalTable.universeId, universeId))
			.orderBy(proposalTable.createdAt, proposalTable.rank);
	const bodyOf = (row: { patch: unknown }) => {
		const patch = row.patch as { body?: string; after?: string };
		return patch.after ?? patch.body;
	};

	it.each([
		['before', session],
		['after', later]
	])('puts it on the card when its page is read %s the character’s', async (_, other) => {
		const at = await world();
		await importExport(at, [scardo, other]);
		const cards = await cardsOf(at.universeId);
		expect(cards.map((row) => [row.kind, bodyOf(row)])).toEqual([
			['create', `A smuggler of the harbour.\n\n${death}`]
		]);
		expect(importRationaleOf(cards[0]!.evidence, 'en')).toContain(
			`"${other.path}" also says: "${death}"`
		);
		expect(importRationaleOf(cards[0]!.evidence, 'it')).toContain(
			`"${other.path}" dice anche: "${death}"`
		);

		await importExport(at, [scardo, other]);
		expect(await cardsOf(at.universeId)).toEqual(cards);
	});

	it('proposes it on a later import as an update, beside a text the GM changed', async () => {
		const at = await world();
		await importExport(at, [scardo], { accept: true });
		await db
			.update(entity)
			.set({ body: 'A smuggler I rewrote myself.' })
			.where(eq(entity.universeId, at.universeId));

		await importExport(at, [scardo, later], { read: [later] });
		const updates = (await cardsOf(at.universeId)).filter((row) => row.kind === 'update');
		expect(updates).toHaveLength(1);
		expect(updates[0]!.patch).toMatchObject({
			before: 'A smuggler I rewrote myself.',
			after: `A smuggler I rewrote myself.\n\n${death}`
		});
		expect(importRationaleOf(updates[0]!.evidence, 'it')).toBe(
			`"Zz session.md" dice di questa voce qualcosa che la voce non dice. "Zz session.md" dice anche: "${death}"`
		);
		const [still] = await db.select().from(entity).where(eq(entity.universeId, at.universeId));
		expect(still!.body).toBe('A smuggler I rewrote myself.');

		const cards = await cardsOf(at.universeId);
		await importExport(at, [scardo, later]);
		expect(await cardsOf(at.universeId)).toEqual(cards);
	});

	it('asks nothing and proposes nothing when the page repeats the character’s own', async () => {
		const at = await world();
		await importExport(at, [scardo], { accept: true });
		const repeat = page('Zz session.md', 'Vito Scardo is a smuggler of the harbour.', [
			{ name: 'Vito Scardo', summary: 'A smuggler of the harbour.' }
		]);
		const { asked } = await importExport(at, [scardo, repeat], { read: [repeat] });
		expect(asked).toEqual([]);
		expect((await cardsOf(at.universeId)).filter((row) => row.kind === 'update')).toEqual([]);
	});

	it('proposes nothing the model says is known', async () => {
		const at = await world();
		const { asked } = await importExport(at, [scardo, later], { judge: () => [] });
		expect(asked).toHaveLength(1);
		expect(asked[0]).toContain('A smuggler of the harbour.');
		expect((await cardsOf(at.universeId)).map(bodyOf)).toEqual(['A smuggler of the harbour.']);
	});

	it('keeps what the page keeps from the players in a GM note', async () => {
		const at = await world();
		const hidden = { ...later, text: `The party met at the docks.\n\n%%${death}%%\n` };
		await importExport(at, [scardo, hidden], {
			// A page with a hidden passage is read twice: what players see, then the passage.
			read: [scardo, hidden, hidden],
			judge: (question) =>
				everyCandidate(question).map(({ entry, sentences }) => ({
					entry,
					sentences: sentences.filter((n) => question.includes(`\n${n}. ${death}`))
				}))
		});
		const [body] = (await cardsOf(at.universeId)).map(bodyOf);
		expect(body).toContain(`:::gmnote\n${death}\n:::`);
		expect(stripSecretsForPlayers(body!)).not.toContain('died');
	});

	it('does not put again what the GM turned down', async () => {
		const at = await world();
		await importExport(at, [scardo], { accept: true });
		await importExport(at, [scardo, later], { read: [later] });
		const [update] = (await cardsOf(at.universeId)).filter((row) => row.kind === 'update');
		await rejectProposal(db, { universeId: at.universeId, proposalId: update!.id });

		const changed = { ...later, text: `${later.text}\nThe tide was high.\n` };
		const { asked } = await importExport(at, [scardo, changed], { read: [changed] });
		expect(asked.join()).not.toMatch(/CANDIDATES: (\d+, )*2\b.*died/);
		expect(
			(await cardsOf(at.universeId)).filter(
				(row) => row.kind === 'update' && bodyOf(row)!.includes(death)
			)
		).toMatchObject([{ id: update!.id, outcome: 'rejected' }]);
	});

	// LOR-2077: an import read in part asks nothing about a page whose entry is still to be read.
	it('waits to ask a page that names one not read yet, and asks it on Continue', async () => {
		const at = await world();
		const jobId = await admit(at, [session, scardo]);
		const { documents } = await vault([session, scardo]);
		const waits = documents.find((doc) => doc.sourcePath === scardo.path)!.id;
		await db
			.update(importJob)
			.set({ documentPages: { [waits]: { pages: 1, waits: true } } })
			.where(eq(importJob.id, jobId));
		const first = await runJob(at, jobId, [session, scardo], { read: [session] });
		expect(first.asked).toEqual([]);
		expect((await jobOf(jobId)).status).toBe('stopped_at_ceiling');

		await resumeImportJob(db, jobId, {
			remainingBudgetCredits: 1000,
			runBy: at.userId,
			locale: 'en',
			reading: 'model',
			documentPages: { [waits]: { pages: 1 } }
		});
		await runJob(at, jobId, [session, scardo], { read: [scardo] });
		expect((await cardsOf(at.universeId)).map((row) => [row.kind, bodyOf(row)])).toEqual([
			['create', `A smuggler of the harbour.\n\n${death}`]
		]);
		expect((await jobOf(jobId)).status).toBe('finished');
	});

	it('asks at the next import what it could not ask, without reading the page again', async () => {
		const at = await world();
		await importExport(at, [scardo], { accept: true });
		await importExport(at, [scardo, later], {
			read: [later],
			judge: () => {
				throw new Error('the model is down');
			}
		});
		expect((await cardsOf(at.universeId)).filter((row) => row.kind === 'update')).toEqual([]);

		const paid = await charged(at.userId);
		const again = await importExport(at, [scardo, later], { read: [] });
		expect((await cardsOf(at.universeId)).filter((row) => row.kind === 'update')).toHaveLength(1);
		expect(await charged(at.userId)).toBe(paid);
		expect(again.asked).toHaveLength(1);
		// Asked once: a third import has nothing left to ask.
		expect((await importExport(at, [scardo, later], { read: [] })).asked).toEqual([]);
	});

	it('replaces what a changed page had added, and takes out of the open what it now hides', async () => {
		const at = await world();
		await importExport(at, [scardo, later]);
		const survived = 'Vito Scardo survived the salt bridge.';
		const changed = { ...later, text: `${survived}\n` };
		await importExport(at, [scardo, changed], { read: [changed] });
		expect((await cardsOf(at.universeId)).map(bodyOf)).toEqual([
			`A smuggler of the harbour.\n\n${survived}`
		]);

		const hidden = { ...later, text: `The party met at the docks.\n\n%%${survived}%%\n` };
		await importExport(at, [scardo, hidden], { read: [hidden, hidden] });
		const [body] = (await cardsOf(at.universeId)).map(bodyOf);
		expect(body).toContain('A smuggler of the harbour.');
		expect(stripSecretsForPlayers(body!)).not.toContain('survived');
		expect(body).toContain(`:::gmnote`);
	});

	it('files nothing once AI is switched off, and Continue asks every page still owed', async () => {
		const at = await world();
		const other = { ...later, path: 'Zzz session.md', text: 'Vito Scardo lost an eye.\n' };
		const pages = [scardo, later, other];
		const paused = await importExport(at, pages, {
			judge: (question) => {
				switchOff = db
					.update(universe)
					.set({ aiEnabled: false })
					.where(eq(universe.id, at.universeId))
					.then();
				return everyCandidate(question);
			},
			held: () => switchOff
		});
		expect(paused.asked).toHaveLength(1);
		expect(paused.status).toBe('stopped_at_ceiling');
		// The answer that arrived after the switch is not filed.
		expect((await cardsOf(at.universeId)).map(bodyOf).join()).not.toMatch(/salt bridge\.|an eye/);
		const paid = await charged(at.userId);

		await db.update(universe).set({ aiEnabled: true }).where(eq(universe.id, at.universeId));
		// What the app's Continue does: a budget for the pages left and for those owed.
		const { documents } = await vault(pages);
		const work = importJobWorkLeft((await jobOf(paused.jobId)).checkpoint, documents);
		expect(work).toEqual({ unread: 0, unasked: 2, pages: 2 });
		const { resumed } = await resumeImportJob(db, paused.jobId, {
			remainingBudgetCredits: deriveJobBudget(
				{ avgCreditsPerDocument: 1, avgSecondsPerDocument: 1 },
				work.unread + work.unasked
			).budgetCredits,
			runBy: at.userId,
			locale: 'en',
			reading: 'model'
		});
		expect(resumed).toBe(true);
		await db.update(importJob).set({ status: 'running' }).where(eq(importJob.id, paused.jobId));
		const { asked } = await runJob(at, paused.jobId, pages, { read: [] });
		expect(asked).toHaveLength(2);
		expect((await jobOf(paused.jobId)).status).toBe('finished');
		const [body] = (await cardsOf(at.universeId)).map(bodyOf);
		expect(body).toContain(death);
		expect(body).toContain('Vito Scardo lost an eye.');
		expect(await charged(at.userId)).toBe(paid);
	});

	it('leaves the pages a cancelled job read to be asked by the next import', async () => {
		const at = await world();
		const last = page('Zz notes.md', 'The tide was high.', [
			{ name: 'The tide', summary: 'High.' }
		]);
		const pages = [scardo, session, last];
		const jobId = await admit(at, pages);
		await expect(
			runJob(at, jobId, pages, {
				leased: true,
				reading: async (path) => {
					if (path !== last.path) return;
					await db.update(importJob).set({ status: 'cancelled' }).where(eq(importJob.id, jobId));
				}
			})
		).rejects.toThrow();
		expect((await cardsOf(at.universeId)).map(bodyOf).join()).not.toContain(death);
		const paid = await charged(at.userId);

		const again = await importExport(at, pages, { read: [last] });
		expect(again.asked).toHaveLength(1);
		expect((await cardsOf(at.universeId)).map(bodyOf).join()).toContain(death);
		// Only the page the cancelled job never finished is read, and paid for, now.
		expect(await charged(at.userId)).toBe(paid + 1);
	});

	it('files nothing for a cancelled job, and reads the page again next time', async () => {
		const at = await world();
		await importExport(at, [scardo], { accept: true });
		await importExport(at, [scardo, later], {
			read: [later],
			judge: (question) => {
				switchOff = db
					.update(importJob)
					.set({ status: 'cancelled' })
					.where(and(eq(importJob.universeId, at.universeId), eq(importJob.status, 'running')))
					.then();
				return everyCandidate(question);
			},
			held: () => switchOff
		});
		const updates = async () =>
			(await cardsOf(at.universeId)).filter((row) => row.kind === 'update');
		expect(await updates()).toEqual([]);

		await importExport(at, [scardo, later], { read: [] });
		expect(await updates()).toHaveLength(1);
	});

	it('keeps what a page added when an upload does not hold that page', async () => {
		const at = await world();
		await importExport(at, [scardo, later]);
		const single = page('Session 9.md', 'The tide was high.', []);
		await importExport(at, [single]);
		expect((await cardsOf(at.universeId)).map(bodyOf)).toEqual([
			`A smuggler of the harbour.\n\n${death}`
		]);
	});

	it('keeps a renamed page’s additions, and follows it under the new name', async () => {
		const at = await world();
		await importExport(at, [scardo, later]);
		const renamed = { ...later, path: 'Zz the bridge.md' };
		await importExport(at, [scardo, renamed], { read: [renamed] });
		let [card] = await cardsOf(at.universeId);
		expect(bodyOf(card!)).toBe(`A smuggler of the harbour.\n\n${death}`);
		expect(importRationaleOf(card!.evidence, 'en')).toContain(`"${renamed.path}" also says`);
		expect(importRationaleOf(card!.evidence, 'en')).not.toContain(`"${later.path}" also says`);

		const survived = 'Vito Scardo survived the salt bridge.';
		const changed = { ...renamed, text: `${survived}\n` };
		await importExport(at, [scardo, changed], { read: [changed] });
		[card] = await cardsOf(at.universeId);
		expect(bodyOf(card!)).toBe(`A smuggler of the harbour.\n\n${survived}`);
	});

	it('hides what a renamed page now hides', async () => {
		const at = await world();
		await importExport(at, [scardo, later]);
		const renamed = {
			...later,
			path: 'Zz the bridge.md',
			text: `The party met at the docks.\n\n%%${death}%%\n`
		};
		await importExport(at, [scardo, renamed], { read: [renamed, renamed] });
		const [body] = (await cardsOf(at.universeId)).map(bodyOf);
		expect(body).toContain(`:::gmnote\n${death}\n:::`);
		expect(stripSecretsForPlayers(body!)).not.toContain('died');
	});

	it('never opens a hidden sentence because another page quotes it', async () => {
		const at = await world();
		const secret = { ...later, text: `The party met at the docks.\n\n%%${death}%%\n` };
		await importExport(at, [scardo, secret], { read: [scardo, secret, secret] });
		// A partial upload: the secret page is not in it, and a recap says the same openly.
		const recap = page('Zz recap.md', `${death}\n`, []);
		await importExport(at, [scardo, recap], { read: [recap] });
		const [body] = (await cardsOf(at.universeId)).map(bodyOf);
		expect(body).toContain(death);
		expect(stripSecretsForPlayers(body!)).not.toContain('died');
	});

	it('asks a crowded page about the entries it names most, and says it did', async () => {
		const at = await world();
		const names = Array.from(
			{ length: PAGE_ENTRIES + 1 },
			(_, n) =>
				`Sailor ${String.fromCharCode(65 + Math.floor(n / 26))}${String.fromCharCode(97 + (n % 26))}`
		);
		const sailors = names.map((name) =>
			page(`${name}.md`, `${name} is a sailor.`, [{ name, summary: 'A sailor.' }])
		);
		// Every sailor drowns once; the first is named once more than the rest, the last never more.
		const crowd = page(
			'Zz session.md',
			[`${names[1]} swam.`, ...names.map((name) => `${name} drowned.`)].join('\n\n'),
			[]
		);
		// Each is told only its own sentences.
		const own: Judge = (question) =>
			everyCandidate(question).map(({ entry, sentences }) => {
				const name = new RegExp(`^ENTRY ${entry}: (.*)$`, 'm').exec(question)![1];
				return { entry, sentences: sentences.filter((n) => question.includes(`\n${n}. ${name} `)) };
			});
		const { asked, note } = await importExport(at, [...sailors, crowd], { judge: own });
		expect(asked).toHaveLength(PAGE_ENTRIES / 12);
		expect(asked[0]).toMatch(new RegExp(`^ENTRY 0: ${names[1]}`, 'm'));
		expect(JSON.parse(note)).toMatchObject({ crowdedPages: { path: crowd.path, count: 1 } });
		const bodies = (await cardsOf(at.universeId)).map(bodyOf).join();
		expect(bodies.match(/drowned\./g)).toHaveLength(PAGE_ENTRIES);
	});

	it.each([
		['Captain', 'We found the captain dead.'],
		['Capitano', 'Abbiamo trovato il capitano morto.']
	])('files what a session page tells from the party’s side of the %s', async (name, told) => {
		const at = await world();
		const captain = page(`${name}.md`, `The ${name} of the salt guard.`, [
			{ name, summary: 'Of the salt guard.' }
		]);
		const notes = page('Zz session.md', `${told}\n`, []);
		await importExport(at, [captain, notes]);
		expect((await cardsOf(at.universeId)).map(bodyOf).join()).toContain(told);
	});

	/** A page whose last sentence is past the first part. */
	const filler = Array.from(
		{ length: 700 },
		(_, at) => `Entry ${at} of the harbour ledger is blank.`
	).join('\n\n');
	const long = { ...later, text: `Vito Scardo came.\n\n${filler}\n\n${death}\n` };
	const onlyDeath: Judge = (question) =>
		everyCandidate(question).map(({ entry, sentences }) => ({
			entry,
			sentences: sentences.filter((n) => question.includes(`\n${n}. ${death}`))
		}));

	it('asks a long page in parts, and gets through it on a budget that covers one call', async () => {
		expect(filler.length).toBeGreaterThan(PART_CHARS);
		const at = await world();
		const pages = [scardo, long];
		const paused = await importExport(at, pages, {
			judge: (question) => {
				switchOff = db
					.update(universe)
					.set({ aiEnabled: false })
					.where(eq(universe.id, at.universeId))
					.then();
				return onlyDeath(question);
			},
			held: () => switchOff
		});
		await db.update(universe).set({ aiEnabled: true }).where(eq(universe.id, at.universeId));
		await resumeImportJob(db, paused.jobId, {
			remainingBudgetCredits: 0.001,
			runBy: at.userId,
			locale: 'en',
			reading: 'model'
		});
		await db.update(importJob).set({ status: 'running' }).where(eq(importJob.id, paused.jobId));
		const { asked } = await runJob(at, paused.jobId, pages, { read: [], judge: onlyDeath });
		expect(asked).toHaveLength(2);
		expect((await jobOf(paused.jobId)).status).toBe('finished');
		expect((await cardsOf(at.universeId)).map(bodyOf)).toEqual([
			`A smuggler of the harbour.\n\n${death}`
		]);
	});

	it('says so when a page is too long to be looked at whole', async () => {
		const at = await world();
		const huge = Array.from(
			{ length: 3200 },
			(_, at) => `Entry ${at} of the harbour ledger is blank.`
		).join('\n\n');
		const { note } = await importExport(
			at,
			[scardo, { ...later, text: `Vito Scardo came.\n\n${huge}\n` }],
			{ judge: () => [] }
		);
		expect(JSON.parse(note)).toMatchObject({ cutPages: { path: later.path, count: 1 } });
	});
});
