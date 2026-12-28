import { describe, expect, it } from 'vitest';
import { compare, Incomparable, type Comparable, type Metric } from './compare.js';
import type { MetricSpec } from './suite.js';

const SPECS: Record<string, Record<string, MetricSpec>> = {
	s: {
		written: { kind: 'invariant', direction: 'higher' },
		score: { kind: 'quality', direction: 'higher' }
	}
};

const CASES = 10;

/** A run of ten cases; `of` says what one case measured in one repeat. */
function run(
	of: (at: number, repeat: number) => Metric | null = () => ({}),
	options: Partial<Comparable> & { repeats?: number } = {}
): Comparable {
	const { repeats = 2, ...rest } = options;
	return {
		id: 'r',
		tier: 'smoke',
		suites: ['s'],
		worlds: ['w'],
		models: { cheap: 'a/one' },
		corpora: { 's/w': 'd1' },
		cases: Array.from({ length: repeats }, (_, repeat) =>
			Array.from({ length: CASES }, (_, at) => {
				const metrics = of(at, repeat);
				return metrics === null
					? []
					: [
							{
								id: `c${at}`,
								suite: 's',
								world: 'w',
								repeat,
								failed: false,
								metrics: {
									written: true,
									score: 1,
									uncachedCostUsd: 0.01,
									latencyMs: 2000,
									...metrics
								}
							}
						];
			}).flat()
		).flat(),
		...rest
	};
}

/** Cases 0 and 1 are flaky: each scores 0 in one of the two repeats. */
const noisy = run((at, repeat) => ({ score: at === repeat ? 0 : 1 }));

const check = (candidate: Comparable, reference: Comparable = run()) =>
	compare(reference, candidate, SPECS);

describe('compare', () => {
	it('finds nothing between identical runs', () => {
		const result = check(run());
		expect(result.regressions).toEqual([]);
		expect(result.flipped).toEqual([]);
	});

	it('lets noise no larger than the reference spread pass', () => {
		const result = check(
			run((at, repeat) => ({ score: at === repeat + 4 ? 0 : 1 }), {}),
			noisy
		);
		expect(result.regressions).toEqual([]);
		expect(result.flipped.map((f) => f.case)).toEqual(['s/w/c4', 's/w/c5']);
	});

	it('lets one case alone fail, and names it', () => {
		const result = check(run((at) => ({ score: at === 3 ? 0 : 1 })));
		expect(result.regressions).toEqual([]);
		expect(result.flipped).toEqual([
			{ case: 's/w/c3', metric: 'score', reference: 1, candidate: 0, better: false }
		]);
	});

	it('names a planted regression and the cases that flipped', () => {
		const result = check(
			run((at) => ({ score: at < 5 ? 0 : 1 })),
			noisy
		);
		expect(result.regressions).toEqual(['s/w: score 0.900 -> 0.500']);
		expect(result.flipped.filter((f) => !f.better).map((f) => f.case)).toContain('s/w/c4');
	});

	it('fails on a single false invariant', () => {
		const result = check(run((at, repeat) => ({ written: !(at === 7 && repeat === 1) })));
		expect(result.regressions).toEqual(['s/w/c7: written is false']);
	});

	it('lets an invariant pass that its baseline says is known to fail, and no other', () => {
		const known = [{ suite: 's', metric: 'written', card: 'LOR-1' }];
		const failing = run((at) => (at === 0 ? { written: false } : {}));
		const result = check(failing, { ...run(), known });
		expect(result.regressions).toEqual([]);
		expect(result.known.join()).toMatch(/LOR-1/);
		expect(check(failing, run()).regressions.length).toBeGreaterThan(0);
	});

	it('fails on a dearer model, saying which model changed', () => {
		const result = check(run(() => ({ uncachedCostUsd: 0.02 }), { models: { cheap: 'a/two' } }));
		expect(result.regressions).toEqual(['s/w: uncachedCostUsd 0.100 -> 0.200']);
		expect(result.models).toEqual(['cheap: a/one -> a/two']);
	});

	it('lets cost and latency move within their limits', () => {
		expect(check(run(() => ({ uncachedCostUsd: 0.012, latencyMs: 3000 }))).regressions).toEqual([]);
	});

	it('lets a share fall by one of the items it is taken over, and not by two', () => {
		const specs: Record<string, Record<string, MetricSpec>> = {
			s: {
				recall: {
					kind: 'quality',
					direction: 'higher',
					aggregate: true,
					tolerance: 0.1,
					over: 'items'
				}
			}
		};
		const found = (n: number) => run((at) => (at === 0 ? { recall: n / 9, items: 9 } : {}));
		expect(compare(found(9), found(8), specs).regressions).toEqual([]);
		expect(compare(found(9), found(7), specs).regressions).toHaveLength(1);
	});

	it('says when too few cases have a metric for it to regress', () => {
		const specs = { s: { rare: { kind: 'quality', direction: 'higher' } as const } };
		const result = compare(
			run((at) => (at === 0 ? { rare: 1 } : {})),
			run((at) => (at === 0 ? { rare: 0 } : {})),
			specs
		);
		expect(result.rows.find((r) => r.metric === 'rare')!.verdict).toBe('too few');
		expect(result.regressions).toEqual([]);
	});

	it('fails on a slower run', () => {
		expect(check(run(() => ({ latencyMs: 9000 }))).regressions).toEqual([
			's/w: latencyMs 2000 -> 9000'
		]);
	});

	it('does not take a case cut at the budget, or never reached, for a worse one', () => {
		const partial = run((at) => (at > 5 ? null : {}), { partial: true });
		for (const c of partial.cases) {
			if (c.id === 'c5') Object.assign(c, { cut: true, metrics: { uncachedCostUsd: 0.5 } });
		}
		const result = check(partial);
		expect(result.regressions).toEqual([]);
		expect(result.notRun).toEqual(['s/w/c5', 's/w/c6', 's/w/c7', 's/w/c8', 's/w/c9']);
		expect(result.rows.find((r) => r.metric === 'uncachedCostUsd')!.verdict).toBe('ok');
	});

	it('does not lower the cost of a run cut in its second repeat', () => {
		const dear = () => ({ uncachedCostUsd: 0.02 });
		const cut = run(dear, { partial: true });
		for (const c of cut.cases) if (c.repeat === 1 && c.id > 'c1') Object.assign(c, { cut: true });
		const row = check(cut).rows.find((r) => r.metric === 'uncachedCostUsd')!;
		// Twice the reference's 0.1 a pass: the cut repeat does not hide it.
		expect(row.candidate).toBeCloseTo(0.2);
		expect(row.verdict).toBe('regression');
	});

	it('fails on a case that is missing, or that only now fails to run', () => {
		const missing = check(run((at) => (at === 2 ? null : {})));
		expect(missing.regressions).toEqual(['s/w/c2: missing']);
		const broken = run();
		broken.cases[0]!.failed = true;
		expect(check(broken).regressions).toEqual(['s/w/c0: failed to run']);
	});

	it('refuses runs read against different corpora, or of different tiers', () => {
		expect(() => check(run(undefined, { corpora: { 's/w': 'd2' } }))).toThrow(Incomparable);
		expect(() => check(run(undefined, { tier: 'full' }))).toThrow(Incomparable);
	});

	it('leaves alone what the candidate did not set out to run', () => {
		const wider = run();
		wider.cases.push({
			id: 'x',
			suite: 'other',
			world: 'w',
			repeat: 0,
			failed: false,
			metrics: {}
		});
		expect(check(run(), wider).regressions).toEqual([]);
	});
});
