/**
 * What embedding neighbours add to the propagation candidate pool (LOR-1320), on the three
 * sample worlds of `@canonry/eval` and their Italian and mixed twins.
 *
 *   DATABASE_URL=... AI_GATEWAY_API_KEY=... pnpm --filter @canonry/bench neighbour-sweep
 *   ... neighbour-sweep --rank=entry:3:0.5,body:2:0 --repeats=3
 *
 * Each entry is embedded as `indexEntity` embeds it (body chunks and the name point), and the
 * edited entry as it is after the change. The product's `buildCandidatePool` is then run with
 * and without the neighbours, for every query vector, neighbour count and floor below; it takes
 * them only for a change no relation and no mention finds a candidate for. No language model is
 * called unless `--rank` names configurations: those are then ranked by the product's own plan
 * call, which is what may drop a candidate again. `--rank=none,...` runs the baseline too;
 * without it only the saves whose candidates the neighbours change are called.
 */
import { createLanguageModel, resolveModel } from '@canonry/ai';
import {
	buildCandidatePool,
	neighbourMatches,
	planCandidatesOf,
	routeModel,
	scoreCandidates,
	semanticDiff,
	writePlanRationale,
	type CandidateEntry,
	type CandidateGraph
} from '@canonry/copilot';
import { closeDb, createDb } from '@canonry/db';
import {
	propagationTwins,
	propagationWorlds,
	type PropagationCase,
	type PropagationEntity,
	type PropagationWorld
} from '@canonry/eval';
import { matchTextFor, oneLineSummary } from '@canonry/import';
import { chunkWikiPage, NEIGHBOUR_FLOORS, NEIGHBOUR_LIMIT } from '@canonry/indexing';
import { benchEmbedder } from './embedder.js';
import { loadEnv, requireEnv } from './env.js';
import { benchFixture } from './fixture.js';

/** Which of the saved entry's vectors are searched with: its name point, its body chunks,
 * both, or the changed sentences (the one that would cost an embedding call of its own). */
type Query = 'entry' | 'body' | 'both' | 'change' | 'names';
/** `names` is `entry` searched over the other entries' name points alone, one point an entry. */
const QUERIES: Query[] = ['entry', 'body', 'both', 'change', 'names'];
const LIMITS = [1, 2, 3, 5];
const FLOORS = [0, 0.35, 0.45, 0.5, 0.55, 0.6, 0.65];

interface Config {
	query: Query;
	limit: number;
	floor: number;
}

type Language = 'en' | 'it' | 'mixed';
const LANGUAGES: Language[] = ['en', 'it', 'mixed'];
const languageOf = (world: PropagationWorld): Language =>
	world.id.endsWith('-it') ? 'it' : world.id.endsWith('-mixed') ? 'mixed' : 'en';

interface Points {
	body: number[][];
	entry: number[];
}

interface Case {
	world: PropagationWorld;
	change: PropagationCase;
	language: Language;
	graph: CandidateGraph;
	/** Every other entry's best cosine to the saved one, per query, best first. */
	neighbours: Record<Query, { entityId: string; similarity: number }[]>;
}

const toGraph = (world: PropagationWorld): CandidateGraph => ({
	entities: world.entities.map((entry) => ({
		id: entry.slug,
		type: entry.type,
		name: entry.name,
		aliases: entry.aliases ?? [],
		body: entry.body,
		language: null
	})),
	relations: world.relations.map((r) => ({
		fromId: r.from,
		toId: r.to,
		key: r.label.replaceAll(' ', '_')
	}))
});

const cosine = (a: number[], b: number[]): number => {
	let dot = 0;
	let na = 0;
	let nb = 0;
	for (let i = 0; i < a.length; i++) {
		dot += a[i]! * b[i]!;
		na += a[i]! * a[i]!;
		nb += b[i]! * b[i]!;
	}
	return dot / Math.sqrt(na * nb);
};

/** The texts `indexEntity` embeds for an entry: its body chunks, then its name point. */
const textsOf = (entry: PropagationEntity): string[] => [
	...chunkWikiPage(entry.name, entry.body).map((chunk) => chunk.text),
	matchTextFor({
		name: entry.name,
		aliases: entry.aliases ?? [],
		context: { type: entry.type, summary: oneLineSummary(entry.body), sourceSentence: null }
	})
];

async function loadCases(embed: (texts: string[]) => Promise<number[][]>): Promise<Case[]> {
	const pointsOf = async (entry: PropagationEntity): Promise<Points> => {
		const vectors = await embed(textsOf(entry));
		return { body: vectors.slice(0, -1), entry: vectors.at(-1)! };
	};
	const cases: Case[] = [];
	for (const world of [...propagationWorlds, ...propagationTwins]) {
		const stored = new Map<string, Points>();
		for (const entry of world.entities) stored.set(entry.slug, await pointsOf(entry));
		const graph = toGraph(world);
		for (const change of world.cases) {
			const edited = world.entities.find((e) => e.slug === change.editedEntitySlug)!;
			const saved = await pointsOf({ ...edited, body: change.editedBody });
			const fresh = semanticDiff(edited.body, change.editedBody)
				.filter((c) => c.kind !== 'removed')
				.map((c) => c.statement);
			const queries: Record<Query, number[][]> = {
				entry: [saved.entry],
				body: saved.body,
				both: [...saved.body, saved.entry],
				change: await embed([fresh.join('\n')]),
				names: [saved.entry]
			};
			const neighbours = {} as Case['neighbours'];
			for (const query of QUERIES) {
				neighbours[query] = world.entities
					.filter((e) => e.slug !== edited.slug)
					.map((e) => {
						const points = stored.get(e.slug)!;
						const similarity = Math.max(
							...queries[query].flatMap((q) =>
								(query === 'names' ? [points.entry] : [...points.body, points.entry]).map((p) =>
									cosine(q, p)
								)
							)
						);
						return { entityId: e.slug, similarity };
					})
					.sort((a, b) => b.similarity - a.similarity);
			}
			cases.push({ world, change, language: languageOf(world), graph, neighbours });
		}
	}
	return cases;
}

/** The ranked candidates a save would hand the plan call. */
function candidatesOf(c: Case, config: Config | null): CandidateEntry[] {
	const before = c.world.entities.find((e) => e.slug === c.change.editedEntitySlug)!;
	const nearest = config
		? c.neighbours[config.query].filter((m) => m.similarity >= config.floor).slice(0, config.limit)
		: [];
	const pool = buildCandidatePool(
		c.graph,
		c.change.editedEntitySlug,
		semanticDiff(before.body, c.change.editedBody),
		{ embeddingMatches: neighbourMatches(c.graph, nearest) }
	);
	return scoreCandidates(pool, []);
}

const shortlist = (c: Case, config: Config | null): string[] =>
	candidatesOf(c, config).map((candidate) => candidate.entityId);

interface Score {
	expected: number;
	reached: number;
	recalls: number[];
	mustNot: number;
	unwanted: number;
	/** Proposed, and neither expected nor forbidden by the corpus. */
	other: number;
	proposed: number;
}

const emptyScore = (): Score => ({
	expected: 0,
	reached: 0,
	recalls: [],
	mustNot: 0,
	unwanted: 0,
	other: 0,
	proposed: 0
});

function add(score: Score, change: PropagationCase, selected: string[]): void {
	const reached = change.expected.filter((slug) => selected.includes(slug)).length;
	const unwanted = change.mustNotPropose.filter((slug) => selected.includes(slug)).length;
	score.expected += change.expected.length;
	score.reached += reached;
	score.recalls.push(change.expected.length === 0 ? 1 : reached / change.expected.length);
	score.mustNot += change.mustNotPropose.length;
	score.unwanted += unwanted;
	score.other += selected.length - reached - unwanted;
	score.proposed += selected.length;
}

const line = (s: Score): string =>
	`recall ${(s.recalls.reduce((a, b) => a + b, 0) / s.recalls.length).toFixed(3)} (${s.reached}/${s.expected})  ` +
	`unwanted ${s.unwanted}/${s.mustNot}  other ${s.other}  proposed ${s.proposed}`;

function report(label: string, cases: Case[], selected: (c: Case) => string[]): void {
	const byLanguage = new Map(LANGUAGES.map((l) => [l, emptyScore()]));
	const all = emptyScore();
	for (const c of cases) {
		const picked = selected(c);
		add(byLanguage.get(c.language)!, c.change, picked);
		add(all, c.change, picked);
	}
	console.log(`\n${label}`);
	for (const language of LANGUAGES) {
		console.log(`  ${language.padEnd(6)} ${line(byLanguage.get(language)!)}`);
	}
	console.log(`  all    ${line(all)}`);
}

const labelOf = (c: Config): string => `${c.query} top-${c.limit} floor ${c.floor}`;

loadEnv();
requireEnv('AI_GATEWAY_API_KEY');
const argv = process.argv.slice(2);
/** A configuration to rank, or `null` for graph and mentions alone (`none`). */
const rank: (Config | null)[] = (
	argv.find((a) => a.startsWith('--rank='))?.slice('--rank='.length) ?? ''
)
	.split(',')
	.filter(Boolean)
	.map((spec) => {
		if (spec === 'none') return null;
		const [query, limit, floor] = spec.split(':');
		return { query: query as Query, limit: Number(limit), floor: Number(floor) };
	});
const repeats = Number(
	argv.find((a) => a.startsWith('--repeats='))?.slice('--repeats='.length) ?? 1
);

const db = createDb(requireEnv('DATABASE_URL'));
try {
	const fixture = await benchFixture(db);
	const cases = await loadCases(await benchEmbedder(db));

	console.log('Candidate pool, before the plan call');
	report('no neighbours', cases, (c) => shortlist(c, null));
	const shipped: Config = {
		query: 'entry',
		limit: NEIGHBOUR_LIMIT,
		floor: NEIGHBOUR_FLOORS['alibaba/qwen3-embedding-4b']!
	};
	report(`${labelOf(shipped)} (what a save uses)`, cases, (c) => shortlist(c, shipped));
	for (const c of cases.filter((c) => shortlist(c, null).length === 0)) {
		console.log(
			`\nno relation or mention: ${c.world.id}/${c.change.id}, expected ${c.change.expected.join(' ')}, neighbours ${shortlist(c, shipped).join(' ')}`
		);
	}
	// A save with an empty pool makes no plan call at all.
	const planCalls = (config: Config | null) =>
		cases.filter((c) => shortlist(c, config).length > 0).length;
	console.log(
		`\nplan calls over ${cases.length} saves: no neighbours ${planCalls(null)}, with them ${planCalls(shipped)}`
	);
	console.log(
		'\nquery  top floor  |  reached en/it/mixed/all  unwanted all  other all  proposed all'
	);
	for (const query of QUERIES) {
		for (const limit of LIMITS) {
			for (const floor of FLOORS) {
				const scores = new Map(LANGUAGES.map((l) => [l, emptyScore()]));
				const all = emptyScore();
				for (const c of cases) {
					const picked = shortlist(c, { query, limit, floor });
					add(scores.get(c.language)!, c.change, picked);
					add(all, c.change, picked);
				}
				console.log(
					`${query.padEnd(6)} ${String(limit).padStart(3)} ${floor.toFixed(2)}   |  ` +
						`${LANGUAGES.map((l) => scores.get(l)!.reached).join('/')}/${all.reached}  ` +
						`${all.unwanted}  ${all.other}  ${all.proposed}`
				);
			}
		}
	}

	// What the cosines look like: whether any floor separates what a change touches from the rest.
	for (const query of QUERIES) {
		const groups: Record<string, number[]> = { expected: [], unwanted: [], other: [] };
		for (const c of cases) {
			const already = new Set(shortlist(c, null));
			for (const m of c.neighbours[query]) {
				if (already.has(m.entityId)) continue;
				const group = c.change.expected.includes(m.entityId)
					? 'expected'
					: c.change.mustNotPropose.includes(m.entityId)
						? 'unwanted'
						: 'other';
				groups[group]!.push(m.similarity);
			}
		}
		console.log(`\ncosine of entries not yet in the pool, query ${query} (min/median/max)`);
		for (const [group, values] of Object.entries(groups)) {
			values.sort((a, b) => a - b);
			console.log(
				`  ${group.padEnd(8)} n=${values.length}  ${[values[0], values[values.length >> 1], values.at(-1)].map((v) => v?.toFixed(3)).join(' / ')}`
			);
		}
	}

	if (rank.length > 0) {
		const model = routeModel(
			await resolveModel(db, 'cheap'),
			(resolved) => createLanguageModel(resolved.provider, resolved.modelId),
			(m) => m
		);
		for (const config of rank) {
			const called = rank.includes(null)
				? cases
				: cases.filter((c) => shortlist(c, config).join() !== shortlist(c, null).join());
			for (let run = 1; run <= repeats; run++) {
				const kept = new Map<Case, string[]>();
				for (const c of called) {
					const before = c.world.entities.find((e) => e.slug === c.change.editedEntitySlug)!;
					const plan = await writePlanRationale({
						db,
						userId: fixture.userId,
						universeId: fixture.universeId,
						editedEntityName: before.name,
						diff: semanticDiff(before.body, c.change.editedBody),
						candidates: planCandidatesOf(candidatesOf(c, config), c.graph),
						model,
						locale: c.language === 'en' ? 'en' : 'it'
					});
					kept.set(
						c,
						plan.candidates.map((p) => p.entityId)
					);
				}
				console.log('');
				for (const [c, ids] of kept) {
					if (!rank.includes(null)) console.log(`  ${c.world.id} kept ${ids.join(' ')}`);
				}
				report(
					`after the plan call (${model.resolved.modelId}), ${config ? labelOf(config) : 'no neighbours'}, ${called.length} saves, run ${run}`,
					called,
					(c) => kept.get(c)!
				);
			}
		}
	}
} finally {
	await closeDb(db);
}
