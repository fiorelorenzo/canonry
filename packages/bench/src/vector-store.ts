/**
 * Qdrant against Postgres with `pgvector` for the lore index (LOR-1262, SPEC.md §11.3), on the
 * same vectors in both, so that the comparison is of the stores alone.
 *
 *   DATABASE_URL=... QDRANT_URL=... AI_GATEWAY_API_KEY=... pnpm --filter @canonry/bench vector-store index --vault=../../.data/corpus/valdris
 *   DATABASE_URL=... QDRANT_URL=... pnpm --filter @canonry/bench vector-store measure
 *
 * Both URLs must point at throwaway containers of their own: the Postgres one needs `pgvector`
 * and holds the product tables and the `lore_point` table this creates.
 *
 * `index` pays the gateway once: the sample world (`worldV2`) and the Valdris vault go into one
 * universe through the product's own indexing path, the gold retrieval corpus into a second, and
 * every question is embedded and cached. `measure` calls no model: it reads the points back out
 * of Qdrant, loads them into Postgres, and measures quality, latency, build and write time.
 *
 * Ten further universes, noisy copies of the world (cosine about 0.7 to their original), stand
 * beside it so that the tenancy filter has something to filter, and one universe of ten times
 * the world's size shows where an exact scan stops fitting.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { loadavg } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { resolveModel } from '@canonry/ai';
import { closeDb, createDb, sql as raw } from '@canonry/db';
import {
	runRetrievalEval,
	valdoriaReachRetrieval,
	valdoriaReachRetrievalItalian,
	type GoldQuestion,
	type RetrievalHit
} from '@canonry/eval';
import {
	chunkPointId,
	heuristicExtractor,
	keywordMatchCount,
	DEFAULT_THRESHOLD,
	DEFAULT_TOP_K,
	KEYWORD_BOOST_PER_MATCH
} from '@canonry/indexing';
import { detectLanguage } from '@canonry/lang';
import {
	createVectorClient,
	deleteLorePage,
	ensureCollection,
	loreCollectionNameForModel,
	queryLore,
	upsertLoreChunks,
	upsertPoints,
	type LoreChunk,
	type QdrantClient
} from '@canonry/vector';
import postgres from 'postgres';
import { worldV2 } from './corpus/valdoria-reach.js';
import { ASK_QUESTIONS } from './corpus/gold.js';
import { seedWorld } from './corpus/seed.js';
import { benchEmbedder } from './embedder.js';
import { dataDir, loadEnv, requireEnv } from './env.js';
import { benchFixture } from './fixture.js';
import { indexCorpus } from './index-corpus.js';
import { indexVault } from './index-vault.js';
import { gatewayBalance } from './models/credits.js';

const DIMENSIONS = 2560;
/** What a search asks the store for: `retrieveForUniverse`'s `topK * 4`. */
const CANDIDATES = DEFAULT_TOP_K * 4;
/** Reciprocal rank fusion's usual constant. */
const RRF_K = 60;
const DISTRACTOR_UNIVERSES = 10;
const BIG_COPIES = 10;
const CONCURRENCY = [1, 8, 32];
const QUERIES_PER_LEVEL: Record<number, number> = { 1: 200, 8: 400, 32: 640 };
const REPEATS = 3;
const SAVES = 200;
/** Table mode's fast lane (SPEC.md §8), the card's bound on p95. */
const BUDGET_MS = 500;

const GOLD_UNIVERSE = '00000000-0000-4000-8000-000000001262';
const BIG_UNIVERSE = '00000000-0000-4000-8000-000000001263';
const GOLD_SOURCE = '00000000-0000-4000-8000-000000001264';
const distractorId = (i: number) =>
	`00000000-0000-4000-8000-0000000020${String(i).padStart(2, '0')}`;

type Language = 'en' | 'it';

interface Question {
	corpus: 'gold' | 'world';
	id: string;
	language: Language;
	text: string;
	relevant: string[];
	vector: number[];
}

interface Manifest {
	worldUniverse: string;
	worldCollection: string;
	goldCollection: string;
	/** Entity id to slug, for reading a world hit as the gold's chunk id. */
	slugs: Record<string, string>;
	questions: Question[];
}

interface Point {
	id: string;
	vector: number[];
	payload: Record<string, unknown>;
}

const manifestPath = path.join(dataDir, 'vector-store-manifest.json');

async function index(vaultDir: string): Promise<void> {
	const before = await gatewayBalance();
	console.log(`gateway balance before: ${before.balanceUsd.toFixed(4)} USD`);
	const db = createDb(requireEnv('DATABASE_URL'), { max: 4, quiet: true });
	try {
		const fixture = await benchFixture(db);
		const seeded = await seedWorld(db, fixture.universeId, worldV2);
		const own = await indexCorpus(db, fixture.universeId);
		const vault = await indexVault(db, fixture.universeId, {
			dir: vaultDir,
			collectionName: own.collection
		});
		console.log(
			`world: ${own.chunks} own chunks, ${own.entityPoints} entry points, ${vault.chunks} vault chunks`
		);

		const embed = await benchEmbedder(db);
		const embedding = await resolveModel(db, 'embedding');
		const client = createVectorClient();
		const goldCollection = loreCollectionNameForModel(embedding, GOLD_UNIVERSE);
		await ensureCollection(client, {
			name: goldCollection,
			vectorSize: DIMENSIONS,
			onDimensionMismatch: 'throw'
		});
		const goldVectors = await embed(valdoriaReachRetrieval.chunks.map((chunk) => chunk.text));
		const now = new Date().toISOString();
		const gold: LoreChunk[] = await Promise.all(
			valdoriaReachRetrieval.chunks.map(async (chunk, i) => {
				const url = `canonry://gold/${chunk.id}`;
				const metadata = await heuristicExtractor({
					pageTitle: chunk.breadcrumb,
					breadcrumb: chunk.breadcrumb,
					text: chunk.text
				});
				return {
					id: chunkPointId(GOLD_SOURCE, url, 0),
					vector: goldVectors[i]!,
					payload: {
						text: chunk.text,
						breadcrumb: chunk.breadcrumb,
						pageTitle: chunk.breadcrumb,
						url,
						pageUpdatedAt: now,
						indexedAt: now,
						universeId: GOLD_UNIVERSE,
						dataSourceId: GOLD_SOURCE,
						...metadata,
						pointKind: 'body' as const,
						entityType: null,
						language: detectLanguage(chunk.text)
					}
				};
			})
		);
		await upsertLoreChunks(client, goldCollection, gold);

		const asked: Omit<Question, 'vector'>[] = [
			...valdoriaReachRetrieval.questions.map((q) => goldQuestion(q, 'en')),
			...valdoriaReachRetrievalItalian.questions.map((q) => goldQuestion(q, 'it')),
			...ASK_QUESTIONS.filter((q) => q.groundedIn.length > 0).map((q) => ({
				corpus: 'world' as const,
				id: q.id,
				language: q.language,
				text: q.question,
				relevant: q.groundedIn
			}))
		];
		const vectors = await embed(asked.map((q) => q.text));
		const manifest: Manifest = {
			worldUniverse: fixture.universeId,
			worldCollection: own.collection,
			goldCollection,
			slugs: Object.fromEntries([...seeded.idBySlug].map(([slug, id]) => [id, slug])),
			questions: asked.map((q, i) => ({ ...q, vector: vectors[i]! }))
		};
		mkdirSync(dataDir, { recursive: true });
		writeFileSync(manifestPath, JSON.stringify(manifest));
		const [spent] = await db.execute<{ eur: string }>(
			raw`select coalesce(sum(cost_eur), 0)::text as eur from model_call`
		);
		console.log(`embedding cost recorded by this database: ${Number(spent!.eur).toFixed(4)} EUR`);
	} finally {
		await closeDb(db);
	}
	const after = await gatewayBalance();
	console.log(
		`gateway balance after: ${after.balanceUsd.toFixed(4)} USD (the key is shared, so the difference is an upper bound)`
	);
}

const goldQuestion = (q: GoldQuestion, language: Language): Omit<Question, 'vector'> => ({
	corpus: 'gold',
	id: `${q.id}-${language}`,
	language,
	text: q.question,
	relevant: q.relevantChunkIds
});

async function readPoints(client: QdrantClient, collection: string): Promise<Point[]> {
	const points: Point[] = [];
	let offset: string | number | undefined;
	for (;;) {
		const page = await client.scroll(collection, {
			limit: 256,
			with_vector: true,
			with_payload: true,
			...(offset === undefined ? {} : { offset })
		});
		for (const point of page.points) {
			points.push({
				id: String(point.id),
				vector: point.vector as number[],
				payload: point.payload as Record<string, unknown>
			});
		}
		const next = page.next_page_offset;
		if (typeof next !== 'string' && typeof next !== 'number') return points;
		offset = next;
	}
}

/** A seeded generator, so that every run builds the same neighbouring universes. */
function gaussian(seed: number): () => number {
	let state = seed >>> 0 || 1;
	const uniform = () => {
		state ^= state << 13;
		state ^= state >>> 17;
		state ^= state << 5;
		return ((state >>> 0) + 1) / 4294967297;
	};
	return () => Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform());
}

/** Copies of `points` under another universe, each vector turned to a cosine of about 0.7. */
function noisyCopies(points: Point[], universeId: string, seed: number): Point[] {
	const random = gaussian(seed);
	const sigma = Math.sqrt((1 / 0.49 - 1) / DIMENSIONS);
	return points.map((point) => {
		const vector = point.vector.map((x) => x + sigma * random());
		const norm = Math.hypot(...vector);
		return {
			id: randomUUID(),
			vector: vector.map((x) => x / norm),
			payload: {
				...point.payload,
				universe_id: universeId,
				url: `${String(point.payload.url)}#${seed}`
			}
		};
	});
}

const literal = (vector: number[]): string => `[${vector.join(',')}]`;

const TS_CONFIG = `(case language when 'it' then 'italian'::regconfig when 'en' then 'english'::regconfig else 'simple'::regconfig end)`;

/** An OR of the question's words as English and as Italian reads them: a question is in one
 * language and the entry that answers it may be in the other. */
const tsQuery = (param: string): string =>
	`(replace(plainto_tsquery('english', ${param})::text, '&', '|')::tsquery || replace(plainto_tsquery('italian', ${param})::text, '&', '|')::tsquery)`;

/** Parameters are cast straight to their type: through `::text` a prepared statement's generic
 * plan parses the 2560 numbers again on every row, 8 s against 160 ms over 23640 rows.
 *
 * A scan of the universe's rows. The `+ 0` keeps the graph from answering: at default
 * settings it did, for a universe that is much of the table, and returned 40 rows of the 48
 * asked. */
const DENSE_EXACT = `select id, payload, 1 - (embedding <=> $1::halfvec(${DIMENSIONS})) as score
	from lore_point where universe_id = $2::uuid
	order by (embedding <=> $1::halfvec(${DIMENSIONS})) + 0 limit ${CANDIDATES}`;

/** The graph. `relaxed_order` returns its rows nearly in order, so they are sorted again. */
const DENSE_HNSW = `select id, payload, score from (
		select id, payload, 1 - (embedding <=> $1::halfvec(${DIMENSIONS})) as score
		from lore_point where universe_id = $2::uuid
		order by embedding <=> $1::halfvec(${DIMENSIONS}) limit ${CANDIDATES}
	) near order by score desc`;

/** The planner is free to answer a filtered search by reading the universe's rows instead,
 * which would measure a scan and not the graph. Comparing the id as text takes the btree away
 * from it, for this statement alone, and `enable_seqscan = off` the table scan. */
const DENSE_HNSW_FORCED = DENSE_HNSW.replace(
	'universe_id = $2::uuid',
	'universe_id::text = $2::text'
);

const KEYWORD = `with asked as materialized (select ${tsQuery('$1')} as q)
	select id, payload, ts_rank_cd(fts, q, 1) as score
	from lore_point, asked
	where universe_id = $2::text::uuid and fts @@ q order by score desc, id limit ${CANDIDATES}`;

/** Both legs in one statement, fused by reciprocal rank, for the latency of the whole. */
const hybrid = (dense: string): string => {
	const denseLeg = dense.replaceAll('$2', '$3').replaceAll('$1', '$2');
	return `with d as (select id, payload, row_number() over (order by score desc) as rank from (${denseLeg}) a where score >= ${DEFAULT_THRESHOLD}),
		k as (select id, payload, row_number() over (order by score desc, id) as rank from (${KEYWORD.replace('$2', '$3')}) b)
		select coalesce(d.id, k.id) as id, coalesce(d.payload, k.payload) as payload,
			coalesce(1.0 / (${RRF_K} + d.rank), 0) + coalesce(1.0 / (${RRF_K} + k.rank), 0) as score
		from d full join k on k.id = d.id order by score desc limit ${DEFAULT_TOP_K}`;
};

async function timed<T>(run: () => Promise<T>): Promise<{ ms: number; value: T }> {
	const start = performance.now();
	const value = await run();
	return { ms: performance.now() - start, value };
}

async function loadPostgres(
	pg: postgres.Sql,
	universes: Map<string, Point[]>
): Promise<Record<string, number>> {
	await pg.unsafe('create extension if not exists vector');
	await pg.unsafe('drop table if exists lore_point');
	await pg.unsafe(`create table lore_point (
		id uuid primary key,
		universe_id uuid not null,
		data_source_id uuid not null,
		url text not null,
		point_kind text not null,
		language text,
		payload jsonb not null,
		embedding halfvec(${DIMENSIONS}) not null,
		fts tsvector generated always as (to_tsvector(${TS_CONFIG},
			coalesce(payload->>'page_title', '') || ' ' || coalesce(payload->>'breadcrumb', '') || ' ' || coalesce(payload->>'text', ''))) stored
	)`);
	// Two bytes a dimension fit inside a page, so a scan reads them without going to TOAST.
	await pg.unsafe('alter table lore_point alter column embedding set storage plain');
	const timings: Record<string, number> = {};
	timings['pg insert, all universes'] = (
		await timed(async () => {
			for (const points of universes.values()) await insertPoints(pg, points);
		})
	).ms;
	const build = async (name: string, statement: string) => {
		timings[name] = (await timed(() => pg.unsafe(statement))).ms;
	};
	await build(
		'pg btree (universe, source, url)',
		'create index lore_point_page on lore_point (universe_id, data_source_id, url)'
	);
	await build('pg GIN (full text)', 'create index lore_point_fts on lore_point using gin (fts)');
	await build(
		'pg HNSW (halfvec)',
		`create index lore_point_hnsw on lore_point using hnsw (embedding halfvec_cosine_ops) with (m = 16, ef_construction = 100)`
	);
	await pg.unsafe('vacuum analyze lore_point');
	return timings;
}

async function insertPoints(
	pg: postgres.Sql | postgres.TransactionSql,
	points: Point[]
): Promise<void> {
	for (let at = 0; at < points.length; at += 100) {
		const rows = points.slice(at, at + 100).map((point) => ({
			id: point.id,
			universe_id: String(point.payload.universe_id),
			data_source_id: String(point.payload.data_source_id),
			url: String(point.payload.url),
			point_kind: String(point.payload.point_kind ?? 'body'),
			language: (point.payload.language as string | null) ?? null,
			payload: point.payload as postgres.JSONValue as never,
			embedding: literal(point.vector)
		}));
		await pg`insert into lore_point ${pg(rows)}
			on conflict (id) do update set payload = excluded.payload, embedding = excluded.embedding`;
	}
}

/** Upserts and waits until the optimizer has nothing left to do, which is Qdrant's index build. */
async function loadQdrant(client: QdrantClient, name: string, points: Point[]): Promise<number> {
	if ((await client.collectionExists(name)).exists) await client.deleteCollection(name);
	const { ms } = await timed(async () => {
		await ensureCollection(client, { name, vectorSize: DIMENSIONS, onDimensionMismatch: 'throw' });
		for (let at = 0; at < points.length; at += 100) {
			await upsertPoints(client, name, points.slice(at, at + 100));
		}
		for (;;) {
			const info = await client.getCollection(name);
			if (info.status === 'green') return;
			await setTimeout(200);
		}
	});
	return ms;
}

interface Hit {
	chunkId: string;
	cosine: number;
	keywords: number;
}

interface Latency {
	p50: number;
	p95: number;
}

const quantile = (sorted: number[], q: number): number =>
	sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;

const median = (values: number[]): number =>
	quantile(
		[...values].sort((a, b) => a - b),
		0.5
	);

/** `total` calls with `concurrency` of them in flight at all times. */
async function load(
	concurrency: number,
	total: number,
	call: (i: number) => Promise<unknown>
): Promise<Latency> {
	const times: number[] = [];
	let next = 0;
	await Promise.all(
		Array.from({ length: concurrency }, async () => {
			while (next < total) {
				const i = next++;
				times.push((await timed(() => call(i))).ms);
			}
		})
	);
	times.sort((a, b) => a - b);
	return { p50: quantile(times, 0.5), p95: quantile(times, 0.95) };
}

async function measure(): Promise<void> {
	const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest;
	const url = requireEnv('DATABASE_URL');
	const client = createVectorClient();
	const pg = postgres(url, { max: 4, onnotice: () => {} });

	const world = await readPoints(client, manifest.worldCollection);
	const gold = await readPoints(client, manifest.goldCollection);
	const distractors = Array.from({ length: DISTRACTOR_UNIVERSES }, (_, i) => ({
		id: distractorId(i),
		points: noisyCopies(world, distractorId(i), i + 1)
	}));
	const big = [
		...world.map((point) => ({
			...point,
			id: randomUUID(),
			payload: { ...point.payload, universe_id: BIG_UNIVERSE }
		})),
		...Array.from({ length: BIG_COPIES - 1 }, (_, i) =>
			noisyCopies(world, BIG_UNIVERSE, 100 + i)
		).flat()
	];
	console.log(
		`points: world ${world.length}, gold ${gold.length}, ${DISTRACTOR_UNIVERSES} other universes of ${world.length}, big ${big.length}`
	);

	// Generating the copies blocked the loop long enough for Qdrant to close the idle
	// connection: let the loop read that before the next request reuses it.
	await setTimeout(1000);

	// --- build -------------------------------------------------------------------------
	const collectionOf = (universe: string): string =>
		universe === manifest.worldUniverse
			? manifest.worldCollection
			: universe === GOLD_UNIVERSE
				? manifest.goldCollection
				: `w1262_${universe}`;
	const build: Record<string, number> = {};
	build[`qdrant load and index, world (${world.length})`] = await loadQdrant(
		client,
		manifest.worldCollection,
		world
	);
	await loadQdrant(client, manifest.goldCollection, gold);
	for (const other of distractors) await loadQdrant(client, collectionOf(other.id), other.points);
	build[`qdrant load and index, big (${big.length})`] = await loadQdrant(
		client,
		collectionOf(BIG_UNIVERSE),
		big
	);
	Object.assign(
		build,
		await loadPostgres(
			pg,
			new Map([
				[manifest.worldUniverse, world],
				[GOLD_UNIVERSE, gold],
				...distractors.map((other) => [other.id, other.points] as [string, Point[]]),
				[BIG_UNIVERSE, big]
			])
		)
	);
	// The same build for the world alone, to set beside Qdrant's.
	await pg.unsafe('create table lore_one (like lore_point including generated including storage)');
	build[`pg insert, world (${world.length})`] = (
		await timed(() =>
			pg.unsafe(
				`insert into lore_one (id, universe_id, data_source_id, url, point_kind, language, payload, embedding)
				 select id, universe_id, data_source_id, url, point_kind, language, payload, embedding from lore_point where universe_id = '${manifest.worldUniverse}'`
			)
		)
	).ms;
	build['pg btree + GIN + HNSW, world'] = (
		await timed(async () => {
			await pg.unsafe('create index on lore_one (universe_id, data_source_id, url)');
			await pg.unsafe('create index on lore_one using gin (fts)');
			await pg.unsafe(
				`create index on lore_one using hnsw (embedding halfvec_cosine_ops) with (m = 16, ef_construction = 100)`
			);
		})
	).ms;
	await pg.unsafe('drop table lore_one');

	const indexed: Record<string, string> = {};
	for (const [name, universe] of [
		['world', manifest.worldUniverse],
		['big', BIG_UNIVERSE]
	] as const) {
		const info = await client.getCollection(collectionOf(universe));
		indexed[name] = `${info.indexed_vectors_count ?? 0} of ${info.points_count ?? 0} in HNSW`;
	}
	const [sizes] = await pg`select pg_size_pretty(pg_table_size('lore_point')) as heap,
		pg_size_pretty(pg_relation_size('lore_point_hnsw')) as hnsw,
		pg_size_pretty(pg_relation_size('lore_point_fts')) as fts`;

	// --- the two pg pools: exact by btree, and the HNSW graph --------------------------
	const pool = (max: number, settings: Record<string, string>) =>
		postgres(url, { max, onnotice: () => {}, connection: settings });
	const HNSW_SETTINGS = {
		'hnsw.ef_search': '100',
		'hnsw.iterative_scan': 'relaxed_order'
	};
	/** Full-text search keeps its GIN index: that is a bitmap scan, not a table scan. */
	const FORCED = { ...HNSW_SETTINGS, enable_seqscan: 'off' };

	const plan = async (settings: Record<string, string>, statement: string, universe: string) => {
		const one = pool(1, settings);
		const rows = await one.unsafe(`explain ${statement}`, [
			literal(manifest.questions[0]!.vector),
			universe
		]);
		await one.end();
		const text = rows.map((row) => String(row['QUERY PLAN'])).join('\n');
		if (text.includes('lore_point_hnsw')) return 'HNSW';
		return text.includes('Seq Scan') ? 'table scan, then sort' : 'btree, then sort';
	};
	const planner = {
		world: await plan(HNSW_SETTINGS, DENSE_HNSW, manifest.worldUniverse),
		big: await plan(HNSW_SETTINGS, DENSE_HNSW, BIG_UNIVERSE),
		'forced, world': await plan(FORCED, DENSE_HNSW_FORCED, manifest.worldUniverse),
		'forced, big': await plan(FORCED, DENSE_HNSW_FORCED, BIG_UNIVERSE),
		'scan, big': await plan({}, DENSE_EXACT, BIG_UNIVERSE)
	};
	if (planner['forced, world'] !== 'HNSW' || planner['forced, big'] !== 'HNSW') {
		throw new Error(`the graph is not used: ${JSON.stringify(planner)}`);
	}
	console.log('planner', planner);

	// --- quality -----------------------------------------------------------------------
	const exact = pool(4, {});
	const graph = pool(4, FORCED);
	const chunkIdOf = (payload: Record<string, unknown>): string => {
		const source = String(payload.url);
		if (source.startsWith('canonry://gold/')) return source.slice('canonry://gold/'.length);
		if (source.startsWith('canonry://entity/')) {
			return manifest.slugs[source.slice('canonry://entity/'.length)] ?? source;
		}
		return source;
	};
	const hitOf = (question: Question, payload: Record<string, unknown>, score: number): Hit => ({
		chunkId: chunkIdOf(payload),
		cosine: score,
		keywords: keywordMatchCount(question.text, (payload.excerpt_keywords as string[]) ?? [])
	});
	const universeOf = (question: Question): string =>
		question.corpus === 'gold' ? GOLD_UNIVERSE : manifest.worldUniverse;
	const qdrantHits = async (question: Question): Promise<Hit[]> => {
		const hits = await queryLore(client, collectionOf(universeOf(question)), {
			vector: question.vector,
			universeId: universeOf(question),
			limit: CANDIDATES
		});
		return hits.map((hit) => ({
			chunkId: chunkIdOf({ url: hit.payload.url }),
			cosine: hit.score,
			keywords: keywordMatchCount(question.text, hit.payload.excerptKeywords)
		}));
	};
	const pgHits = async (on: postgres.Sql, statement: string, question: Question, first: string) =>
		(await on.unsafe(statement, [first, universeOf(question)])).map((row) =>
			hitOf(question, row.payload as Record<string, unknown>, Number(row.score))
		);

	const dense: Record<string, (q: Question) => Promise<Hit[]>> = {
		qdrant: qdrantHits,
		'pg exact': (q) => pgHits(exact, DENSE_EXACT, q, literal(q.vector)),
		'pg HNSW': (q) => pgHits(graph, DENSE_HNSW_FORCED, q, literal(q.vector))
	};
	const cosine = (hits: Hit[]): RetrievalHit[] =>
		hits
			.filter((hit) => hit.cosine >= DEFAULT_THRESHOLD)
			.map((hit) => ({ chunkId: hit.chunkId, score: hit.cosine }));
	const boosted = (hits: Hit[]): RetrievalHit[] =>
		hits
			.map((hit) => ({
				chunkId: hit.chunkId,
				score: hit.cosine + hit.keywords * KEYWORD_BOOST_PER_MATCH
			}))
			.filter((hit) => hit.score >= DEFAULT_THRESHOLD);
	const fused = (first: RetrievalHit[], keyword: Hit[]): RetrievalHit[] => {
		const scores = new Map<string, number>();
		for (const leg of [
			[...first].sort((a, b) => b.score - a.score).map((hit) => hit.chunkId),
			keyword.map((hit) => hit.chunkId)
		]) {
			// An entry with several chunks takes its best rank in each leg.
			[...new Set(leg)].forEach((chunkId, rank) => {
				scores.set(chunkId, (scores.get(chunkId) ?? 0) + 1 / (RRF_K + rank + 1));
			});
		}
		return [...scores].map(([chunkId, score]) => ({ chunkId, score }));
	};

	const variants: Record<string, (q: Question) => Promise<RetrievalHit[]>> = {};
	for (const [store, hits] of Object.entries(dense)) {
		variants[`${store}: dense`] = async (q) => cosine(await hits(q));
		variants[`${store}: dense + boost`] = async (q) => boosted(await hits(q));
		if (store === 'qdrant') continue;
		const keyword = (q: Question) => pgHits(exact, KEYWORD, q, q.text);
		variants[`${store}: dense + full text`] = async (q) =>
			fused(cosine(await hits(q)), await keyword(q));
		variants[`${store}: dense + boost + full text`] = async (q) =>
			fused(boosted(await hits(q)), await keyword(q));
	}

	const quality: Record<string, Record<string, { mrr: number; recall: number; n: number }>> = {};
	for (const [name, retrieve] of Object.entries(variants)) {
		quality[name] = {};
		for (const corpus of ['gold', 'world'] as const) {
			for (const language of ['en', 'it'] as const) {
				const asked = manifest.questions.filter(
					(q) => q.corpus === corpus && q.language === language
				);
				const byId = new Map(asked.map((q) => [q.id, q]));
				const report = await runRetrievalEval(
					{
						id: corpus,
						name: corpus,
						chunks: [],
						questions: asked.map((q) => ({
							id: q.id,
							question: q.text,
							relevantChunkIds: q.relevant
						}))
					},
					(question) => retrieve(byId.get(question.id)!),
					{ topK: DEFAULT_TOP_K, threshold: -Infinity }
				);
				quality[name][`${corpus} ${language}`] = {
					mrr: report.mrr,
					recall: report.recallAtK[DEFAULT_TOP_K]!,
					n: asked.length
				};
			}
		}
	}

	// How much of the exact top candidates the two graphs return.
	const overlap: Record<string, number> = {};
	for (const [name, universe] of [
		['world', manifest.worldUniverse],
		['big', BIG_UNIVERSE]
	] as const) {
		let qdrantShare = 0;
		let graphShare = 0;
		let scanShare = 0;
		for (const question of manifest.questions) {
			const vector = literal(question.vector);
			const search = async (exactly: boolean) =>
				(
					await client.query(collectionOf(universe), {
						query: question.vector,
						filter: { must: [{ key: 'universe_id', match: { value: universe } }] },
						limit: CANDIDATES,
						params: { exact: exactly }
					})
				).points.map((point) => String(point.id));
			// Ids are the same in both stores, so they compare.
			const truth = new Set(await search(true));
			const share = (ids: string[]) => ids.filter((id) => truth.has(id)).length / truth.size;
			qdrantShare += share(await search(false));
			scanShare += share(
				(await exact.unsafe(DENSE_EXACT, [vector, universe])).map((row) => String(row.id))
			);
			graphShare += share(
				(await graph.unsafe(DENSE_HNSW_FORCED, [vector, universe])).map((row) => String(row.id))
			);
		}
		overlap[`${name}: qdrant`] = qdrantShare / manifest.questions.length;
		overlap[`${name}: pg HNSW`] = graphShare / manifest.questions.length;
		overlap[`${name}: pg scan`] = scanShare / manifest.questions.length;
	}
	await exact.end();
	await graph.end();

	// --- latency -----------------------------------------------------------------------
	const questions = manifest.questions;
	const latencyVariants = (
		universe: string,
		concurrency: number
	): { name: string; call: (i: number) => Promise<unknown>; end: () => Promise<void> }[] => {
		const exactPool = pool(concurrency, {});
		const graphPool = pool(concurrency, FORCED);
		const q = (i: number) => questions[i % questions.length]!;
		const collection = collectionOf(universe);
		const filter = { must: [{ key: 'universe_id', match: { value: universe } }] };
		const none = async () => {};
		const statement = (name: string, on: postgres.Sql, text: string) => ({
			name,
			call: (i: number) => on.unsafe(text, [literal(q(i).vector), universe], { prepare: true }),
			end: none
		});
		const both = (name: string, on: postgres.Sql, text: string) => ({
			name,
			call: (i: number) =>
				on.unsafe(text, [q(i).text, literal(q(i).vector), universe], { prepare: true }),
			end: none
		});
		return [
			{
				name: 'qdrant (as today)',
				call: (i) =>
					queryLore(client, collection, {
						vector: q(i).vector,
						universeId: universe,
						limit: CANDIDATES
					}),
				end: none
			},
			{
				name: 'qdrant exact',
				call: (i) =>
					client.query(collection, {
						query: q(i).vector,
						filter,
						limit: CANDIDATES,
						with_payload: true,
						params: { exact: true }
					}),
				end: none
			},
			statement('pg exact', exactPool, DENSE_EXACT),
			statement('pg HNSW', graphPool, DENSE_HNSW_FORCED),
			both('pg exact + full text', exactPool, hybrid(DENSE_EXACT)),
			{
				...both('pg HNSW + full text', graphPool, hybrid(DENSE_HNSW_FORCED)),
				end: async () => {
					await exactPool.end();
					await graphPool.end();
				}
			}
		];
	};

	const latency: Record<string, Record<string, Record<number, Latency[]>>> = {};
	const loads: number[] = [];
	for (let repeat = 0; repeat < REPEATS; repeat++) {
		for (const [name, universe] of [
			['world', manifest.worldUniverse],
			['big', BIG_UNIVERSE]
		] as const) {
			for (const concurrency of CONCURRENCY) {
				const set = latencyVariants(universe, concurrency);
				loads.push(loadavg()[0]!);
				for (const variant of set) {
					// A search that alone takes longer than the budget is over it at any
					// concurrency: it is timed on a few calls, alone, and not queued up.
					const slow = (await load(1, 3, variant.call)).p50 > BUDGET_MS;
					if (slow && concurrency > 1) continue;
					if (!slow) await load(concurrency, concurrency * 2, variant.call);
					const total = slow ? 10 : QUERIES_PER_LEVEL[concurrency]! / (name === 'big' ? 2 : 1);
					const started = performance.now();
					const result = await load(concurrency, total, variant.call);
					console.log(
						`latency ${repeat + 1}/${REPEATS} ${name} c=${concurrency} ${variant.name}: p50 ${result.p50.toFixed(1)} p95 ${result.p95.toFixed(1)} (${total} in ${((performance.now() - started) / 1000).toFixed(0)} s)`
					);
					((latency[name] ??= {})[variant.name] ??= {})[concurrency] ??= [];
					latency[name]![variant.name]![concurrency]!.push(result);
				}
				for (const variant of set) await variant.end();
			}
		}
	}

	// --- per-save write ----------------------------------------------------------------
	const source = String(
		world.find((p) => p.payload.point_kind === 'entity')!.payload.data_source_id
	);
	const pages = [
		...Map.groupBy(
			world.filter((point) => point.payload.data_source_id === source),
			(point) => String(point.payload.url)
		).entries()
	];
	const asChunk = (point: Point): LoreChunk => ({
		id: point.id,
		vector: point.vector,
		payload: {
			text: String(point.payload.text),
			breadcrumb: String(point.payload.breadcrumb),
			pageTitle: String(point.payload.page_title),
			url: String(point.payload.url),
			pageUpdatedAt: String(point.payload.page_updated_at),
			indexedAt: String(point.payload.indexed_at),
			universeId: String(point.payload.universe_id),
			dataSourceId: String(point.payload.data_source_id),
			sectionSummary: String(point.payload.section_summary),
			questionsThisExcerptCanAnswer: point.payload.questions_this_excerpt_can_answer as string[],
			excerptKeywords: point.payload.excerpt_keywords as string[],
			pointKind: point.payload.point_kind === 'entity' ? 'entity' : 'body',
			entityType: (point.payload.entity_type as string | null) ?? null,
			language: (point.payload.language as string | null) ?? null
		}
	});
	const writer = postgres(url, { max: 1, onnotice: () => {} });
	const save = async (run: (pageUrl: string, points: Point[]) => Promise<unknown>) => {
		const times: number[] = [];
		for (let i = 0; i < SAVES; i++) {
			const [pageUrl, points] = pages[i % pages.length]!;
			times.push((await timed(() => run(pageUrl, points))).ms);
		}
		times.sort((a, b) => a - b);
		return { p50: quantile(times, 0.5), p95: quantile(times, 0.95) };
	};
	const writes: Record<string, Latency> = {
		qdrant: await save(async (pageUrl, points) => {
			await deleteLorePage(client, manifest.worldCollection, {
				universeId: manifest.worldUniverse,
				dataSourceId: source,
				url: pageUrl,
				pointKind: 'body'
			});
			await upsertLoreChunks(client, manifest.worldCollection, points.map(asChunk));
		}),
		'pg (btree, GIN, HNSW)': await save((pageUrl, points) =>
			writer.begin(async (tx) => {
				await tx`delete from lore_point where universe_id = ${manifest.worldUniverse}
					and data_source_id = ${source} and url = ${pageUrl} and point_kind <> 'entity'`;
				await insertPoints(tx, points);
			})
		)
	};
	await writer.end();
	await pg.end();

	const pointsPerSave = pages.reduce((sum, [, points]) => sum + points.length, 0) / pages.length;
	const report = {
		ranAt: new Date().toISOString(),
		points: { world: world.length, gold: gold.length, big: big.length },
		qdrantIndexed: indexed,
		planner,
		sizes,
		build,
		quality,
		overlap,
		latency,
		writes,
		pointsPerSave,
		load: { min: Math.min(...loads), max: Math.max(...loads) }
	};
	writeFileSync(path.join(dataDir, 'vector-store.json'), JSON.stringify(report, null, '\t'));
	print(report);
}

function print(report: {
	qdrantIndexed: Record<string, string>;
	planner: Record<string, string>;
	sizes: unknown;
	build: Record<string, number>;
	quality: Record<string, Record<string, { mrr: number; recall: number; n: number }>>;
	overlap: Record<string, number>;
	latency: Record<string, Record<string, Record<number, Latency[]>>>;
	writes: Record<string, Latency>;
	pointsPerSave: number;
	load: { min: number; max: number };
}): void {
	console.log(
		'\nqdrant',
		report.qdrantIndexed,
		'\nplanner',
		report.planner,
		'\nsizes',
		report.sizes
	);
	console.log('\nbuild (ms)');
	for (const [name, ms] of Object.entries(report.build)) console.log(`  ${name}: ${ms.toFixed(0)}`);
	console.log('\nquality: MRR / recall@12 per corpus and language');
	for (const [name, cells] of Object.entries(report.quality)) {
		console.log(
			`  ${name.padEnd(36)} ${Object.entries(cells)
				.map(([cell, v]) => `${cell} (n=${v.n}) ${v.mrr.toFixed(3)}/${v.recall.toFixed(3)}`)
				.join('  ')}`
		);
	}
	console.log('\nshare of the exact top 48 returned', report.overlap);
	console.log(
		`\nlatency ms, median p50/p95 of ${REPEATS} runs (p95 range); load ${report.load.min.toFixed(1)} to ${report.load.max.toFixed(1)}`
	);
	for (const [universe, variants] of Object.entries(report.latency)) {
		console.log(`  ${universe}`);
		for (const [name, levels] of Object.entries(variants)) {
			console.log(
				`    ${name.padEnd(24)} ${Object.entries(levels)
					.map(([c, runs]) => {
						const p95 = runs.map((r) => r.p95);
						return `c=${c}: ${median(runs.map((r) => r.p50)).toFixed(1)}/${median(p95).toFixed(1)} (${Math.min(...p95).toFixed(0)}-${Math.max(...p95).toFixed(0)})`;
					})
					.join('  ')}`
			);
		}
	}
	console.log(`\nper save, ${report.pointsPerSave.toFixed(1)} points (ms p50/p95)`);
	for (const [name, w] of Object.entries(report.writes)) {
		console.log(`  ${name}: ${w.p50.toFixed(1)}/${w.p95.toFixed(1)}`);
	}
}

loadEnv();
const [command, ...rest] = process.argv.slice(2);
for (const key of ['DATABASE_URL', 'QDRANT_URL']) {
	// The dev services are shared with whatever else runs on the box: never measured on.
	if (/:(55432|56333)(\/|$)/.test(requireEnv(key))) {
		throw new Error(`${key} points at the shared dev services; give this bench its own containers`);
	}
}
if (command === 'index') {
	const vault = rest.find((a) => a.startsWith('--vault='))?.slice('--vault='.length);
	if (!vault) throw new Error('index needs --vault=<the Valdris notes>');
	await index(vault);
} else if (command === 'measure') {
	await measure();
} else {
	throw new Error('usage: vector-store index --vault=... | vector-store measure');
}
