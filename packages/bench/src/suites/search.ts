/**
 * Finding entries, at the shipped settings only: what Ask retrieves (`retrieveForUniverse`) for
 * the gold questions, and what the table's search shows for what a GM types while a player waits
 * (the names' index, then meaning). `valdoria` is the sample canon alone; `valdris` is the same
 * canon with a community world indexed beside it as a source, which is what crowds it. `luca` is
 * the real notebook's world, asked its own questions: a source answers when its entry's text
 * holds one of the question's facts.
 *
 * The thresholds themselves are derived by `retrieval-sweep` and `table-search-sweep`.
 */
import { createHash } from 'node:crypto';
import { readGatewayCredentials, resolveModel } from '@canonry/ai';
import { searchEntitiesByNameOrAlias } from '@canonry/db';
import {
	answeringHits,
	resolveOwnCanon,
	retrieveForUniverse,
	searchNearest,
	TABLE_SEARCH_CANDIDATES,
	TABLE_SEARCH_ROWS,
	tableQueryAsSent
} from '@canonry/indexing';
import { stripSecretsForPlayers } from '@canonry/lang';
import { GatewayEmbeddingProvider } from '@canonry/media';
import { sourcesFromHits } from '@canonry/tools';
import { ASK_QUESTIONS } from '../corpus/gold.js';
import { seedWorld } from '../corpus/seed.js';
import { ABSENT, DESCRIPTIONS, HELD_OUT } from '../corpus/table-queries.js';
import { worldV2 } from '../corpus/valdoria-reach.js';
import { benchEmbedder, benchReranker } from '../embedder.js';
import { indexCorpus } from '../index-corpus.js';
import { indexVault } from '../index-vault.js';
import { flatten } from '../pages.js';
import { defineSuite, type BenchContext, type Metrics, type World } from '../suite.js';
import {
	labelledQuestions,
	questionSources,
	searchQuestions,
	type RealQuestion
} from './real-questions.js';
import { shared } from './real-worlds.js';
import { freshUniverse } from './seeding.js';

interface Item {
	id: string;
	kind: 'ask' | 'table';
	query: string;
	language: 'en' | 'it';
	/** Entry slugs that answer it. None: no canon holds it and nothing should be shown. */
	relevant: string[];
	/** A question about a real world, scored by the facts its sources hold. */
	real?: RealQuestion;
}

/** The sources Ask's retrieval is scored on. */
const SOURCES = 12;

const realItems = (): Item[] =>
	[
		...labelledQuestions().map((q) => ['labelled', q] as const),
		...searchQuestions().map((q) => ['search', q] as const)
	].map(([set, q]) => ({
		id: `ask/${set}/${q.id}`,
		kind: 'ask',
		query: q.question,
		language: q.language,
		relevant: [],
		real: q
	}));

const plain = (text: string) =>
	flatten(text.replace(/^:::(secret|gmnote)?\s*$/gm, '')).toLowerCase();

/** A real world's question: how many of its facts the first sources hold, of those any entry
 * holds, and how high the first such source stands. A fact no entry holds is counted in
 * `factsNowhere` and left out, and a question with no other has no recall and no rank. */
function foundFacts(rows: readonly string[], bodies: ReadonlyMap<string, string>, q: RealQuestion) {
	const shown = rows.slice(0, SOURCES);
	const facts = q.facts.map(plain);
	const held = facts.filter((fact) => [...bodies.values()].some((body) => body.includes(fact)));
	const answers = (row: string) => held.some((fact) => bodies.get(row)?.includes(fact));
	const first = shown.findIndex(answers);
	const metrics: Metrics = {};
	if (held.length > 0) {
		metrics.rank = first === -1 ? 0 : 1 / (first + 1);
		metrics.recall =
			held.filter((fact) => shown.some((row) => bodies.get(row)?.includes(fact))).length /
			held.length;
	}
	metrics.factsNowhere = facts.length - held.length;
	return metrics;
}

/** The real world's retrieval, its sources named by entry. */
async function realSearch(ctx: BenchContext, world: World) {
	const { universeId, built, idByName } = await shared(ctx, world.id);
	const names = new Map([...idByName].map(([name, id]) => [id, name]));
	const bodies = new Map(built.entries.map((e) => [e.name, plain(e.body)]));
	const embedding = await resolveModel(ctx.db, 'embedding');
	const { embeddingModel } = await resolveOwnCanon(ctx.db, universeId, embedding);
	const embed = await benchEmbedder(ctx.db, universeId);
	const reranker = benchReranker(ctx.db, universeId);
	return async (item: Item): Promise<Metrics> => {
		const [queryVector] = await embed([item.query]);
		if (!queryVector) throw new Error('no query vector');
		const hits = await retrieveForUniverse({
			db: ctx.db,
			embeddingModel,
			universeId,
			queryVector,
			queryText: item.query,
			reranker
		});
		const rows = [
			...new Set(
				hits.map((hit) => names.get(hit.payload.url.replace('canonry://entity/', '')) ?? '')
			)
		];
		ctx.keep({ query: item.query, rows });
		const q = item.real!;
		const checkedShare = q.status === 'checked' ? 1 : 0;
		if (q.unanswerable) return { shownUnanswerable: Math.min(rows.length, SOURCES), checkedShare };
		return { ...foundFacts(rows, bodies, q), checkedShare };
	};
}

const numbered = (n: number) => String(n + 1).padStart(2, '0');

const tableItems = (set: string, queries: [string, ...string[]][], language: 'en' | 'it') =>
	queries.map(([query, ...relevant], at): Item => ({
		id: `table/${set}/${numbered(at)}`,
		kind: 'table',
		query,
		language,
		relevant
	}));

const ITEMS: Item[] = [
	...ASK_QUESTIONS.filter((q) => q.groundedIn.length > 0).map((q): Item => ({
		id: `ask/${q.id}`,
		kind: 'ask',
		query: q.question,
		language: q.language,
		relevant: q.groundedIn
	})),
	...tableItems('described-en', DESCRIPTIONS.en, 'en'),
	...tableItems('described-it', DESCRIPTIONS.it, 'it'),
	...tableItems('held-out', HELD_OUT, 'en'),
	...tableItems(
		'absent',
		ABSENT.map((query): [string] => [query]),
		'en'
	)
];

/** How much of what answers it is among the rows, and how high the first one stands. */
function found(rows: readonly string[], relevant: readonly string[]): Metrics {
	const first = rows.findIndex((row) => relevant.includes(row));
	return {
		recall: relevant.filter((slug) => rows.includes(slug)).length / relevant.length,
		rank: first === -1 ? 0 : 1 / (first + 1),
		offTopicRows: rows.filter((row) => !relevant.includes(row)).length
	};
}

export const searchSuite = defineSuite<Item>({
	id: 'search',
	worlds: ['valdoria', 'valdris', 'luca'],
	metrics: {
		recall: { kind: 'quality', direction: 'higher' },
		rank: { kind: 'quality', direction: 'higher' },
		/** A query no canon answers showed no row. */
		quiet: { kind: 'quality', direction: 'higher' },
		offTopicRows: { kind: 'info', direction: 'lower' },
		shownUnanswerable: { kind: 'info', direction: 'lower' },
		factsNowhere: { kind: 'info', direction: 'lower' },
		checkedShare: { kind: 'info', direction: 'higher' }
	},
	digest: (world) =>
		createHash('sha256')
			.update(world.id === 'luca' ? questionSources() : JSON.stringify([ITEMS, worldV2]))
			.digest('hex'),
	cases: (_tier, world) => (world.id === 'luca' ? realItems() : ITEMS),
	async prepare(ctx, world) {
		if (world.id === 'luca') return realSearch(ctx, world);
		const universeId = await freshUniverse(ctx, `bench-search-${world.id}`, 'Valdoria Reach');
		const seeded = await seedWorld(ctx.db, universeId, worldV2);
		const embedding = await resolveModel(ctx.db, 'embedding');
		const { embeddingModel } = await resolveOwnCanon(ctx.db, universeId, embedding);
		await indexCorpus(ctx.db, universeId);
		if (world.id === 'valdris') {
			await indexVault(ctx.db, universeId, {
				dir: ctx.corpusDir('obsidian-valdris'),
				embeddingModel
			});
		}
		const slugs = new Map([...seeded.idBySlug].map(([slug, id]) => [id, slug]));
		const embed = await benchEmbedder(ctx.db, universeId);
		const reranker = benchReranker(ctx.db, universeId);
		const vectorOf = async (text: string) => {
			const [vector] = await embed([text]);
			if (!vector) throw new Error('no query vector');
			return vector;
		};
		const provider = new GatewayEmbeddingProvider({
			db: ctx.db,
			credentials: readGatewayCredentials(process.env),
			userId: ctx.userId,
			universeId,
			agent: 'loremaster',
			operation: 'search.semantic'
		});

		/** What Ask would read: an entry's slug, or a source page's url. */
		async function retrieved(item: Item): Promise<string[]> {
			const hits = await retrieveForUniverse({
				db: ctx.db,
				embeddingModel,
				universeId,
				queryVector: await vectorOf(item.query),
				queryText: item.query,
				reranker
			});
			const rows = hits.map((hit) => {
				const id = hit.payload.url.replace('canonry://entity/', '');
				return slugs.get(id) ?? hit.payload.url;
			});
			return [...new Set(rows)];
		}

		/** The rows the table's screen would show, as `fastLaneSearch` builds them. */
		async function onScreen(item: Item): Promise<string[]> {
			const named = await searchEntitiesByNameOrAlias(ctx.db, universeId, item.query, {
				limit: 8,
				readable: stripSecretsForPlayers
			});
			if (named.length > 0) return named.map((hit) => slugs.get(hit.id) ?? hit.id);
			const sent = tableQueryAsSent(embedding, item.query);
			const hits = await searchNearest({
				db: ctx.db,
				embeddingModel,
				universeId,
				queryVector: await provider.embed(sent.text),
				candidateLimit: TABLE_SEARCH_CANDIDATES
			});
			const sources = await sourcesFromHits(
				{ db: ctx.db, universe: { id: universeId, baseUniverseId: null } },
				await answeringHits(hits, { query: item.query, floor: sent.floor, reranker }),
				{ question: item.query, locale: item.language, audience: 'gm', outsideFences: true }
			);
			// No rules page is searched: nothing asked for them.
			const rows = sources.flatMap((s) =>
				s.kind === 'rules' ? [] : [s.kind === 'page' ? s.payload.url : s.entry.slug]
			);
			return [...new Set(rows)].slice(0, TABLE_SEARCH_ROWS);
		}

		return async (item) => {
			const rows = item.kind === 'ask' ? await retrieved(item) : await onScreen(item);
			ctx.keep({ query: item.query, relevant: item.relevant, rows });
			if (item.relevant.length === 0) {
				return { quiet: rows.length === 0, offTopicRows: rows.length };
			}
			return found(rows, item.relevant);
		};
	}
});
