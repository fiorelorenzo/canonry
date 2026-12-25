/**
 * LOR-1793: the floor and the count of the table's search by meaning (`fastLaneSearch`,
 * `apps/web/src/routes/w/[universe]/table/_server/search.ts`), derived on the gold corpus, and
 * derived again for voyage-4-large (LOR-1893).
 *
 *   AI_GATEWAY_API_KEY=... pnpm --filter @canonry/bench table-search-sweep -- \
 *     --vault=.data/corpus/valdris
 *
 * The lane runs only when the names' index finds nothing, so a query that index answers is left
 * out: meaning adds nothing to it. What the lane ranks is every point of the world, each entry's
 * own point beside its body chunks and an imported source's chunks, by cosine alone, and it
 * shows one row per entry. A row the player waits for is worse wrong than missing, so beside
 * what is found the report counts wrong rows, and asks about things no canon holds, where the
 * right answer is nothing.
 *
 * The queries below were written before the first run and were not tuned to it. Passages are
 * embedded as documents; a query is sent with the query hint and without it, to see whether the
 * hint the table now sends earns its place. `HELD_OUT` was written for the model before, after
 * its floor was chosen, and is held out of this model's choice too.
 */
import path from 'node:path';
import { createEmbeddingModel, readGatewayCredentials, type EmbeddingSide } from '@canonry/ai';
import { retrievalCorpora, valdoriaReachRetrievalItalian } from '@canonry/eval';
import { matchTextFor, oneLineSummary } from '@canonry/import';
import { chunkWikiPage } from '@canonry/indexing';
import { embedMany } from 'ai';
import { ASK_QUESTIONS } from './corpus/gold.js';
import { markdownBody } from './corpus/types.js';
import { ABSENT, DESCRIPTIONS, HELD_OUT } from './corpus/table-queries.js';
import { canonIn } from './corpus/valdoria-mirror.js';
import { worldV1 } from './corpus/valdoria-reach.js';
import { VaultWikiClient } from './corpus/vault.js';
import { loadEnv, repoRoot, requireEnv } from './env.js';

const FLOORS = [0.15, 0.2, 0.225, 0.25, 0.275, 0.3, 0.325, 0.35, 0.4, 0.45];
const COUNTS = [3, 5, 8];
/** How the query is sent: with the query hint, then without. */
const FORMS: [id: string, side: EmbeddingSide | undefined][] = [
	['query hint', 'query'],
	['no hint', undefined]
];

interface Point {
	/** What a row is one of: an entry, or a page of an imported source. */
	entry: string;
	text: string;
}

interface Query {
	set: 'descriptions' | 'questions' | 'absent';
	text: string;
	relevant: string[];
}

/** An entry's points as `indexEntity` writes them: one per body chunk and one of its own. */
function pointsOf(slug: string, body: string): Point[] {
	const e = worldV1.entities.find((x) => x.slug === slug)!;
	const own = matchTextFor({
		name: e.name,
		aliases: e.aliases,
		context: { type: e.type, summary: oneLineSummary(body), sourceSentence: null }
	});
	return [...chunkWikiPage(e.name, body).map((c) => c.text), own].map((text) => ({
		entry: slug,
		text
	}));
}

/** What `searchEntitiesByNameOrAlias` matches: the query inside a name or an alias. */
function namesFind(query: string): boolean {
	const q = query.toLowerCase();
	return worldV1.entities.some((e) =>
		[e.name, ...e.aliases].some((name) => name.toLowerCase().includes(q))
	);
}

const QUERIES: Query[] = [
	...(['en', 'it'] as const).flatMap((language) =>
		DESCRIPTIONS[language].map(([text, ...relevant]) => ({
			set: 'descriptions' as const,
			text,
			relevant
		}))
	),
	...ASK_QUESTIONS.filter((q) => q.groundedIn.length > 0).map((q) => ({
		set: 'questions' as const,
		text: q.question,
		relevant: q.groundedIn
	})),
	...[retrievalCorpora[0]!, valdoriaReachRetrievalItalian].flatMap((corpus) =>
		corpus.questions.map((q) => ({
			set: 'questions' as const,
			text: q.question,
			relevant: [...new Set(q.relevantChunkIds.map((id) => id.split('#')[0]!))]
		}))
	),
	...ABSENT.map((text) => ({ set: 'absent' as const, text, relevant: [] }))
];

function dot(a: number[], b: number[]): number {
	let sum = 0;
	for (let i = 0; i < a.length; i++) sum += a[i]! * b[i]!;
	return sum;
}

async function main(): Promise<void> {
	loadEnv();
	requireEnv('AI_GATEWAY_API_KEY');
	const flag = process.argv.find((a) => a.startsWith('--vault='));
	if (!flag) throw new Error('--vault=<dir of markdown notes> is required, see docs/eval.md');
	const vault: Point[] = new VaultWikiClient({
		dir: path.resolve(repoRoot, flag.slice('--vault='.length)),
		urlBase: 'https://valdris.example/wiki'
	})
		.all()
		.flatMap((page) =>
			chunkWikiPage(page.title, page.wikitext).map((c) => ({ entry: page.url, text: c.text }))
		);

	const world = worldV1.entities.flatMap((e) => pointsOf(e.slug, markdownBody(e)));
	// The gold chunks with the canon all Italian, each with its entry's own point.
	const italianChunks = canonIn('it', retrievalCorpora[0]!.chunks);
	const italian = [...new Set(italianChunks.map((c) => c.entitySlug))].flatMap((slug) =>
		pointsOf(
			slug,
			italianChunks
				.filter((c) => c.entitySlug === slug)
				.map((c) => c.text)
				.join('\n\n')
		)
	);
	const corpora = [
		{ id: 'sample world', points: world },
		{ id: 'sample world and a source', points: [...world, ...vault] },
		{ id: 'Italian canon and a source', points: [...italian, ...vault] }
	];

	const queries = QUERIES.filter((q) => !namesFind(q.text));
	for (const set of ['descriptions', 'questions', 'absent'] as const) {
		const all = QUERIES.filter((q) => q.set === set).length;
		const left = queries.filter((q) => q.set === set).length;
		console.log(`${set}: ${left} of ${all} reach meaning, the names' index answers the rest`);
	}

	const credentials = readGatewayCredentials(process.env);
	const vectors = new Map<string, number[]>();
	const keyOf = (side: EmbeddingSide | undefined, text: string) => `${side ?? ''}\u0000${text}`;
	const embedAll = async (side: EmbeddingSide | undefined, texts: string[]) => {
		const model = createEmbeddingModel('voyage', 'voyage-4-large', credentials, side);
		const unique = [...new Set(texts)];
		for (let i = 0; i < unique.length; i += 96) {
			const batch = unique.slice(i, i + 96);
			const { embeddings } = await embedMany({ model, values: batch });
			batch.forEach((text, j) => {
				const v = embeddings[j]!;
				const norm = Math.sqrt(dot(v, v));
				vectors.set(
					keyOf(side, text),
					v.map((x) => x / norm)
				);
			});
		}
	};
	await embedAll(
		'document',
		corpora.flatMap((c) => c.points.map((p) => p.text))
	);
	for (const [, side] of FORMS) {
		await embedAll(side, [...queries.map((q) => q.text), ...HELD_OUT.map(([text]) => text)]);
	}
	const score = (side: EmbeddingSide | undefined, query: string, point: Point) =>
		dot(vectors.get(keyOf(side, query))!, vectors.get(keyOf('document', point.text))!);

	/** One row per entry, best first. */
	const rowsOf = (
		side: EmbeddingSide | undefined,
		query: string,
		points: Point[]
	): [entry: string, score: number][] => {
		const hits = points
			.map((p) => [p.entry, score(side, query, p)] as const)
			.sort((a, b) => b[1] - a[1]);
		const best = new Map<string, number>();
		for (const [entry, found] of hits) if (!best.has(entry)) best.set(entry, found);
		return [...best];
	};
	console.log(`\n== held out: ${HELD_OUT.length} queries, 3 rows`);
	for (const corpus of corpora) {
		for (const floor of FLOORS) {
			const held = new Set(corpus.points.map((p) => p.entry));
			let answerable = 0;
			let found = 0;
			let absentRows = 0;
			let none = 0;
			for (const [text, ...relevant] of HELD_OUT) {
				const shown = rowsOf('query', text, corpus.points)
					.filter(([, s]) => s >= floor)
					.slice(0, 3);
				if (relevant.length === 0) {
					absentRows += shown.length;
					none += shown.length === 0 ? 1 : 0;
					continue;
				}
				if (!relevant.some((entry) => held.has(entry))) continue;
				answerable++;
				if (shown.some(([entry]) => relevant.includes(entry))) found++;
			}
			const absent = HELD_OUT.filter((q) => q.length === 1).length;
			console.log(
				`${corpus.id} | query hint at ${floor}: found ${found}/${answerable} | ` +
					`unknown: ${(absentRows / absent).toFixed(2)} rows, none ${none}/${absent}`
			);
		}
	}

	const runs = FORMS.flatMap(([form, side]) => corpora.map((corpus) => ({ form, side, corpus })));
	for (const { form, side, corpus } of runs) {
		const held = new Set(corpus.points.map((p) => p.entry));
		const ranked = queries
			.map((query) => {
				const hits = corpus.points
					.map((p) => ({ entry: p.entry, score: score(side, query.text, p) }))
					.sort((a, b) => b.score - a.score);
				const best = new Map<string, number>();
				for (const hit of hits) if (!best.has(hit.entry)) best.set(hit.entry, hit.score);
				return {
					...query,
					relevant: query.relevant.filter((entry) => held.has(entry)),
					hits,
					rows: [...best]
				};
			})
			.filter((q) => q.set === 'absent' || q.relevant.length > 0);

		console.log(`\n== ${form}: ${corpus.id}, ${corpus.points.length} points`);
		console.log(
			'floor  rows |  found  recall  precision  wrong rows | absent: rows  none | top 8 repeats an entry'
		);
		for (const floor of FLOORS) {
			for (const count of form === 'query hint' ? COUNTS : [3]) {
				const shown = ranked.map((q) => ({
					...q,
					shown: q.rows.filter(([, score]) => score >= floor).slice(0, count)
				}));
				const answerable = shown.filter((q) => q.set !== 'absent');
				const absent = shown.filter((q) => q.set === 'absent');
				let found = 0;
				let recall = 0;
				let right = 0;
				let rows = 0;
				for (const q of answerable) {
					const hit = q.shown.filter(([entry]) => q.relevant.includes(entry)).length;
					found += hit > 0 ? 1 : 0;
					recall += hit / q.relevant.length;
					right += hit;
					rows += q.shown.length;
				}
				const repeats = shown.filter((q) => {
					const top = q.hits.filter((h) => h.score >= floor).slice(0, 8);
					return new Set(top.map((h) => h.entry)).size < top.length;
				}).length;
				console.log(
					[
						floor.toFixed(3),
						String(count).padStart(4),
						'|',
						(found / answerable.length).toFixed(2).padStart(6),
						(recall / answerable.length).toFixed(2).padStart(7),
						(rows === 0 ? 0 : right / rows).toFixed(2).padStart(10),
						((rows - right) / answerable.length).toFixed(2).padStart(11),
						'|',
						(absent.reduce((sum, q) => sum + q.shown.length, 0) / absent.length)
							.toFixed(2)
							.padStart(12),
						`${absent.filter((q) => q.shown.length === 0).length}/${absent.length}`.padStart(5),
						'|',
						count === 8 ? `${repeats}/${shown.length}` : ''
					].join(' ')
				);
			}
		}
		// Whether the floor cuts one kind of query more than the other.
		for (const set of ['descriptions', 'questions'] as const) {
			const rows = ranked.filter((q) => q.set === set);
			console.log(
				`found in 3 rows, ${set} (${rows.length}): ` +
					FLOORS.map((floor) => {
						const found = rows.filter((q) =>
							q.rows
								.filter(([, score]) => score >= floor)
								.slice(0, 3)
								.some(([entry]) => q.relevant.includes(entry))
						).length;
						return `${floor.toFixed(3)} ${(found / rows.length).toFixed(2)}`;
					}).join(' | ')
			);
		}
	}
}

await main();
