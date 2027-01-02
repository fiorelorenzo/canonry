/** A write from the desk that never reached the server is an answer of its own (LOR-2253). */
import { describe, expect, it } from 'vitest';
import { reachable, tableWrite } from './table-write.ts';

const answering = (status: number, body: unknown = {}) =>
	(async () => new Response(JSON.stringify(body), { status })) as typeof fetch;
const dead = (async () => {
	throw new TypeError('fetch failed');
}) as typeof fetch;

describe('a write from the desk', () => {
	it('says offline when the server was not reached', async () => {
		expect(await tableWrite('/x', {}, dead)).toEqual({ ok: false, offline: true });
	});

	it('keeps the server’s own words of a refusal', async () => {
		expect(await tableWrite('/x', {}, answering(409, { message: 'Moved.' }))).toEqual({
			ok: false,
			offline: false,
			status: 409,
			message: 'Moved.'
		});
	});

	it('believes the network is back only once the server answers', async () => {
		expect(await reachable(dead)).toBe(false);
		expect(await reachable(answering(503))).toBe(false);
		expect(await reachable(answering(200))).toBe(true);
	});
});
