import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMeter, purposeFrom, readAnswer, reconcile } from './meter.js';

const answer = (cost: string) => ({
	usage: { inputTokens: { total: 100, cacheRead: 40 }, outputTokens: { total: 7 } },
	providerMetadata: { gateway: { cost } }
});

describe('readAnswer', () => {
	it('reads usage and cost from a JSON answer and from a stream', () => {
		const expected = {
			inputTokens: 100,
			outputTokens: 7,
			cachedTokens: 40,
			reasoningTokens: 0,
			costUsd: 0.5
		};
		expect(readAnswer(JSON.stringify(answer('0.5')))).toEqual(expected);
		const stream = [
			'data: {"type":"text-delta","delta":"\\"finish\\""}',
			`data: ${JSON.stringify({ type: 'finish', ...answer('0.5') })}`,
			''
		].join('\n\n');
		expect(readAnswer(stream)).toEqual(expected);
	});

	it('leaves the cost undefined when the gateway says none', () => {
		expect(readAnswer('{"usage":{"tokens":3}}')).toMatchObject({
			inputTokens: 3,
			costUsd: undefined
		});
	});
});

describe('the meter', () => {
	const original = globalThis.fetch;
	afterEach(() => {
		globalThis.fetch = original;
		vi.restoreAllMocks();
	});

	it('gives each concurrent collection its own calls, and keeps a judge apart', async () => {
		globalThis.fetch = async () => new Response(JSON.stringify(answer('0.25')));
		const meter = createMeter(
			purposeFrom([
				{ purpose: 'cheap', slug: 'a/one' },
				{ purpose: 'multimodal', slug: 'a/one' }
			]),
			(_, cachedTokens) => cachedTokens / 1000
		);
		const uninstall = meter.install();
		const ask = async (parts: unknown[]) => {
			const response = await fetch('https://gateway.test/v4/ai/language-model', {
				method: 'POST',
				headers: { 'ai-language-model-id': 'a/one' },
				body: JSON.stringify({ prompt: [{ role: 'user', content: parts }] })
			});
			await response.json();
		};
		const [text, file] = await Promise.all([
			meter.collect(async () => {
				await ask([{ type: 'text' }]);
				await meter.scoring(() => ask([{ type: 'text' }]));
			}),
			meter.collect(() => ask([{ type: 'file' }]))
		]);
		uninstall();
		expect(text.calls.map((c) => [c.purpose, c.scoring])).toEqual([
			['cheap', false],
			['cheap', true]
		]);
		expect(file.calls.map((c) => c.purpose)).toEqual(['multimodal']);
		expect(meter.spentUsd).toBe(0.75);
		// Billed, and the same with the 40 cached tokens' discount added back.
		expect(file.calls[0]).toMatchObject({ costUsd: 0.25, uncachedCostUsd: 0.29 });
	});

	it('counts a rerank call and what it was billed', async () => {
		globalThis.fetch = async () =>
			new Response('{"ranking":[],"providerMetadata":{"gateway":{"cost":"0.25"}}}');
		const meter = createMeter(purposeFrom([]));
		const uninstall = meter.install();
		const collected = await meter.collect(async () => {
			const response = await fetch('https://gateway.test/v4/ai/reranking-model', {
				method: 'POST',
				headers: { 'ai-model-id': 'voyage/rerank-2.5' },
				body: '{"documents":["a"],"query":"b"}'
			});
			await response.json();
		});
		uninstall();
		expect(collected.calls.map((c) => [c.purpose, c.model, c.costUsd])).toEqual([
			['rerank', 'voyage/rerank-2.5', 0.25]
		]);
	});

	it('calls unpriced a stream that breaks and a body that is no JSON, and carries on', async () => {
		const bodies = [
			new ReadableStream({
				start(controller) {
					controller.enqueue(new TextEncoder().encode('data: {"type":"text-delta"}'));
					controller.error(new Error('connection reset'));
				}
			}),
			'<html>bad gateway</html>'
		];
		globalThis.fetch = async () => new Response(bodies.shift());
		const meter = createMeter(() => 'cheap');
		const uninstall = meter.install();
		const collected = await meter.collect(async () => {
			for (let at = 0; at < 2; at++) {
				const response = await fetch('https://gateway.test/v4/ai/language-model', {
					method: 'POST',
					headers: { 'ai-language-model-id': 'a/one' }
				});
				await response.text().catch(() => 'broken');
			}
		});
		uninstall();
		expect(collected.result.ok).toBe(true);
		expect(collected.unpriced).toEqual(['a/one', 'a/one']);
		expect(collected.calls.map((c) => c.costUsd)).toEqual([0, 0]);
	});

	it('counts no judge call as unrecorded', () => {
		const call = {
			purpose: 'premium',
			model: 'a/one',
			inputTokens: 5,
			outputTokens: 5,
			cachedTokens: 0,
			reasoningTokens: 0,
			costUsd: 0,
			uncachedCostUsd: 0,
			latencyMs: 1
		};
		const where = { suite: 's', caseId: 'c' };
		const rows = [{ model: 'a/one', tokens: 10 }];
		expect(
			reconcile(
				[
					{ ...call, scoring: false },
					{ ...call, scoring: true }
				],
				rows,
				where
			)
		).toEqual([]);
	});
});
