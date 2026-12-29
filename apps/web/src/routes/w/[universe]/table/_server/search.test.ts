/** LOR-1793: what the table's search by meaning sends and shows, over real points. Only the
 * embedding call and the configured model are stood in for. */
import { randomUUID } from 'node:crypto';
import {
	addExclusion,
	closeDb,
	createDataSource,
	createDb,
	createRulesPage,
	eq,
	type Db
} from '@canonry/db';
import { entity, SHIPPED_ENTITY_KIND_ID, universe, user } from '@canonry/db/schema';
import type { Reranker } from '@canonry/indexing';
import { embeddingModelKey, upsertLoreChunks, type LoreChunk } from '@canonry/vector';
import type * as Ai from '@canonry/ai';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fastLaneSearch, instantSearch } from './search.js';

const QWEN = { provider: 'alibaba', modelId: 'qwen3-embedding-4b' };
const OTHER = { provider: 'openai', modelId: 'text-embedding-3-large' };

const stub = vi.hoisted(() => ({
	model: {} as { provider: string; modelId: string },
	sent: [] as { text: string; signal: AbortSignal | undefined }[]
}));

vi.mock('@canonry/ai', async (original) => ({
	...(await original<typeof Ai>()),
	resolveModel: async () => stub.model
}));

vi.mock('@canonry/media', () => ({
	GatewayEmbeddingProvider: class {
		async embed(text: string, signal?: AbortSignal) {
			stub.sent.push({ text, signal });
			return [1, 0];
		}
	}
}));

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';

/** The urls of the page rows, in the order shown. */
const urls = (hits: object[]) => hits.map((hit) => ('url' in hit ? hit.url : undefined));

const ENTRY_BODY = 'She keeps the Gilded Rat. She was a field surgeon through the Sable Winter.';

describe('fastLaneSearch', () => {
	let db: Db;
	const userId = `table-search-${randomUUID()}`;
	const worlds: string[] = [];

	beforeAll(async () => {
		db = createDb(DATABASE_URL);
		await db.insert(user).values({ id: userId, name: 'GM', email: `${userId}@canonry.invalid` });
	});

	afterAll(async () => {
		for (const id of worlds) await db.delete(universe).where(eq(universe.id, id));
		await db.delete(user).where(eq(user.id, userId));
		await closeDb(db);
	});

	beforeEach(() => {
		stub.model = QWEN;
		stub.sent = [];
	});

	/** A world with one source, and a way to put a point in it `cosine` away from any query. */
	async function world() {
		const slug = `table-search-${randomUUID()}`;
		const [row] = await db
			.insert(universe)
			.values({ ownerUserId: userId, name: 'Table search', slug, kind: 'homebrew' })
			.returning();
		const universeId = row!.id;
		worlds.push(universeId);
		const source = await createDataSource(db, { universeId, type: 'text', name: 'Wiki' });
		const point = (
			url: string,
			cosine: number,
			extra: { text?: string; entityId?: string; kind?: 'body' | 'entity' } = {}
		): LoreChunk => ({
			id: randomUUID(),
			vector: [cosine, Math.sqrt(1 - cosine * cosine)],
			payload: {
				text: extra.text ?? `Something said on ${url}.`,
				breadcrumb: url,
				pageTitle: url,
				url,
				pageUpdatedAt: new Date().toISOString(),
				indexedAt: new Date().toISOString(),
				universeId,
				dataSourceId: source.id,
				entityId: extra.entityId ?? null,
				sectionSummary: '',
				questionsThisExcerptCanAnswer: [],
				excerptKeywords: [],
				pointKind: extra.kind ?? 'body',
				entityType: null,
				language: null
			}
		});
		const index = (points: LoreChunk[]) =>
			upsertLoreChunks(db, embeddingModelKey(stub.model), points);
		const search = (query = 'the surgeon', signal?: AbortSignal, reranker?: Reranker) =>
			fastLaneSearch(
				{
					db,
					userId,
					gatewayCredentials: () => ({ apiKey: 'k' }),
					locale: 'en',
					signal,
					reranker
				},
				universeId,
				query
			);
		return { universeId, sourceId: source.id, point, index, search };
	}

	// LOR-2092: the players may see this screen, so a rules page is its name beside the rows.
	it('names a rules page it found by meaning, in a world with nothing else indexed', async () => {
		const w = await world();
		const page = await createRulesPage(db, {
			universeId: w.universeId,
			title: 'Poisons',
			body: 'Whoever drinks nightshade rolls against Constitution.',
			origin: 'gm'
		});
		await w.index([w.point(`canonry://rules/${page.id}`, 0.99)]);

		expect(await w.search('zzz')).toEqual({
			lane: 'fast',
			hits: [],
			rules: [{ id: page.id, title: 'Poisons' }]
		});
	});

	it("shows an entry's own point as the entry, with a sentence of its text", async () => {
		const { universeId, point, index, search } = await world();
		const [entry] = await db
			.insert(entity)
			.values({
				universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'Mother Sennah',
				slug: 'mother-sennah',
				body: ENTRY_BODY
			})
			.returning();
		const url = `canonry://entity/${entry!.id}`;
		await index([
			point(url, 0.9, {
				text: 'Mother Sennah\ntype: character\nsummary: She keeps the Gilded Rat.',
				entityId: entry!.id,
				kind: 'entity'
			}),
			point(url, 0.8, { text: ENTRY_BODY, entityId: entry!.id })
		]);

		const { hits } = await search();

		expect(hits).toEqual([
			expect.objectContaining({
				id: entry!.id,
				slug: 'mother-sennah',
				name: 'Mother Sennah',
				type: 'character'
			})
		]);
		expect(ENTRY_BODY).toContain(hits[0]!.excerpt);
		expect(hits[0]!.excerpt).not.toBe('');
	});

	it('shows a GM-only entry found by meaning marked and with no sentence', async () => {
		const { universeId, point, index, search } = await world();
		const [entry] = await db
			.insert(entity)
			.values({
				universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'The Surgeon',
				slug: 'the-surgeon',
				body: ENTRY_BODY,
				visibility: 'gm_only'
			})
			.returning();
		await index([
			point(`canonry://entity/${entry!.id}`, 0.9, { text: ENTRY_BODY, entityId: entry!.id })
		]);

		const { hits } = await search();

		expect(hits).toEqual([
			expect.objectContaining({ name: 'The Surgeon', onlyYou: true, excerpt: '' })
		]);
	});

	it('shows three rows at most, one per page, best first', async () => {
		const { point, index, search } = await world();
		await index([
			point('wiki://a', 0.9),
			point('wiki://a', 0.85),
			point('wiki://b', 0.8),
			point('wiki://c', 0.7),
			point('wiki://d', 0.6)
		]);

		const { hits } = await search();

		expect(urls(hits)).toEqual(['wiki://a', 'wiki://b', 'wiki://c']);
	});

	it('shows the rows the reranker says answer, best first, and none when none does', async () => {
		const { point, index, search } = await world();
		await index([point('wiki://a', 0.9), point('wiki://b', 0.8), point('wiki://c', 0.3)]);
		const scores =
			(of: Record<string, number>): Reranker =>
			async (_query, passages) =>
				passages
					.map((passage, at) => ({ index: at, score: of[passage.split('\n')[0]!]! }))
					.sort((a, b) => b.score - a.score);

		const some = await search(
			'the surgeon',
			undefined,
			// `c` is under the cosine floor: a row the reranker reads and finds needs none.
			scores({ 'wiki://a': 0.2, 'wiki://b': 0.6, 'wiki://c': 0.7 })
		);
		const none = await search(
			'the printing press',
			undefined,
			scores({ 'wiki://a': 0.49, 'wiki://b': 0.3, 'wiki://c': 0.1 })
		);

		expect(urls(some.hits)).toEqual(['wiki://c', 'wiki://b']);
		expect(none.hits).toEqual([]);
	});

	// LOR-2003: rules pages are listed apart, so however near they are they take no entry's place.
	it('reads the rules pages apart from the entries and pages', async () => {
		const w = await world();
		const rules = await Promise.all(
			Array.from({ length: 12 }, (_, at) =>
				createRulesPage(db, {
					universeId: w.universeId,
					title: `Rule ${at}`,
					body: 'A rule.',
					origin: 'gm'
				})
			)
		);
		await w.index([
			...rules.map((page) => w.point(`canonry://rules/${page.id}`, 0.9)),
			w.point('wiki://a', 0.6)
		]);

		const found = await w.search('the surgeon', undefined, async (_query, passages) =>
			passages.map((_, index) => ({ index, score: 0.9 }))
		);

		expect(urls(found.hits)).toEqual(['wiki://a']);
		expect('rules' in found && found.rules).toHaveLength(3);
	});

	it('asks the reranker nothing for a query too short to judge', async () => {
		const { point, index, search } = await world();
		await index([point('wiki://near', 0.45)]);
		let asked = false;

		const { hits } = await search('ab', undefined, async () => {
			asked = true;
			return [];
		});

		expect(asked).toBe(false);
		expect(urls(hits)).toEqual(['wiki://near']);
	});

	it('drops the reranker call with the query the GM has typed past', async () => {
		const { point, index, search } = await world();
		await index([point('wiki://near', 0.45)]);
		const typedOn = new AbortController();
		let dropped: boolean | undefined;

		await search('the surgeon', typedOn.signal, async (_query, _passages, signal) => {
			typedOn.abort();
			dropped = signal?.aborted;
			throw new Error('aborted');
		});

		expect(dropped).toBe(true);
	});

	it('keeps the rows over the floor when the reranker fails', async () => {
		const { point, index, search } = await world();
		await index([point('wiki://near', 0.45), point('wiki://far', 0.3)]);

		const { hits } = await search('the surgeon', undefined, async () => {
			throw new Error('gateway down');
		});

		expect(urls(hits)).toEqual(['wiki://near']);
	});

	it("sends a Qwen3 model its query instruction, and shows what clears that model's floor", async () => {
		const { point, index, search } = await world();
		await index([point('wiki://near', 0.45), point('wiki://far', 0.3)]);

		const { hits } = await search('the surgeon');

		expect(stub.sent[0]!.text).toMatch(/^Instruct: .+\nQuery:the surgeon$/);
		expect(urls(hits)).toEqual(['wiki://near']);
	});

	it('sends another model the query as typed, under its own floor', async () => {
		stub.model = OTHER;
		const { point, index, search } = await world();
		await index([point('wiki://near', 0.55), point('wiki://between', 0.45)]);

		const { hits } = await search('the surgeon');

		expect(stub.sent[0]!.text).toBe('the surgeon');
		expect(urls(hits)).toEqual(['wiki://near']);
	});

	it("leaves out a page the source's exclusions name", async () => {
		const { sourceId, point, index, search } = await world();
		await addExclusion(db, { dataSourceId: sourceId, urlPattern: 'wiki://private/*' });
		await index([point('wiki://private/plot', 0.9), point('wiki://town', 0.8)]);

		const { hits } = await search();

		expect(urls(hits)).toEqual(['wiki://town']);
	});

	/** An entry with its own point, a little further from the query with each call. */
	async function entryIn(
		{ universeId, point, index }: Awaited<ReturnType<typeof world>>,
		name: string,
		body: string,
		cosine = 0.9
	) {
		const [entry] = await db
			.insert(entity)
			.values({
				universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name,
				slug: name.toLowerCase().replaceAll(' ', '-'),
				body
			})
			.returning();
		await index([
			point(`canonry://entity/${entry!.id}`, cosine, { entityId: entry!.id, kind: 'entity' })
		]);
	}

	// The screen is on the table: what a fence holds is not read off it by a player.
	it('quotes only what stands outside a secret or a GM note, keeping the row', async () => {
		const table = await world();
		await entryIn(
			table,
			'Mother Sennah',
			':::secret\nShe poisoned the magistrate.\n:::\n\nShe keeps the Gilded Rat.'
		);
		await entryIn(table, 'Corvin Ashe', ':::gmnote\nHe poisoned the magistrate too.\n:::', 0.8);
		await table.index([
			table.point('wiki://notes', 0.7, {
				text: 'She poisoned the magistrate.\n:::\nThe inn is loud.'
			})
		]);

		const { hits } = await table.search('who poisoned the magistrate');

		expect(hits.map((hit) => hit.excerpt)).toEqual(['She keeps the Gilded Rat.', '', '']);
	});

	it("starts a name's first words outside the fences too", async () => {
		const table = await world();
		const secret = 'He is the lost heir of Valdoria and nobody alive knows it. '.repeat(4);
		await entryIn(table, 'Tomas Reed', `:::secret\n${secret}\n:::\n\nA quiet fisherman.`);
		await entryIn(table, 'Tomas Black', `:::gmnote\nDies in session four.\n:::`);

		const hits = await instantSearch(db, table.universeId, 'Tomas');

		expect(hits.map((hit) => [hit.name, hit.excerpt])).toEqual([
			['Tomas Black', ''],
			['Tomas Reed', 'A quiet fisherman.']
		]);
	});

	it('hands the embedding call the signal that drops it', async () => {
		const { point, index, search } = await world();
		await index([point('wiki://a', 0.9)]);
		const { signal } = new AbortController();

		await search('the surgeon', signal);

		expect(stub.sent[0]!.signal).toBe(signal);
	});
});
