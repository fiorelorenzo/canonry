/**
 * LOR-1793: the floor and the count of the table's search by meaning (`fastLaneSearch`,
 * `apps/web/src/routes/w/[universe]/table/_server/search.ts`), derived on the gold corpus.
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
 * The queries below were written before the first run and were not tuned to it. Each is also
 * sent with Qwen's query instruction, in LOR-1226's two wordings, to see what the floor would
 * have to be if the table sent one.
 *
 * The wording and the floor the table then took (the model card's, 0.40) were chosen on those,
 * so `HELD_OUT` proves them: questions written after the choice, run only as the table sent
 * them before and sends them now.
 */
import path from 'node:path';
import { createGateway, readGatewayCredentials } from '@canonry/ai';
import { retrievalCorpora, valdoriaReachRetrievalItalian } from '@canonry/eval';
import { matchTextFor, oneLineSummary } from '@canonry/import';
import { chunkWikiPage } from '@canonry/indexing';
import { embedMany } from 'ai';
import { ASK_QUESTIONS } from './corpus/gold.js';
import { markdownBody } from './corpus/types.js';
import { canonIn } from './corpus/valdoria-mirror.js';
import { worldV1 } from './corpus/valdoria-reach.js';
import { VaultWikiClient } from './corpus/vault.js';
import { loadEnv, repoRoot, requireEnv } from './env.js';

const MODEL = 'alibaba/qwen3-embedding-4b';
const FLOORS = [0.3, 0.35, 0.375, 0.4, 0.425, 0.45, 0.475, 0.5, 0.55];
const COUNTS = [3, 5, 8];
/** How the query is sent: as the table sends it, then instructed. */
const FORMS: [id: string, of: (query: string) => string][] = [
	['bare', (query) => query],
	...[
		['Qwen card', 'Given a web search query, retrieve relevant passages that answer the query'],
		[
			'ours',
			'Given a question about a tabletop game world, retrieve the entries that answer it, whether the question and the entry are written in English or in Italian'
		]
	].map(([id, task]): [string, (query: string) => string] => [
		id!,
		(query) => `Instruct: ${task}\nQuery:${query}`
	])
];

/** "Who is this", typed while a player waits: a description or a misspelt name. */
const DESCRIPTIONS: Record<'en' | 'it', [query: string, ...entries: string[]][]> = {
	en: [
		['the dismissed captain', 'aldric-vane'],
		['innkeeper', 'mother-sennah', 'the-gilded-rat'],
		['the harbour magistrate', 'iselde-wrenn'],
		['the debt collector', 'dagny-holt'],
		['the accountant', 'ezio-conti'],
		['merchant bank', 'the-ashen-ledger'],
		['smugglers at the old wharf', 'la-cricca-del-molo'],
		['the new recruit', 'pell-ashcombe'],
		['sergeant of the watch', 'sera-voss'],
		['the ship with two masts', 'the-brackish-hand'],
		['the poorest quarter', 'the-lantern-quarter'],
		['the winter the strait froze', 'the-sable-winter'],
		['the drowned man', 'the-drowning-at-the-old-wharf'],
		['Aldrik Vain', 'aldric-vane'],
		['Isolde Wren', 'iselde-wrenn'],
		['Dagni Holt', 'dagny-holt'],
		['Sennah the surgeon', 'mother-sennah']
	],
	it: [
		['il capitano congedato', 'aldric-vane'],
		['la locandiera', 'mother-sennah', 'the-gilded-rat'],
		['il magistrato del porto', 'iselde-wrenn'],
		['chi riscuote i debiti', 'dagny-holt'],
		['il ragioniere', 'ezio-conti'],
		['la banca che presta col coltello', 'the-ashen-ledger'],
		['i contrabbandieri del porto vecchio', 'la-cricca-del-molo'],
		['la nuova recluta', 'pell-ashcombe'],
		['la sergente della guardia', 'sera-voss'],
		['la nave a due alberi', 'the-brackish-hand'],
		['il quartiere più povero', 'the-lantern-quarter'],
		["l'inverno in cui si ghiacciò lo stretto", 'the-sable-winter'],
		["l'uomo annegato", 'the-drowning-at-the-old-wharf'],
		['Aldrich Vain', 'aldric-vane'],
		['Iselda Wren', 'iselde-wrenn'],
		['la locanda del topo dorato', 'the-gilded-rat']
	]
};

/** Things no canon here holds, the community world included: the right answer is no row. */
const ABSENT = [
	'Lord Harrowgate of the Iron Spire',
	'the clockwork owl of Vessimer',
	'Brother Anselm the beekeeper',
	'the railway station',
	'the Crimson Orchard',
	'Captain Yusra Haldane',
	'the glass cathedral of Ombrevale',
	'the salt tax riots of Quell',
	"the oracle's parrot",
	'the printing press',
	'il vescovo di Montegrigio',
	"la torre dell'orologio di Vessimer",
	"fratello Anselmo l'apicoltore",
	'la stazione dei treni',
	'il frutteto cremisi',
	'la capitana Yusra Haldane',
	'la cattedrale di vetro di Ombrevale',
	'la rivolta del sale a Quell',
	"il pappagallo dell'oracolo",
	'la tipografia'
];

/** Half Italian, a third about nothing in the canon. */
const HELD_OUT: [query: string, ...entries: string[]][] = [
	['who gave the new captain his job?', 'iselde-wrenn', 'bryn-oswald'],
	['a body pulled out of the water and called an accident', 'the-drowning-at-the-old-wharf'],
	['a lender that keeps better books than the court', 'the-ashen-ledger'],
	['where the old soldier always sits to drink', 'aldric-vane', 'the-gilded-rat'],
	['the woman who stitched up soldiers in the cold year', 'mother-sennah'],
	['dove la campana del porto si sente per prima', 'the-bell-quarter'],
	['quante chiavi servono per aprire la cassa dei mercanti', 'cassaforte-della-casa'],
	['dove tiene il sigillo il magistrato', 'harbour-seal'],
	['la barca che cambia bandiera secondo il carico', 'the-brackish-hand'],
	['il ghiaccio che si è rotto tutto in una volta', 'the-thaw'],
	['the blacksmith who forges silver arrows'],
	['a zoo of exotic animals'],
	['la biblioteca dei maghi del fuoco'],
	['il treno per la capitale'],
	['la regina delle fate del deserto']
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

	const model = createGateway(readGatewayCredentials(process.env)).embeddingModel(MODEL);
	const texts = [
		...new Set([
			...corpora.flatMap((c) => c.points.map((p) => p.text)),
			...FORMS.flatMap(([, of]) => queries.map((q) => of(q.text))),
			...FORMS.slice(0, 2).flatMap(([, of]) => HELD_OUT.map(([text]) => of(text)))
		])
	];
	const vectors = new Map<string, number[]>();
	for (let i = 0; i < texts.length; i += 96) {
		const batch = texts.slice(i, i + 96);
		const { embeddings } = await embedMany({ model, values: batch });
		batch.forEach((text, j) => {
			const v = embeddings[j]!;
			const norm = Math.sqrt(dot(v, v));
			vectors.set(
				text,
				v.map((x) => x / norm)
			);
		});
	}

	/** One row per entry, best first. */
	const rowsOf = (sent: string, points: Point[]): [entry: string, score: number][] => {
		const hits = points
			.map((p) => [p.entry, dot(vectors.get(sent)!, vectors.get(p.text)!)] as const)
			.sort((a, b) => b[1] - a[1]);
		const best = new Map<string, number>();
		for (const [entry, score] of hits) if (!best.has(entry)) best.set(entry, score);
		return [...best];
	};
	console.log(`\n== held out: ${HELD_OUT.length} new queries, 3 rows`);
	for (const corpus of corpora) {
		for (const [[form, of], floor] of [
			[FORMS[0]!, 0.5],
			[FORMS[1]!, 0.4]
		] as const) {
			const held = new Set(corpus.points.map((p) => p.entry));
			let answerable = 0;
			let absentRows = 0;
			let none = 0;
			const missed: string[] = [];
			for (const [text, ...relevant] of HELD_OUT) {
				const shown = rowsOf(of(text), corpus.points)
					.filter(([, score]) => score >= floor)
					.slice(0, 3);
				if (relevant.length === 0) {
					absentRows += shown.length;
					none += shown.length === 0 ? 1 : 0;
					continue;
				}
				if (!relevant.some((entry) => held.has(entry))) continue;
				answerable++;
				if (!shown.some(([entry]) => relevant.includes(entry))) missed.push(text);
			}
			const absent = HELD_OUT.filter((q) => q.length === 1).length;
			console.log(
				`${corpus.id} | ${form} at ${floor}: found ${answerable - missed.length}/${answerable} | ` +
					`unknown: ${(absentRows / absent).toFixed(2)} rows, none ${none}/${absent} | ` +
					`missed: ${missed.join('; ') || 'none'}`
			);
		}
	}

	const runs = FORMS.flatMap(([form, of]) => corpora.map((corpus) => ({ form, of, corpus })));
	for (const { form, of, corpus } of runs) {
		const held = new Set(corpus.points.map((p) => p.entry));
		const ranked = queries
			.map((query) => {
				const hits = corpus.points
					.map((p) => ({
						entry: p.entry,
						score: dot(vectors.get(of(query.text))!, vectors.get(p.text)!)
					}))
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
			for (const count of form === 'bare' ? COUNTS : [3]) {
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
