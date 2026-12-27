/**
 * Lore and prompt points against a real Postgres with `pgvector` (issue #57, LOR-1766).
 */
import { randomUUID } from 'node:crypto';
import { closeDb, eq, type Db } from '@canonry/db';
import {
	dataSource,
	entity,
	entityKind,
	lorePoint,
	promptPoint,
	universe,
	user,
	SHIPPED_ENTITY_KIND_ID
} from '@canonry/db/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	countLorePoints,
	deleteLorePage,
	findPageUpdatedAt,
	hasLorePoints,
	queryLore,
	queryLoreLegs,
	upsertLoreChunks,
	urlMatchesPattern,
	type LoreChunk,
	type LoreChunkPayload
} from './lore.js';
import { findNearestPrompt, recordPrompt } from './prompts.js';
import { openTestDb } from './test-db.js';

const MODEL = 'alibaba/qwen3-embedding-4b';
const OTHER_MODEL = 'openai/text-embedding-3-small';

let db: Db;
beforeAll(() => {
	db = openTestDb();
});
afterAll(async () => {
	await closeDb(db);
});

/** A universe with one data source and one entry. */
async function world() {
	const ownerId = `user-${randomUUID()}`;
	await db
		.insert(user)
		.values({ id: ownerId, name: 'GM', email: `${ownerId}@canonry.invalid`, emailVerified: true });
	const [row] = await db
		.insert(universe)
		.values({ ownerUserId: ownerId, name: 'W', slug: `w-${randomUUID()}`, kind: 'homebrew' })
		.returning();
	const [source] = await db
		.insert(dataSource)
		.values({ universeId: row!.id, type: 'wiki', name: 'Wiki' })
		.returning();
	const [entry] = await db
		.insert(entity)
		.values({
			universeId: row!.id,
			kindId: SHIPPED_ENTITY_KIND_ID.place,
			name: 'The Gilded Rat',
			slug: `e-${randomUUID()}`,
			aliases: [],
			body: ''
		})
		.returning();
	return { universeId: row!.id, dataSourceId: source!.id, entityId: entry!.id };
}

/** A point whose cosine to `[1, 0, 0]` is `similarity`. */
function chunk(
	at: { universeId: string; dataSourceId: string },
	similarity: number,
	overrides: Partial<LoreChunkPayload> = {}
): LoreChunk {
	return {
		id: randomUUID(),
		vector: [similarity, Math.sqrt(1 - similarity ** 2), 0],
		payload: {
			text: `at ${similarity}`,
			breadcrumb: 'Page',
			pageTitle: 'Page',
			url: `https://wiki.example.com/${similarity}`,
			pageUpdatedAt: '2026-01-02T03:04:05.006Z',
			indexedAt: '2026-01-02T03:04:05.006Z',
			universeId: at.universeId,
			dataSourceId: at.dataSourceId,
			entityId: null,
			sectionSummary: '',
			questionsThisExcerptCanAnswer: [],
			excerptKeywords: ['rat'],
			pointKind: 'body',
			entityType: null,
			language: 'en',
			...overrides
		}
	};
}

const QUERY = [1, 0, 0];

describe('lore points', () => {
	it('answers only the universe and the embedding model asked about', async () => {
		const here = await world();
		const there = await world();
		await upsertLoreChunks(db, MODEL, [chunk(here, 0.5)]);
		// Nearer than anything above, in another world and under another model.
		await upsertLoreChunks(db, MODEL, [chunk(there, 0.9)]);
		await upsertLoreChunks(db, OTHER_MODEL, [chunk(here, 0.95)]);

		const found = async (universeId: string, model: string) =>
			(await queryLore(db, { universeId, model, vector: QUERY })).map((hit) => hit.payload.text);
		expect(await found(here.universeId, MODEL)).toEqual(['at 0.5']);
		expect(await found(there.universeId, OTHER_MODEL)).toEqual([]);
		expect(await hasLorePoints(db, { universeId: there.universeId, model: OTHER_MODEL })).toBe(
			false
		);
		const page = { dataSourceId: here.dataSourceId, url: 'https://wiki.example.com/0.5' };
		for (const scope of [
			{ universeId: there.universeId, model: MODEL },
			{ universeId: here.universeId, model: OTHER_MODEL }
		]) {
			expect(await countLorePoints(db, { ...scope, ...page })).toBe(0);
			expect(await findPageUpdatedAt(db, { ...scope, ...page })).toBeNull();
			await deleteLorePage(db, { ...scope, ...page });
		}
		expect(await found(here.universeId, MODEL)).toEqual(['at 0.5']);
	});

	it('ranks by cosine, cuts at the threshold and the limit, and drops excluded urls', async () => {
		const here = await world();
		const points = [0.2, 0.9, 0.6, 0.8].map((similarity) => chunk(here, similarity));
		await upsertLoreChunks(db, MODEL, points);
		const query = { universeId: here.universeId, model: MODEL, vector: QUERY };

		const all = await queryLore(db, query);
		expect(all.map((hit) => hit.payload.text)).toEqual(['at 0.9', 'at 0.8', 'at 0.6', 'at 0.2']);
		expect(all[0]!.score).toBeCloseTo(0.9, 3);
		expect(all[0]!.payload).toEqual(points[1]!.payload);
		expect((await queryLore(db, { ...query, limit: 2 })).length).toBe(2);
		expect((await queryLore(db, { ...query, scoreThreshold: 0.7 })).length).toBe(2);
		expect(
			(
				await queryLore(db, { ...query, excludedUrlPatterns: ['https://wiki.example.com/0.9'] })
			).map((hit) => hit.payload.text)
		).toEqual(['at 0.8', 'at 0.6', 'at 0.2']);
	});

	it('replaces a point written again, and keeps an entry name point when its body goes', async () => {
		const here = await world();
		const url = 'canonry://entity/x';
		const body = chunk(here, 0.5, { url });
		const name = chunk(here, 0.6, { url, pointKind: 'entity', text: 'name' });
		await upsertLoreChunks(db, MODEL, [body, name]);
		await upsertLoreChunks(db, MODEL, [{ ...body, payload: { ...body.payload, text: 'new' } }]);
		const scope = { universeId: here.universeId, model: MODEL, dataSourceId: here.dataSourceId };
		expect(await countLorePoints(db, scope)).toBe(2);
		const texts = async () =>
			(await queryLore(db, { ...scope, vector: QUERY })).map((hit) => hit.payload.text);
		expect(await texts()).toEqual(['name', 'new']);
		await deleteLorePage(db, { ...scope, url, pointKind: 'body' });
		expect(await texts()).toEqual(['name']);
		expect(await findPageUpdatedAt(db, { ...scope, url })).toBeNull();
	});

	it('leaves no point behind a deleted entry, data source or universe', async () => {
		const here = await world();
		const kept = await world();
		await upsertLoreChunks(db, MODEL, [
			chunk(here, 0.5),
			chunk(here, 0.6),
			chunk(here, 0.8, { entityId: here.entityId, pointKind: 'entity' }),
			chunk(kept, 0.7)
		]);
		const stored = async (universeId: string) =>
			(await db.select().from(lorePoint).where(eq(lorePoint.universeId, universeId))).map(
				(row) => row.text
			);
		await db.delete(entity).where(eq(entity.id, here.entityId));
		expect((await stored(here.universeId)).sort()).toEqual(['at 0.5', 'at 0.6']);
		await db.delete(dataSource).where(eq(dataSource.id, here.dataSourceId));
		expect(await stored(here.universeId)).toEqual([]);

		const gone = await world();
		await upsertLoreChunks(db, MODEL, [chunk(gone, 0.5)]);
		await recordPrompt(db, {
			universeId: gone.universeId,
			model: MODEL,
			pointId: randomUUID(),
			kind: 'portrait',
			vector: QUERY,
			vectorSize: 3,
			mediaAssetIds: [randomUUID()]
		});
		await db.delete(universe).where(eq(universe.id, gone.universeId));
		expect(await stored(gone.universeId)).toEqual([]);
		expect(
			await db.select().from(promptPoint).where(eq(promptPoint.universeId, gone.universeId))
		).toEqual([]);
		expect(await stored(kept.universeId)).toEqual(['at 0.7']);
	});
});

describe('prompt points', () => {
	it('matches only the universe, model, kind and shape asked about, at the threshold', async () => {
		const here = await world();
		const there = await world();
		const pointId = randomUUID();
		const mediaAssetIds = [randomUUID()];
		await recordPrompt(db, {
			universeId: here.universeId,
			model: MODEL,
			pointId,
			kind: 'portrait',
			aspectRatio: '3:4',
			vector: QUERY,
			vectorSize: 3,
			mediaAssetIds
		});
		const ask = {
			universeId: here.universeId,
			model: MODEL,
			kind: 'portrait',
			aspectRatio: '3:4',
			vector: QUERY,
			scoreThreshold: 0.94
		};
		expect(await findNearestPrompt(db, ask)).toEqual({
			pointId,
			score: expect.closeTo(1, 3),
			mediaAssetIds
		});
		for (const miss of [
			{ universeId: there.universeId },
			{ model: OTHER_MODEL },
			{ kind: 'scene' },
			{ aspectRatio: '1:1' },
			{ vector: [0.9, Math.sqrt(1 - 0.81), 0] }
		]) {
			expect(await findNearestPrompt(db, { ...ask, ...miss })).toBeNull();
		}
	});
});

describe('recordPrompt', () => {
	it('refuses a vector of another width than the model’s and stores nothing', async () => {
		const here = await world();
		await expect(
			recordPrompt(db, {
				universeId: here.universeId,
				model: MODEL,
				pointId: randomUUID(),
				kind: 'portrait',
				vector: [1, 0],
				vectorSize: 3,
				mediaAssetIds: [randomUUID()]
			})
		).rejects.toThrow('2-dimension');
		expect(
			await db.select().from(promptPoint).where(eq(promptPoint.universeId, here.universeId))
		).toEqual([]);
	});
});

describe('urlMatchesPattern', () => {
	it('reads * as any run of characters and everything else literally', () => {
		expect(urlMatchesPattern('https://a.example.com/x.y', 'https://a.example.com/*')).toBe(true);
		expect(urlMatchesPattern('https://a.example.com/xzy', 'https://a.example.com/x.y')).toBe(false);
	});
});

describe('the keyword leg (LOR-1260)', () => {
	const ask = async (universeId: string, text: string, excludedUrlPatterns: string[] = []) =>
		queryLoreLegs(db, { universeId, model: MODEL, vector: QUERY, text, excludedUrlPatterns });
	const textsOf = (hits: { payload: LoreChunkPayload }[]) =>
		hits.map((hit) => hit.payload.text).sort();

	it('finds a passage by a word as its own language stems it, scored by similarity', async () => {
		const here = await world();
		await upsertLoreChunks(db, MODEL, [
			chunk(here, 0.3, { text: 'I ladri stanno nella cripta', language: 'it' }),
			chunk(here, 0.2, { text: 'Two keys open the strongbox', language: 'en' }),
			chunk(here, 0.1, { text: 'Schlüssel: Halvard', language: null })
		]);

		expect(textsOf((await ask(here.universeId, 'ladro')).keyword)).toEqual([
			'I ladri stanno nella cripta'
		]);
		const [key] = (await ask(here.universeId, 'who holds the key?')).keyword;
		expect(key!.payload.text).toBe('Two keys open the strongbox');
		expect(key!.score).toBeCloseTo(0.2, 3);
		expect(textsOf((await ask(here.universeId, 'halvard')).keyword)).toEqual([
			'Schlüssel: Halvard'
		]);
	});

	it('does not match a passage on a word that is a stopword in English or in Italian', async () => {
		const here = await world();
		await upsertLoreChunks(db, MODEL, [
			// Indexed by `simple` or by the other language, so these words are kept as they are.
			chunk(here, 0.3, { text: 'the of who', language: null }),
			chunk(here, 0.2, { text: 'il di che', language: 'en' })
		]);

		const found = await ask(here.universeId, 'who holds the ledger of il Conte, e di che colore?');
		expect(found.keyword).toEqual([]);
		// Nothing to look for at all still answers the dense leg.
		const stopwords = await ask(here.universeId, 'the of il di');
		expect(stopwords.keyword).toEqual([]);
		expect(stopwords.dense).toHaveLength(2);
	});

	it('keeps to the universe, the model and the exclusions, in both legs', async () => {
		const here = await world();
		const there = await world();
		await upsertLoreChunks(db, MODEL, [
			chunk(here, 0.5, { text: 'rat one' }),
			chunk(here, 0.6, { text: 'rat two' }),
			chunk(there, 0.9, { text: 'rat three' })
		]);
		await upsertLoreChunks(db, OTHER_MODEL, [chunk(here, 0.95, { text: 'rat four' })]);

		const found = await ask(here.universeId, 'rat', ['https://wiki.example.com/0.6']);
		expect(textsOf(found.keyword)).toEqual(['rat one']);
		expect(textsOf(found.dense)).toEqual(['rat one']);
	});

	it('cuts each leg at the limit, the dense one by similarity and the words one by rank', async () => {
		const here = await world();
		await upsertLoreChunks(db, MODEL, [
			chunk(here, 0.9, { text: 'a quiet harbour' }),
			chunk(here, 0.2, { text: 'rat rat rat' }),
			chunk(here, 0.3, { text: 'one rat among many other words that dilute it' })
		]);

		const found = await queryLoreLegs(db, {
			universeId: here.universeId,
			model: MODEL,
			vector: QUERY,
			text: 'rat',
			limit: 1
		});
		expect(found.dense.map((hit) => hit.payload.text)).toEqual(['a quiet harbour']);
		expect(found.keyword.map((hit) => hit.payload.text)).toEqual(['rat rat rat']);
		// The words leg keeps its own order, which similarity would reverse.
		const all = await ask(here.universeId, 'rat');
		expect(all.keyword.map((hit) => hit.payload.text)).toEqual([
			'rat rat rat',
			'one rat among many other words that dilute it'
		]);
	});
});

describe('rules pages (LOR-2090)', () => {
	const rules = (at: Parameters<typeof chunk>[0], similarity: number, name: string) =>
		chunk(at, similarity, { url: `canonry://rules/${name}`, text: name });

	it('are read only for the universe whose pages a search asks for, in both legs', async () => {
		const base = await world();
		const derived = await world();
		await upsertLoreChunks(db, MODEL, [
			chunk(base, 0.5, { text: 'base passage rat' }),
			rules(base, 0.9, 'base rules rat'),
			rules(derived, 0.8, 'own rules rat')
		]);
		const scope = { universeId: base.universeId, model: MODEL, vector: QUERY };
		const found = async (rulesPagesOf?: string) => {
			const legs = await queryLoreLegs(db, { ...scope, rulesPagesOf, text: 'rat' });
			const dense = await queryLore(db, { ...scope, rulesPagesOf });
			return [dense, legs.dense, legs.keyword].map((hits) =>
				hits.map((hit) => hit.payload.text).sort()
			);
		};

		expect(await found()).toEqual(Array(3).fill(['base passage rat']));
		expect(await found(base.universeId)).toEqual(
			Array(3).fill(['base passage rat', 'base rules rat'])
		);
		expect(await found(derived.universeId)).toEqual(
			Array(3).fill(['base passage rat', 'own rules rat'])
		);
		expect(await hasLorePoints(db, { universeId: derived.universeId, model: MODEL })).toBe(false);
		expect(
			await hasLorePoints(db, {
				universeId: derived.universeId,
				model: MODEL,
				rulesPagesOf: derived.universeId
			})
		).toBe(true);
	});
});
