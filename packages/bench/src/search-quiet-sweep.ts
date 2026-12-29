/**
 * LOR-2003: when the table's search by meaning should show nothing. It reads each world's
 * scores once, from the gateway, keeps them outside the repository, and from then on reports for
 * free what the cosine floor alone shows and what `answeringHits` shows: how many queries find a
 * right row, and how many that nothing answers show a row.
 *
 *   BENCH_APPROVED_USD=0.2 AI_GATEWAY_API_KEY=... pnpm --filter @canonry/bench search-quiet-sweep
 *
 * A world already read is not read again: remove its file under `<corpora>/.work/search-quiet`
 * to pay for it anew. The rule was chosen on the `tune` worlds and checked on the `held` ones.
 * `written` queries of a held world were seen once while choosing; `fresh` ones never.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
	createRerankingModel,
	NO_TRAINING,
	readGatewayCredentials,
	resolveModel
} from '@canonry/ai';
import { createRulesPage, eq, searchEntitiesByNameOrAlias, type Db } from '@canonry/db';
import { entity } from '@canonry/db/schema';
import {
	answeringHits,
	heuristicExtractor,
	indexRulesPage,
	passageOf,
	resolveOwnCanon,
	searchNearest,
	TABLE_SEARCH_CANDIDATES,
	TABLE_SEARCH_JUDGED,
	TABLE_SEARCH_JUDGED_RULES,
	TABLE_SEARCH_ROWS,
	tableQueryAsSent,
	type RetrievalHit
} from '@canonry/indexing';
import { RULES_PAGE_URL_PREFIX, rulesPageUrl, stripSecretsForPlayers } from '@canonry/lang';
import { rerank } from 'ai';
import { openBenchDatabase } from './bench-db.js';
import { corporaRoot, extractCorpus } from './corpora.js';
import { ABSENT, DESCRIPTIONS, HELD_OUT } from './corpus/table-queries.js';
import { QUIET_QUERIES, RULES_PAGES, RULES_QUERIES } from './corpus/quiet-queries.js';
import { seedWorld } from './corpus/seed.js';
import { worldV2 } from './corpus/valdoria-reach.js';
import { benchEmbedder } from './embedder.js';
import { benchFixture, BENCH_USER_ID } from './fixture.js';
import { indexCorpus } from './index-corpus.js';
import { indexVault } from './index-vault.js';
import { labelledWorld, seedBuiltWorld, type BuiltWorld } from './labelled-world.js';
import { corpusPages, flatten } from './pages.js';
import { capScript } from './spend.js';
import { labelledQuestions, searchQuestions } from './suites/real-questions.js';
import { freshUniverse } from './suites/seeding.js';

/** Rows of an entry or a page, as the cache keeps them. */
interface CachedRow {
	key: string;
	/** The row's best cosine, and the passage that has it. */
	dense: number;
	passage: string;
	/** The reranker's score of that passage, for the rows it reads. */
	rerank: number | null;
}

interface CachedQuery {
	id: string;
	set: string;
	query: string;
	/** Rows that are right, and words of which a right row holds one. Both empty: nothing
	 * answers it. */
	right: string[];
	facts: string[];
	/** The names' index's rows, which are shown whatever a rule says. */
	named: string[];
	rows: CachedRow[];
}

interface CachedWorld {
	id: string;
	entries: Record<string, { name: string; text: string }>;
	queries: CachedQuery[];
}

const TUNE_WORLDS = ['valdoria', 'valdris', 'tavern'] as const;
const HELD_WORLDS = ['atlante', 'bassa', 'kanka', 'luca'] as const;
/** The sample world with rules pages, asked about its rules alone. */
type WorldId = (typeof TUNE_WORLDS)[number] | (typeof HELD_WORLDS)[number] | 'rules';

const cacheDir = () => path.join(corporaRoot(), '.work', 'search-quiet');

type Asked = Pick<CachedQuery, 'id' | 'set' | 'query' | 'right' | 'facts'>;

const gold = (set: string, queries: [string, ...string[]][]): Asked[] =>
	queries.map(([query, ...right], at) => ({ id: `${set}/${at}`, set, query, right, facts: [] }));

/** What the sample world is asked: the queries the shipped floor was measured with. */
const sampleQueries = (): Asked[] => [
	...gold('described-en', DESCRIPTIONS.en),
	...gold('described-it', DESCRIPTIONS.it),
	...gold('held-out', HELD_OUT),
	...gold(
		'absent',
		ABSENT.map((query): [string] => [query])
	)
];

const quietQueries = (world: keyof typeof QUIET_QUERIES): Asked[] =>
	QUIET_QUERIES[world].map(([query, ...facts], at) => ({
		id: `written/${at}`,
		set: 'written',
		query,
		right: [],
		facts
	}));

/** A private corpus's own queries, kept beside its pages: `names` are entries', or page ids.
 * The `fresh` ones were written after the threshold was chosen. */
function privateQueries(corpus: string): Asked[] {
	return (['written', 'fresh'] as const).flatMap((set) => {
		const file = path.join(
			corporaRoot(),
			corpus,
			set === 'written' ? 'table-queries.json' : 'table-queries-fresh.json'
		);
		const written = JSON.parse(readFileSync(file, 'utf8')) as {
			q: string;
			names: string[];
			facts: string[];
		}[];
		return written.map((w, at) => ({
			id: `${set}/${at}`,
			set,
			query: w.q,
			right: w.names,
			facts: w.facts
		}));
	});
}

/** One entry a page, named after its first line; `bassa`'s two pages are cut at their headings,
 * or any two rows would hold the answer. */
async function pageWorld(corpus: string): Promise<{ built: BuiltWorld; ids: string[] }> {
	const pages = await corpusPages(corpus);
	const parts = pages.flatMap((page) =>
		(corpus === 'pdf-bassa-stagione'
			? page.text.split(/\n(?=\p{Lu}[\p{Lu} :’']{5,}\n)/u)
			: [page.text]
		)
			.filter((text) => text.trim() !== '')
			.map((text) => ({ id: page.id, text }))
	);
	const taken = new Set<string>();
	const entries = parts.map((part) => {
		const lines = part.text.split('\n').map((line) => line.replace(/^#+\s*/, '').trim());
		const title = (lines.find((line) => /\p{L}{3}/u.test(line)) ?? part.id).slice(0, 80);
		let name = title;
		for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${title} (${n})`;
		taken.add(name.toLowerCase());
		return { name, kind: 'event' as const, aliases: [], body: part.text, pages: [part.id] };
	});
	return { built: { entries, relations: [] }, ids: parts.map((part) => part.id) };
}

const CORPUS: Record<string, string> = {
	tavern: 'pdf-tavern',
	bassa: 'pdf-bassa-stagione',
	atlante: 'notes-atlante',
	kanka: 'kanka-italian-campaign'
};

/** Seeds and indexes a world and says what it is asked, its rows named as the cache names
 * them. */
async function seeded(
	db: Db,
	userId: string,
	id: WorldId
): Promise<{ universeId: string; asked: Asked[]; keyOf: Map<string, string> }> {
	const universeId = await freshUniverse(
		{ db, userId } as Parameters<typeof freshUniverse>[0],
		`quiet-${id}`,
		'Bench world'
	);
	const keyOf = new Map<string, string>();
	if (id === 'rules') {
		await seedWorld(db, universeId, worldV2);
		await indexCorpus(db, universeId);
		const canon = await resolveOwnCanon(db, universeId, await resolveModel(db, 'embedding'));
		const embedder = await benchEmbedder(db, universeId);
		for (const [title, body] of RULES_PAGES) {
			const page = await createRulesPage(db, { universeId, title, body, origin: 'gm' });
			await indexRulesPage(
				{ db, extractor: heuristicExtractor, embedder },
				{ ...canon, universeId, pageId: page.id }
			);
			keyOf.set(rulesPageUrl(page.id), rulesPageUrl(title));
		}
		const asked = gold(
			'rules',
			RULES_QUERIES.map(([query, ...titles]) => [query, ...titles.map(rulesPageUrl)])
		);
		return { universeId, asked, keyOf };
	}
	if (id === 'valdoria' || id === 'valdris') {
		const world = await seedWorld(db, universeId, worldV2);
		for (const [slug, entityId] of world.idBySlug) keyOf.set(entityId, slug);
		await indexCorpus(db, universeId);
		if (id === 'valdris') {
			const { embeddingModel } = await resolveOwnCanon(
				db,
				universeId,
				await resolveModel(db, 'embedding')
			);
			await indexVault(db, universeId, {
				dir: extractCorpus('obsidian-valdris'),
				embeddingModel
			});
		}
		return { universeId, asked: sampleQueries(), keyOf };
	}
	const pages = id === 'luca' ? null : await pageWorld(CORPUS[id]!);
	const built = pages?.built ?? (await labelledWorld('onenote-luca'));
	const { idByName } = await seedBuiltWorld(db, universeId, built);
	built.entries.forEach((e, at) => {
		// Kanka's queries name pages, the notebook's name entries.
		keyOf.set(idByName.get(e.name)!, id === 'kanka' ? pages!.ids[at]! : e.name);
	});
	await indexCorpus(db, universeId, { concurrency: 8 });
	const asked =
		id === 'luca'
			? [
					...privateQueries('onenote-luca'),
					...[...labelledQuestions(), ...searchQuestions()].map((q) => ({
						id: `question/${q.id}`,
						set: 'question',
						query: q.question,
						right: [],
						facts: q.unanswerable ? [] : q.facts
					}))
				]
			: id === 'kanka'
				? privateQueries('kanka-italian-campaign')
				: quietQueries(id as 'tavern' | 'atlante' | 'bassa');
	return { universeId, asked, keyOf };
}

async function read(db: Db, id: WorldId): Promise<CachedWorld> {
	const { universeId, asked, keyOf } = await seeded(db, BENCH_USER_ID, id);
	const embedding = await resolveModel(db, 'embedding');
	const { embeddingModel } = await resolveOwnCanon(db, universeId, embedding);
	const embed = await benchEmbedder(db, universeId);
	const reranking = await resolveModel(db, 'rerank');
	const credentials = readGatewayCredentials(process.env);
	const bodies = new Map(
		(
			await db
				.select({ id: entity.id, name: entity.name, body: entity.body })
				.from(entity)
				.where(eq(entity.universeId, universeId))
		).map((e) => [keyOf.get(e.id) ?? e.id, { name: e.name, text: e.body }])
	);
	const keyOfUrl = (url: string) =>
		url.startsWith('canonry://entity/')
			? (keyOf.get(url.slice('canonry://entity/'.length)) ?? url)
			: (keyOf.get(url) ?? url);

	const vectors = await embed(asked.map((q) => tableQueryAsSent(embedding, q.query).text));
	const queries: CachedQuery[] = [];
	for (const [at, q] of asked.entries()) {
		const named = (
			await searchEntitiesByNameOrAlias(db, universeId, q.query, {
				limit: 8,
				readable: stripSecretsForPlayers
			})
		).map((hit) => keyOf.get(hit.id) ?? hit.id);
		const hits = await searchNearest({
			db,
			embeddingModel,
			universeId,
			queryVector: vectors[at]!,
			candidateLimit: TABLE_SEARCH_CANDIDATES,
			rulesPagesOf: universeId
		});
		const rows = new Map<string, CachedRow>();
		for (const hit of hits) {
			const key = keyOfUrl(hit.payload.url);
			// A page's text is what its passages say: it has no entry to read it from.
			if (!hit.payload.url.startsWith('canonry://entity/')) {
				const page = bodies.get(key) ?? { name: hit.payload.pageTitle, text: '' };
				page.text += `\n${hit.payload.text}`;
				bodies.set(key, page);
			}
			if (!rows.has(key)) {
				rows.set(key, { key, dense: hit.score, passage: passageOf(hit), rerank: null });
			}
		}
		const all = [...rows.values()];
		const rules = all.filter((row) => row.key.startsWith(RULES_PAGE_URL_PREFIX));
		const judged = [
			...all.filter((row) => !rules.includes(row)).slice(0, TABLE_SEARCH_JUDGED),
			...rules.slice(0, TABLE_SEARCH_JUDGED_RULES)
		];
		if (judged.length > 0) {
			const { ranking } = await rerank({
				model: createRerankingModel(reranking.provider, reranking.modelId, credentials),
				query: q.query,
				documents: judged.map((row) => row.passage),
				providerOptions: NO_TRAINING
			});
			for (const entry of ranking) judged[entry.originalIndex]!.rerank = entry.score;
		}
		queries.push({ ...q, named, rows: all });
	}
	return { id, entries: Object.fromEntries(bodies), queries };
}

/** The worlds' scores, reading from the gateway those not kept yet. */
async function cachedWorlds(ids: readonly WorldId[]): Promise<CachedWorld[]> {
	const file = (id: string) => path.join(cacheDir(), `${id}.json`);
	const missing = ids.filter((id) => !existsSync(file(id)));
	if (missing.length > 0) {
		await capScript('search-quiet-sweep');
		mkdirSync(cacheDir(), { recursive: true });
		const opened = await openBenchDatabase();
		try {
			await benchFixture(opened.db);
			for (const id of missing) {
				writeFileSync(file(id), JSON.stringify(await read(opened.db, id)));
				console.log(`read ${id}`);
			}
		} finally {
			await opened.close();
		}
	}
	return ids.map((id) => JSON.parse(readFileSync(file(id), 'utf8')) as CachedWorld);
}

/** The rows the screen would show from the kept scores, by the floor or by the product's rule:
 * three of the entries and pages, and three of the rules pages. */
async function shown(q: CachedQuery, judged: boolean): Promise<string[]> {
	if (q.named.length > 0) return q.named;
	const hits: RetrievalHit[] = q.rows.map((row) => ({
		chunkId: row.key,
		score: row.dense,
		payload: { url: row.key, breadcrumb: '', text: row.passage } as RetrievalHit['payload']
	}));
	const scores = new Map(q.rows.map((row) => [`\n${row.passage}`, row.rerank]));
	const kept = await answeringHits(hits, {
		query: q.query,
		// The floor of the embedding model the caches were read with.
		floor: tableQueryAsSent({ provider: 'alibaba', modelId: 'qwen3-embedding-4b' }, '').floor,
		reranker: judged
			? async (_query, passages) =>
					passages
						.map((passage, index) => ({ index, score: scores.get(passage)! }))
						.sort((a, b) => b.score - a.score)
			: undefined
	});
	const urls = [...new Set(kept.map((hit) => hit.payload.url))];
	const rules = urls.filter((url) => url.startsWith(RULES_PAGE_URL_PREFIX));
	return [
		...urls.filter((url) => !rules.includes(url)).slice(0, TABLE_SEARCH_ROWS),
		...rules.slice(0, TABLE_SEARCH_ROWS)
	];
}

const share = (of: number, all: number) =>
	`${of}/${all} (${all === 0 ? 0 : Math.round((of / all) * 100)}%)`;

async function report(label: string, worlds: CachedWorld[], sets: (set: string) => boolean) {
	for (const judged of [false, true]) {
		let found = 0;
		let answerable = 0;
		let rowsForNothing = 0;
		let nothing = 0;
		let first = 0;
		let lost = 0;
		for (const world of worlds) {
			const texts = new Map(
				Object.entries(world.entries).map(([key, e]) => [key, flatten(`${e.name} ${e.text}`)])
			);
			for (const q of world.queries.filter((q) => sets(q.set))) {
				const rows = await shown(q, judged);
				const facts = q.facts.map(flatten);
				if (q.right.length === 0 && facts.length === 0) {
					nothing++;
					if (rows.length > 0) rowsForNothing++;
					continue;
				}
				answerable++;
				const right = (key: string) =>
					q.right.includes(key) || facts.some((fact) => texts.get(key)?.includes(fact));
				if (rows.some(right)) found++;
				if (rows[0] !== undefined && right(rows[0])) first++;
				if (judged && !rows.some(right) && (await shown(q, false)).some(right)) lost++;
			}
		}
		console.log(
			`${label} | ${judged ? 'reranker' : 'floor'} | found ${share(found, answerable)} | ` +
				`first row right ${share(first, answerable)} | ` +
				`unanswerable showing rows ${share(rowsForNothing, nothing)}` +
				(judged ? ` | right rows the floor showed and this does not: ${lost}` : '')
		);
	}
}

const tune = await cachedWorlds(TUNE_WORLDS);
const held = await cachedWorlds(HELD_WORLDS);
await report('rules pages', await cachedWorlds(['rules']), () => true);
await report('tune', tune, () => true);
await report('held, written', held, (set) => set === 'written');
await report('held, fresh', held, (set) => set === 'fresh');
await report('the notebook, its questions', held, (set) => set === 'question');
for (const world of [...tune, ...held])
	await report(world.id, [world], (set) => set !== 'question');
