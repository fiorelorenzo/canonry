import { describe, expect, it } from 'vitest';
import {
	acceptRun,
	baselineSchema,
	combineRuns,
	finishedWorlds,
	runSchema,
	toBaseline,
	type RunRecord
} from './record.js';

const SENTENCE = 'The baron poisoned his own brother at the winter feast.';

function run(change: (record: RunRecord) => void = () => {}): RunRecord {
	const record: RunRecord = {
		version: 1,
		id: '20261225T000000Z-smoke-abc-1',
		commit: 'abc',
		dirty: false,
		startedAt: '2026-12-25T00:00:00.000Z',
		endedAt: '2026-12-25T00:01:00.000Z',
		tier: 'smoke',
		partial: false,
		suites: ['ask'],
		worlds: ['luca'],
		models: { premium: 'openai/gpt-5.4' },
		corpora: { 'ask/luca': 'a'.repeat(64), 'other/luca': 'b'.repeat(64) },
		budgetUsd: 1,
		spentUsd: 0.5,
		prompts: {},
		narrowed: [],
		cases: [
			{
				id: 'p-0123456789ab',
				suite: 'ask',
				world: 'luca',
				repeat: 0,
				metrics: { recall: 0.5, costUsd: 0.01 },
				calls: [],
				error: null
			}
		],
		setup: [],
		findings: []
	};
	change(record);
	return record;
}

describe('toBaseline', () => {
	it('keeps ids, numbers and digests, and only the suite asked for', () => {
		const baseline = toBaseline(run(), 'ask', 'first run', []);
		expect(baseline.cases).toEqual([
			{
				id: 'p-0123456789ab',
				suite: 'ask',
				world: 'luca',
				repeat: 0,
				metrics: { recall: 0.5, costUsd: 0.01 },
				failed: false
			}
		]);
		expect(Object.keys(baseline.corpora)).toEqual(['ask/luca']);
	});

	it('refuses a failed case and a false invariant, without repeating the error', () => {
		const failed = run((r) => (r.cases[0]!.error = `Error: ${SENTENCE}`));
		expect(() => toBaseline(failed, 'ask', 'why', [])).toThrow(/1 failed case/);
		expect(() => toBaseline(failed, 'ask', 'why', [])).not.toThrow(/baron/);
		const broken = run((r) => (r.cases[0]!.metrics.canonUntouched = false));
		expect(() => toBaseline(broken, 'ask', 'why', ['canonUntouched'])).toThrow(/invariant/);
	});

	it.each([
		['a case id', (r: RunRecord) => (r.cases[0]!.id = SENTENCE)],
		['a metric name', (r: RunRecord) => (r.cases[0]!.metrics = { [SENTENCE]: 1 })],
		['a model', (r: RunRecord) => (r.models = { premium: SENTENCE })],
		['a world', (r: RunRecord) => (r.cases[0]!.world = SENTENCE)]
	])('cannot carry a sentence in %s', (_, plant) => {
		expect(() => toBaseline(run(plant), 'ask', 'why', [])).toThrow();
	});

	it('has no string field for a metric value or anywhere it was not named', () => {
		const planted = { ...toBaseline(run(), 'ask', 'why', []), note: SENTENCE };
		expect(baselineSchema.safeParse(planted).success).toBe(false);
		const value = run();
		value.cases[0]!.metrics.recall = SENTENCE as unknown as number;
		expect(runSchema.safeParse(value).success).toBe(false);
	});

	it('refuses a partial run', () => {
		const partial = run((r) => (r.partial = true));
		expect(() => toBaseline(partial, 'ask', 'why', [])).toThrow(/partial/);
	});

	it('refuses a case cut at the budget', () => {
		const cut = run((r) => (r.cases[0]!.cut = true));
		expect(() => toBaseline(cut, 'ask', 'why', [])).toThrow(/cut at the budget/);
	});
});

describe('a known failing invariant', () => {
	it('is accepted under its card, and any other false one is not', () => {
		const broken = run();
		broken.cases[0]!.metrics.canonUntouched = false;
		const known = [{ metric: 'canonUntouched', card: 'LOR-1' }];
		expect(toBaseline(broken, 'ask', 'why', ['canonUntouched', 'other'], known).known).toEqual(
			known
		);
		broken.cases[0]!.metrics.other = false;
		expect(() => toBaseline(broken, 'ask', 'why', ['canonUntouched', 'other'], known)).toThrow(
			/invariant/
		);
	});

	it('cannot be named when it never fails', () => {
		const known = [{ metric: 'canonUntouched', card: 'LOR-1' }];
		expect(() => toBaseline(run(), 'ask', 'why', ['canonUntouched'], known)).toThrow(/never/);
	});
});

describe('runs measured apart', () => {
	const at = (world: string, id: string, over: Partial<RunRecord> = {}): RunRecord => {
		const one = run();
		return {
			...one,
			...over,
			worlds: [world],
			narrowed: ['ask'],
			corpora: {},
			cases: [{ ...one.cases[0]!, world, id }]
		};
	};

	it('are one run when they measured the same committed code, and no case twice', () => {
		const combined = combineRuns([at('valdoria', 'a'), at('luca', 'b')]);
		expect(combined.cases.map((c) => c.id)).toEqual(['a', 'b']);
		expect(combined.narrowed).toEqual([]);
		expect(() => combineRuns([at('valdoria', 'a'), at('valdoria', 'a')])).toThrow(/both/);
		expect(() => combineRuns([at('valdoria', 'a'), at('luca', 'b', { commit: 'other' })])).toThrow(
			/committed code/
		);
	});

	it('keep of a partial run only the worlds it finished', () => {
		const partial = combineRuns([at('valdoria', 'a'), at('luca', 'b')]);
		const stopped = { ...partial, partial: true };
		expect(finishedWorlds(stopped, ['valdoria'])).toMatchObject({ partial: false });
		expect(() => finishedWorlds(stopped, ['luca'])).toThrow(/did not finish/);
		expect(() => finishedWorlds(stopped, ['kanka'])).toThrow(/did not finish/);
		// A later suite that reached only its first world has not finished the second, though an
		// earlier suite measured it.
		const second = { ...stopped.cases[0]!, suite: 'search' };
		const twoSuites = { ...stopped, cases: [...stopped.cases, second] };
		expect(() => finishedWorlds(twoSuites, ['luca'])).toThrow(/did not finish/);
	});

	it('cannot replace a baseline with fewer cases of a world they keep', () => {
		const both = combineRuns([at('valdoria', 'a'), at('valdoria', 'b')]);
		const old = toBaseline(both, 'ask', 'why', []);
		expect(() =>
			acceptRun(combineRuns([at('valdoria', 'a')]), 'ask', 'why', [], old, [], true)
		).toThrow(/lacks 1 case/);
		expect(acceptRun(both, 'ask', 'why', [], old, [], true).cases).toHaveLength(2);
	});
});

describe('acceptRun of a narrowed run', () => {
	const whole = toBaseline(
		run((r) => r.cases.push({ ...r.cases[0]!, id: 'other', metrics: { recall: 1 } })),
		'ask',
		'whole',
		[]
	);
	const narrowed = (change: (record: RunRecord) => void = () => {}) =>
		run((r) => {
			r.narrowed = ['ask'];
			r.cases[0]!.metrics = { recall: 0.75 };
			change(r);
		});

	it('replaces only the cases it ran', () => {
		const merged = acceptRun(narrowed(), 'ask', 'one case', [], whole);
		expect(merged.cases.map((c) => [c.id, c.metrics.recall])).toEqual([
			['other', 1],
			['p-0123456789ab', 0.75]
		]);
	});

	it.each([
		['there is no baseline', narrowed(), null],
		['another commit', narrowed((r) => (r.commit = 'def')), whole],
		['a dirty tree', narrowed((r) => (r.dirty = true)), whole],
		['other models', narrowed((r) => (r.models = { premium: 'a/two' })), whole],
		['another digest', narrowed((r) => (r.corpora = { 'ask/luca': 'c'.repeat(64) })), whole]
	])('refuses when %s', (_, record, existing) => {
		expect(() => acceptRun(record, 'ask', 'why', [], existing)).toThrow(/only part/);
	});

	it('replaces the baseline with a run of the whole tier', () => {
		expect(acceptRun(run(), 'ask', 'again', [], whole).cases).toHaveLength(1);
	});
});
