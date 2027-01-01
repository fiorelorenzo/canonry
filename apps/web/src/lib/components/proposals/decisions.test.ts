/**
 * The one decision controller of the queue and the pane (RD8): what a key or a button may ask
 * for, by what is in view. Guardrail 1: one request per decision, and none for a card that
 * cannot be read.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Decisions, queueEnd, SETTLE_MS, type DecisionRow } from './decisions.svelte.ts';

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

	it('leaves the keys to a sheet that stands over the queue', async () => {
		const decisions = controller([row('a', 'change')]);
		const press = (inDialog: boolean) =>
			decisions.onKeydown({
				key: 'a',
				ctrlKey: false,
				metaKey: false,
				shiftKey: false,
				altKey: false,
				repeat: false,
				target: {
					tagName: 'BUTTON',
					closest: (s: string) => (s === '[role="dialog"]' && inDialog ? {} : null)
				},
				preventDefault: () => {}
			} as unknown as KeyboardEvent);
		press(true);
		expect(posted).toEqual([]);
		press(false);
		await vi.waitFor(() =>
			expect(posted).toEqual([{ url: '/w/world/review/a', action: 'accept' }])
		);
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

	it('keeps the card when the decision never got there, and says why', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => {
				throw new TypeError('Failed to fetch');
			})
		);
		vi.stubGlobal('navigator', { onLine: false });
		const decisions = controller([row('a', 'change'), row('b', 'change')]);
		await decisions.decide('accept');
		expect(decisions.currentId).toBe('a');
		expect(decisions.leaving).toBeNull();
		expect(decisions.current?.outcome).toBe('pending');
		expect(decisions.unsure).toBe(false);
		expect(decisions.failure).toBe('you are offline.');
	});

	it('does not claim nothing was saved when only the answer is missing', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response('<html>', { status: 200 }))
		);
		const lost: string[] = [];
		const decisions = new Decisions([row('a', 'change')], {
			universeSlug: () => 'world',
			locale: () => 'en',
			lost: (id) => lost.push(id)
		});
		await decisions.decide('accept');
		expect(decisions.unsure).toBe(true);
		expect(lost).toEqual(['a']);
	});

	it('shows the next card once this one has left, and brings it back if the write fails', async () => {
		vi.useFakeTimers();
		try {
			let answer: (response: Response) => void = () => {};
			vi.stubGlobal(
				'fetch',
				vi.fn(
					(_url: string, init?: { body?: string }) =>
						new Promise<Response>((resolve) => {
							if (init?.body) answer = resolve;
						})
				)
			);
			const decisions = new Decisions([row('a', 'change'), row('b', 'change')], {
				universeSlug: () => 'world',
				locale: () => 'en',
				exitMs: () => 250
			});
			const done = decisions.decide('reject');
			await vi.advanceTimersByTimeAsync(249);
			expect(decisions.currentId).toBe('a');
			expect(decisions.leaving).toEqual({ id: 'a', side: 'left' });
			await vi.advanceTimersByTimeAsync(1);
			// The server has not answered, and the next card is there.
			expect(decisions.currentId).toBe('b');
			// Nothing more is decided until it has.
			await decisions.decide('accept');
			decisions.sync([row('a', 'change'), row('b', 'change')]);
			expect(decisions.rows[0]!.outcome).toBe('rejected');
			answer(Response.json({ message: 'Already decided' }, { status: 409 }));
			await done;
			expect(decisions.currentId).toBe('a');
			expect(decisions.current?.outcome).toBe('pending');
			expect(decisions.returned).toEqual({ id: 'a', side: 'left' });
			expect(decisions.failure).toBe('Already decided');
		} finally {
			vi.useRealTimers();
		}
	});

	it('brings an undone card back from the side it left by', async () => {
		const decisions = controller([row('a', 'change'), row('b', 'change')]);
		await decisions.decide('accept');
		await decisions.decide('undo');
		expect(decisions.returned).toEqual({ id: 'a', side: 'right' });
	});

	it.each(['accept', 'reject', 'undo', 'drop'] as const)(
		'says a %s was written only once the server has answered',
		async (action) => {
			let answer: (response: Response) => void = () => {};
			vi.stubGlobal(
				'fetch',
				vi.fn(
					(_url: string, init?: { body?: string }) =>
						new Promise<Response>((resolve) => {
							if (init?.body) answer = resolve;
						})
				)
			);
			const written: string[] = [];
			const card = action === 'drop' ? 'undrafted' : 'change';
			const decisions = new Decisions(
				[row('a', card, action === 'undo' ? { outcome: 'accepted' } : {}), row('b', card)],
				{
					universeSlug: () => 'world',
					locale: () => 'en',
					exitMs: () => 0,
					written: (done) => written.push(done)
				}
			);
			const done = decisions.decide(action);
			await new Promise((resolve) => setTimeout(resolve, 0));
			expect(written).toEqual([]);
			answer(Response.json({}));
			await done;
			expect(written).toEqual([action]);
		}
	);

	it('gives the keyboard back to the card a failed decision brings back', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => Response.json({ message: 'Already decided' }, { status: 409 }))
		);
		const focused: Array<string | null> = [];
		const decisions = new Decisions<DecisionRow>([row('a', 'change'), row('b', 'change')], {
			universeSlug: () => 'world',
			locale: () => 'en',
			exitMs: () => 0,
			focus: () => focused.push(decisions.currentId)
		});
		await decisions.decide('accept');
		expect(focused.at(-1)).toBe('a');
	});

	it('holds the end of the queue until the last decision is written', () => {
		expect(queueEnd(false, false)).toBe('open');
		expect(queueEnd(true, true)).toBe('saving');
		expect(queueEnd(true, false)).toBe('done');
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
