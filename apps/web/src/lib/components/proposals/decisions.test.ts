/**
 * The one decision controller of the queue and the pane (RD8): what a key or a button may ask
 * for, by what is in view. Guardrail 1: one request per decision, and none for a card that
 * cannot be read.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Decisions, SETTLE_MS, type DecisionRow } from './decisions.svelte.ts';

describe('Decisions', () => {
	const posted: { url: string; action: string }[] = [];

	beforeEach(() => {
		posted.length = 0;
		vi.stubGlobal(
			'fetch',
			vi.fn(async (url: string, init?: { body?: string }) => {
				if (init?.body) posted.push({ url, action: JSON.parse(init.body).action });
				return Response.json({ pending: 0, savePlanRunning: false });
			})
		);
	});
	afterEach(() => vi.unstubAllGlobals());

	const row = (id: string, card: DecisionRow['card'], extra: Partial<DecisionRow> = {}) => ({
		id,
		title: id,
		outcome: 'pending',
		card,
		...extra
	});

	const controller = (rows: DecisionRow[], readable = true) =>
		new Decisions(rows, {
			universeSlug: () => 'world',
			locale: () => 'en',
			readable: () => readable
		});

	it('accepts the one card in view and moves to the next', async () => {
		const decisions = controller([row('a', 'change'), row('b', 'change')]);
		await decisions.decide('accept');
		expect(posted).toEqual([{ url: '/w/world/review/a', action: 'accept' }]);
		expect(decisions.currentId).toBe('b');
	});

	it('decides nothing while the card is not on screen', async () => {
		const decisions = controller([row('a', 'change'), row('b', 'undrafted')], false);
		await decisions.decide('accept');
		await decisions.decide('reject');
		decisions.select('b');
		await decisions.decide('drop');
		expect(posted).toEqual([]);
	});

	it('never accepts a flag, and leaving it is its one decision', async () => {
		const decisions = controller([row('f', 'flag')]);
		await decisions.decide('accept');
		expect(posted).toEqual([]);
		await decisions.decide('reject');
		await decisions.decide('undo');
		expect(posted).toEqual([{ url: '/w/world/review/f', action: 'reject' }]);
	});

	it('neither accepts nor rejects a candidate nobody has drafted: it can only be dropped', async () => {
		const decisions = controller([row('u', 'undrafted')]);
		await decisions.decide('accept');
		await decisions.decide('reject');
		expect(posted).toEqual([]);
		await decisions.decide('drop');
		expect(posted).toEqual([{ url: '/w/world/review/u', action: 'drop' }]);
	});

	it('takes nothing on a proposal decided before the page was opened', async () => {
		const decisions = controller([
			row('s', 'change', { outcome: 'accepted', settled: true }),
			row('n', 'change')
		]);
		await decisions.decide('undo');
		await decisions.decide('accept');
		expect(posted).toEqual([]);
	});

	it('decides nothing on a card that has only just appeared, and does once it has settled', async () => {
		vi.useFakeTimers();
		try {
			const decisions = controller([row('a', 'change'), row('b', 'change')]);
			decisions.arrived();
			await vi.advanceTimersByTimeAsync(SETTLE_MS);
			await decisions.decide('accept');
			// The next card takes its place: the second press of a double tap arrives now.
			decisions.arrived();
			await decisions.decide('accept');
			expect(posted.map((request) => request.url)).toEqual(['/w/world/review/a']);
			await vi.advanceTimersByTimeAsync(SETTLE_MS);
			await decisions.decide('accept');
			expect(posted.map((request) => request.url)).toEqual([
				'/w/world/review/a',
				'/w/world/review/b'
			]);
		} finally {
			vi.useRealTimers();
		}
	});

	it('stays on the card being read when another arrives, and moves once nothing is left', async () => {
		const decisions = controller([row('a', 'change')]);
		decisions.follow([row('a', 'change'), row('b', 'change')]);
		expect(decisions.currentId).toBe('a');
		await decisions.decide('accept');
		decisions.select('a');
		decisions.follow([row('b', 'change'), row('c', 'change')]);
		expect(decisions.currentId).toBe('c');
	});
});
