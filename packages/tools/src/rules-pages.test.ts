/**
 * LOR-2090: what search finds of a world's rules pages, and for whom. Every reader of search hits
 * in this package, against a real Postgres with `pgvector`.
 */
import {
	closeDb,
	createRulesPage,
	deleteRulesPage,
	ownCanonDataSource,
	updateRulesPage,
	type Db
} from '@canonry/db';
import { modelConfig, universe } from '@canonry/db/schema';
import { resolveModel } from '@canonry/ai';
import { heuristicExtractor, indexEntity, indexRulesPage, type OwnCanon } from '@canonry/indexing';
import { rulesPageUrl } from '@canonry/lang';
import { embeddingModelKey } from '@canonry/vector';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { toAiSdkTools } from './adapters/ai-sdk.js';
import type { ToolContext } from './context.js';
import { READ_TOOLS } from './registry.js';
import { corpusHits } from './search/retrieval.js';
import { sourcesFromHits } from './search/sources.js';
import { openTestDb } from './test-db.js';
import { searchCanon } from './tools/search-canon.js';
import { contextFor, seedWorld, unique, type World } from './test-fixtures.js';

const VECTOR_SIZE = 256;

type Found = z.output<typeof searchCanon.outputSchema>;

const PRICES = [
	'## Weapons',
	'',
	'| Weapon | Cost | Damage |',
	'| --- | --- | --- |',
	'| Longsword | 15 gp | 1d8 |',
	'| Glaive | 20 gp | 1d10 |',
	''
].join('\n');

/** Every text is as near to every other: what is found by meaning, words playing no part. */
const sameVector = async (texts: string[]) =>
	texts.map(() => Array.from({ length: VECTOR_SIZE }, (_, i) => (i === 0 ? 1 : 0)));

let db: Db;
let world: World;

beforeAll(async () => {
	db = openTestDb();
	world = await seedWorld(db);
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
});

afterAll(async () => {
	await closeDb(db);
});

async function search(ctx: ToolContext, query: string): Promise<Found> {
	const tool = toAiSdkTools(READ_TOOLS, ctx)['search_canon'];
	const found = await (tool!.execute as (i: unknown, o: unknown) => Promise<unknown>)(
		{ query },
		{ toolCallId: 't', messages: [] }
	);
	return searchCanon.outputSchema.parse(found);
}

const gm = () => contextFor(world, 'owner');
const viewer = () => contextFor(world, 'viewer');
const withIndex = (ctx: ToolContext): ToolContext => ({
	...ctx,
	retrieval: { embedder: sameVector }
});

async function ownCanonOf(universeId: string): Promise<OwnCanon> {
	const model = await resolveModel(db, 'embedding');
	return {
		embeddingModel: embeddingModelKey(model),
		vectorSize: VECTOR_SIZE,
		dataSourceId: (await ownCanonDataSource(db, universeId)).id
	};
}

async function page(universeId: string, title: string, body: string, indexed = false) {
	const row = await createRulesPage(db, { universeId, title, body, origin: 'gm' });
	if (indexed) {
		await indexRulesPage(
			{ db, extractor: heuristicExtractor, embedder: sameVector },
			{ ...(await ownCanonOf(universeId)), universeId, pageId: row.id }
		);
	}
	return row;
}

const ruleIds = (found: Found): string[] =>
	found.results.flatMap((hit) => (hit.rulesPage ? [hit.rulesPage.id] : []));

describe('search_canon over rules pages, by their words', () => {
	it('gives the GM the row that answers, with its page and its span, and no index', async () => {
		const prices = await page(world.universeId, 'Price list', PRICES);

		const result = await search(gm(), 'What does a longsword cost?');

		const hit = result.results.find((r) => r.rulesPage?.id === prices.id)!;
		expect(hit).toMatchObject({
			via: 'lexical',
			entry: null,
			rulesPage: { id: prices.id, title: 'Price list' },
			statement: 'Longsword | 15 gp | 1d8'
		});
		expect(prices.body.slice(hit.span!.start, hit.span!.end)).toBe(hit.statement);
		await deleteRulesPage(db, world.universeId, prices.id);
	});

	it('gives a viewer nothing of a rules page (guardrail 6)', async () => {
		const prices = await page(world.universeId, 'Price list', PRICES);

		const result = await search(viewer(), 'What does a longsword cost?');

		expect(JSON.stringify(result)).not.toContain('15 gp');
		expect(ruleIds(result)).toEqual([]);
		await deleteRulesPage(db, world.universeId, prices.id);
	});

	it("never reaches another world's page", async () => {
		const theirs = await page(world.otherUniverseId, 'Price list', PRICES);

		expect(ruleIds(await search(gm(), 'What does a longsword cost?'))).toEqual([]);
		await deleteRulesPage(db, world.otherUniverseId, theirs.id);
	});
});

describe('search_canon over rules pages, by meaning', () => {
	it('gives the GM an indexed page and a viewer none of it', async () => {
		const prices = await page(world.universeId, 'Price list', PRICES, true);

		const forGm = await search(withIndex(gm()), 'zzz qqq');
		expect(ruleIds(forGm)).toEqual([prices.id]);
		expect(forGm.coverage.semantic).toBe('searched');

		const forViewer = await search(withIndex(viewer()), 'zzz qqq');
		expect(ruleIds(forViewer)).toEqual([]);
		expect(JSON.stringify(forViewer)).not.toContain('Longsword');
		await deleteRulesPage(db, world.universeId, prices.id);
	});

	it('does not even send a rules page to a viewer search', async () => {
		const prices = await page(world.universeId, 'Price list', PRICES, true);
		const retrieval = { embedder: sameVector };

		const gmHits = await corpusHits(gm(), retrieval, 'zzz qqq', 'gm');
		const tableHits = await corpusHits(viewer(), retrieval, 'zzz qqq', 'table');

		expect(gmHits.hits.map((h) => h.payload.url)).toContain(rulesPageUrl(prices.id));
		expect(tableHits.hits.map((h) => h.payload.url)).not.toContain(rulesPageUrl(prices.id));
		// And a hit that reached the builder all the same is dropped there.
		const built = await sourcesFromHits(gm(), gmHits.hits, {
			question: 'zzz',
			locale: 'en',
			audience: 'table'
		});
		expect(JSON.stringify(built)).not.toContain('Longsword');
		await deleteRulesPage(db, world.universeId, prices.id);
	});

	it('quotes a page as it reads now, and nothing of a deleted one', async () => {
		const prices = await page(world.universeId, 'Price list', PRICES, true);
		await updateRulesPage(db, world.universeId, prices.id, {
			title: 'Price list',
			body: PRICES.replace('15 gp', '18 gp')
		});

		const after = await search(withIndex(gm()), 'zzz qqq');
		expect(JSON.stringify(after)).not.toContain('15 gp');
		expect(ruleIds(after)).toEqual([prices.id]);

		await deleteRulesPage(db, world.universeId, prices.id);
		expect(ruleIds(await search(withIndex(gm()), 'zzz qqq'))).toEqual([]);
	});

	it("gives a derived world its own pages, its base's entries and none of its base's pages", async () => {
		const [derived] = await db
			.insert(universe)
			.values({
				ownerUserId: world.ownerId,
				name: 'Derived',
				slug: unique('derived'),
				kind: 'derived',
				baseUniverseId: world.universeId
			})
			.returning({ id: universe.id });
		const base = await page(world.universeId, 'Base prices', 'A pint costs 2 cp.', true);
		const own = await page(derived!.id, 'Our prices', 'A pint costs 3 cp.', true);
		const canon = await ownCanonOf(world.universeId);
		await indexEntity(
			{ db, extractor: heuristicExtractor, embedder: sameVector },
			{
				...canon,
				universeId: world.universeId,
				entityId: world.e.valdoria,
				entityName: 'Valdoria',
				body: 'Valdoria is a port city on the Sable Strait.',
				entityType: 'place',
				entityUpdatedAt: new Date(),
				entityMatchText: 'Valdoria place'
			}
		);
		const ctx = {
			...gm(),
			universe: { id: derived!.id, baseUniverseId: world.universeId }
		};

		const found = await corpusHits(ctx, { embedder: sameVector }, 'zzz qqq', 'gm');

		const urls = found.hits.map((h) => h.payload.url);
		expect(urls).toContain(rulesPageUrl(own.id));
		expect(urls).not.toContain(rulesPageUrl(base.id));
		expect(urls.some((url) => url.startsWith('canonry://entity/'))).toBe(true);
		await deleteRulesPage(db, world.universeId, base.id);
	});
});
