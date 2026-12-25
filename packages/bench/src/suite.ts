/**
 * What a suite is. A suite names its cases, prepares a world once, runs one case at a time and
 * returns numbers. Money, time, tokens, the budget, the record and the comparison are the
 * engine's (`engine.ts`), written once for all of them.
 *
 * To add one: a file in `suites/`, listed in `suites/index.ts`. `docs/bench.md` has the steps.
 */
import type { Db } from '@canonry/db';
import type { ResolvedModel } from '@canonry/ai';
import type { LanguageModel } from 'ai';
import type { Tier } from './record.js';

export type { Tier };

export type MetricKind =
	/** A boolean that must be true. Any false is a regression. */
	| 'invariant'
	/** A score from 0 to 1 (a boolean counts as 0 or 1), compared past the baseline's own spread. */
	| 'quality'
	/** Compared past a stated percentage. */
	| 'cost'
	| 'latency'
	/** Reported, never compared. */
	| 'info';

export interface MetricSpec {
	kind: MetricKind;
	direction: 'higher' | 'lower';
	/** The smallest change of a quality score's mean that counts, on top of the measured spread. */
	tolerance?: number;
	/** A score already taken over many items (a recall, an agreement): one case's worth is not
	 * added to what it has to fall by, so a part measured by one case can still regress. */
	aggregate?: boolean;
	/** The metric that counts the items this share is taken over: one item's worth is then
	 * noise, and only losing more than one can regress. */
	over?: string;
}

/** What the engine measures of every case itself. A suite never returns these. */
export const COMMON_METRICS = {
	/** Billed. */
	costUsd: { kind: 'info', direction: 'lower' },
	/** Billed, the prompt cache's discount added back: what is compared, since whether the
	 * provider's cache was warm says nothing about the code. */
	uncachedCostUsd: { kind: 'cost', direction: 'lower' },
	latencyMs: { kind: 'latency', direction: 'lower' },
	inputTokens: { kind: 'info', direction: 'lower' },
	outputTokens: { kind: 'info', direction: 'lower' },
	cachedTokens: { kind: 'info', direction: 'higher' },
	calls: { kind: 'info', direction: 'lower' }
} as const satisfies Record<string, MetricSpec>;

export type Metrics = Record<string, number | boolean>;

export interface World {
	id: string;
	/** Lorenzo's own material: case ids are hashed, errors lose their message, nothing of it is printed. */
	private: boolean;
	/** Ids of `corpora.json` this world is read from. None for a world the repository generates. */
	corpora: readonly string[];
}

export interface BenchContext {
	/** The bench's own database, migrated and empty of worlds until a suite seeds one. */
	db: Db;
	/** A user with credits, who owns what a suite creates. */
	userId: string;
	/** Hand these to the product's functions: they reach any gateway slug `model_config` names. */
	modelFactory: (resolved: ResolvedModel) => LanguageModel;
	gateway: (model: LanguageModel) => LanguageModel;
	/** Where generated files go. Gitignored. */
	dataDir: string;
	/** A corpus of the manifest, verified against its digest and unpacked. */
	corpusDir(id: string): string;
	/** Wrap a judge: its calls count against the budget and not against the case's cost or time. */
	scoring<T>(fn: () => Promise<T>): Promise<T>;
	/** Keeps what a case produced (an answer, a draft) under `.data/answers/`, to be read. A
	 * private world keeps nothing. */
	keep(value: unknown): void;
}

export interface SuiteCase {
	id: string;
	/** A part of a world reported and compared apart: an export format, a scope. A fixed token
	 * of the suite's own, never text of the world, since it is kept in baselines. */
	group?: string;
}

export type RunCase<C extends SuiteCase> = (item: C) => Promise<Metrics>;

export interface Suite<C extends SuiteCase = SuiteCase> {
	id: string;
	/** World ids of `worlds.ts`. The first is the one a smoke run uses. */
	worlds: readonly string[];
	/** For a suite whose cases build on each other, or cost too much to repeat. */
	maxRepeats?: number;
	/** Every metric `run` may return, declared once: the engine refuses any other. */
	metrics: Record<string, MetricSpec>;
	/** A digest of everything the scores are read against (cases and labels): two runs whose
	 * digests differ are not compared. */
	digest(world: World): string | Promise<string>;
	/** The cases of one tier on one world, in the order they run. A smaller tier's ids are a
	 * subset of a larger one's. */
	cases(tier: Tier, world: World): C[] | Promise<C[]>;
	/** Seeds and indexes what the cases read, then returns what runs one of them. `run` must give
	 * the same result when called again: repeats reuse the preparation. */
	prepare(ctx: BenchContext, world: World, cases: readonly C[]): Promise<RunCase<C>>;
}

/** Declares a suite with its own case type; the engine holds them all as `Suite`. */
export function defineSuite<C extends SuiteCase>(suite: Suite<C>): Suite {
	return suite as unknown as Suite;
}
