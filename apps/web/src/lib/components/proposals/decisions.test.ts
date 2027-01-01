/**
 * The one decision controller of the queue and the pane (RD8): what a key or a button may ask
 * for, by what is in view. Guardrail 1: one request per decision, and none for a card that
 * cannot be read.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { messages } from '#lib/i18n/index.ts';
import type { EntryLink } from '#lib/server/entry-links.ts';
import { Decisions, linkOnKey, queueEnd, SETTLE_MS, type DecisionRow } from './decisions.svelte.ts';
import { tickedChanges, ticksClash } from './queue.js';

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

	it('shows the rest of a card not read to its end instead of accepting it (LOR-2274)', async () => {
		const decisions = controller([row('a', 'change'), row('b', 'change')]);
		const show = vi.fn();
		decisions.cut = { id: 'a', show };
		await decisions.decide('accept');
		await decisions.decide('sameAs', { sameAsId: 'x' });
		expect(posted).toEqual([]);
		expect(show).toHaveBeenCalledTimes(2);
		decisions.cut = null;
		await decisions.decide('accept');
		expect(posted.map((one) => one.action)).toEqual(['accept']);
	});

	it('accepts without the pictures unticked on that card alone (LOR-2259)', async () => {
		const sent: unknown[] = [];
		vi.mocked(fetch).mockImplementation(async (_, init) => {
			if (init?.body) sent.push(JSON.parse(init.body as string));
			return Response.json({ pending: 0, savePlanRunning: false });
		});
		const decisions = controller([row('a', 'change'), row('b', 'change')]);
		decisions.picturesOff.add(linkOnKey('a', 'face'));
		decisions.picturesOff.add(linkOnKey('b', 'map'));
		await decisions.decide('accept');
		expect(sent).toEqual([{ action: 'accept', leftPictures: ['face'] }]);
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

	it('takes the card’s keys from a tick box, and none from where text is typed', async () => {
		const decisions = controller([row('a', 'change'), row('b', 'change')]);
		const press = (type: string) =>
			decisions.onKeydown({
				key: 'a',
				ctrlKey: false,
				metaKey: false,
				shiftKey: false,
				altKey: false,
				repeat: false,
				target: { tagName: 'INPUT', type, closest: () => null },
				preventDefault: () => {}
			} as unknown as KeyboardEvent);
		press('text');
		expect(posted).toEqual([]);
		press('checkbox');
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
		expect(posted).toEqual([
			{ url: '/w/world/review/f', action: 'reject' },
			{ url: '/w/world/review/f', action: 'undo' }
		]);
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

	const link = (id: string, extra: Partial<EntryLink> = {}): EntryLink => ({
		key: id,
		id,
		type: null,
		from: 'a',
		label: 'knows',
		to: 'c',
		fromEnd: 'a',
		toEnd: 'c',
		waitingFor: null,
		version: 0,
		inverse: null,
		kinds: null,
		traits: [],
		rationale: '',
		isFrom: true,
		otherKind: null,
		evidence: [],
		caveat: null,
		...extra
	});

	/** Answers each request with what `reply` says for it, recording it. */
	const answers = (reply: (url: string, action: string) => Response | undefined) =>
		vi.stubGlobal(
			'fetch',
			vi.fn(async (url: string, init?: { body?: string }) => {
				if (!init?.body) return Response.json({ pending: 0, savePlanRunning: false });
				const { action } = JSON.parse(init.body);
				posted.push({ url, action });
				return reply(url, action) ?? Response.json({});
			})
		);

	it('takes back every decision of the page, newest first, however long ago', async () => {
		vi.useFakeTimers();
		try {
			const decisions = controller([row('a', 'change'), row('b', 'change'), row('c', 'change')]);
			await decisions.decide('reject');
			await decisions.decide('accept');
			await vi.advanceTimersByTimeAsync(600_000);
			decisions.select('c');

			await decisions.undoLast();
			await decisions.undoLast();

			expect(posted.slice(2)).toEqual([
				{ url: '/w/world/review/b', action: 'undo' },
				{ url: '/w/world/review/a', action: 'undo' }
			]);
			expect(decisions.rows.map((one) => one.outcome)).toEqual(['pending', 'pending', 'pending']);
			expect(decisions.last).toBeNull();
		} finally {
			vi.useRealTimers();
		}
	});

	it('starts a link ticked when it quotes the sentence that says it, until the GM says otherwise', () => {
		const quoted = link('l', {
			evidence: [{ quote: 'a knows c', reason: { kind: 'importExtracted', path: 'a.md' } }]
		});
		const decisions = controller([row('a', 'change')]);

		const on = (one: EntryLink, all: EntryLink[] = [one]) => decisions.linkOn('a', one, all);
		expect(on(quoted)).toBe(true);
		expect(on(link('bare'))).toBe(false);
		expect(on({ ...quoted, waitingFor: 'c' })).toBe(false);
		expect(on({ ...quoted, caveat: 'sourceUnchecked' })).toBe(false);
		decisions.linkChoices.set(linkOnKey('a', 'l'), false);
		expect(on(quoted)).toBe(false);
	});

	it('ticks a link two pages state once for its one row', () => {
		const bare = link('bare');
		const quoted = link('quoted', {
			evidence: [{ quote: 'a knows c', reason: { kind: 'importExtracted', path: 'a.md' } }]
		});
		const decisions = controller([row('a', 'change')]);
		const both = [bare, quoted];

		expect(both.map((one) => decisions.linkOn('a', one, both))).toEqual([true, true]);
		decisions.linkChoices.set(linkOnKey('a', 'bare'), false);
		expect(both.map((one) => decisions.linkOn('a', one, both))).toEqual([false, false]);
	});

	it('adds only the links turned on, after the entry, and takes them back first', async () => {
		const typed = link('t', { type: 'new', to: 'd', fromEnd: 'a', toEnd: 'd' });
		answers((url) =>
			url.endsWith('/t')
				? Response.json({ queued: [{ id: 'q', fromEnd: 'a', toEnd: 'd' }] })
				: undefined
		);
		const decisions = new Decisions(
			[row('a', 'change'), row('l', 'change', { outcome: 'pending' })],
			{
				universeSlug: () => 'world',
				locale: () => 'en',
				chosen: () => [link('l'), typed]
			}
		);

		await decisions.decide('accept');

		expect(posted.map((one) => one.url)).toEqual(
			['a', 'l', 't', 'q'].map((id) => `/w/world/review/${id}`)
		);
		expect(decisions.last).toMatchObject({ added: 2 });
		expect(decisions.rows.find((one) => one.id === 'l')!.outcome).toBe('accepted');

		posted.length = 0;
		await decisions.decide('undo');
		expect(posted).toEqual(
			['q', 't', 'l', 'a'].map((id) => ({ url: `/w/world/review/${id}`, action: 'undo' }))
		);
	});

	it('takes the links that fall with a rejected entry off the list, and brings them back', async () => {
		answers((url, action) => (action === 'reject' ? Response.json({ dropped: ['l'] }) : undefined));
		const decisions = controller([
			row('a', 'change'),
			row('l', 'change', { kind: 'relation', within: ['a'] }),
			row('b', 'change')
		]);

		await decisions.decide('reject');

		expect(decisions.rows.find((one) => one.id === 'l')!.outcome).toBe('superseded');
		expect(decisions.currentId).toBe('b');
		expect(decisions.last).toMatchObject({ fallen: ['l'] });
		await decisions.decide('undo');
		expect(decisions.rows.map((one) => one.outcome)).toEqual(['pending', 'pending', 'pending']);
	});

	it('says a server failure in its own words, never the status line', async () => {
		answers(() => Response.json({ message: 'Internal Error' }, { status: 500 }));
		const decisions = new Decisions([row('a', 'change')], {
			universeSlug: () => 'world',
			locale: () => 'it'
		});

		await decisions.decide('accept');

		expect(decisions.failure).toBe(messages('it').proposals.queue.serverError);
	});

	it('decides nothing on the card being rewritten', async () => {
		const decisions = controller([row('a', 'change')]);
		decisions.startEdit('a', { body: 'Drafted.' });

		await decisions.decide('accept');
		await decisions.decide('reject');

		expect(posted).toEqual([]);
		decisions.cancelEdit();
		await decisions.decide('accept');
		expect(posted).toHaveLength(1);
	});

	it('says a removal as a removal, and can take it back', async () => {
		const decisions = controller([row('m', 'mention')]);

		await decisions.decide('removeSentences');

		expect(decisions.last).toMatchObject({
			outcome: 'removed',
			steps: [{ id: 'm', undoing: 'accepted' }]
		});
	});

	it('brings back every candidate one drop took off', async () => {
		answers((_url, action) => (action === 'drop' ? Response.json({ ids: ['u', 'v'] }) : undefined));
		const decisions = controller([row('u', 'undrafted')]);

		await decisions.decide('drop');
		posted.length = 0;
		await decisions.decide('undo');

		expect(posted).toEqual(
			['v', 'u'].map((id) => ({ url: `/w/world/review/${id}`, action: 'undo' }))
		);
	});

	it('counts only the links it added', async () => {
		answers((url) => (url.endsWith('/t') ? Response.json({}) : undefined));
		const decisions = new Decisions([row('a', 'change')], {
			universeSlug: () => 'world',
			locale: () => 'en',
			chosen: () => [link('t', { type: 'new' })]
		});

		await decisions.decide('accept');

		expect(decisions.last).toMatchObject({ added: 0 });
	});

	it('sends the card it started from with an edit, and only-you with a link', async () => {
		const bodies: Record<string, unknown>[] = [];
		vi.stubGlobal(
			'fetch',
			vi.fn(async (_url: string, init?: { body?: string }) => {
				if (init?.body) bodies.push(JSON.parse(init.body));
				return Response.json({});
			})
		);
		const decisions = new Decisions([row('a', 'change')], {
			universeSlug: () => 'world',
			locale: () => 'en',
			chosen: () => [link('l')]
		});
		decisions.onlyYou.add('l');
		await decisions.decide('accept');
		await decisions.edit('a', { body: 'x', version: 3 });

		expect(bodies[1]).toMatchObject({ action: 'accept', onlyYou: true });
		expect(bodies[2]).toMatchObject({ action: 'edit', version: 3 });
	});

	it('keeps the words of an edit the card has moved past, beside what it says now', async () => {
		answers(() => Response.json({ message: 'changed', cardChanged: true }, { status: 409 }));
		const decisions = new Decisions([row('a', 'change')], {
			universeSlug: () => 'world',
			locale: () => 'en',
			changed: async () => ({ type: 'change', editable: { body: 'Newer.', version: 2 } }) as never
		});
		decisions.startEdit('a', { body: 'Mine.', version: 1 });

		await decisions.edit('a', decisions.drafts.get('a')!);

		expect(decisions.drafts.get('a')).toMatchObject({ body: 'Mine.', newer: 'Newer.', version: 2 });
		expect(decisions.failure).toBeNull();
	});

	it('accepts each ticked change of a card by its own request, and undoes them together', async () => {
		const decisions = new Decisions(
			[row('a', 'change'), row('b', 'change', { within: ['a'] }), row('z', 'change')],
			{
				universeSlug: () => 'world',
				locale: () => 'en',
				ticked: (current) =>
					current.id === 'a'
						? [
								{ id: 'a', version: 0 },
								{ id: 'c', version: 2 }
							]
						: null
			}
		);

		await decisions.decide('accept');

		expect(posted).toEqual([
			{ url: '/w/world/review/a', action: 'accept' },
			{ url: '/w/world/review/c', action: 'accept' }
		]);
		expect(decisions.last).toMatchObject({ id: 'a', changes: 2 });
		// What was not ticked stays, and is next.
		expect(decisions.rows.find((found) => found.id === 'b')?.outcome).toBe('pending');
		posted.length = 0;

		await decisions.undoLast();

		expect(posted.map((one) => [one.url.split('/').at(-1), one.action])).toEqual([
			['c', 'undo'],
			['a', 'undo']
		]);
	});
});

describe('tickedChanges', () => {
	const change = (id: string, clashes: string[] = [], currentText: string | null = null) => ({
		candidate: { id, currentText },
		clashes
	});

	it('ticks every change that can go with the ones before it, until the GM chooses', () => {
		const changes = [change('a'), change('b', ['a']), change('c', [], 'moved on')];

		expect(tickedChanges(changes, new Map())).toEqual(['a']);
		const other = tickedChanges(
			changes,
			new Map([
				['a', false],
				['c', true]
			])
		);
		expect(other).toEqual(['b']);
		expect(ticksClash(changes, ['a', 'b'])).toBe(true);
		expect(ticksClash(changes, other)).toBe(false);
	});
});
