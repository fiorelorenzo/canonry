/**
 * LOR-1226: which embedding model, per direction of a bilingual canon.
 *
 *   AI_GATEWAY_API_KEY=... pnpm --filter @canonry/bench embedding-compare -- \
 *     --vault=.data/corpus/valdris
 *
 * Every candidate embeds the same texts bare, as the product calls it, and again with its own
 * provider's query treatment: Qwen's query instruction (queries only, in two wordings written
 * before the run), Google's task prefixes for `gemini-embedding-2` (both sides, `title: none`, so
 * the content is the same), Voyage's `inputType`. Questions are ranked by exact cosine, with no
 * threshold and no keyword boost: a threshold belongs to one model's scale (SPEC.md §11.4) and
 * the boost is the same arithmetic for all of them, so neither says which model is better.
 *
 * Three corpora, each question direction counted apart:
 *
 * - `gold`: the 15 gold chunks of `@canonry/eval` with the canon all English and all Italian
 *   (`corpus/valdoria-mirror.ts`), each asked its 20 questions in both languages;
 * - `gold-vault`: the same, among the chunks of a community world in English (`--vault`), the
 *   size at which top-k decides something (issue #278);
 * - `world-vault`: the sample world as the product indexes it, with `ASK_QUESTIONS`, among the
 *   same chunks, which is the corpus `retrieval-sweep` derives the retriever's numbers on.
 *
 * It also embeds each sample-world entry as a save does (its chunks and its match text in one
 * call), which gives the tokens of a save and its latency.
 *
 * `--sweep` then derives a threshold and a top-k for each candidate as SPEC.md §11.4 does, over
 * the two corpora with the vault, ranked as the product ranks: cosine plus the keyword boost.
 * `--only=id`, repeated, runs those candidates alone (`qwen3-embedding-4b` is the current one).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createGateway, readGatewayCredentials } from '@canonry/ai';
import {
	retrievalCorpora,
	valdoriaReachRetrievalItalian,
	type GoldChunk,
	type GoldQuestion
} from '@canonry/eval';
import { matchTextFor, oneLineSummary } from '@canonry/import';
import {
	chunkWikiPage,
	heuristicExtractor,
	keywordMatchCount,
	KEYWORD_BOOST_PER_MATCH
} from '@canonry/indexing';
import { embedMany } from 'ai';
import { ASK_QUESTIONS } from './corpus/gold.js';
import { markdownBody } from './corpus/types.js';
import { worldV1 } from './corpus/valdoria-reach.js';
import { canonIn } from './corpus/valdoria-mirror.js';
import { VaultWikiClient } from './corpus/vault.js';
import { dataDir, loadEnv, repoRoot, requireEnv } from './env.js';

interface Candidate {
	id: string;
	slug: string;
	/** Send Voyage's `inputType`, which the product's embedder does not. */
	hint?: boolean;
	/** The text sent for a question, when it is not the question itself. */
	query?: (question: string) => string;
	/** The same for a document. */
	document?: (text: string) => string;
}

/** Qwen3-Embedding's format for a query. Documents take no instruction, so adding one to a
 * collection that exists re-embeds nothing. */
const instructed = (task: string) => (question: string) => `Instruct: ${task}\nQuery:${question}`;
const OUR_TASK =
	'Given a question about a tabletop game world, retrieve the entries that answer it, whether the question and the entry are written in English or in Italian';
/** The model card's own example. */
const STOCK_TASK = 'Given a web search query, retrieve relevant passages that answer the query';

const CANDIDATES: Candidate[] = [
	{ id: 'qwen3-embedding-4b', slug: 'alibaba/qwen3-embedding-4b' },
	{ id: 'qwen3-4b+ours', slug: 'alibaba/qwen3-embedding-4b', query: instructed(OUR_TASK) },
	{ id: 'qwen3-4b+stock', slug: 'alibaba/qwen3-embedding-4b', query: instructed(STOCK_TASK) },
	{ id: 'qwen3-embedding-8b', slug: 'alibaba/qwen3-embedding-8b' },
	{ id: 'qwen3-8b+ours', slug: 'alibaba/qwen3-embedding-8b', query: instructed(OUR_TASK) },
	{ id: 'qwen3-8b+stock', slug: 'alibaba/qwen3-embedding-8b', query: instructed(STOCK_TASK) },
	{ id: 'gemini-embedding-2', slug: 'google/gemini-embedding-2' },
	{
		id: 'gemini-2+prefixes',
		slug: 'google/gemini-embedding-2',
		query: (question) => `task: question answering | query: ${question}`,
		document: (text) => `title: none | text: ${text}`
	},
	{ id: 'voyage-4-large', slug: 'voyage/voyage-4-large' },
	{ id: 'voyage-4-large+hint', slug: 'voyage/voyage-4-large', hint: true }
];
const CURRENT = CANDIDATES[0]!.id;
const BATCH = 96;
const CUTS = [6, 12] as const;
const THRESHOLDS = [0, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7];
const TOP_KS = [4, 6, 8, 12, 16, 24, 32, 48];

interface Question {
	id: string;
	text: string;
	relevant: string[];
	direction: string;
}

interface Corpus {
	id: string;
	chunks: { id: string; text: string }[];
	questions: Question[];
}

interface Scored {
	direction: string;
	id: string;
	/** Rank of the first relevant chunk among all of them, from 1. */
	rank: number;
	recall: Record<number, number>;
}

/** The sample world as `indexEntity` writes it: its body chunks and its match text. */
const entries = worldV1.entities.map((e) => {
	const body = markdownBody(e);
	return {
		slug: e.slug,
		language: e.language,
		chunks: chunkWikiPage(e.name, body).map((c) => c.text),
		matchText: matchTextFor({
			name: e.name,
			aliases: e.aliases,
			context: { type: e.type, summary: oneLineSummary(body), sourceSentence: null }
		})
	};
});

function goldCorpora(distractors: { id: string; text: string }[]): Corpus[] {
	const english = retrievalCorpora[0]!;
	return (['en', 'it'] as const).map((canon) => {
		const chunks: GoldChunk[] = canonIn(canon, english.chunks);
		const asked = (language: 'en' | 'it', questions: GoldQuestion[]) =>
			questions.map((q) => ({
				id: `${language}:${q.id}`,
				text: q.question,
				relevant: q.relevantChunkIds,
				direction: `${language}→${canon}`
			}));
		return {
			id: distractors.length === 0 ? 'gold' : 'gold-vault',
			chunks: [...chunks, ...distractors],
			questions: [
				...asked('en', english.questions),
				...asked('it', valdoriaReachRetrievalItalian.questions)
			]
		};
	});
}

function worldCorpus(distractors: { id: string; text: string }[]): Corpus {
	const languageOf = new Map(entries.map((e) => [e.slug, e.language]));
	return {
		id: 'world-vault',
		chunks: [
			...entries.flatMap((e) => e.chunks.map((text) => ({ id: e.slug, text }))),
			...distractors
		],
		questions: ASK_QUESTIONS.filter((q) => q.groundedIn.length > 0).map((q) => {
			const canon = new Set(q.groundedIn.map((slug) => languageOf.get(slug)));
			return {
				id: q.id,
				text: q.question,
				relevant: q.groundedIn,
				direction: `${q.language}→${canon.size === 1 ? [...canon][0] : 'mixed'}`
			};
		})
	};
}

/** Unit length, so a dot product is the cosine. */
function unit(vector: number[]): Float32Array {
	const out = Float32Array.from(vector);
	let norm = 0;
	for (const v of out) norm += v * v;
	const scale = 1 / Math.sqrt(norm);
	for (let i = 0; i < out.length; i++) out[i]! *= scale;
	return out;
}

function dot(a: Float32Array, b: Float32Array): number {
	let sum = 0;
	for (let i = 0; i < a.length; i++) sum += a[i]! * b[i]!;
	return sum;
}

function median(values: number[]): number {
	const sorted = [...values].sort((a, b) => a - b);
	const mid = sorted.length >> 1;
	return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function score(corpus: Corpus, vectors: Map<string, Float32Array>): Scored[] {
	return corpus.questions.map((question) => {
		const query = vectors.get(question.text)!;
		const ranked = corpus.chunks
			.map((chunk) => ({ id: chunk.id, score: dot(query, vectors.get(chunk.text)!) }))
			.sort((a, b) => b.score - a.score);
		const relevant = new Set(question.relevant);
		const rank = ranked.findIndex((hit) => relevant.has(hit.id)) + 1;
		const recall: Record<number, number> = {};
		for (const cut of CUTS) {
			const found = new Set(ranked.slice(0, cut).map((hit) => hit.id));
			recall[cut] = question.relevant.filter((id) => found.has(id)).length / relevant.size;
		}
		return { direction: question.direction, id: question.id, rank, recall };
	});
}

/** SPEC.md §11.4's two derivations, over the questions of one corpus: recall at top-k 12 as the
 * threshold rises, and recall as top-k rises at each of the thresholds that lose nothing. */
function sweep(
	corpus: Corpus,
	vectors: Map<string, Float32Array>,
	keywords: Map<string, string[]>
): void {
	const ranked = corpus.questions.map((question) => {
		const query = vectors.get(question.text)!;
		const hits = corpus.chunks
			.map((chunk) => ({
				id: chunk.id,
				score:
					dot(query, vectors.get(chunk.text)!) +
					KEYWORD_BOOST_PER_MATCH * keywordMatchCount(question.text, keywords.get(chunk.text)!)
			}))
			.sort((a, b) => b.score - a.score);
		return { relevant: question.relevant, hits };
	});
	const at = (threshold: number, topK: number) => {
		let recall = 0;
		let admitted = 0;
		for (const { relevant, hits } of ranked) {
			const window = hits.filter((hit) => hit.score >= threshold);
			admitted += window.length;
			const found = new Set(window.slice(0, topK).map((hit) => hit.id));
			recall += relevant.filter((id) => found.has(id)).length / relevant.length;
		}
		return { recall: recall / ranked.length, admitted: admitted / ranked.length };
	};
	const directions = [...new Set(corpus.questions.map((q) => q.direction))].join(', ');
	console.log(`  ${corpus.id}, ${corpus.questions.length} questions (${directions})`);
	console.log(
		'    threshold at k=12: ' +
			THRESHOLDS.map((t) => {
				const point = at(t, 12);
				return `${t.toFixed(2)} ${point.recall.toFixed(3)} (${point.admitted.toFixed(0)})`;
			}).join(' | ')
	);
	console.log(`    table search (threshold 0.50, k=8): ${at(0.5, 8).recall.toFixed(3)}`);
	console.log(
		'    top-k, no threshold: ' +
			TOP_KS.map((k) => `${k} ${at(0, k).recall.toFixed(3)}`).join(' | ')
	);
}

async function main(): Promise<void> {
	loadEnv();
	requireEnv('AI_GATEWAY_API_KEY');
	const flag = process.argv.find((a) => a.startsWith('--vault='));
	if (!flag) throw new Error('--vault=<dir of markdown notes> is required, see docs/eval.md');
	const vault = new VaultWikiClient({
		dir: path.resolve(repoRoot, flag.slice('--vault='.length)),
		urlBase: 'https://valdris.example/wiki'
	});
	const distractors = vault
		.all()
		.flatMap((page) => chunkWikiPage(page.title, page.wikitext).map((c) => c.text))
		.map((text, i) => ({ id: `vault-${i}`, text }));

	const corpora = [...goldCorpora([]), ...goldCorpora(distractors), worldCorpus(distractors)];
	const documents = [...new Set(corpora.flatMap((c) => c.chunks.map((chunk) => chunk.text)))];
	const questions = [...new Set(corpora.flatMap((c) => c.questions.map((q) => q.text)))];
	console.log(
		`${documents.length} texts (${distractors.length} vault chunks), ${questions.length} questions`
	);
	const only = process.argv.filter((a) => a.startsWith('--only=')).map((a) => a.slice(7));
	const unknown = only.filter((id) => !CANDIDATES.some((c) => c.id === id));
	if (unknown.length > 0) throw new Error(`no such candidate: ${unknown.join(', ')}`);
	const sweeping = process.argv.includes('--sweep');
	// The keywords `indexEntity` and the crawl store beside each chunk, which the boost reads.
	const keywords = new Map<string, string[]>();
	for (const text of documents) {
		const metadata = await heuristicExtractor({ pageTitle: '', breadcrumb: '', text });
		keywords.set(text, metadata.excerptKeywords);
	}

	const gateway = createGateway(readGatewayCredentials(process.env));
	const report = [];
	// By model, hint side and text sent: a variant that changes only the query ranks against the
	// very document vectors of the bare model, which is what the product would do.
	const sent = new Map<string, Float32Array>();
	for (const candidate of CANDIDATES.filter((c) => only.length === 0 || only.includes(c.id))) {
		const model = gateway.embeddingModel(candidate.slug);
		let tokens = 0;
		const embed = async (values: string[], kind: 'query' | 'document') => {
			const result = await embedMany({
				model,
				values,
				...(candidate.hint ? { providerOptions: { voyage: { inputType: kind } } } : {})
			});
			tokens += result.usage.tokens;
			return result.embeddings;
		};

		const vectors = new Map<string, Float32Array>();
		const keyOf = (text: string, kind: 'query' | 'document') =>
			[candidate.slug, candidate.hint ? kind : '', candidate[kind]?.(text) ?? text].join('\u0000');
		const missing = documents.filter((text) => !sent.has(keyOf(text, 'document')));
		for (let i = 0; i < missing.length; i += BATCH) {
			const batch = missing.slice(i, i + BATCH);
			const embeddings = await embed(
				batch.map((text) => candidate.document?.(text) ?? text),
				'document'
			);
			batch.forEach((text, j) => sent.set(keyOf(text, 'document'), unit(embeddings[j]!)));
		}
		for (const text of documents) vectors.set(text, sent.get(keyOf(text, 'document'))!);

		// One question at a time, as Ask embeds them: this is the latency a GM waits for.
		const queryMs: number[] = [];
		for (const text of questions) {
			const started = performance.now();
			const [embedding] = await embed([candidate.query?.(text) ?? text], 'query');
			queryMs.push(performance.now() - started);
			vectors.set(text, unit(embedding!));
		}

		const before = tokens;
		const saveMs: number[] = [];
		for (const entry of entries) {
			const started = performance.now();
			await embed(
				[...entry.chunks, entry.matchText].map((text) => candidate.document?.(text) ?? text),
				'document'
			);
			saveMs.push(performance.now() - started);
		}
		const tokensPerSave = (tokens - before) / entries.length;

		report.push({
			id: candidate.id,
			dimensions: vectors.values().next().value!.length,
			tokens,
			tokensPerSave,
			queryP50Ms: median(queryMs),
			saveP50Ms: median(saveMs),
			scored: corpora.flatMap((corpus) =>
				score(corpus, vectors).map((s) => ({ corpus: corpus.id, ...s }))
			)
		});
		console.log(
			`\n${candidate.id}: ${report.at(-1)!.dimensions} dimensions, query p50 ${median(queryMs).toFixed(0)} ms, ` +
				`save p50 ${median(saveMs).toFixed(0)} ms, ${tokensPerSave.toFixed(0)} tokens a save, ${tokens} tokens in all`
		);
		if (sweeping) {
			for (const corpus of corpora.filter((c) => c.id !== 'gold')) {
				sweep(corpus, vectors, keywords);
			}
		}
	}

	// Per corpus and direction: the means, and against the current model how many questions
	// ranked their first relevant chunk higher or lower, and found more or less within k.
	const current = report.find((r) => r.id === CURRENT);
	if (!current) return;
	const keys = [...new Set(current.scored.map((s) => `${s.corpus} ${s.direction}`))];
	for (const key of keys) {
		console.log(`\n== ${key}`);
		const base = current.scored.filter((s) => `${s.corpus} ${s.direction}` === key);
		for (const model of report) {
			const rows = model.scored.filter((s) => `${s.corpus} ${s.direction}` === key);
			const moved = rows.map((row) => {
				const was = base.find((b) => b.id === row.id)!;
				return {
					better: row.rank < was.rank,
					worse: row.rank > was.rank,
					more: row.recall[12]! > was.recall[12]!,
					less: row.recall[12]! < was.recall[12]!
				};
			});
			const count = (of: keyof (typeof moved)[number]) => moved.filter((m) => m[of]).length;
			const [mrr, at6, at12] = [
				(r: Scored) => 1 / r.rank,
				...CUTS.map((cut) => (r: Scored) => r.recall[cut]!)
			].map((of) => (rows.reduce((sum, row) => sum + of(row), 0) / rows.length).toFixed(3));
			console.log(
				`${model.id.padEnd(22)} n=${rows.length} mrr ${mrr} r@6 ${at6} r@12 ${at12}` +
					(model.id === CURRENT
						? ''
						: `  rank +${count('better')}/-${count('worse')}  r@12 +${count('more')}/-${count('less')}`)
			);
		}
	}

	mkdirSync(dataDir, { recursive: true });
	const file = path.join(dataDir, 'embedding-compare.json');
	writeFileSync(file, JSON.stringify(report, null, '\t'));
	console.log(`\nwritten to ${file}`);
}

await main();
