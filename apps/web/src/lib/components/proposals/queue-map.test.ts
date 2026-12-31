/** LV6: the map beside a card shows only what the decision makes true. */
import { describe, expect, it } from 'vitest';
import { cardMap } from './queue-map.ts';

const tie = {
	predicate: 'member',
	a: 0,
	b: 1,
	style: 'written' as const,
	byModel: false,
	read: false,
	words: ''
};
const entry = (id: string) => ({ id, slug: id, name: id, type: 'character' });
const around = (ends: boolean, links = ends ? [tie] : []) => ({
	entries: [entry('mira'), entry('ledger')],
	links,
	proposed: { from: 'mira', to: 'ledger', predicate: 'member', ends }
});
const styles = (value: ReturnType<typeof cardMap>) => value.links.map((link) => link.style);

describe('cardMap', () => {
	it('draws a proposed link dashed while pending, solid once accepted, gone otherwise', () => {
		expect(styles(cardMap(around(false), 'pending', true))).toEqual(['proposed']);
		expect(styles(cardMap(around(false), 'accepted', true))).toEqual(['written']);
		expect(styles(cardMap(around(false), 'rejected', true))).toEqual([]);
		expect(styles(cardMap(around(false), 'superseded', true))).toEqual([]);
	});

	it('keeps a tie that is proposed to end until that is accepted', () => {
		expect(styles(cardMap(around(true), 'pending', true))).toEqual(['written']);
		expect(styles(cardMap(around(true), 'rejected', true))).toEqual(['written']);
		expect(styles(cardMap(around(true), 'accepted', true))).toEqual([]);
	});

	it('ends only the link of that predicate', () => {
		const two = around(true, [tie, { ...tie, predicate: 'lives-in' }]);
		expect(cardMap(two, 'accepted', true).links).toHaveLength(1);
	});

	it('does not draw an accepted link twice when the card was read again', () => {
		expect(cardMap(around(false, [tie]), 'accepted', true).links).toHaveLength(1);
	});
});
