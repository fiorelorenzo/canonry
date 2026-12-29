/**
 * `search_canon` against a real Postgres with `pgvector`. `hashingEmbedder` stands
 * in for an embedding model (this box has no gateway credential), exactly as `@canonry/copilot`'s
 * Ask tests do: retrieval itself is never faked.
 */
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
	and,
	closeDb,
	createDataSource,
	eq,
	ownCanonDataSource,
	recordLicenceReview,
	type Db
} from '@canonry/db';
import {
	SHIPPED_ENTITY_KIND_ID,
	dataSource,
	entity,
	modelCall,
	modelConfig,
	type ShippedEntityKind
} from '@canonry/db/schema';
import { resolveModel, toEur } from '@canonry/ai';
import {
	createGatewayReranker,
	hashingEmbedder,
	heuristicExtractor,
	indexEntity,
	type Reranker
} from '@canonry/indexing';
import { embeddingModelKey, upsertLoreChunks } from '@canonry/vector';
import { stripMentionSyntax } from '@canonry/lang';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { toAiSdkTools } from './adapters/ai-sdk.js';
import type { ToolContext } from './context.js';
import { READ_TOOLS } from './registry.js';
import { corpusHits } from './search/retrieval.js';
import { openTestDb } from './test-db.js';
import { SECRET_SENTENCE, contextFor, seedWorld, unique, type World } from './test-fixtures.js';

const VECTOR_SIZE = 256;

let db: Db;
let world: World;

beforeAll(async () => {
	db = openTestDb();
	world = await seedWorld(db);
});

afterAll(async () => {
	await closeDb(db);
});

async function search(ctx: ToolContext, query: string, limit?: number): Promise<any> {
	const tool = toAiSdkTools(READ_TOOLS, ctx)['search_canon'];
	return (tool!.execute as (i: unknown, o: unknown) => Promise<unknown>)(
		{ query, ...(limit ? { limit } : {}) },
		{ toolCallId: 't', messages: [] }
	);
}

const gm = () => contextFor(world, 'owner');
const viewer = () => contextFor(world, 'viewer');
const withIndex = (ctx: ToolContext): ToolContext => ({
	...ctx,
	retrieval: { embedder: hashingEmbedder }
});

/** Every text is as near to every other: what is found by meaning, words playing no part. */
const sameVector = async (texts: string[]) =>
	texts.map(() => Array.from({ length: VECTOR_SIZE }, (_, i) => (i === 0 ? 1 : 0)));

describe('search_canon without an index', () => {
	it("searches the entries' own text by word overlap and says the meaning index was not searched", async () => {
		const result = await search(gm(), 'Why was Aldric Vane dismissed from the Harbour Watch?');
		expect(result.coverage).toEqual({ semantic: 'unavailable' });
		const first = result.results[0];
		expect(first).toMatchObject({
			via: 'lexical',
			entry: { id: world.e.aldric, name: 'Aldric Vane' },
			statement: 'Aldric Vane was dismissed from the Harbour Watch after the Sable Winter.',
			source: null
		});
		// The span points at the sentence in the stored body.
		const [row] = await db
			.select({ body: entity.body })
			.from(entity)
			.where(eq(entity.id, world.e.aldric));
		expect(row!.body.slice(first.span.start, first.span.end)).toBe(first.statement);
	});

	it('quotes a sentence without its [[mention]] syntax and keeps the span of the raw text', async () => {
		const result = await search(gm(), 'Who does Aldric Vane serve now, the Ashen Ledger?');
		const hit = result.results.find(
			(r: { entry: { id: string } }) => r.entry.id === world.e.aldric
		);
		expect(hit.statement).toBe('He now serves the Ashen Ledger.');
		expect(hit.span.end - hit.span.start).toBe('He now serves the [[Ashen Ledger]].'.length);
	});

	it('finds a secret for the GM and never for a viewer (guardrail 6)', async () => {
		const query = 'Is Aldric Vane secretly the heir of the Drowned Concord?';
		const forGm = await search(gm(), query);
		expect(forGm.results[0]).toMatchObject({
			entry: { id: world.e.aldric },
			statement: SECRET_SENTENCE
		});

		const forViewer = await search(viewer(), query);
		expect(JSON.stringify(forViewer)).not.toContain('Drowned Concord');
		expect(JSON.stringify(forViewer)).not.toContain('heir');
		// What the viewer can find in that entry is its discovered text.
		expect(
			forViewer.results.every((r: { statement: string }) => r.statement !== SECRET_SENTENCE)
		).toBe(true);
	});

	it('does not search a GM-only entry or an undiscovered one for a viewer', async () => {
		const vault = 'What does the hidden vault hold? The Concord crown.';
		expect((await search(gm(), vault)).results[0].entry.id).toBe(world.e.vault);
		expect((await search(viewer(), vault)).results).toEqual([]);

		const cairn = 'Cairnmouth is a fishing village.';
		expect((await search(gm(), cairn)).results[0].entry.id).toBe(world.e.cairn);
		expect((await search(viewer(), cairn)).results).toEqual([]);
	});

	it('cuts sentences and counts words as Ask does: a decimal stays whole and an Italian elision is one word', async () => {
		const [toll] = await db
			.insert(entity)
			.values({
				universeId: world.universeId,
				slug: unique('toll'),
				name: 'Toll Gate',
				body: "The toll is 3.5 silver per head. Il custode tiene il registro dell'archivio civico.",
				kindId: SHIPPED_ENTITY_KIND_ID.place
			})
			.returning({ id: entity.id });
		const decimal = await search(gm(), 'How much is the toll, 3.5 silver per head?');
		const hit = decimal.results.find((r: { entry: { id: string } }) => r.entry.id === toll!.id);
		expect(hit.statement).toBe('The toll is 3.5 silver per head.');
		expect(hit.span).toEqual({ start: 0, end: 'The toll is 3.5 silver per head.'.length });

		// `dell'archivio` is one token, so it is not two coincidences of two short words.
		const italian = await search(
			{ ...gm(), locale: 'it' },
			"chi tiene il registro dell'archivio civico?"
		);
		expect(
			italian.results.find((r: { entry: { id: string } }) => r.entry.id === toll!.id)?.statement
		).toBe("Il custode tiene il registro dell'archivio civico.");
	});

	it('gives a viewer the sentence without offsets into text they cannot read', async () => {
		const forViewer = await search(
			viewer(),
			'Why was Aldric Vane dismissed from the Harbour Watch?'
		);
		expect(forViewer.results[0]).toMatchObject({
			entry: { id: world.e.aldric },
			statement: 'Aldric Vane was dismissed from the Harbour Watch after the Sable Winter.',
			span: null
		});
	});

	it('returns nothing for a question made only of function words, and respects the limit', async () => {
		expect((await search(gm(), 'what is this of the')).results).toEqual([]);
		const many = await search(gm(), 'the Sable Strait and the Harbour Watch of Valdoria', 1);
		expect(many.results).toHaveLength(1);
	});

	it('never reaches another universe', async () => {
		const other = {
			...gm(),
			universe: { id: world.otherUniverseId, baseUniverseId: null }
		};
		expect((await search(other, 'Aldric Vane Harbour Watch')).results).toEqual([]);
	});
});

describe('without an embedding model configured', () => {
	it('says nothing is indexed rather than failing', async () => {
		const result = await search(withIndex(gm()), 'Aldric Vane Harbour Watch');
		expect(result.coverage).toEqual({ semantic: 'not_indexed' });
		expect(result.results.length).toBeGreaterThan(0);
	});
});

describe('with an index', () => {
	let embeddingModel: string;

	beforeAll(async () => {
		await db
			.insert(modelConfig)
			.values({
				purpose: 'embedding',
				provider: 'test-provider',
				modelId: unique('test-embedding'),
				active: true,
				params: {}
			})
			.onConflictDoNothing();
		const model = await resolveModel(db, 'embedding');
		embeddingModel = embeddingModelKey(model);

		// The universe's own canon, indexed the way a save indexes it.
		const own = await ownCanonDataSource(db, world.universeId);
		const entries: Array<[string, string, string, ShippedEntityKind]> = [
			[world.e.aldric, 'Aldric Vane', 'Aldric Vane Captain Vane character', 'character'],
			[world.e.vault, 'The Hidden Vault', 'The Hidden Vault place', 'place']
		];
		for (const [entityId, name, matchText, kind] of entries) {
			const [row] = await db
				.select({ body: entity.body })
				.from(entity)
				.where(eq(entity.id, entityId));
			await indexEntity(
				{ db, extractor: heuristicExtractor, embedder: hashingEmbedder },
				{
					dataSourceId: own.id,
					universeId: world.universeId,
					entityId,
					entityName: name,
					body: row!.body,
					entityType: kind,
					entityUpdatedAt: new Date(),
					entityMatchText: matchText,
					embeddingModel,
					vectorSize: VECTOR_SIZE
				}
			);
		}

		// An entry whose text changed after it was indexed: the index still holds the old sentence.
		const [stale] = await db
			.insert(entity)
			.values({
				universeId: world.universeId,
				slug: unique('ledger-house'),
				name: 'Ledger House',
				body: 'It is a ruin now.',
				kindId: SHIPPED_ENTITY_KIND_ID.place
			})
			.returning({ id: entity.id });
		await indexEntity(
			{ db, extractor: heuristicExtractor, embedder: hashingEmbedder },
			{
				dataSourceId: own.id,
				universeId: world.universeId,
				entityId: stale!.id,
				entityName: 'Ledger House',
				body: 'Ledger House lends coin against reputation as much as against collateral.',
				entityType: 'place',
				entityUpdatedAt: new Date(),
				entityMatchText: 'Ledger House place',
				embeddingModel,
				vectorSize: VECTOR_SIZE
			}
		);

		// A page of an indexed outside source, with its licence.
		const source = await createDataSource(db, {
			universeId: world.universeId,
			type: 'wiki',
			name: 'Sample Indexed Wiki',
			url: 'https://wiki.example.com/'
		});
		await recordLicenceReview(db, {
			dataSourceId: source.id,
			licence: 'CC BY-SA 3.0',
			licenceUrl: 'https://creativecommons.org/licenses/by-sa/3.0/',
			reviewedBy: world.ownerId
		});
		await db
			.update(dataSource)
			.set({ attribution: 'Sample Indexed Wiki, CC BY-SA 3.0' })
			.where(eq(dataSource.id, source.id));
		const text =
			'Waterdeep is a port city bank quarter that lends against reputation as much as coin.';
		const [vector] = await hashingEmbedder([text]);
		await upsertLoreChunks(db, embeddingModel, [
			{
				id: randomUUID(),
				vector: vector!,
				payload: {
					text,
					breadcrumb: 'Waterdeep',
					pageTitle: 'Waterdeep',
					url: 'https://wiki.example.com/Waterdeep',
					pageUpdatedAt: new Date().toISOString(),
					indexedAt: new Date().toISOString(),
					universeId: world.universeId,
					dataSourceId: source.id,
					entityId: null,
					sectionSummary: 'Waterdeep overview',
					questionsThisExcerptCanAnswer: [],
					excerptKeywords: ['waterdeep', 'bank'],
					pointKind: 'body',
					entityType: null,
					language: 'en'
				}
			}
		]);
	});

	it('finds an indexed outside page with its attribution and licence, for the GM and for a viewer', async () => {
		const query = 'What is Waterdeep, the port city bank quarter that lends against reputation?';
		for (const ctx of [gm(), viewer()]) {
			const result = await search(withIndex(ctx), query);
			expect(result.coverage).toEqual({ semantic: 'searched' });
			const page = result.results.find((r: { source: unknown }) => r.source);
			expect(page).toMatchObject({
				via: 'semantic',
				entry: null,
				span: null,
				source: {
					title: 'Waterdeep',
					url: 'https://wiki.example.com/Waterdeep',
					attribution: 'Sample Indexed Wiki, CC BY-SA 3.0',
					licence: 'CC BY-SA 3.0'
				}
			});
			expect(page.statement).toContain('Waterdeep');
		}
	});

	it('gives the GM a passage of their own entry the words did not find, named by entry', async () => {
		const result = await search(withIndex(gm()), 'who lends coin against reputation');
		const hit = result.results.find(
			(r: { entry: { name: string } | null }) => r.entry?.name === 'Ledger House'
		);
		expect(hit).toMatchObject({
			via: 'semantic',
			// The entry's text has changed since it was indexed: what it says now is what is quoted.
			statement: 'It is a ruin now.',
			span: { start: 0, end: 'It is a ruin now.'.length },
			source: null
		});
	});

	it("does not hand a viewer any chunk of the GM's own canon, secrets and GM-only entries included", async () => {
		for (const query of [
			'Is Aldric Vane secretly the heir of the Drowned Concord?',
			'What does the hidden vault hold? The Concord crown.',
			'who lends coin against reputation'
		]) {
			const result = await search(withIndex(viewer()), query);
			const json = JSON.stringify(result);
			expect(json).not.toContain('Drowned Concord');
			expect(json).not.toContain('Concord crown');
			expect(json).not.toContain('Ledger House');
		}
	});

	it('says nothing is indexed for a universe with no points', async () => {
		const other = withIndex({
			...gm(),
			universe: { id: world.otherUniverseId, baseUniverseId: null }
		});
		const result = await search(other, 'Aldric Vane');
		expect(result.coverage).toEqual({ semantic: 'not_indexed' });
	});
});

/** LOR-1791: what the index holds is never what is quoted. */
describe('reranking what was found (LOR-1894)', () => {
	const found = async (reranker?: Reranker, embedder = hashingEmbedder) => {
		const { hits } = await corpusHits(
			gm(),
			{ embedder, reranker },
			'Aldric Vane, the hidden vault and the port city bank that lends against reputation',
			'gm'
		);
		return hits.map((hit) => `${hit.payload.url} ${hit.payload.text}`);
	};

	it('puts the passages in the order the reranker gives, having read their text', async () => {
		const before = await found();
		let read: string[] = [];
		const after = await found(async (_query, passages) => {
			read = passages;
			return passages.map((_, index) => ({ index: passages.length - 1 - index, score: 0 }));
		});
		expect(before.length).toBeGreaterThan(1);
		expect(after).toEqual([...before].reverse());
		expect(read.join('\n')).toContain('Waterdeep is a port city bank quarter');
	});

	it('sends the reranker nothing of the entries for a caller who is not the GM', async () => {
		let read: string[] = [];
		const { hits } = await corpusHits(
			viewer(),
			{
				embedder: hashingEmbedder,
				reranker: async (_query, passages) => {
					read = passages;
					return passages.map((_, index) => ({ index, score: 1 }));
				}
			},
			'Aldric Vane, the hidden vault and the port city bank that lends against reputation',
			'table'
		);
		// One outside page is left, so there is nothing to order.
		expect(read.join('\n')).not.toMatch(/Aldric|Vault|Drowned Concord/);
		expect(hits.map((hit) => hit.payload.url)).toEqual(['https://wiki.example.com/Waterdeep']);
	});

	it('keeps the order the search had when the reranker fails', async () => {
		const failing: Reranker = async () => {
			throw new Error('gateway down');
		};
		expect(await found(failing)).toEqual(await found());
	});

	it('finds nothing for a question nothing is close to, without asking for an order (B606)', async () => {
		let asked = false;
		const away = async (texts: string[]) =>
			texts.map(() => new Array<number>(VECTOR_SIZE).fill(-1));
		const hits = await found(async () => {
			asked = true;
			return [];
		}, away);
		expect(hits).toEqual([]);
		expect(asked).toBe(false);
	});

	/** A gateway on this machine that answers a rerank with the second passage first. */
	async function gateway(answer: boolean) {
		const sent: { providerOptions?: unknown }[] = [];
		const server = createServer((request, response) => {
			let body = '';
			request.on('data', (chunk) => (body += chunk));
			request.on('end', () => {
				sent.push(JSON.parse(body) as { providerOptions?: unknown });
				if (!answer) return;
				response.setHeader('content-type', 'application/json');
				response.end(
					JSON.stringify({
						ranking: [
							{ index: 1, relevanceScore: 0.9 },
							{ index: 0, relevanceScore: 0.1 }
						],
						usage: { tokens: 42 },
						providerMetadata: { gateway: { cost: '0.0001' } }
					})
				);
			});
		});
		await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
		const { port } = server.address() as AddressInfo;
		return {
			sent,
			credentials: { apiKey: 'vck_test', baseUrl: `http://127.0.0.1:${port}` },
			close: () => {
				server.closeAllConnections();
				server.close();
			}
		};
	}

	const recorded = () =>
		db
			.select()
			.from(modelCall)
			.where(
				and(eq(modelCall.operation, 'search.rerank'), eq(modelCall.universeId, world.universeId))
			)
			.orderBy(modelCall.createdAt);

	it('asks the gateway for no training and records what it billed, at no credits', async () => {
		const server = await gateway(true);
		try {
			const rerank = createGatewayReranker({
				db,
				userId: world.ownerId,
				universeId: world.universeId,
				credentials: server.credentials
			});
			expect(await rerank('who is Vane', ['a ruin', 'Vane is a captain'])).toEqual([
				{ index: 1, score: 0.9 },
				{ index: 0, score: 0.1 }
			]);
		} finally {
			server.close();
		}
		expect(server.sent[0]!.providerOptions).toEqual({
			gateway: { disallowPromptTraining: true }
		});
		const row = (await recorded()).at(-1)!;
		expect(row).toMatchObject({
			provider: 'voyage',
			modelId: 'rerank-2.5',
			inputTokens: 42,
			credits: 0
		});
		expect(row.costEur).toBeCloseTo(toEur(0.0001, 'USD'), 8);
	});

	it('gives up on a gateway that does not answer in time, and the search answers without it', async () => {
		const server = await gateway(false);
		try {
			const slow = createGatewayReranker({
				db,
				userId: world.ownerId,
				universeId: world.universeId,
				credentials: server.credentials,
				timeoutMs: 100
			});
			await expect(slow('who is Vane', ['a ruin', 'Vane is a captain'])).rejects.toThrow();
			expect(await found(slow)).toEqual(await found());
		} finally {
			server.close();
		}
	});
});

describe('a source is a sentence of an entry', () => {
	let own: World;
	let embeddingModel: string;
	let dataSourceId: string;

	/** The text the index embeds for an entry as a whole, as `matchTextFor` writes it. */
	const nameRow = (name: string, body: string) =>
		`${name}\ntype: item\nsummary: ${body.split('\n')[0]}`;

	async function write(name: string, body: string): Promise<string> {
		const [row] = await db
			.insert(entity)
			.values({
				universeId: own.universeId,
				slug: unique('entry'),
				name,
				body,
				kindId: SHIPPED_ENTITY_KIND_ID.item
			})
			.returning({ id: entity.id });
		return row!.id;
	}

	const index = (entityId: string, name: string, body: string) =>
		indexEntity(
			{ db, extractor: heuristicExtractor, embedder: sameVector },
			{
				dataSourceId,
				universeId: own.universeId,
				entityId,
				entityName: name,
				body,
				entityType: 'item',
				entityUpdatedAt: new Date(),
				entityMatchText: nameRow(name, body),
				embeddingModel,
				vectorSize: VECTOR_SIZE
			}
		);

	const byMeaning = (query: string, locale: 'en' | 'it' = 'en') =>
		search(
			{
				...contextFor(own, 'owner'),
				locale,
				retrieval: { embedder: sameVector }
			},
			query,
			20
		);

	const flat = (text: string) => stripMentionSyntax(text).replace(/\s+/g, ' ').trim();

	beforeAll(async () => {
		own = await seedWorld(db);
		const model = await resolveModel(db, 'embedding');
		embeddingModel = embeddingModelKey(model);
		dataSourceId = (await ownCanonDataSource(db, own.universeId)).id;
	});

	it('quotes an entry found by meaning alone once, from its text and never from the index', async () => {
		const body = 'La Campana di Rame appartiene a [[Livia Sarti]].';
		const id = await write('Campana di Rame', body);
		await index(id, 'Campana di Rame', body);

		const result = await byMeaning('un oggetto prezioso', 'it');

		const hits = result.results.filter((r: { entry: { id: string } | null }) => r.entry?.id === id);
		expect(hits).toHaveLength(1);
		expect(hits[0]).toMatchObject({
			via: 'semantic',
			statement: 'La Campana di Rame appartiene a Livia Sarti.',
			span: { start: 0, end: body.length }
		});
		expect(JSON.stringify(result)).not.toContain('type: item');
	});

	it('quotes what an entry says now, not what it said when it was indexed, and nothing of an empty one', async () => {
		const edited = await write('Salt Lamp', 'The salt lamp belongs to Marco.');
		await index(edited, 'Salt Lamp', 'The salt lamp belongs to Livia.');
		const emptied = await write('Iron Key', '');
		await index(emptied, 'Iron Key', 'The iron key opens the vault.');

		const result = await byMeaning('who owns it');

		const statements = result.results.map((r: { statement: string }) => r.statement);
		expect(statements).toContain('The salt lamp belongs to Marco.');
		expect(statements).not.toContain('The salt lamp belongs to Livia.');
		expect(
			result.results.filter((r: { entry: { id: string } | null }) => r.entry?.id === emptied)
		).toEqual([]);
	});

	it('quotes no text an entry does not hold, whatever was asked of the seeded world', async () => {
		const rows = await db.select().from(entity).where(eq(entity.universeId, own.universeId));
		for (const [i, row] of rows.entries()) {
			await index(row.id, row.name, row.body);
			// A third of the world is rewritten after it was indexed.
			if (i % 3 === 0 && row.body !== '') {
				await db
					.update(entity)
					.set({ body: `Rewritten since. ${row.body.slice(row.body.length / 2)}` })
					.where(eq(entity.id, row.id));
			}
		}
		const now = new Map(
			(await db.select().from(entity).where(eq(entity.universeId, own.universeId))).map((row) => [
				row.id,
				flat(row.body)
			])
		);
		const queries = [
			...rows.map((row) => `What is ${row.name}?`),
			...rows.map((row) => row.body.split('.')[0] ?? row.name).filter((q) => q !== ''),
			'type item summary'
		];

		let quoted = 0;
		for (const query of queries) {
			for (const hit of (await byMeaning(query.slice(0, 400))).results) {
				if (!hit.entry) continue;
				quoted += 1;
				expect(now.get(hit.entry.id), hit.statement).toContain(flat(hit.statement));
			}
		}
		expect(quoted).toBeGreaterThan(queries.length);
	}, 60_000);
});
