import type { Db } from '@canonry/db';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fastLaneSearch } from './search.js';

/** Every point of the world, as the vector store would rank them: the store's own floor and
 * limit are applied here, so what the test sees is what the search asked for. */
let points: { url: string; score: number; text: string }[] = [];

vi.mock('@canonry/ai', () => ({
	chargeFor: async () => undefined,
	resolveModel: async () => ({ provider: 'alibaba', modelId: 'qwen3-embedding-4b' }),
	ModelNotConfiguredError: class extends Error {}
}));
vi.mock('@canonry/media', () => ({
	GatewayEmbeddingProvider: class {
		embed = async () => [1];
	}
}));
vi.mock('@canonry/vector', () => ({
	// Both shapes of "is anything indexed, and where": a Qdrant collection, or rows in Postgres.
	collectionExists: async () => true,
	loreCollectionNameForModel: () => 'lore',
	hasLorePoints: async () => true,
	embeddingModelKey: () => 'lore',
	// The query is the last argument whatever carries the store.
	queryLore: async (...args: unknown[]) => {
		const query = args.at(-1) as { limit: number; scoreThreshold: number };
		return points
			.filter((point) => point.score >= query.scoreThreshold)
			.sort((a, b) => b.score - a.score)
			.slice(0, query.limit)
			.map((point) => ({
				score: point.score,
				payload: {
					url: point.url,
					pageTitle: point.url,
					breadcrumb: point.url,
					text: point.text
				}
			}));
	}
}));

async function search() {
	const deps = {
		db: {} as Db,
		userId: 'gm',
		qdrant: {} as never,
		gatewayCredentials: () => ({ apiKey: 'unused' }),
		locale: 'en' as const
	};
	const result = await fastLaneSearch(deps, 'world', 'who is this');
	return result.lane === 'fast' ? result.hits : [];
}

describe('the table search by meaning', () => {
	beforeEach(() => {
		points = [];
	});

	it('shows one row for an entry that several points find, with the best of them', async () => {
		points = [
			{ url: 'entry:vane', score: 0.62, text: 'body' },
			{ url: 'entry:vane', score: 0.71, text: 'name' },
			{ url: 'entry:oswald', score: 0.6, text: 'other' }
		];

		const hits = await search();

		expect(hits.map((hit) => [hit.url, hit.excerpt])).toEqual([
			['entry:vane', 'name'],
			['entry:oswald', 'other']
		]);
	});

	it('shows only the few best of many matches, however many points the first of them has', async () => {
		points = [
			...Array.from({ length: 6 }, (_, i) => ({
				url: 'entry:long',
				score: 0.8 - i / 100,
				text: `chunk ${i}`
			})),
			...Array.from({ length: 12 }, (_, i) => ({
				url: `entry:${i}`,
				score: 0.7 - i / 100,
				text: 'x'
			}))
		];

		const urls = (await search()).map((hit) => hit.url);

		expect(urls.slice(0, 3)).toEqual(['entry:long', 'entry:0', 'entry:1']);
		expect(urls.length).toBeLessThanOrEqual(5);
		expect(new Set(urls).size).toBe(urls.length);
	});

	it('shows nothing when everything scores as low as an unrelated entry does', async () => {
		points = [
			{ url: 'entry:a', score: 0.3, text: 'a' },
			{ url: 'entry:b', score: 0.2, text: 'b' }
		];

		expect(await search()).toEqual([]);
	});
});
