/**
 * Re-derives `packages/indexing/src/retriever.ts`'s `DEFAULT_THRESHOLD`, `DEFAULT_TOP_K`
 * and `KEYWORD_THRESHOLD` against a real universe through the live gateway
 * (issues #168 and #278, SPEC.md §11.4: "re-run that eval before changing the embedding
 * model").
 *
 *   pnpm --filter @canonry/bench retrieval-sweep
 *   pnpm --filter @canonry/bench retrieval-sweep -- --vault=../../.data/corpus/valdris --repeats=3
 *
 * Two corpus sizes, one harness. Without `--vault` it measures the 32-chunk Valdoria Reach
 * own canon, which is what issue #168 measured and what makes that run reproducible.
 * With `--vault` it indexes a real community world as a second data source into the same
 * universe first (`index-vault.ts`), which is the mixed own-canon-plus-
 * indexed corpus of realistic size issue #168 said to revisit its top-k conclusion
 * against, and issue #278's whole subject.
 *
 * Sweeps go through `@canonry/eval`'s `runRetrievalEval` rather than a bench-local
 * reimplementation: it already reports recall at k, MRR, admitted survivors and admitted
 * noise inside the window per threshold.
 *
 * **Everything the gateway is paid for happens once.** A repeat re-embeds the eighteen
 * questions (which is what a second run of this script would do, and therefore the honest
 * unit of run-to-run jitter: this model's cosine scores move by a few thousandths between
 * identical calls, so a difference smaller than the spread across repeats is not a
 * finding). The corpus is embedded once and reused; `--collection-suffix` forces a second
 * corpus embedding under its own key when the question is whether the corpus vectors
 * jitter too. Every sweep point is then derived from cached legs: each question's two legs
 * are read once per repeat, and each point fuses them locally with `fuseHits` (the
 * production function), so sweeping costs nothing beyond arithmetic.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { closeDb, createDb, eq, type Db } from '@canonry/db';
import { entity } from '@canonry/db/schema';
import { resolveModel } from '@canonry/ai';
import {
	runRetrievalEval,
	type GoldChunk,
	type GoldQuestion,
	type RetrievalCorpus,
	type RetrievalHit,
	type Retriever
} from '@canonry/eval';
import {
	chunkWikiPage,
	fuseHits,
	resolveOwnCanon,
	searchLore,
	DEFAULT_THRESHOLD,
	DEFAULT_TOP_K,
	KEYWORD_THRESHOLD,
	type Embedder,
	type LoreLegs
} from '@canonry/indexing';
import { dataDir, requireEnv } from './env.js';
import { benchEmbedder } from './embedder.js';
import { benchFixture } from './fixture.js';
import { assertCreditAvailable, gatewayBalance } from './models/credits.js';
import { indexCorpus } from './index-corpus.js';
import { indexVault } from './index-vault.js';
import { seedWorld } from './corpus/seed.js';
import { worldV1 } from './corpus/valdoria-reach.js';
import { ASK_QUESTIONS, isCrossLanguageQuestion } from './corpus/gold.js';
import { capScript } from './spend.js';

const THRESHOLD_SWEEP = [
	0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7, 0.75
];
/** Past 32, which was the whole of issue #168's corpus, because the question there was
 * whether recall kept climbing only because top-k 8 already returned a quarter of the
 * world. On a corpus of thousands, 64 sources is a number worth pricing rather than a
 * number worth shipping, and the table says which. */
const TOP_K_SWEEP = [1, 2, 4, 6, 8, 12, 16, 24, 32, 48, 64];
/** The similarity a passage only the words found has to reach. 1 is none: the dense leg alone. */
const KEYWORD_THRESHOLD_SWEEP = [1, 0.35, 0.3, 0.25, 0.2, 0.15, 0.1, 0];

/** One number measured over several repeats. `spread` is what a reader compares two rows
 * against before calling a difference real. */
export interface Stat {
	mean: number;
	min: number;
	max: number;
	spread: number;
}

export interface ThresholdPoint {
	threshold: number;
	recallAtTopK: Stat;
	/** Hits above the threshold before the top-k cut, comparable with issue #168's
	 * "mean hits admitted" column. */
	admitted: Stat;
	/** Hits inside the top-k window that are not gold - the noise a reader actually sees. */
	irrelevantInTopK: Stat;
}

export interface TopKPoint {
	topK: number;
	mrr: Stat;
	/** Recall at k with the shipped threshold applied, which is what Ask actually returns. */
	recallAtTopK: Stat;
	/**
	 * Recall at k with no threshold at all, so the ranking's own ceiling is separable from
	 * the cutoff's. Without this column a plateau reads as "more sources do not help" when
	 * it can equally be "the remaining gold chunks score below the threshold and no k
	 * reaches them", which are opposite conclusions about which constant to move.
	 */
	recallNoThreshold: Stat;
	irrelevantInTopK: Stat;
	crossLanguageRecall: Stat;
	sameLanguageRecall: Stat;
	/** How the window splits between the universe's own canon and the indexed source. */
	ownCanonInTopK: Stat;
	indexedInTopK: Stat;
}

export interface KeywordThresholdPoint {
	keywordThreshold: number;
	recallAtTopK: Stat;
	mrr: Stat;
	irrelevantInTopK: Stat;
}

export interface RetrievalSweepReport {
	ranAt: string;
	embeddingModel: string;
	corpus: {
		chunks: number;
		ownCanonChunks: number;
		indexedChunks: number;
		indexedPages: number;
		vectorSize: number;
		modelKey: string;
	};
	questions: number;
	crossLanguageQuestions: number;
	repeats: number;
	shipped: { topK: number; threshold: number; keywordThreshold: number };
	thresholdSweep: ThresholdPoint[];
	topKSweep: TopKPoint[];
	keywordThresholdSweep: KeywordThresholdPoint[];
	/** Cosine separation on this corpus: gold hits against everything else, which is the
	 * scale any threshold has to be read against. */
	separation: {
		goldMedian: number;
		goldMin: number;
		otherMedian: number;
		otherP99: number;
	};
	spendUsd: number;
}

/** Each question's two legs, their chunk ids already the corpus's, and which chunks are the
 * universe's own canon. */
interface CachedRun {
	legs: Map<string, LoreLegs>;
	ownCanon: Set<string>;
}

function stat(values: number[]): Stat {
	const min = Math.min(...values);
	const max = Math.max(...values);
	return {
		mean: values.reduce((sum, v) => sum + v, 0) / values.length,
		min,
		max,
		spread: max - min
	};
}

function median(values: number[]): number {
	if (values.length === 0) return 0;
	const sorted = [...values].sort((a, b) => a - b);
	const middle = Math.floor(sorted.length / 2);
	return sorted.length % 2 === 0 ? (sorted[middle - 1]! + sorted[middle]!) / 2 : sorted[middle]!;
}

function quantile(values: number[], q: number): number {
	if (values.length === 0) return 0;
	const sorted = [...values].sort((a, b) => a - b);
	return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
}

/** Builds the eval corpus from what is actually indexed: one `GoldChunk` per own-canon
 * chunk (`chunkWikiPage`, the same chunker `indexEntity` used to write it), and one
 * `GoldQuestion` per `ASK_QUESTIONS` entry that names entities it expects to find -
 * `groundedIn` already is `relevantChunkIds` ordered best-first, since a gold chunk id
 * here is the entity slug the corpus chunks one entity into (issue #168's own caveat).
 *
 * The vault's chunks are deliberately **not** gold chunks. They are what a real universe
 * has around its own canon, and every one of them that takes a top-k slot from a gold
 * chunk is the crowding this sweep exists to measure. */
async function buildCorpus(db: Db, universeId: string): Promise<RetrievalCorpus> {
	const rows = await db
		.select({ slug: entity.slug, name: entity.name, body: entity.body })
		.from(entity)
		.where(eq(entity.universeId, universeId));

	const chunks: GoldChunk[] = [];
	for (const row of rows) {
		for (const chunk of chunkWikiPage(row.name, row.body)) {
			chunks.push({
				id: row.slug,
				entitySlug: row.slug,
				breadcrumb: chunk.breadcrumb,
				text: chunk.text
			});
		}
	}

	const questions: GoldQuestion[] = ASK_QUESTIONS.filter((q) => q.groundedIn.length > 0).map(
		(q) => ({ id: q.id, question: q.question, relevantChunkIds: q.groundedIn })
	);

	return { id: 'valdoria-reach-live', name: 'Valdoria Reach (live gateway)', chunks, questions };
}

/**
 * One embed and one `searchLore` with every chunk a candidate, per question. Everything the
 * sweep varies afterwards - the two thresholds and top-k - is applied to the cached legs, so a
 * repeat is one pass over the gateway rather than one per sweep point.
 */
async function cacheRun(deps: {
	db: Db;
	universeId: string;
	modelKey: string;
	embedder: Embedder;
	idToSlug: Map<string, string>;
	ownCanonDataSourceId: string;
	candidateLimit: number;
	questions: GoldQuestion[];
}): Promise<CachedRun> {
	const run: CachedRun = { legs: new Map(), ownCanon: new Set() };
	for (const question of deps.questions) {
		const [vector] = await deps.embedder([question.question]);
		if (!vector) throw new Error(`no query vector for ${question.id}`);
		const legs = await searchLore({
			db: deps.db,
			embeddingModel: deps.modelKey,
			universeId: deps.universeId,
			queryVector: vector,
			queryText: question.question,
			candidateLimit: deps.candidateLimit
		});
		// Two chunks of one entry share its slug, and the fusion has to keep them apart.
		const named = (hit: LoreLegs['dense'][number]) => {
			const slug = deps.idToSlug.get(hit.payload.url.replace('canonry://entity/', ''));
			const chunkId = slug === undefined ? hit.chunkId : `${slug}#${hit.chunkId}`;
			if (hit.payload.dataSourceId === deps.ownCanonDataSourceId) run.ownCanon.add(chunkId);
			return { ...hit, chunkId };
		};
		run.legs.set(question.id, {
			dense: legs.dense.map(named),
			keyword: legs.keyword.map(named)
		});
	}
	return run;
}

interface Cut {
	threshold?: number;
	keywordThreshold?: number;
	topK?: number;
}

/** What Ask would return at these constants, best first, under the corpus's chunk ids. */
function fused(run: CachedRun, questionId: string, cut: Cut = {}) {
	const legs = run.legs.get(questionId) ?? { dense: [], keyword: [] };
	return fuseHits(legs, cut).map((hit) => ({
		chunkId: hit.chunkId.split('#')[0]!,
		own: run.ownCanon.has(hit.chunkId)
	}));
}

/** The fused order as a retriever: the score is the place, so the eval keeps it. */
function retrieverOver(run: CachedRun, cut: Cut): Retriever {
	return (question) =>
		fused(run, question.id, cut).map((hit, at): RetrievalHit => ({
			chunkId: hit.chunkId,
			score: 1 / (at + 1)
		}));
}

/** Mean over questions of a per-question number, restricted to `ids` when given. */
function meanOverQuestions(
	questions: GoldQuestion[],
	ids: Set<string> | null,
	of: (question: GoldQuestion) => number
): number {
	const wanted = ids === null ? questions : questions.filter((q) => ids.has(q.id));
	if (wanted.length === 0) return 0;
	return wanted.reduce((sum, q) => sum + of(q), 0) / wanted.length;
}

function recallOf(run: CachedRun, question: GoldQuestion, cut: Cut): number {
	const found = new Set(fused(run, question.id, cut).map((hit) => hit.chunkId));
	return (
		question.relevantChunkIds.filter((id) => found.has(id)).length /
		question.relevantChunkIds.length
	);
}

/** The eval's measures of the fused ranking at these constants, one per repeat. Nothing is left
 * for its own threshold to cut: `fuseHits` has applied ours. */
async function measure(corpus: RetrievalCorpus, runs: CachedRun[], cut: Cut) {
	const reports = await Promise.all(
		runs.map((run) =>
			runRetrievalEval(corpus, retrieverOver(run, cut), {
				topK: cut.topK ?? DEFAULT_TOP_K,
				threshold: 0
			})
		)
	);
	const at = reports.map((report) => report.thresholdEffect.find((e) => e.threshold === 0)!);
	return {
		mrr: stat(reports.map((report) => report.mrr)),
		recallAtTopK: stat(at.map((effect) => effect.meanRecallAtTopK)),
		admitted: stat(at.map((effect) => effect.meanResultCount)),
		irrelevantInTopK: stat(at.map((effect) => effect.meanIrrelevantInTopK))
	};
}

function parseNumberArg(argv: string[], name: string): number | undefined {
	for (const arg of argv) {
		const match = new RegExp(`^--${name}=(\\d+)$`).exec(arg);
		if (match?.[1]) return Number(match[1]);
	}
	return undefined;
}

function parseStringArg(argv: string[], name: string): string | undefined {
	for (const arg of argv) {
		const prefix = `--${name}=`;
		if (arg.startsWith(prefix)) return arg.slice(prefix.length);
	}
	return undefined;
}

async function main(): Promise<void> {
	await capScript('retrieval-sweep');
	const url = requireEnv('DATABASE_URL');
	if (!/(_bench|_e2e)$/.test(new URL(url).pathname)) {
		throw new Error('point DATABASE_URL at a database whose name ends in _bench or _e2e');
	}

	const argv = process.argv.slice(2);
	// Issue #168's chunking-granularity check: `--chunk-budget=100` re-indexes under a model
	// key with a suffix, never the real one, so a one-off finer
	// chunking measurement can never leave stale points behind for the real run.
	const chunkBudget = parseNumberArg(argv, 'chunk-budget');
	const repeats = parseNumberArg(argv, 'repeats') ?? 1;
	const vaultDir = parseStringArg(argv, 'vault');
	const vaultLimit = parseNumberArg(argv, 'vault-limit');
	const collectionSuffix = parseStringArg(argv, 'collection-suffix');

	const opening = await assertCreditAvailable();
	console.log(`gateway balance ${opening.balanceUsd.toFixed(2)} USD`);
	if (chunkBudget !== undefined) {
		console.log(`chunk budget override: ${chunkBudget} tokens (isolated model key)`);
	}

	const db = createDb(url, { max: 4, quiet: true });
	try {
		const fixture = await benchFixture(db);
		const seeded = await seedWorld(db, fixture.universeId, worldV1);
		const embedding = await resolveModel(db, 'embedding');
		const ownCanon = await resolveOwnCanon(db, fixture.universeId, embedding);
		const suffix = [
			chunkBudget === undefined ? '' : `-chunk${chunkBudget}`,
			collectionSuffix === undefined ? '' : `-${collectionSuffix}`
		].join('');
		const modelKey = `${ownCanon.embeddingModel}${suffix}`;

		const indexed = await indexCorpus(db, fixture.universeId, {
			...(chunkBudget === undefined ? {} : { chunkTokenBudget: chunkBudget }),
			embeddingModel: modelKey
		});
		let vaultChunks = 0;
		let vaultPages = 0;
		if (vaultDir !== undefined) {
			const vault = await indexVault(db, fixture.universeId, {
				dir: vaultDir,
				embeddingModel: modelKey,
				...(vaultLimit === undefined ? {} : { limit: vaultLimit })
			});
			vaultChunks = vault.chunks;
			vaultPages = vault.pages;
			console.log(
				`vault: ${vault.pages} pages, ${vault.chunks} chunks under ${vault.embeddingModel}`
			);
		}
		const totalChunks = indexed.chunks + vaultChunks;

		const idToSlug = new Map([...seeded.idBySlug].map(([slug, id]) => [id, slug]));
		const corpus = await buildCorpus(db, fixture.universeId);
		const embedder = await benchEmbedder(db, fixture.universeId);

		const crossIds = new Set(
			ASK_QUESTIONS.filter((q) => isCrossLanguageQuestion(q, worldV1)).map((q) => q.id)
		);
		const sameIds = new Set(corpus.questions.filter((q) => !crossIds.has(q.id)).map((q) => q.id));

		const runs: CachedRun[] = [];
		for (let repeat = 0; repeat < repeats; repeat++) {
			runs.push(
				await cacheRun({
					db,
					universeId: fixture.universeId,
					modelKey,
					embedder,
					idToSlug,
					ownCanonDataSourceId: ownCanon.dataSourceId,
					candidateLimit: totalChunks,
					questions: corpus.questions
				})
			);
			console.log(`repeat ${repeat + 1}/${repeats}: ${corpus.questions.length} questions embedded`);
		}

		// --- the dense leg's threshold, at the shipped top-k ------------------------------
		const thresholdSweep: ThresholdPoint[] = [];
		for (const threshold of THRESHOLD_SWEEP) {
			const { recallAtTopK, admitted, irrelevantInTopK } = await measure(corpus, runs, {
				threshold
			});
			thresholdSweep.push({ threshold, recallAtTopK, admitted, irrelevantInTopK });
		}

		// --- top-k, at the shipped thresholds ---------------------------------------------
		const topKSweep: TopKPoint[] = [];
		for (const topK of TOP_K_SWEEP) {
			const { mrr, recallAtTopK, irrelevantInTopK } = await measure(corpus, runs, { topK });
			const composition = runs.map((run) => {
				let own = 0;
				let indexedHits = 0;
				for (const question of corpus.questions) {
					const window = fused(run, question.id, { topK });
					own += window.filter((hit) => hit.own).length;
					indexedHits += window.filter((hit) => !hit.own).length;
				}
				return {
					own: own / corpus.questions.length,
					indexed: indexedHits / corpus.questions.length
				};
			});
			const recallBy = (ids: Set<string> | null, cut: Cut) =>
				runs.map((run) =>
					meanOverQuestions(corpus.questions, ids, (question) => recallOf(run, question, cut))
				);
			topKSweep.push({
				topK,
				mrr,
				recallAtTopK,
				recallNoThreshold: stat(recallBy(null, { topK, threshold: 0, keywordThreshold: 0 })),
				irrelevantInTopK,
				crossLanguageRecall: stat(recallBy(crossIds, { topK })),
				sameLanguageRecall: stat(recallBy(sameIds, { topK })),
				ownCanonInTopK: stat(composition.map((c) => c.own)),
				indexedInTopK: stat(composition.map((c) => c.indexed))
			});
		}

		// --- the words leg's threshold, at the shipped top-k and threshold ----------------
		const keywordThresholdSweep: KeywordThresholdPoint[] = [];
		for (const keywordThreshold of KEYWORD_THRESHOLD_SWEEP) {
			const { recallAtTopK, mrr, irrelevantInTopK } = await measure(corpus, runs, {
				keywordThreshold
			});
			keywordThresholdSweep.push({ keywordThreshold, recallAtTopK, mrr, irrelevantInTopK });
		}

		// --- the cosine scale every number above has to be read against -------------------
		const goldScores: number[] = [];
		const otherScores: number[] = [];
		for (const question of corpus.questions) {
			const relevant = new Set(question.relevantChunkIds);
			for (const hit of runs[0]?.legs.get(question.id)?.dense ?? []) {
				(relevant.has(hit.chunkId.split('#')[0]!) ? goldScores : otherScores).push(hit.score);
			}
		}

		const closing = await gatewayBalance();
		const report: RetrievalSweepReport = {
			ranAt: new Date().toISOString(),
			embeddingModel: `${embedding.provider}/${embedding.modelId}`,
			corpus: {
				chunks: totalChunks,
				ownCanonChunks: indexed.chunks,
				indexedChunks: vaultChunks,
				indexedPages: vaultPages,
				vectorSize: indexed.vectorSize,
				modelKey
			},
			questions: corpus.questions.length,
			crossLanguageQuestions: corpus.questions.filter((q) => crossIds.has(q.id)).length,
			repeats,
			shipped: {
				topK: DEFAULT_TOP_K,
				threshold: DEFAULT_THRESHOLD,
				keywordThreshold: KEYWORD_THRESHOLD
			},
			thresholdSweep,
			topKSweep,
			keywordThresholdSweep,
			separation: {
				goldMedian: median(goldScores),
				goldMin: goldScores.length === 0 ? 0 : Math.min(...goldScores),
				otherMedian: median(otherScores),
				otherP99: quantile(otherScores, 0.99)
			},
			spendUsd: Number((opening.balanceUsd - closing.balanceUsd).toFixed(6))
		};

		const reportName = [
			'retrieval-sweep',
			vaultDir === undefined ? '' : '-scale',
			chunkBudget === undefined ? '' : `-chunk${chunkBudget}`,
			collectionSuffix === undefined ? '' : `-${collectionSuffix}`,
			'.json'
		].join('');
		mkdirSync(dataDir, { recursive: true });
		const file = path.join(dataDir, reportName);
		writeFileSync(file, JSON.stringify(report, null, '\t'));

		console.log(
			`\n${totalChunks} chunks (${indexed.chunks} own canon, ${vaultChunks} indexed), ` +
				`${indexed.vectorSize} dims, ${report.embeddingModel}, ${repeats} repeat(s)`
		);
		console.log(
			`gold cosine median ${report.separation.goldMedian.toFixed(4)} (min ${report.separation.goldMin.toFixed(4)}), ` +
				`other median ${report.separation.otherMedian.toFixed(4)} (p99 ${report.separation.otherP99.toFixed(4)})`
		);
		console.log(`\nthreshold at top-k ${DEFAULT_TOP_K}:`);
		for (const point of thresholdSweep) {
			console.log(
				`  ${point.threshold.toFixed(2)}  recall ${point.recallAtTopK.mean.toFixed(3)} ` +
					`(spread ${point.recallAtTopK.spread.toFixed(3)})  admitted ${point.admitted.mean.toFixed(2)}  ` +
					`noise@k ${point.irrelevantInTopK.mean.toFixed(2)}`
			);
		}
		console.log(`\ntop-k at threshold ${DEFAULT_THRESHOLD}:`);
		for (const point of topKSweep) {
			console.log(
				`  k=${point.topK.toString().padStart(2)}  mrr ${point.mrr.mean.toFixed(3)}  ` +
					`recall ${point.recallAtTopK.mean.toFixed(3)} (spread ${point.recallAtTopK.spread.toFixed(3)})  ` +
					`raw ${point.recallNoThreshold.mean.toFixed(3)}  ` +
					`cross ${point.crossLanguageRecall.mean.toFixed(3)}  same ${point.sameLanguageRecall.mean.toFixed(3)}  ` +
					`own ${point.ownCanonInTopK.mean.toFixed(2)}  indexed ${point.indexedInTopK.mean.toFixed(2)}`
			);
		}
		console.log(`\nwords leg threshold at top-k ${DEFAULT_TOP_K}, threshold ${DEFAULT_THRESHOLD}:`);
		for (const point of keywordThresholdSweep) {
			console.log(
				`  ${point.keywordThreshold.toFixed(2)}  recall ${point.recallAtTopK.mean.toFixed(3)}  ` +
					`mrr ${point.mrr.mean.toFixed(3)}  noise@k ${point.irrelevantInTopK.mean.toFixed(2)}`
			);
		}
		console.log(`\nspent ${report.spendUsd.toFixed(4)} USD`);
		console.log(`written to ${file}`);
	} finally {
		await closeDb(db);
	}
}

await main();
