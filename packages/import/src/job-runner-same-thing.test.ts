/**
 * LOR-2002 through the whole engine: two pages that name one thing two ways make one card, and a
 * card the matcher is not sure of is answered "it is the same" by the GM.
 *
 * The scorer finds nothing alike, so only the names decide: no embedding is wanted or paid for.
 * The database is the shared one `test-global-setup.ts` owns; every test has its own world.
 */
import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MockLanguageModelV4 } from 'ai/test';
import {
	acceptSameAs,
	closeDb,
	eq,
	sameAsOptions,
	SameAsNotOfferedError,
	type Db
} from '@canonry/db';
import {
	entity,
	operationPrice,
	proposal as proposalTable,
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
import { admitAndCreateImportJob, ImportJobRunner } from './job-runner.js';
import { EMBEDDING_MATCH_THRESHOLDS } from './matching.js';

const embed: Embedder = async (texts) => texts.map(() => [0, 0, 0]);

interface Named {
	type: 'character' | 'place';
	name: string;
	aliases?: string[];
}

/** One page: the entries the model reads in it, and ties between them by position. */
interface Page {
	entries: Named[];
	ties?: [from: number, to: number][];
	/** A passage players never see, and what the second reading adds from it, by position. */
	hidden?: { text: string; entries: Named[] };
	/** What the page says openly, where it is not every name of `entries`. */
	open?: string;
}

const textOf = (page: Page) =>
	(page.open ??
		page.entries
			.map(
				(e) =>
					`${[e.name, ...(e.aliases ?? [])].join(', also known as ')} keeps the harbour ledger of Port Verity.`
			)
			.join('\n\n')) + (page.hidden ? `\n\n%%${page.hidden.text}%%\n` : '\n');

/** A model that reads each page, proposes what it names and finishes. */
function scripted(pages: Page[]) {
	const steps = pages.flatMap((page, at) => {
		const propose = (entry: Named, index: number) => ({
			name: 'entity_propose',
			input: {
				localId: `e${index}`,
				type: entry.type,
				name: entry.name,
				aliases: entry.aliases ?? [],
				summary: `${entry.name} keeps the harbour ledger of Port Verity.`,
				sourceRef: { documentId: `doc-${at}` },
				evidenceSpan: { start: 0, end: 20 },
				images: []
			}
		});
		const finish = { name: 'job_finish', input: { outcome: 'completed', summary: '' } };
		return [
			{ name: 'source_read', input: { path: `page-${at}.md` } },
			...page.entries.map(propose),
			...(page.ties ?? []).map(([from, to]) => ({
				name: 'relation_propose',
				input: {
					fromLocalId: `e${from}`,
					toLocalId: `e${to}`,
					label: 'located in',
					inverseLabel: 'location of',
					cardinality: 'many_to_one',
					sourceRef: { documentId: `doc-${at}` },
					evidenceSpan: { start: 0, end: 20 }
				}
			})),
			finish,
			...(page.hidden ? [...page.hidden.entries.map(propose), finish] : [])
		];
	});
	let index = 0;
	return new MockLanguageModelV4({
		provider: 'test',
		modelId: 'test-cheap',
		doGenerate: async () => {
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
				usage: {
					inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
					outputTokens: { total: 5, text: 5, reasoning: undefined }
				},
				warnings: []
			};
		}
	});
}

describe('LOR-2002: one thing under two names in one import', () => {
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
		const userId = `i2002-${randomUUID().slice(0, 8)}`;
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

	async function importPages(at: { universeId: string; userId: string }, pages: Page[]) {
		const playbook = await loadBuiltinPlaybook('obsidian');
		const files = Object.fromEntries(pages.map((page, i) => [`page-${i}.md`, textOf(page)]));
		const documents = pages.map((_, i) => ({ id: `doc-${i}`, sourcePath: `page-${i}.md` }));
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
			timeoutMs: 60_000
		});
		return admission.jobId;
	}

	const cardsOf = async (universeId: string) =>
		(await db.select().from(proposalTable).where(eq(proposalTable.universeId, universeId))).map(
			(row) => ({
				...row,
				name: (row.patch as { name?: string }).name,
				aliases: (row.patch as { aliases?: string[] }).aliases ?? []
			})
		);

	const accepting = (jobId: string, proposalId: string) => ({
		proposalId,
		importJobId: jobId,
		sourceSystem: 'obsidian',
		externalId: 'page-1.md',
		sourceUrl: null,
		contentHash: 'h'
	});

	const english: Page = {
		entries: [{ type: 'place', name: 'The Lantern Quarter', aliases: ['Quartiere della Lanterna'] }]
	};
	const italian: Page = { entries: [{ type: 'place', name: 'Quartiere della Lanterna' }] };

	it.each([
		['the English page first', [english, italian], 'The Lantern Quarter'],
		['the Italian page first', [italian, english], 'Quartiere della Lanterna']
	])('makes one card with both names, %s', async (_, pages, kept) => {
		const at = await world();
		await importPages(at, pages);
		const cards = await cardsOf(at.universeId);
		expect(cards.map((card) => card.name)).toEqual([kept]);
		expect([cards[0]!.name, ...cards[0]!.aliases].sort()).toEqual([
			'Quartiere della Lanterna',
			'The Lantern Quarter'
		]);
		// A fold by rule may be wrong: the card says what each page said.
		for (const name of ['Quartiere della Lanterna', 'The Lantern Quarter']) {
			expect((cards[0]!.patch as { body: string }).body).toContain(`${name} keeps the harbour`);
		}
	});

	it('asks about a name a card was given only by a passage players never see', async () => {
		const at = await world();
		// The card keeps the name; only the hidden passage says it, so it proves nothing.
		await importPages(at, [
			{
				entries: [{ type: 'place', name: 'The Gilded Rat', aliases: ['Il Ratto Dorato'] }],
				open: 'The Gilded Rat keeps the harbour ledger of Port Verity.',
				hidden: { text: 'Its old sign reads Il Ratto Dorato.', entries: [] }
			},
			{ entries: [{ type: 'place', name: 'Il Ratto Dorato' }] }
		]);
		const cards = await cardsOf(at.universeId);
		const first = cards.find((card) => card.name === 'The Gilded Rat')!;
		// The name is the other card's while there are two of them (LOR-2078).
		expect(first.aliases).toEqual([]);
		expect(cards.find((card) => card.name === 'Il Ratto Dorato')!.evidence).toMatchObject({
			ambiguousCandidateIds: [first.id]
		});
	});

	it('keeps a hidden-only alias marked when its card is joined into another', async () => {
		const at = await world();
		const jobId = await importPages(at, [
			{ entries: [{ type: 'place', name: 'The Old Inn', aliases: ['the gilded rat'] }] },
			{
				entries: [{ type: 'place', name: 'The Gilded Rat', aliases: ['Il Ratto Dorato'] }],
				open: 'The Gilded Rat keeps the harbour ledger of Port Verity.',
				hidden: { text: 'Its old sign reads Il Ratto Dorato.', entries: [] }
			}
		]);
		const cards = await cardsOf(at.universeId);
		const old = cards.find((card) => card.name === 'The Old Inn')!;
		const rat = cards.find((card) => card.name === 'The Gilded Rat')!;

		await acceptSameAs(db, {
			...accepting(jobId, rat.id),
			universeId: at.universeId,
			sameAsId: old.id
		});

		const joined = (await cardsOf(at.universeId)).find((card) => card.id === old.id)!;
		expect(joined.aliases).toContain('Il Ratto Dorato');
		expect(joined.evidence).toMatchObject({ hiddenAliases: ['Il Ratto Dorato'] });
	});

	it('keeps a card’s question when what it asks about is joined into another', async () => {
		const at = await world();
		const jobId = await importPages(at, [
			{ entries: [{ type: 'character', name: 'Ezio Conti', aliases: ['the accountant'] }] },
			{ entries: [{ type: 'character', name: 'The Accountant', aliases: ['the clerk'] }] },
			{ entries: [{ type: 'character', name: 'The Clerk' }] }
		]);
		const cards = await cardsOf(at.universeId);
		const card = (name: string) => cards.find((one) => one.name === name)!;
		expect(await sameAsOptions(db, card('The Clerk'))).toMatchObject([
			{ id: card('The Accountant').id }
		]);

		await acceptSameAs(db, {
			...accepting(jobId, card('The Accountant').id),
			universeId: at.universeId,
			sameAsId: card('Ezio Conti').id
		});

		const clerk = (await cardsOf(at.universeId)).find((one) => one.name === 'The Clerk')!;
		expect(await sameAsOptions(db, clerk)).toMatchObject([{ id: card('Ezio Conti').id }]);
	});

	it('asks about a surname alone, and joins the two cards on "it is the same"', async () => {
		const at = await world();
		const jobId = await importPages(at, [
			{ entries: [{ type: 'character', name: 'Aldric Vane' }] },
			{
				entries: [
					{ type: 'character', name: 'Vane' },
					{ type: 'place', name: 'The Gilded Rat' }
				],
				ties: [[0, 1]]
			}
		]);
		const before = await cardsOf(at.universeId);
		const full = before.find((card) => card.name === 'Aldric Vane')!;
		const short = before.find((card) => card.name === 'Vane')!;
		expect(short.evidence).toMatchObject({ ambiguousCandidateIds: [full.id] });
		expect(await sameAsOptions(db, short)).toMatchObject([
			{ id: full.id, name: 'Aldric Vane', path: 'page-0.md', entityId: null }
		]);
		// Only what the card asks about can be answered.
		await expect(
			acceptSameAs(db, {
				...accepting(jobId, full.id),
				universeId: at.universeId,
				sameAsId: short.id
			})
		).rejects.toThrow(SameAsNotOfferedError);

		const answered = await acceptSameAs(db, {
			...accepting(jobId, short.id),
			universeId: at.universeId,
			sameAsId: full.id
		});

		expect(answered).toMatchObject({ outcome: 'superseded', rejectReason: 'same_as' });
		const after = await cardsOf(at.universeId);
		expect(after.find((card) => card.id === full.id)).toMatchObject({
			outcome: 'pending',
			aliases: ['Vane']
		});
		// Nothing is canon yet, and the tie now waits on the card that stands.
		expect(await db.select().from(entity).where(eq(entity.universeId, at.universeId))).toEqual([]);
		const tie = after.find((card) => card.kind === 'relation')!;
		expect(tie).toMatchObject({ outcome: 'pending', targetEntityProposalId: full.id });
	});

	it('lands on the entry of the world on "it is the same", adding the name and the text', async () => {
		const at = await world();
		const [vane] = await db
			.insert(entity)
			.values({
				universeId: at.universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'Aldric Vane',
				slug: 'aldric-vane',
				body: 'Captain of the harbour watch.'
			})
			.returning();
		const jobId = await importPages(at, [
			{ entries: [{ type: 'character', name: 'Captain Vane' }] }
		]);
		const [asked] = await cardsOf(at.universeId);
		expect(asked!.evidence).toMatchObject({ ambiguousCandidateIds: [vane!.id] });

		await acceptSameAs(db, {
			...accepting(jobId, asked!.id),
			universeId: at.universeId,
			sameAsId: vane!.id
		});

		const entries = await db.select().from(entity).where(eq(entity.universeId, at.universeId));
		expect(entries).toHaveLength(1);
		expect(entries[0]!.name).toBe('Aldric Vane');
		expect(entries[0]!.aliases.map((alias) => alias.text)).toEqual(['Captain Vane']);
		expect(entries[0]!.body).toBe(
			'Captain of the harbour watch.\n\nCaptain Vane keeps the harbour ledger of Port Verity.'
		);
	});

	it('does not fold an entry into one the same page proposes beside it (#479)', async () => {
		const at = await world();
		await importPages(at, [
			{ entries: [{ type: 'place', name: 'Marsh Road' }] },
			{
				entries: [
					{ type: 'place', name: 'Cairnmouth', aliases: ['Marsh Road'] },
					{ type: 'place', name: 'Marsh Road' }
				]
			}
		]);
		const names = (await cardsOf(at.universeId)).map((card) => card.name);
		expect(names.sort()).toEqual(['Cairnmouth', 'Marsh Road']);
	});

	it('leaves two of one family two, with nothing asked', async () => {
		const at = await world();
		await importPages(at, [
			{ entries: [{ type: 'character', name: 'Aldric Vane' }] },
			{ entries: [{ type: 'character', name: 'Mira Vane' }] }
		]);
		const cards = await cardsOf(at.universeId);
		expect(cards.map((card) => card.name).sort()).toEqual(['Aldric Vane', 'Mira Vane']);
		for (const card of cards) {
			expect(card.evidence).toMatchObject({ reason: { code: 'extracted' } });
		}
	});
});
