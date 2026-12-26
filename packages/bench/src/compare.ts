/**
 * Whether a run is worse than the one it is compared against, without crying wolf: a model does
 * not answer the same twice. The rule, per suite and world, over the cases both runs have:
 *
 * - **invariant**: any false in the candidate is a regression, whatever the reference did.
 * - **quality**: each case is paired with itself (its repeats averaged). The mean of the paired
 *   scores is a regression when it falls by more than all three of: the largest gap between the
 *   means of the reference's own repeats; one case's worth (1/n, so one case alone is noise);
 *   the metric's tolerance (0.02 unless it declares one). Cases outside the range their own
 *   reference repeats spanned are listed as flipped, regression or not. A metric only one case
 *   has can therefore not regress on its mean, and the report says `too few`.
 * - **cost**: the total billed, the prompt cache's discount added back, a regression when it is
 *   over the dearest reference repeat by
 *   more than {@link LIMITS.costPercent} per cent and by more than {@link LIMITS.costUsd}.
 * - **latency**: the median case, the same way, with its own two limits.
 * - a case the reference has and the candidate lacks, or one that fails only now, is a
 *   regression.
 *
 * Runs read against different corpora or labels, or of different tiers, are not compared.
 */
import type { Baseline, RunRecord, Tier } from './record.js';
import { COMMON_METRICS, type MetricSpec } from './suite.js';

export const LIMITS = {
	costPercent: 30,
	costUsd: 0.001,
	latencyPercent: 75,
	latencyMs: 1000,
	tolerance: 0.02
};
export type Limits = typeof LIMITS;

export type Metric = Record<string, number | boolean>;

export interface Comparable {
	id: string;
	/** Invariants a baseline was accepted with although they fail. */
	known?: ReadonlyArray<{ suite: string; metric: string; card: string }>;
	tier: Tier;
	suites: readonly string[];
	worlds: readonly string[];
	models: Record<string, string>;
	critics?: string[] | undefined;
	corpora: Record<string, string>;
	cases: Array<{
		id: string;
		suite: string;
		world: string;
		group?: string | undefined;
		repeat: number;
		metrics: Metric;
		failed: boolean;
	}>;
}

export function comparableRun(run: RunRecord): Comparable {
	return { ...run, cases: run.cases.map((c) => ({ ...c, failed: c.error !== null })) };
}

/** Several suites' baselines of one tier as one reference. */
export function comparableBaselines(baselines: readonly Baseline[]): Comparable {
	const [first] = baselines;
	if (!first) throw new Incomparable('there is no accepted baseline to compare against');
	return {
		id: [...new Set(baselines.map((b) => b.id))].join(', '),
		tier: first.tier,
		suites: baselines.flatMap((b) => b.suites),
		worlds: [...new Set(baselines.flatMap((b) => b.worlds))],
		models: Object.assign({}, ...baselines.map((b) => b.models)),
		// One list only when every suite's baseline names the same one.
		critics:
			new Set(baselines.map((b) => String(b.critics))).size === 1 ? first.critics : undefined,
		corpora: Object.assign({}, ...baselines.map((b) => b.corpora)),
		cases: baselines.flatMap((b) => b.cases),
		known: baselines.flatMap((b) =>
			(b.known ?? []).map((k) => ({ ...k, suite: b.suites[0] ?? '' }))
		)
	};
}

export class Incomparable extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'Incomparable';
	}
}

export interface Row {
	suite: string;
	world: string;
	metric: string;
	reference: number;
	candidate: number;
	/** The change that would have counted, in the metric's own unit. Null for info. */
	limit: number | null;
	/** `too few`: the limit is the whole scale, so these cases cannot say. */
	verdict: 'ok' | 'better' | 'regression' | 'info' | 'too few';
}

export interface Flip {
	case: string;
	metric: string;
	reference: number;
	candidate: number;
	better: boolean;
}

export interface Comparison {
	rows: Row[];
	flipped: Flip[];
	/** One line each. The run regressed when there is any. */
	regressions: string[];
	/** Cases only the candidate has. */
	added: string[];
	/** Known failing invariants: those still false, and those that pass now. */
	known: string[];
	/** Purposes whose model differs: `purpose: a -> b`. */
	models: string[];
	/** `a, b -> c, d` when the two were not judged by the same critics. */
	critics: string | null;
}

interface Group {
	/** Case id to its repeats. */
	cases: Map<string, Comparable['cases']>;
}

/** What is compared together: a suite on a world, or one group of it. */
export function groupKey(one: { suite: string; world: string; group?: string | undefined }) {
	return [one.suite, one.world, ...(one.group === undefined ? [] : [one.group])].join('/');
}

function grouped(cases: Comparable['cases']): Map<string, Group> {
	const groups = new Map<string, Group>();
	for (const one of cases) {
		const key = groupKey(one);
		const group = groups.get(key) ?? { cases: new Map() };
		groups.set(key, group);
		group.cases.set(one.id, [...(group.cases.get(one.id) ?? []), one]);
	}
	return groups;
}

const mean = (values: readonly number[]) => values.reduce((a, v) => a + v, 0) / values.length;

function median(values: readonly number[]): number {
	const sorted = [...values].sort((a, b) => a - b);
	const mid = sorted.length >> 1;
	return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function values(repeats: Comparable['cases'], metric: string): number[] {
	return repeats.flatMap((c) => (metric in c.metrics ? [Number(c.metrics[metric])] : []));
}

/** One statistic per repeat, over the paired cases that have the metric in that repeat. */
function perRepeat(
	group: Group,
	ids: readonly string[],
	metric: string,
	of: (values: number[]) => number
): number[] {
	const byRepeat = new Map<number, number[]>();
	for (const id of ids) {
		for (const one of group.cases.get(id)!) {
			if (!(metric in one.metrics)) continue;
			byRepeat.set(one.repeat, [...(byRepeat.get(one.repeat) ?? []), Number(one.metrics[metric])]);
		}
	}
	return [...byRepeat.values()].map(of);
}

function verdictOf(
	limit: number | null,
	worse: boolean,
	gain: number,
	spec: MetricSpec
): Row['verdict'] {
	if (limit === null) return 'info';
	if (worse) return 'regression';
	if (spec.kind === 'quality' && limit >= 1) return 'too few';
	return gain > limit ? 'better' : 'ok';
}

export function compare(
	reference: Comparable,
	candidate: Comparable,
	suites: Record<string, Record<string, MetricSpec>>,
	limits: Limits = LIMITS
): Comparison {
	if (reference.tier !== candidate.tier) {
		throw new Incomparable(`a ${candidate.tier} run is not compared with a ${reference.tier} one`);
	}
	for (const [key, digest] of Object.entries(candidate.corpora)) {
		if (reference.corpora[key] !== undefined && reference.corpora[key] !== digest) {
			throw new Incomparable(`${key} is not what the reference was read against`);
		}
	}
	const inScope = reference.cases.filter(
		(c) => candidate.suites.includes(c.suite) && candidate.worlds.includes(c.world)
	);
	if (inScope.length === 0) {
		throw new Incomparable(`${reference.id} has no case of the suites and worlds of this run`);
	}

	const out: Comparison = {
		rows: [],
		flipped: [],
		regressions: [],
		added: [],
		known: [],
		models: [],
		critics: null
	};
	const knownCard = (suite: string, metric: string) =>
		reference.known?.find((k) => k.suite === suite && k.metric === metric)?.card;
	for (const [purpose, model] of Object.entries(candidate.models)) {
		const was = reference.models[purpose];
		if (was !== undefined && was !== model) out.models.push(`${purpose}: ${was} -> ${model}`);
	}

	const judges = (of: Comparable) => of.critics?.join(', ') ?? 'not recorded';
	if (judges(reference) !== judges(candidate)) {
		out.critics = `${judges(reference)} -> ${judges(candidate)}`;
	}

	const before = grouped(inScope);
	const after = grouped(candidate.cases);
	for (const [key, ref] of before) {
		const cand = after.get(key);
		for (const id of ref.cases.keys()) {
			if (!cand?.cases.has(id)) out.regressions.push(`${key}/${id}: missing`);
		}
	}

	for (const [key, cand] of after) {
		const [suite = '', ...rest] = key.split('/');
		const world = rest.join('/');
		const specs: Record<string, MetricSpec> = { ...suites[suite], ...COMMON_METRICS };
		const ref = before.get(key);
		for (const [id, repeats] of cand.cases) {
			const old = ref?.cases.get(id);
			if (!old) out.added.push(`${key}/${id}`);
			if (repeats.some((c) => c.failed) && !old?.some((c) => c.failed)) {
				out.regressions.push(`${key}/${id}: failed to run`);
			}
			for (const [metric, spec] of Object.entries(specs)) {
				if (spec.kind === 'invariant' && values(repeats, metric).includes(0)) {
					const card = knownCard(suite, metric);
					if (card === undefined) out.regressions.push(`${key}/${id}: ${metric} is false`);
					else out.known.push(`${key}/${id}: ${metric} is false, as known (${card})`);
				}
			}
		}
		if (!ref) continue;

		for (const [metric, spec] of Object.entries(specs)) {
			if (spec.kind === 'invariant') continue;
			const paired = [...cand.cases.keys()].filter(
				(id) =>
					values(cand.cases.get(id)!, metric).length > 0 &&
					values(ref.cases.get(id) ?? [], metric).length > 0
			);
			if (paired.length === 0) continue;
			const sign = spec.direction === 'higher' ? 1 : -1;
			const row = (r: number, c: number, limit: number | null, worse: boolean) => {
				out.rows.push({
					suite,
					world,
					metric,
					reference: r,
					candidate: c,
					limit,
					verdict: verdictOf(limit, worse, (c - r) * sign, spec)
				});
				if (worse) out.regressions.push(`${key}: ${metric} ${round(r)} -> ${round(c)}`);
			};

			if (spec.kind === 'quality') {
				const scores = paired.map((id) => ({
					id,
					was: values(ref.cases.get(id)!, metric),
					now: mean(values(cand.cases.get(id)!, metric))
				}));
				for (const { id, was, now } of scores) {
					const worst = sign > 0 ? Math.min(...was) : Math.max(...was);
					const best = sign > 0 ? Math.max(...was) : Math.min(...was);
					const worse = (worst - now) * sign > 1e-9;
					if (worse || (now - best) * sign > 1e-9) {
						out.flipped.push({
							case: `${key}/${id}`,
							metric,
							reference: mean(was),
							candidate: now,
							better: !worse
						});
					}
				}
				const r = mean(scores.map((s) => mean(s.was)));
				const c = mean(scores.map((s) => s.now));
				const repeats = perRepeat(ref, paired, metric, mean);
				const spread = Math.max(...repeats) - Math.min(...repeats);
				// Losing one of the few items a share is taken over is noise, losing two is not.
				const items = spec.over
					? Math.min(...paired.flatMap((id) => values(ref.cases.get(id)!, spec.over!)))
					: Infinity;
				const one = spec.aggregate ? 1 / items : 1 / paired.length;
				const limit = Math.max(spread, one, spec.tolerance ?? limits.tolerance);
				row(r, c, limit, (r - c) * sign > limit + 1e-9);
				continue;
			}

			const statistic =
				spec.kind === 'latency' ? median : (v: number[]) => v.reduce((a, x) => a + x, 0);
			const was = perRepeat(ref, paired, metric, statistic);
			const now = mean(perRepeat(cand, paired, metric, statistic));
			if (spec.kind === 'info') {
				row(mean(was), now, null, false);
				continue;
			}
			const [percent, floor] =
				spec.kind === 'cost'
					? [limits.costPercent, limits.costUsd]
					: [limits.latencyPercent, limits.latencyMs];
			const dearest = Math.max(...was);
			const limit = Math.max((dearest * percent) / 100, floor);
			row(dearest, now, limit, now - dearest > limit);
		}
	}
	for (const { suite, metric, card } of reference.known ?? []) {
		const measured = candidate.cases.flatMap((c) =>
			c.suite === suite && metric in c.metrics ? [c.metrics[metric]] : []
		);
		if (measured.length > 0 && !measured.includes(false)) {
			out.known.push(
				`${suite}: ${metric} passes now (${card}), accept the baseline again without --known`
			);
		}
	}
	return out;
}

export function round(value: number): string {
	if (Number.isInteger(value)) return String(value);
	return value !== 0 && Math.abs(value) < 0.001 ? value.toPrecision(2) : value.toFixed(3);
}
