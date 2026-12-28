import { createGateway } from '@canonry/ai';
import { generateText } from 'ai';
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

/** A gateway that answers every language call after a moment, billing what `bill` says. */
function fakeGateway(bill: (body: { maxOutputTokens?: number }) => string | undefined) {
	const sent = { calls: 0, billedUsd: 0 };
	globalThis.fetch = async (_, init) => {
		const cost = bill(JSON.parse(String(init?.body)));
		sent.calls++;
		sent.billedUsd += Number(cost ?? 0);
		await new Promise((resolve) => setTimeout(resolve, 1));
		return new Response(
			JSON.stringify(cost === undefined ? { usage: {} } : answer(cost as string))
		);
	};
	return sent;
}

const PRICE = () => ({ inputUsd: 1e-6, outputUsd: 5e-6, maxOutputTokens: 100_000 });

async function send(maxOutputTokens?: number) {
	const response = await fetch('https://gateway.test/v4/ai/language-model', {
		method: 'POST',
		headers: { 'ai-language-model-id': 'a/one' },
		body: JSON.stringify({ prompt: [], maxOutputTokens })
	});
	await response.text();
	return response.status;
}

describe('the cap', () => {
	const original = globalThis.fetch;
	afterEach(() => {
		globalThis.fetch = original;
	});

	const capped = (limit: number) => {
		const meter = createMeter(() => 'cheap', undefined, {
			limitUsd: () => limit,
			price: PRICE
		});
		return { meter, uninstall: meter.install() };
	};

	it('holds with many calls in flight: a budget of 0.25 never bills more than 0.30', async () => {
		// Each call bills nearly its worst case, and half of them set no limit of their own.
		const sent = fakeGateway((body) => (body.maxOutputTokens ? '0.019' : '0.08'));
		const { meter, uninstall } = capped(0.25);
		const collected = await meter.collect(() =>
			Promise.all(Array.from({ length: 200 }, (_, at) => send(at % 2 ? 4000 : undefined)))
		);
		uninstall();
		expect(sent.billedUsd).toBeLessThanOrEqual(0.3);
		expect(sent.billedUsd).toBeGreaterThan(0.15);
		expect(meter.spentUsd).toBeCloseTo(sent.billedUsd);
		expect(collected.refused).toBe(200 - sent.calls);
		expect(meter.stopped).toBe(true);
	});

	it('waits for the bills of the calls in flight rather than refusing on their reservations', async () => {
		const sent = fakeGateway(() => '0.001');
		const { meter, uninstall } = capped(0.05);
		const statuses = await Promise.all([send(8000), send(8000), send(8000)]);
		uninstall();
		expect(statuses).toEqual([200, 200, 200]);
		expect(sent.calls).toBe(3);
		expect(meter.stopped).toBe(false);
	});

	it('counts a call the gateway did not price at what was reserved for it', async () => {
		fakeGateway(() => undefined);
		const { meter, uninstall } = capped(1);
		const collected = await meter.collect(() => send(2000));
		uninstall();
		// 2000 tokens of output at 5e-6, and a little for the body.
		expect(meter.spentUsd).toBeGreaterThanOrEqual(0.01);
		expect(meter.spentUsd).toBeLessThan(0.0101);
		expect(collected.unpriced).toEqual(['a/one']);
		expect(collected.calls[0]!.costUsd).toBe(0);
	});

	it('reserves the dearest call seen for a request that sets no limit', async () => {
		fakeGateway(() => '0.2');
		const { meter, uninstall } = capped(0.35);
		await send();
		// Its sizes alone would price it at 0.082, which fits.
		expect(await send()).toBe(402);
		uninstall();
		expect(meter.spentUsd).toBeCloseTo(0.2);
	});

	it('takes a picture a tool answered with for a file, not for text', async () => {
		globalThis.fetch = async () => new Response('{"providerMetadata":{"gateway":{"cost":"0"}}}');
		let reserved = 0;
		const meter = createMeter(
			purposeFrom([
				{ purpose: 'cheap', slug: 'a/one' },
				{ purpose: 'multimodal', slug: 'a/one' }
			]),
			undefined,
			{
				limitUsd: () => 1,
				price: () => ({ inputUsd: 1e-6, outputUsd: 0, maxOutputTokens: null }),
				reserve: (usd) => ((reserved = usd), () => {})
			}
		);
		const uninstall = meter.install();
		const gateway = createGateway({ apiKey: 'test-key' });
		const collected = await meter.collect(() =>
			generateText({
				model: gateway.languageModel('a/one'),
				messages: [
					{ role: 'user', content: 'read the page' },
					{
						role: 'assistant',
						content: [{ type: 'tool-call', toolCallId: '1', toolName: 'page_image', input: {} }]
					},
					{
						role: 'tool',
						content: [
							{
								type: 'tool-result',
								toolCallId: '1',
								toolName: 'page_image',
								output: {
									type: 'content',
									value: [
										{
											type: 'file',
											data: { type: 'data', data: 'A'.repeat(400_000) },
											mediaType: 'image/png'
										}
									]
								}
							}
						]
					}
				]
			})
		);
		uninstall();
		// As text it would be 200,000 tokens; as a file, 2,000 and one for twenty characters.
		expect(reserved).toBeGreaterThan(0.022);
		expect(reserved).toBeLessThan(0.025);
		expect(collected.calls.map((c) => c.purpose)).toEqual(['multimodal']);
	});

	it('cuts the case of a request its caller gives up while it waits for room', async () => {
		let answer: () => void = () => {};
		globalThis.fetch = () =>
			new Promise((resolve) => {
				answer = () => resolve(new Response('{"providerMetadata":{"gateway":{"cost":"0.001"}}}'));
			});
		const { meter, uninstall } = capped(0.05);
		const collected = await meter.collect(async () => {
			const held = send(8000);
			// As the reranker does: a short timeout, and the order left as it was.
			await fetch('https://gateway.test/v4/ai/reranking-model', {
				method: 'POST',
				body: JSON.stringify({ documents: ['x'.repeat(90_000)] }),
				signal: AbortSignal.timeout(20)
			}).catch(() => {});
			answer();
			await held;
		});
		uninstall();
		expect(collected.refused).toBe(1);
		expect(meter.stopped).toBe(true);
	});

	it('is refused once, without a retry by the AI SDK', async () => {
		let reached = 0;
		globalThis.fetch = async () => {
			reached++;
			return new Response('{}');
		};
		const { meter, uninstall } = capped(0);
		const gateway = createGateway({ apiKey: 'test-key' });
		const collected = await meter.collect(() =>
			generateText({ model: gateway.languageModel('a/one'), prompt: 'hello' })
		);
		uninstall();
		expect(collected.result.ok).toBe(false);
		expect(collected.refused).toBe(1);
		expect(reached).toBe(0);
	});
});
