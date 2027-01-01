/**
 * Ten notes make about as many decisions: a mention by a common noun is the thing it speaks of,
 * nothing the model says about the note becomes text, a note corresponds only to the entry it is
 * about, and a tie whose type the world has is filed under it. The real engine over a scripted
 * model, on the shared test database, every test in its own world. The text is invented.
 */
import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { MockLanguageModelV4 } from 'ai/test';
import { closeDb, eq, getImportJob, type Db } from '@canonry/db';
import {
	entity,
	operationPrice,
	proposal as proposalTable,
	relationType,
	universe,
	user,
	SHIPPED_ENTITY_KIND_ID
} from '@canonry/db/schema';
import type { Embedder } from '@canonry/copilot';
import { openTestDb, TEST_CONCURRENCY_LIMIT } from './test-db.js';
import { GatewayDriver, type ImportModel } from './gateway-driver.js';
import { loadBuiltinPlaybook } from './playbook.js';
import { InMemorySourceReader } from './sources.js';
import { InMemoryImageStore } from './images.js';
import {
	admitAndCreateImportJob,
	importJobMatches,
	importJobRemarks,
	ImportJobRunner
} from './job-runner.js';

const words = vi.hoisted(() => ({ fail: false }));
vi.mock('@canonry/db', async (original) => {
	const actual = await original<typeof import('@canonry/db')>();
	return {
		...actual,
		addStatements: (...args: Parameters<typeof actual.addStatements>) =>
			words.fail ? Promise.reject(new Error('words')) : actual.addStatements(...args)
	};
});
import { EMBEDDING_MATCH_THRESHOLDS } from './matching.js';

type Kind = 'character' | 'place' | 'faction' | 'event';

interface Page {
	file: string;
	text: string;
	entries: { type: Kind; name: string; summary: string }[];
	ties?: [from: number, to: number, label: string][];
}

function scripted(pages: Page[]) {
	const steps = pages.flatMap((page, at) => [
		{ name: 'source_read', input: { path: page.file } },
		...page.entries.map((entry, index) => ({
			name: 'entity_propose',
			input: {
				localId: `e${index}`,
				type: entry.type,
				name: entry.name,
				aliases: [],
				summary: entry.summary,
				sourceRef: { documentId: `doc-${at}` },
				evidenceSpan: { start: 0, end: page.text.length }
			}
		})),
		...(page.ties ?? []).map(([from, to, label]) => ({
			name: 'relation_propose',
			input: {
				fromLocalId: `e${from}`,
				toLocalId: `e${to}`,
				label,
				inverseLabel: `subisce ${label.split(' ')[0]}`,
				cardinality: 'many_to_one',
				sourceRef: { documentId: `doc-${at}` },
				evidenceSpan: { start: 0, end: page.text.length }
			}
		})),
		{ name: 'job_finish', input: { outcome: 'completed', summary: '' } }
	]);
	let index = 0;
	return new MockLanguageModelV4({
		provider: 'test',
		modelId: 'test-cheap',
		doGenerate: async (options) => {
			const usage = {
				inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
				outputTokens: { total: 5, text: 5, reasoning: undefined }
			};
			// What else the run asks of a model (which sentences give a plot away) finds nothing.
			if (!options.tools?.length) {
				return {
					content: [{ type: 'text' as const, text: '{"sentences":[]}' }],
					finishReason: { unified: 'stop' as const, raw: undefined },
					usage,
					warnings: []
				};
			}
			const call = steps[index++]!;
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

/** "has its seat in" means "located in" to this embedder, and nothing else is alike. */
const embed: Embedder = async (texts) =>
	texts.map((text) => (/seat|locat|si trova|contain|contiene/i.test(text) ? [1, 0] : [0, 1]));

describe('what an import puts in the queue', () => {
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

	async function world(entries: { name: string; type: Kind }[] = []) {
		const userId = `mention-${randomUUID().slice(0, 8)}`;
		await db.insert(user).values({
			id: userId,
			name: 'GM',
			email: `${userId}@canonry.invalid`,
			emailVerified: true
		});
		const [u] = await db
			.insert(universe)
			.values({
				ownerUserId: userId,
				name: 'Mare',
				slug: `mare-${randomUUID().slice(0, 8)}`,
				kind: 'homebrew'
			})
			.returning();
		for (const entry of entries) {
			await db.insert(entity).values({
				universeId: u!.id,
				kindId: SHIPPED_ENTITY_KIND_ID[entry.type],
				name: entry.name,
				slug: entry.name.toLowerCase().replaceAll(' ', '-'),
				body: `${entry.name} sorge sull'acqua.`
			});
		}
		return { universeId: u!.id, userId };
	}

	async function importPages(at: { universeId: string; userId: string }, pages: Page[]) {
		const playbook = await loadBuiltinPlaybook('obsidian');
		const files = Object.fromEntries(pages.map((page) => [page.file, page.text]));
		const documents = pages.map((page, i) => ({ id: `doc-${i}`, sourcePath: page.file }));
		const model: ImportModel = {
			languageModel: scripted(pages),
			provider: 'test',
			modelId: 'test-cheap',
			params: { pricePerInputMTok: 1, pricePerOutputMTok: 2, creditsPerEur: 100 }
		};
		const admission = await admitAndCreateImportJob(db, {
			universeId: at.universeId,
			createdBy: at.userId,
			sourceType: 'obsidian',
			playbook: playbook.id,
			playbookVersion: playbook.version,
			artefactPath: '/tmp/pages.zip',
			artefactBytes: 1024,
			artefactSha256: createHash('sha256').update(JSON.stringify(files)).digest('hex'),
			documentCount: documents.length,
			budgetCredits: 1000,
			estimate: { documentCount: documents.length, estimatedMinutes: 1, estimatedCredits: 10 },
			concurrencyLimit: TEST_CONCURRENCY_LIMIT
		});
		await new ImportJobRunner().run({
			db,
			driver: new GatewayDriver({
				parallel: 1,
				gateway: (inner) => inner,
				models: { resolve: async () => model }
			}),
			dbJobId: admission.jobId,
			universeId: at.universeId,
			sourceSystem: 'obsidian',
			userId: at.userId,
			playbook,
			documents,
			sources: new InMemorySourceReader({ files }),
			images: new InMemoryImageStore(),
			budget: { maxCredits: 1000 },
			similarity: () => 0.1,
			thresholds: EMBEDDING_MATCH_THRESHOLDS,
			embedRelationLabel: embed,
			locale: 'it',
			timeoutMs: 60_000
		});
		return admission.jobId;
	}

	const proposalsOf = (universeId: string) =>
		db.select().from(proposalTable).where(eq(proposalTable.universeId, universeId));

	const waitingCards = async (universeId: string) =>
		(await proposalsOf(universeId))
			.filter((row) => row.outcome === 'pending' && row.kind === 'create')
			.map((row) => ({
				id: row.id,
				...(row.patch as { name: string; body: string; aliases: unknown[] })
			}));

	const santuario: Page = {
		file: 'Santuario del Sale.md',
		text: '# Santuario del Sale\n\nChiesa bassa in una salina.\n',
		entries: [{ type: 'place', name: 'Santuario del Sale', summary: 'Chiesa bassa in una salina.' }]
	};

	it('folds a mention by a common noun into the page of the thing, and its ties with it', async () => {
		const at = await world();
		const jobId = await importPages(at, [
			{
				file: 'Il segreto.md',
				text: '# Il segreto\n\nCorvo paga il tetto del santuario.\n',
				entries: [
					{ type: 'character', name: 'Corvo Malaspina', summary: 'Paga il tetto.' },
					{
						type: 'place',
						name: 'Santuario',
						summary:
							'Il santuario di cui Corvo paga il tetto. Il nome proprio non è riportato nella nota.'
					}
				],
				ties: [[0, 1, 'paga il tetto di']]
			},
			santuario
		]);

		const cards = await waitingCards(at.universeId);
		expect(cards.map((card) => card.name).sort()).toEqual([
			'Corvo Malaspina',
			'Santuario del Sale'
		]);
		const church = cards.find((card) => card.name === 'Santuario del Sale')!;
		// What the mention's page said is added to the thing; the remark about the note is not.
		expect(church.body).toContain('Chiesa bassa in una salina.');
		expect(church.body).toContain('Il santuario di cui Corvo paga il tetto.');
		expect(church.body).not.toContain('nella nota');
		expect(importJobRemarks((await getImportJob(db, jobId)).checkpoint)).toEqual([
			{ path: 'Il segreto.md', sentences: ['Il nome proprio non è riportato nella nota.'] }
		]);
		expect(church.aliases).toEqual([]);
		const asked = (await proposalsOf(at.universeId)).find(
			(row) => row.outcome === 'pending' && row.kind === 'relation_type_new'
		)!;
		expect(
			(asked.patch as { relations: { toProposalId: string }[] }).relations[0]!.toProposalId
		).toBe(church.id);
	});

	it('keeps the mention and its words when adding the words fails', async () => {
		const at = await world();
		words.fail = true;
		await importPages(at, [
			{
				file: 'Il segreto.md',
				text: '# Il segreto\n\nCorvo paga il tetto del santuario.\n',
				entries: [
					{ type: 'place', name: 'Santuario', summary: 'Il santuario di cui Corvo paga il tetto.' }
				],
				ties: []
			},
			santuario
		]).catch(() => {});
		words.fail = false;

		const names = (await waitingCards(at.universeId)).map((card) => card.name).sort();
		expect(names).toEqual(['Santuario', 'Santuario del Sale']);
	});

	it('moves the ties of a mention to the entry the world has, and makes no card of it', async () => {
		const at = await world([{ name: 'Brumaferro', type: 'place' }]);
		await importPages(at, [
			{
				file: 'Teodora Vance.md',
				text: '# Teodora Vance\n\nComanda il porto della città.\n',
				entries: [
					{ type: 'character', name: 'Teodora Vance', summary: 'Comanda il porto.' },
					{
						type: 'place',
						name: 'Il porto di Brumaferro',
						summary: 'Il porto della città.'
					}
				],
				ties: [[0, 1, 'comanda']]
			}
		]);

		const cards = await waitingCards(at.universeId);
		expect(cards.map((card) => card.name)).toEqual(['Teodora Vance']);
		const [city] = await db.select().from(entity).where(eq(entity.universeId, at.universeId));
		const ties = (await proposalsOf(at.universeId)).filter(
			(row) => row.outcome === 'pending' && row.kind.startsWith('relation')
		);
		expect(ties).toHaveLength(1);
		const update = (await proposalsOf(at.universeId)).find((row) => row.kind === 'update')!;
		expect(update.targetEntityId).toBe(city!.id);
		expect((update.patch as { after: string }).after).toContain('Il porto della città.');
		expect(JSON.stringify([ties[0]!.relatedEntityId, ties[0]!.patch])).toContain(city!.id);
	});

	it('keeps two things of near names apart', async () => {
		const at = await world();
		await importPages(at, [
			{
				file: 'Santuario della Nebbia.md',
				text: '# Santuario della Nebbia\n\nIl santuario della nebbia è in cima.\n',
				entries: [
					{ type: 'place', name: 'Santuario della Nebbia', summary: 'In cima alla collina.' }
				]
			},
			santuario
		]);
		expect(await waitingCards(at.universeId)).toHaveLength(2);
	});

	it('gives no text to an entry the model only wrote about the note of', async () => {
		const at = await world();
		await importPages(at, [
			{
				file: 'Il porto.md',
				text: '# Il porto\n\nIl faro di Cala Scura chiude il porto.\n',
				entries: [
					{
						type: 'place',
						name: 'Cala Scura',
						summary: 'Il nome proprio non è riportato nella nota.'
					}
				]
			}
		]);
		const [card] = await waitingCards(at.universeId);
		expect(card).toMatchObject({ name: 'Cala Scura', body: '' });
		expect((await proposalsOf(at.universeId))[0]!.patch).not.toHaveProperty('visibility');
	});

	it('counts as corresponding only the note an entry is the subject of', async () => {
		const at = await world([{ name: 'Brumaferro', type: 'place' }]);
		const jobId = await importPages(at, [
			{
				file: 'Brumaferro.md',
				text: '# Brumaferro\n\nCittà di ferro.\n',
				entries: [{ type: 'place', name: 'Brumaferro', summary: 'Città di ferro.' }]
			},
			{
				file: 'Gilda dei Fanalai.md',
				text: '# Gilda dei Fanalai\n\nHa sede a Brumaferro.\n',
				entries: [
					{ type: 'faction', name: 'Gilda dei Fanalai', summary: 'Gestisce i fari.' },
					{ type: 'place', name: 'Brumaferro', summary: 'Vi ha sede la Gilda.' }
				]
			}
		]);
		const job = await getImportJob(db, jobId);
		expect(importJobMatches(job.checkpoint).map((match) => match.path)).toEqual(['Brumaferro.md']);
	});

	it('files a tie under the type that says the same, and asks about no new one', async () => {
		const at = await world();
		await importPages(at, [
			{
				file: 'Gilda.md',
				text: '# Gilda\n\nLa Gilda ha sede a Brumaferro.\n',
				entries: [
					{ type: 'faction', name: 'Gilda', summary: 'Una corporazione.' },
					{ type: 'place', name: 'Brumaferro', summary: 'Una città.' }
				],
				ties: [[0, 1, 'has its seat in']]
			}
		]);
		const rows = await proposalsOf(at.universeId);
		expect(rows.filter((row) => row.kind.startsWith('relation_type_'))).toEqual([]);
		const tie = rows.find((row) => row.kind === 'relation')!;
		const [type] = await db
			.select({ key: relationType.key })
			.from(relationType)
			.where(eq(relationType.id, tie.relationTypeId!));
		expect(type!.key).toBe('located_in');
	});
});
