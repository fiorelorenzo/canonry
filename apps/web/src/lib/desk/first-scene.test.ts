/** LOR-2288: when the first desk asks, and what it offers. */
import { describe, expect, it } from 'vitest';
import type { Action } from './evening.ts';
import { firstAsked, isFirstDesk } from './first-scene.ts';
import { indexWorld, type DeskEntry } from './world.ts';

const entry = (id: string, kind: string, players: DeskEntry['players'] = 'none'): DeskEntry => ({
	id,
	slug: id,
	name: id,
	aliases: [],
	kind,
	type: kind,
	onlyYou: false,
	body: '',
	coverId: null,
	players,
	playersName: players === 'none' ? null : id,
	playersText: null,
	ordinal: null
});

const index = indexWorld({
	entries: [
		entry('Inn', 'place', 'whole'),
		entry('Pier', 'place'),
		entry('Mara', 'character'),
		entry('Orlo', 'character', 'whole'),
		entry('Night', 'session')
	],
	ties: [],
	rules: [],
	sounds: []
});

const base = { evening: 'e', at: '' };
const start: Action = {
	...base,
	id: 's',
	kind: 'start',
	sessionId: null,
	placeId: null,
	present: []
};
const came: Action = { ...base, id: 'h', kind: 'here', entityId: 'Mara', present: true };
const noted: Action = { ...base, id: 'n', kind: 'note', text: 'x', aboutId: null };

const ids = (list: { id: string }[]) => list.map((one) => one.id);

describe('the first desk', () => {
	it('asks while a session begun with nothing is still being set up', () => {
		expect(isFirstDesk([start], { placeId: null, people: 0 })).toBe(true);
		expect(isFirstDesk([start, came], { placeId: 'Inn', people: 1 })).toBe(true);
		expect(isFirstDesk([start, came, noted], { placeId: 'Inn', people: 1 })).toBe(false);
		expect(isFirstDesk([{ ...start, placeId: 'Inn' }], { placeId: 'Inn', people: 0 })).toBe(false);
		expect(isFirstDesk([{ ...start, placeId: 'Inn' }, noted], { placeId: null, people: 0 })).toBe(
			true
		);
	});

	it('offers the last session’s first, drops who is there, and on a covered screen the known', () => {
		const all = firstAsked(index, { safe: false, present: [], recent: ['Pier', 'Orlo'] });
		expect([ids(all.places), ids(all.people)]).toEqual([
			['Pier', 'Inn'],
			['Orlo', 'Mara']
		]);
		expect(ids(firstAsked(index, { safe: false, present: ['Mara'], recent: [] }).people)).toEqual([
			'Orlo'
		]);
		const covered = firstAsked(index, { safe: true, present: [], recent: [] });
		expect([ids(covered.places), ids(covered.people)]).toEqual([['Inn'], ['Orlo']]);
	});
});
