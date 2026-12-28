/**
 * Runs suites over worlds: the loop, the budget and what a case leaves in the record. No
 * database and no network of its own, so it is tested with a suite that only adds calls.
 */
import { createHash } from 'node:crypto';
import { dbLedger, reconcile, type Ledger, type Meter } from './meter.js';
import type { Call, CaseRecord, Finding, RunRecord, Tier } from './record.js';
import {
	COMMON_METRICS,
	type BenchContext,
	type Metrics,
	type Suite,
	type SuiteCase,
	type World
} from './suite.js';
import { worldById } from './worlds.js';

export type { Ledger };
export { dbLedger };

export interface EngineOptions {
	suites: readonly Suite[];
	tier: Tier;
	/** World ids asked for. Empty means the tier's own. */
	worlds: readonly string[];
	/** Case ids asked for, out of every case of the full tier. Empty means the tier's own. */
	onlyCases?: readonly string[];
	repeats: number;
	/** A hard stop, checked before each preparation and each case. The meter's own cap holds
	 * inside them. */
	budgetUsd: number;
	meter: Meter;
	ledger: Ledger;
	context: Omit<BenchContext, 'keep'>;
	/** Called on the way into each world, so the output of a private one can be withheld. */
	enter?(world: World): void;
	/** The manifest digest of a corpus, after checking the file against it. */
	corpusDigest(id: string): string;
	/** `kept` is what the case asked to keep: nothing for a private world. `soFar` is everything
	 * measured up to here. */
	onCase?(done: CaseRecord, kept: unknown[], soFar: EngineResult): void;
}

export type EngineResult = Pick<
	RunRecord,
	'partial' | 'suites' | 'worlds' | 'narrowed' | 'corpora' | 'cases' | 'setup' | 'findings'
>;

/** The worlds one suite runs on: a smoke run takes its first, the others all of them. */
export function worldsFor(suite: Suite, tier: Tier, asked: readonly string[]): World[] {
	const ids =
		asked.length > 0
			? suite.worlds.filter((id) => asked.includes(id))
			: tier === 'smoke'
				? suite.worlds.slice(0, 1)
				: suite.worlds;
	return ids.map(worldById);
}

/** A case id of a private world is a hash, whatever the suite called it. */
export function caseId(suite: string, world: World, item: SuiteCase): string {
	if (!world.private) return item.id;
	const hash = createHash('sha256').update(`${suite}/${world.id}/${item.id}`).digest('hex');
	return `p-${hash.slice(0, 12)}`;
}

function describe(error: unknown, world: World): string {
	if (!(error instanceof Error)) return world.private ? 'Error' : String(error).slice(0, 500);
	return world.private ? error.name : `${error.name}: ${error.message}`.slice(0, 500);
}

function checkMetrics(suite: Suite, metrics: Metrics): void {
	for (const [name, value] of Object.entries(metrics)) {
		const spec = suite.metrics[name];
		if (!spec) throw new Error(`${suite.id} returned the undeclared metric ${name}`);
		if (spec.kind === 'invariant' && typeof value !== 'boolean') {
			throw new Error(`${suite.id}: ${name} is an invariant and needs a boolean`);
		}
		const number = Number(value);
		if (!Number.isFinite(number) || (spec.kind === 'quality' && (number < 0 || number > 1))) {
			throw new Error(`${suite.id}: ${name} is ${value}, outside what its kind allows`);
		}
	}
}

function measured(calls: readonly Call[], latencyMs: number): Metrics {
	const product = calls.filter((call) => !call.scoring);
	const sum = (of: (call: Call) => number) => product.reduce((total, call) => total + of(call), 0);
	return {
		costUsd: sum((c) => c.costUsd),
		uncachedCostUsd: sum((c) => c.uncachedCostUsd),
		latencyMs,
		inputTokens: sum((c) => c.inputTokens),
		outputTokens: sum((c) => c.outputTokens),
		cachedTokens: sum((c) => c.cachedTokens),
		calls: product.length
	} satisfies Record<keyof typeof COMMON_METRICS, number>;
}

/** An error of a private world keeps its name: a message can quote the world. */
function withheld(world: World, error: unknown): Error {
	const name = error instanceof Error ? error.name : 'Error';
	return new Error(`${world.id}: ${name} (the message is withheld: the world is private)`);
}

/** What a run sets out to do: which suite on which world, and which suites that narrows. */
export function planOf(
	suites: readonly Suite[],
	tier: Tier,
	worlds: readonly string[],
	onlyCases: readonly string[] = []
): { plan: { suite: Suite; world: World }[]; narrowed: string[] } {
	const narrowed: string[] = [];
	const plan = suites.flatMap((suite) => {
		const wanted = onlyCases.length > 0 && worlds.length === 0 ? suite.worlds : worlds;
		const taken = worldsFor(suite, tier, wanted);
		const left = worldsFor(suite, tier, []).some((w) => !taken.includes(w));
		if (onlyCases.length > 0 || left) narrowed.push(suite.id);
		return taken.map((world) => ({ suite, world }));
	});
	return { plan, narrowed };
}

export async function runSuites(options: EngineOptions): Promise<EngineResult> {
	const { suites, tier, meter, ledger } = options;
	const asked = options.onlyCases ?? [];
	let kept: unknown[] = [];
	const context: BenchContext = { ...options.context, keep: (value) => kept.push(value) };
	const out: EngineResult = {
		partial: false,
		suites: suites.map((s) => s.id),
		worlds: [],
		narrowed: [],
		corpora: {},
		cases: [],
		setup: [],
		findings: []
	};
	const { plan, narrowed } = planOf(suites, tier, options.worlds, asked);
	out.narrowed = narrowed;
	out.worlds = [...new Set(plan.map((p) => p.world.id))];
	if (plan.length === 0) throw new Error('no suite runs on the worlds asked for');

	// Every corpus is verified before any money is spent.
	for (const { suite, world } of plan) {
		for (const id of world.corpora) {
			out.corpora[`${suite.id}/${world.id}/${id}`] = options.corpusDigest(id);
		}
	}

	const unpriced = (models: string[], suite: string, id: string | null): Finding[] =>
		models.map((model) => ({
			kind: 'unpriced',
			suite,
			caseId: id,
			model,
			gatewayTokens: 0,
			recordedTokens: 0
		}));
	const overBudget = () => {
		out.partial ||= meter.stopped || meter.spentUsd >= options.budgetUsd;
		return out.partial;
	};

	/** One suite on one world. */
	async function onWorld(suite: Suite, world: World): Promise<void> {
		// A case asked for by name comes out of all of them, whatever the tier takes.
		const items =
			asked.length === 0
				? await suite.cases(tier, world)
				: (await suite.cases('full', world)).filter(
						(item) => asked.includes(item.id) || asked.includes(caseId(suite.id, world, item))
					);
		if (items.length === 0 || overBudget()) return;
		out.corpora[`${suite.id}/${world.id}`] = await suite.digest(world);

		const prepared = await meter.collect(() => suite.prepare(context, world, items));
		out.setup.push({ suite: suite.id, world: world.id, calls: prepared.calls });
		out.findings.push(
			...reconcile(prepared.calls, await ledger(), { suite: suite.id, caseId: null }),
			...unpriced(prepared.unpriced, suite.id, null)
		);
		const preparation = prepared.result;

		const repeats = Math.min(options.repeats, suite.maxRepeats ?? options.repeats);
		for (let repeat = 0; repeat < repeats; repeat++) {
			for (const item of items) {
				if (overBudget()) return;
				const id = caseId(suite.id, world, item);
				kept = [];
				const collected = preparation.ok
					? await meter.collect(async () => {
							const metrics = await preparation.value(item);
							checkMetrics(suite, metrics);
							return metrics;
						})
					: { calls: [], unpriced: [], refused: 0, latencyMs: 0, result: preparation };
				const { result } = collected;
				// The product may have carried on without the refused call: what it returned is
				// not scored, and neither is its error.
				const cut = collected.refused > 0;
				out.partial ||= cut;
				const done: CaseRecord = {
					id,
					suite: suite.id,
					world: world.id,
					...(item.group === undefined ? {} : { group: item.group }),
					repeat,
					metrics: {
						...(result.ok && !cut ? result.value : {}),
						...measured(collected.calls, collected.latencyMs)
					},
					calls: collected.calls,
					error: result.ok || cut ? null : describe(result.error, world),
					...(cut ? { cut: true as const } : {})
				};
				out.cases.push(done);
				out.findings.push(
					...reconcile(collected.calls, await ledger(), { suite: suite.id, caseId: id }),
					...unpriced(collected.unpriced, suite.id, id)
				);
				options.onCase?.(done, world.private ? [] : kept, out);
			}
		}
	}

	await ledger();
	for (const { suite, world } of plan) {
		if (overBudget()) break;
		options.enter?.(world);
		try {
			await onWorld(suite, world);
		} catch (error) {
			throw world.private ? withheld(world, error) : error;
		}
	}
	if (asked.length > 0 && out.cases.length === 0 && !out.partial) {
		throw new Error(`no case named ${asked.join(', ')} in the suites and worlds asked for`);
	}
	return out;
}
