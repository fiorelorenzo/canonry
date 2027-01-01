/**
 * LOR-2253: what the table screen holds through a dead network and a replayed stream. A note
 * stays until the server has it, a search comes back, and history changes nothing.
 */
import { describe, expect, it } from 'vitest';
import { Network } from './network.svelte.ts';
import { NoteOutbox, noteTargets } from './note-outbox.svelte.ts';
import { messages } from '#lib/i18n/index.ts';
import { arrivalText, TableNews } from './table-news.svelte.ts';
import { TableSearch } from './table-search.svelte.ts';
import { reachable, tableWrite } from './table-write.ts';
import type { PinCard } from './types';

const unreachable = (() => Promise.reject(new TypeError('Failed to fetch'))) as typeof fetch;

function storage() {
	const kept = new Map<string, string>();
	return {
		getItem: (key: string) => kept.get(key) ?? null,
		setItem: (key: string, value: string) => void kept.set(key, value),
		removeItem: (key: string) => void kept.delete(key)
	};
}

const reason = { offline: 'no connection', refused: 'unknown reason' };

describe('a table note', () => {
	const typed = (store: ReturnType<typeof storage>) => {
		const outbox = new NoteOutbox('gm', 'reach', () => store);
		outbox.edit({ note: 'She owes us.', targetEntityId: 'rat', targetName: 'The Gilded Rat' });
		return outbox;
	};

	it('stays in the field and on the device when there is no network, and after a reload', async () => {
		const store = storage();
		const outbox = typed(store);

		const sent = await outbox.send((body) => tableWrite('/notes', body, unreachable), reason);

		expect(sent).toBe(false);
		expect(outbox.draft).toMatchObject({ note: 'She owes us.', failed: 'no connection' });
		const after = new NoteOutbox('gm', 'reach', () => store);
		expect(after.restore()).toBe(true);
		expect(after.draft).toMatchObject({ note: 'She owes us.', targetEntityId: 'rat' });
	});

	it('stays with the server’s own words when it is refused', async () => {
		const outbox = typed(storage());
		const refusing = (async () =>
			Response.json({ message: 'the note is empty' }, { status: 400 })) as typeof fetch;

		await outbox.send((body) => tableWrite('/notes', body, refusing), reason);

		expect(outbox.draft).toMatchObject({ note: 'She owes us.', failed: 'the note is empty' });
	});

	it('leaves the field and the device once the server has it', async () => {
		const store = storage();
		const outbox = typed(store);
		const taking = (async () => Response.json({ ok: true })) as typeof fetch;

		expect(await outbox.send((body) => tableWrite('/notes', body, taking), reason)).toBe(true);

		expect(outbox.draft.note).toBe('');
		expect(new NoteOutbox('gm', 'reach', () => store).restore()).toBe(false);
		expect(store.getItem('canonry:table-note:gm:reach')).toBeNull();
	});

	it('is not read by another account on the same device', async () => {
		const store = storage();
		const outbox = typed(store);
		await outbox.send((body) => tableWrite('/notes', body, unreachable), reason);

		const other = new NoteOutbox('player', 'reach', () => store);

		expect(other.restore()).toBe(false);
		expect(other.draft.note).toBe('');
	});

	it('keeps its entry when the form is opened again, and moves only when asked', () => {
		const ref = (id: string) => ({ id, name: id, slug: id });
		const outbox = typed(storage());

		outbox.about(null, ref('cairnmouth'));
		expect(outbox.draft.targetEntityId).toBe('rat');

		outbox.about(ref('aldric'), ref('cairnmouth'));
		expect(outbox.draft.targetEntityId).toBe('aldric');

		outbox.edit({ note: '' });
		outbox.about(null, ref('cairnmouth'));
		expect(outbox.draft.targetEntityId).toBe('cairnmouth');
	});

	it('goes again under the same id, and under another once its words change', async () => {
		const sent: string[] = [];
		const dropping = (async (_url: string, init: RequestInit) => {
			sent.push((JSON.parse(String(init.body)) as { clientId: string }).clientId);
			throw new TypeError('Failed to fetch');
		}) as typeof fetch;
		const store = storage();
		const outbox = typed(store);
		const send = (from: NoteOutbox) =>
			from.send((body) => tableWrite('/notes', body, dropping), reason);

		await send(outbox);
		const reloaded = new NoteOutbox('gm', 'reach', () => store);
		reloaded.restore();
		await send(reloaded);
		reloaded.edit({ note: 'She owes us twice.' });
		await send(reloaded);

		expect(sent[0]).toBeTruthy();
		expect(sent[1]).toBe(sent[0]);
		expect(sent[2]).not.toBe(sent[0]);
	});

	it('is about the place first, then this session, who is here and any entry', () => {
		const ref = (id: string) => ({ id, name: id, slug: id });
		const targets = noteTargets(
			ref('cairnmouth'),
			ref('session-3'),
			[ref('reach'), ref('aldric')],
			[ref('aldric'), ref('cairnmouth'), ref('winter')]
		);
		expect(targets.map((target) => target.id)).toEqual([
			'cairnmouth',
			'session-3',
			'reach',
			'aldric',
			'winter'
		]);
	});
});

describe('coming back online', () => {
	it('is believed only once the server answers', async () => {
		expect(await reachable(unreachable)).toBe(false);
		expect(await reachable((async () => new Response('ok')) as typeof fetch)).toBe(true);
	});
});

describe('the table search', () => {
	const found = (async () =>
		Response.json({
			lane: 'instant',
			hits: [{ id: 'a', slug: 'iselde', name: 'Iselde Wrenn', type: 'character' }],
			rules: []
		})) as typeof fetch;

	it('stops waiting without a network, and finds once it is back', async () => {
		const network = new Network();
		let answer = unreachable;
		const search = new TableSearch('offline-world', network, ((url: string) =>
			answer(url)) as typeof fetch);
		search.query = 'Iselde';

		await search.run();
		expect(search.loading).toBe(false);
		expect(search.dropped).toBe(true);
		expect(network.offline).toBe(true);

		answer = found;
		await search.run();
		expect(search.hits.map((hit) => ('name' in hit ? hit.name : ''))).toEqual(['Iselde Wrenn']);
		expect(network.offline).toBe(false);
	});

	it('keeps the words searched for, per world, for the way back', () => {
		const network = new Network();
		new TableSearch('kept-world', network, found).type('Corv');

		expect(new TableSearch('kept-world', network, found).query).toBe('Corv');
		expect(new TableSearch('another-world', network, found).query).toBe('');
	});
});

describe('the table’s news', () => {
	const pin = (entityId: string) =>
		({ entityId, name: entityId, revealed: false, partial: false, plot: [] }) as unknown as PinCard;
	const news = () =>
		new TableNews({
			pins: [pin('sennah')],
			context: {
				placeEntityId: 'rat',
				placeRevealed: false,
				placePartial: false,
				placeNamesHeld: 0,
				placePlot: []
			},
			arrivals: [],
			streamHead: 10
		});
	const reveal = (id: number) => ({
		id,
		type: 'reveal',
		data: { entityId: 'sennah', name: 'Mother Sennah' }
	});

	it('takes nothing from a replayed event: a reveal since taken back stays taken back', () => {
		const table = news();

		expect(table.apply(reveal(5))).toBeNull();
		expect(
			table.apply({
				id: 6,
				type: 'proposal',
				data: { proposalId: 'p0', via: 'quick-note', targetName: 'Aldric' }
			})
		).toBeNull();

		expect(table.pins[0]!.revealed).toBe(false);
		expect(table.arrivals).toEqual([]);
	});

	it('marks a live reveal and lists it once, and a proposal the load already had once', () => {
		const table = news();
		const note = {
			type: 'proposal',
			data: { proposalId: 'p1', via: 'quick-note', targetName: 'Aldric' }
		};

		table.apply(reveal(11));
		table.apply(reveal(12));
		table.apply({ id: 13, ...note });
		table.apply({ id: 14, ...note });

		expect(table.pins[0]!.revealed).toBe(true);
		expect(table.arrivals.map((arrival) => arrival.key)).toEqual(['proposal:p1', 'reveal:sennah']);
	});

	it('takes the closing count from the server', () => {
		expect(news().apply({ id: 11, type: 'session-ended', data: { waiting: 3 } })).toEqual({
			kind: 'ended',
			waiting: 3
		});
	});

	it('marks a note about an entry only the GM sees', () => {
		const table = news();
		table.apply({
			id: 11,
			type: 'proposal',
			data: { proposalId: 'p2', via: 'quick-note', targetName: 'Corvin', targetOnlyYou: true }
		});
		const t = messages('en').table;

		expect(arrivalText(table.arrivals[0]!, t)).toBe(t.arrivals.noteSaved(t.onlyYouNamed('Corvin')));
	});
});
