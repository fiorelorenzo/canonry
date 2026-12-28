/** The order the critics are asked in, with the gateway faked: it may skip the second, never
 * change a verdict. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CRITIC_MAX_OUTPUT_TOKENS, CRITICS, judge, marked, statedByEither } from './critics.js';

const original = globalThis.fetch;
/** How each critic votes, and who was asked. */
let votes: boolean[] = [];
let askedModels: string[] = [];

beforeAll(() => {
	vi.stubEnv('AI_GATEWAY_API_KEY', 'test-key');
	globalThis.fetch = async (_, init) => {
		const model = new Headers(init?.headers).get('ai-language-model-id')!;
		const { maxOutputTokens } = JSON.parse(String(init?.body)) as { maxOutputTokens?: number };
		// Without one the cap would have to guess what a verdict can cost.
		expect(maxOutputTokens).toBe(CRITIC_MAX_OUTPUT_TOKENS);
		askedModels.push(model);
		const pass = votes[CRITICS.indexOf(model as (typeof CRITICS)[number])];
		return new Response(
			JSON.stringify({
				content: [{ type: 'text', text: JSON.stringify({ problem: '', pass }) }],
				finishReason: { unified: 'stop', raw: 'stop' },
				usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
				warnings: []
			}),
			{ headers: { 'content-type': 'application/json' } }
		);
	};
});
afterAll(() => {
	globalThis.fetch = original;
	vi.unstubAllEnvs();
});

const ctx = { scoring: <T>(fn: () => Promise<T>) => fn() };
const COMBINATIONS = [
	[true, true],
	[true, false],
	[false, true],
	[false, false]
] as const;

describe.each(COMBINATIONS)('critics voting %s and %s', (first, second) => {
	it('passes a text only when both pass it, asking the second only after a yes', async () => {
		votes = [first, second];
		askedModels = [];
		const judged = await judge(ctx, 'fact', { FACT: 'f', ANSWER: 'a' });
		expect(judged.pass).toBe(first && second);
		expect(judged.overruled).toBe(first && !second);
		expect(askedModels).toEqual(first ? [...CRITICS] : [CRITICS[0]]);
	});

	it('reads a fact when either does, asking the second only after a no', async () => {
		votes = [first, second];
		askedModels = [];
		expect(await statedByEither(ctx, 'f', 'a')).toBe(first || second);
		expect(askedModels).toEqual(first ? [CRITICS[0]] : [...CRITICS]);
	});
});

describe('a text with its changes marked', () => {
	it('holds both versions, in their order', () => {
		const before = 'Mara runs the office. She keeps the ledgers.\nThe quay floods.';
		const after = 'Mara ran the office. The quay floods. She left.';
		const text = marked(before, after);
		const version = (drop: RegExp) =>
			text
				.replace(drop, '')
				.replace(/\[-|-\]|\{\+|\+\}/g, '')
				.replace(/\s+/g, ' ')
				.trim();
		expect(version(/\{\+.*?\+\}/g)).toBe(before.replace(/\n/g, ' '));
		expect(version(/\[-.*?-\]/g)).toBe(after);
	});
});
