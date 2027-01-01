import { describe, expect, it } from 'vitest';
import { refusalSentence } from './refusal.js';

describe('refusalSentence', () => {
	it('says the route’s own sentence, and never a crash or a page', async () => {
		const said = (body: string, status: number) =>
			refusalSentence(new Response(body, { status }), 'It failed.');

		expect(await said('{"message":"Not enough credits."}', 402)).toBe('Not enough credits.');
		expect(await said('{"message":"TypeError: x is undefined"}', 500)).toBe('It failed.');
		expect(await said('<html>Bad gateway</html>', 502)).toBe('It failed.');
	});
});
