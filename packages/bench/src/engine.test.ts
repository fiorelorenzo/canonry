import { afterEach, describe, expect, it } from 'vitest';
import { caseId, runSuites, type EngineOptions } from './engine.js';
import { createMeter } from './meter.js';
import { defineSuite, type Suite } from './suite.js';
import { worldById } from './worlds.js';

const meter = () => createMeter(() => 'cheap');

/** A suite of five cases, each billing one call of `costUsd`. */
function billing(m: ReturnType<typeof meter>, costUsd: number, run?: Suite): Suite {
	return (
		run ??
		defineSuite({
			id: 'fake',
			worlds: ['valdoria'],
			metrics: { score: { kind: 'quality', direction: 'higher' } },
			digest: () => 'a'.repeat(64),
			cases: () => [1, 2, 3, 4, 5].map((n) => ({ id: `c${n}` })),
			async prepare() {
				return async () => {
					m.add({
						purpose: 'cheap',
						model: 'a/one',
						inputTokens: 10,
						outputTokens: 5,
						cachedTokens: 0,
						reasoningTokens: 0,
						costUsd,
						latencyMs: 1
					});
					return { score: 1 };
				};
			}
		})
	);
}

function options(
	m: ReturnType<typeof meter>,
	suite: Suite,
	over: Partial<EngineOptions> = {}
): EngineOptions {
	return {
		suites: [suite],
		tier: 'smoke',
		worlds: [],
		repeats: 1,
		budgetUsd: 1,
		meter: m,
		ledger: async () => [],
		context: {} as EngineOptions['context'],
		corpusDigest: () => 'b'.repeat(64),
		...over
	};
}

describe('runSuites', () => {
	it('stops between cases once the budget is billed, and says it is partial', async () => {
		const m = meter();
		const result = await runSuites(options(m, billing(m, 0.4)));
		expect(result.partial).toBe(true);
		expect(result.cases.map((c) => c.id)).toEqual(['c1', 'c2', 'c3']);
	});

	it('is whole when the last case is the one that reaches the budget', async () => {
		const m = meter();
		const result = await runSuites(options(m, billing(m, 0.2)));
		expect(result.partial).toBe(false);
		expect(result.cases).toHaveLength(5);
		expect(result.cases[0]!.metrics).toMatchObject({ costUsd: 0.2, calls: 1, score: 1 });
	});

	it('reports tokens the product did not record', async () => {
		const m = meter();
		const result = await runSuites(options(m, billing(m, 0), { repeats: 1 }));
		expect(result.findings[0]).toMatchObject({
			kind: 'unrecorded',
			model: 'a/one',
			gatewayTokens: 15,
			recordedTokens: 0
		});
	});

	it('records a case that returns an undeclared metric as failed', async () => {
		const m = meter();
		const suite = defineSuite({
			...billing(m, 0),
			prepare: async () => async () => ({ invented: 1 })
		});
		const result = await runSuites(options(m, suite));
		expect(result.cases[0]!.error).toContain('undeclared metric invented');
	});
});

describe('what a run covered', () => {
	it('says a suite was narrowed by --case, which may name a case of any tier', async () => {
		const m = meter();
		const result = await runSuites(options(m, billing(m, 0), { onlyCases: ['c4'] }));
		expect(result.narrowed).toEqual(['fake']);
		expect(result.cases.map((c) => c.id)).toEqual(['c4']);
		expect((await runSuites(options(m, billing(m, 0)))).narrowed).toEqual([]);
		await expect(runSuites(options(m, billing(m, 0), { onlyCases: ['nope'] }))).rejects.toThrow(
			/no case named/
		);
	});
});

describe('the cap inside a case', () => {
	const original = globalThis.fetch;
	afterEach(() => {
		globalThis.fetch = original;
	});

	const capped = () => {
		globalThis.fetch = async () => new Response('{"providerMetadata":{"gateway":{"cost":"0.04"}}}');
		const m = createMeter(() => 'cheap', undefined, {
			limitUsd: () => 0.05,
			price: () => ({ inputUsd: 0, outputUsd: 1e-5, maxOutputTokens: null })
		});
		return { m, uninstall: m.install() };
	};
	/** As the product does with a call that fails: carries on without it. */
	const swallowed = async () => {
		const response = await fetch('https://gateway.test/v4/ai/language-model', {
			method: 'POST',
			headers: { 'ai-language-model-id': 'a/one' },
			body: '{"maxOutputTokens":2000}'
		});
		await response.text();
	};

	it('cuts the case, scores nothing of it and stops the run as partial', async () => {
		const { m, uninstall } = capped();
		const suite = defineSuite({
			...billing(m, 0),
			prepare: async () => async () => {
				await swallowed();
				return { score: 0 };
			}
		});
		const result = await runSuites(options(m, suite));
		uninstall();
		expect(result.partial).toBe(true);
		expect(result.cases.map((c) => [c.id, c.cut, c.error])).toEqual([
			['c1', undefined, null],
			['c2', true, null]
		]);
		expect(result.cases[1]!.metrics.score).toBeUndefined();
	});

	it('runs no case of a world whose preparation was refused', async () => {
		const { m, uninstall } = capped();
		const suite = defineSuite({
			...billing(m, 0),
			prepare: async () => {
				await swallowed();
				await swallowed();
				return async () => ({ score: 0 });
			}
		});
		const result = await runSuites(options(m, suite));
		uninstall();
		expect(result.partial).toBe(true);
		expect(result.cases).toEqual([]);
	});
});

describe('a private world', () => {
	const private_ = (prepare: Suite['prepare'], cases: Suite['cases'] = () => [{ id: 'a' }]) =>
		defineSuite({
			id: 'fake',
			worlds: ['luca'],
			metrics: {},
			digest: () => 'a'.repeat(64),
			cases,
			prepare
		});

	it('keeps nothing, and no message of an error', async () => {
		const m = meter();
		const kept: unknown[][] = [];
		const entered: boolean[] = [];
		const result = await runSuites(
			options(
				m,
				private_(async (context) => async () => {
					context.keep('the baron did it');
					throw new TypeError('the baron did it');
				}),
				{
					onCase: (_, values) => kept.push(values),
					enter: (world) => entered.push(world.private)
				}
			)
		);
		expect(result.cases[0]!.error).toBe('TypeError');
		expect(kept).toEqual([[]]);
		expect(entered).toEqual([true]);
		const broken = private_(
			async () => async () => ({}),
			() => {
				throw new SyntaxError('Unexpected token in "the baron did it"');
			}
		);
		await expect(runSuites(options(m, broken))).rejects.toThrow(
			/^luca: SyntaxError \(the message is withheld/
		);
	});

	it('hashes a case id, the same way every time', () => {
		const item = { id: 'the-baron' };
		const id = caseId('ask', worldById('luca'), item);
		expect(id).toMatch(/^p-[0-9a-f]{12}$/);
		expect(caseId('ask', worldById('luca'), item)).toBe(id);
		expect(caseId('ask', worldById('valdoria'), item)).toBe('the-baron');
	});
});
