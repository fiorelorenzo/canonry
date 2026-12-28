/**
 * The record of a bench run, and the part of it that may be committed.
 *
 * Every suite writes this one shape, so comparing, reporting and budgeting are written once.
 * A run goes to `.data/runs/` (gitignored) whole. A baseline is committed, so it is built by
 * {@link toBaseline}, which copies named fields and then parses the result against a schema in
 * which no string can hold a space: a sentence of a private world has no way into it.
 */
import { z } from 'zod';

/** Raise it when a field changes meaning; a record of another version is refused. */
export const RECORD_VERSION = 1;

export const TIERS = ['smoke', 'standard', 'full'] as const;
export type Tier = (typeof TIERS)[number];

/** An id, a slug, a model name, a metric name: never prose. */
const token = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:@+/-]{0,199}$/);
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const count = z.int().nonnegative();
const amount = z.number().finite().nonnegative();
const metricValues = z.record(token, z.union([z.number().finite(), z.boolean()]));

export const callSchema = z.strictObject({
	/** `cheap`, `premium`, `multimodal`, `embedding`, or `other` for a model no purpose names. */
	purpose: token,
	model: token,
	inputTokens: count,
	outputTokens: count,
	/** The part of `inputTokens` the provider served from its prompt cache. */
	cachedTokens: count,
	/** The part of `outputTokens` the model spent thinking, which is billed as output. */
	reasoningTokens: count.default(0),
	/** What the gateway says it billed. */
	costUsd: amount,
	/** The same with the prompt cache's discount added back, so a warm cache is not a price. */
	uncachedCostUsd: amount,
	latencyMs: amount,
	/** A judge scoring the answer: paid for, but not a cost of the product. */
	scoring: z.boolean()
});
export type Call = z.infer<typeof callSchema>;

const caseSchema = z.strictObject({
	/** Stable across runs, and a hash for a private world. */
	id: token,
	suite: token,
	world: token,
	group: token.optional(),
	repeat: count,
	metrics: metricValues,
	calls: z.array(callSchema),
	/** Why the case has no result. Only the error's name for a private world. */
	error: z.string().nullable(),
	/** The budget refused one of its requests: it holds what it cost and no score. */
	cut: z.literal(true).optional()
});
export type CaseRecord = z.infer<typeof caseSchema>;

const findingSchema = z.strictObject({
	/** `unrecorded`: the gateway served tokens that no `model_call` row accounts for.
	 * `unpriced`: the gateway answered without saying what it billed. */
	kind: z.enum(['unrecorded', 'unpriced']),
	suite: token,
	caseId: token.nullable(),
	model: token,
	gatewayTokens: count,
	recordedTokens: count
});
export type Finding = z.infer<typeof findingSchema>;

const header = {
	version: z.literal(RECORD_VERSION),
	id: token,
	commit: token,
	dirty: z.boolean(),
	startedAt: z.iso.datetime(),
	endedAt: z.iso.datetime(),
	tier: z.enum(TIERS),
	/** The run stopped before every case ran. */
	partial: z.boolean(),
	/** What the run set out to cover, whatever it got to. */
	suites: z.array(token),
	worlds: z.array(token),
	/** Purpose to `provider/model`. */
	models: z.record(token, token),
	/** The models that judged. Absent in a record made before it was written down. */
	critics: z.array(token).optional(),
	/** What a score is read against: `<suite>/<world>` from the suite, `<suite>/<world>/<corpus>`
	 * from the manifest. */
	corpora: z.record(token, digest)
};

export const runSchema = z.strictObject({
	...header,
	budgetUsd: amount,
	spentUsd: amount,
	/** Purpose to the digests of the system prompts it sent. */
	prompts: z.record(token, z.array(digest)),
	/** Suites that ran only part of their tier: `--case`, or `--world` leaving one out. */
	narrowed: z.array(token),
	cases: z.array(caseSchema),
	/** Calls made preparing a world, before its first case. */
	setup: z.array(z.strictObject({ suite: token, world: token, calls: z.array(callSchema) })),
	findings: z.array(findingSchema)
});
export type RunRecord = z.infer<typeof runSchema>;

/** An invariant a baseline was accepted with although it fails, and the card that says why. */
const knownSchema = z.strictObject({ metric: token, card: z.string().regex(/^LOR-\d+$/) });
export type Known = z.infer<typeof knownSchema>;

export const baselineSchema = z.strictObject({
	...header,
	known: z.array(knownSchema).optional(),
	partial: z.literal(false),
	/** The sentence given to `accept`: the one string here a person writes. */
	why: z
		.string()
		.min(1)
		.max(200)
		.regex(/^[^\n\r]*$/),
	cases: z.array(
		z.strictObject({
			id: token,
			suite: token,
			world: token,
			group: token.optional(),
			repeat: count,
			metrics: metricValues,
			failed: z.boolean()
		})
	)
});
export type Baseline = z.infer<typeof baselineSchema>;

/**
 * The worlds of a run that it finished, as a run of those alone. A run goes suite by suite and
 * world by world and stops between cases, so of a partial one everything before the world of its
 * last case is whole.
 */
export function finishedWorlds(run: RunRecord, worlds: readonly string[]): RunRecord {
	const last = run.cases.at(-1);
	const unfinished = run.cases.filter(
		(c) =>
			worlds.includes(c.world) && run.partial && c.suite === last?.suite && c.world === last.world
	);
	const cases = run.cases.filter((c) => worlds.includes(c.world));
	// In the suite that stopped, a world it never reached is as unfinished as the one it was on.
	const missing = worlds.filter(
		(world) => !cases.some((c) => c.world === world && (!run.partial || c.suite === last?.suite))
	);
	if (unfinished.length > 0 || missing.length > 0) {
		throw new Error(`${run.id} did not finish ${[...missing, unfinished[0]?.world].join(' ')}`);
	}
	return { ...run, partial: false, worlds: [...worlds], cases };
}

/** A baseline put together by hand (`--world`, several runs) replaces the old one of its suite, so
 * it must hold every case the old one had of the worlds it keeps. */
function refuseLoss(baseline: Baseline, existing: Baseline): void {
	const has = new Set(baseline.cases.map((c) => `${c.world}/${c.id}`));
	const lost = existing.cases.filter(
		(c) => baseline.worlds.includes(c.world) && !has.has(`${c.world}/${c.id}`)
	);
	if (lost.length > 0) {
		throw new Error(
			`${baseline.id} lacks ${lost.length} case(s) the baseline has of the worlds it keeps, ` +
				`the first ${lost[0]!.world}/${lost[0]!.id}`
		);
	}
}

/**
 * Runs of one tier that measured parts of it apart (a suite's worlds in two processes), as one.
 * Only of the same committed code with the same models against the same digests, and no case
 * twice. What none of them ran is not in it, so nothing is passed off as measured.
 */
export function combineRuns(runs: readonly RunRecord[]): RunRecord {
	const [first] = runs;
	if (!first) throw new Error('no run to combine');
	const corpora: Record<string, string> = {};
	const seen = new Set<string>();
	for (const run of runs) {
		const refuse = (reason: string) => new Error(`${run.id} cannot join ${first.id}: ${reason}`);
		if (run.tier !== first.tier) throw refuse('another tier');
		if (run.commit !== first.commit || run.dirty || first.dirty) {
			throw refuse('not the same committed code');
		}
		if (JSON.stringify(run.models) !== JSON.stringify(first.models)) throw refuse('other models');
		if (String(run.critics) !== String(first.critics)) throw refuse('other critics');
		for (const [key, digest] of Object.entries(run.corpora)) {
			if (corpora[key] !== undefined && corpora[key] !== digest) throw refuse(`${key} differs`);
			corpora[key] = digest;
		}
		for (const c of run.cases) {
			const id = `${c.suite}/${c.world}/${c.id}#${c.repeat}`;
			if (seen.has(id)) throw refuse(`${id} is in both`);
			seen.add(id);
		}
	}
	const union = (of: (run: RunRecord) => string[]) => [...new Set(runs.flatMap(of))];
	return {
		...first,
		partial: runs.some((run) => run.partial),
		suites: union((run) => run.suites),
		worlds: union((run) => run.worlds),
		narrowed: [],
		corpora,
		cases: runs.flatMap((run) => run.cases)
	};
}

/**
 * The committable form of one suite's part of a run: counts, metrics, ids and digests. Every
 * field is copied by name, so a new field of the record stays out until it is added here. A run
 * that stopped short, has a case that failed or an invariant that is false is refused: what it
 * did not measure could never be compared against it again. An invariant in `known` may be
 * false, and one named there has to be.
 */
export function toBaseline(
	run: RunRecord,
	suite: string,
	why: string,
	invariants: readonly string[],
	known: readonly Known[] = []
): Baseline {
	if (run.partial) {
		throw new Error(
			`${run.id} is partial: it stopped before every case ran, so it cannot be a baseline`
		);
	}
	const cases = run.cases.filter((c) => c.suite === suite);
	if (cases.length === 0) throw new Error(`${run.id} has no case of the suite ${suite}`);
	const cut = cases.find((c) => c.cut);
	if (cut) throw new Error(`${run.id} has a case of ${suite} cut at the budget: ${cut.id}`);
	const failed = cases.filter((c) => c.error !== null);
	if (failed.length > 0) {
		throw new Error(`${run.id} has ${failed.length} failed case(s) of ${suite}: ${failed[0]!.id}`);
	}
	for (const c of cases) {
		const broken = invariants.find(
			(metric) => c.metrics[metric] === false && !known.some((k) => k.metric === metric)
		);
		if (broken) throw new Error(`${run.id} breaks an invariant of ${suite}: ${c.id} (${broken})`);
	}
	const stale = known.find((k) => !cases.some((c) => c.metrics[k.metric] === false));
	if (stale) {
		throw new Error(
			`${stale.metric} is named as known to fail for ${stale.card}, and ${run.id} never fails it`
		);
	}
	const corpora = Object.fromEntries(
		Object.entries(run.corpora).filter(([key]) => key.startsWith(`${suite}/`))
	);
	return baselineSchema.parse({
		version: run.version,
		id: run.id,
		commit: run.commit,
		dirty: run.dirty,
		startedAt: run.startedAt,
		endedAt: run.endedAt,
		tier: run.tier,
		partial: false,
		suites: [suite],
		worlds: [...new Set(cases.map((c) => c.world))],
		models: run.models,
		...(run.critics ? { critics: run.critics } : {}),
		corpora,
		why,
		...(known.length === 0 ? {} : { known }),
		cases: cases.map((c) => ({
			id: c.id,
			suite: c.suite,
			world: c.world,
			...(c.group === undefined ? {} : { group: c.group }),
			repeat: c.repeat,
			metrics: c.metrics,
			failed: c.error !== null
		}))
	});
}

/**
 * The baseline of one suite after accepting a run. A run of the whole tier replaces it. A
 * narrowed one is merged into it, case by case, only when both were measured on the same
 * committed code, with the same models, against the same digests; otherwise the cases it did
 * not run would be passed off as measured now.
 */
export function acceptRun(
	run: RunRecord,
	suite: string,
	why: string,
	invariants: readonly string[],
	existing: Baseline | null,
	known: readonly Known[] = [],
	pieced = false
): Baseline {
	const baseline = toBaseline(run, suite, why, invariants, known);
	if (pieced && existing) refuseLoss(baseline, existing);
	if (!run.narrowed.includes(suite)) return baseline;
	const refuse = (reason: string) =>
		new Error(`${run.id} ran only part of ${suite}'s ${run.tier} cases, and ${reason}`);
	if (!existing) throw refuse('there is no baseline to merge it into: run the whole tier');
	if (existing.commit !== run.commit || existing.dirty || run.dirty) {
		throw refuse('the baseline was not measured on this committed code');
	}
	const differs = (was: Record<string, string>, now: Record<string, string>) =>
		Object.keys(now).some((key) => was[key] !== undefined && was[key] !== now[key]);
	if (differs(existing.models, run.models)) throw refuse('the models differ');
	if (String(existing.critics) !== String(run.critics)) throw refuse('the critics differ');
	if (differs(existing.corpora, baseline.corpora)) throw refuse('a corpus or label digest differs');
	const replaced = new Set(baseline.cases.map((c) => `${c.world}/${c.id}`));
	const cases = [
		...existing.cases.filter((c) => !replaced.has(`${c.world}/${c.id}`)),
		...baseline.cases
	];
	// A mark stays while a case the merge keeps still fails its invariant.
	const marks = [...(baseline.known ?? []), ...(existing.known ?? [])].filter(
		(mark, at, all) =>
			all.findIndex((other) => other.metric === mark.metric) === at &&
			cases.some((c) => c.metrics[mark.metric] === false)
	);
	return baselineSchema.parse({
		...baseline,
		...(marks.length === 0 ? {} : { known: marks }),
		worlds: [...new Set([...existing.worlds, ...baseline.worlds])],
		corpora: { ...existing.corpora, ...baseline.corpora },
		cases
	});
}
