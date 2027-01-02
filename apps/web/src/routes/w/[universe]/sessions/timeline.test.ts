/** LOR-2287: every session stands in one place of the sessions page. */
import type { SessionOrdinalRow } from '@canonry/db';
import { describe, expect, it } from 'vitest';
import { timelineOf } from './timeline.js';

const session = (ordinal: number): SessionOrdinalRow => ({
	id: `s${ordinal}`,
	slug: `s${ordinal}`,
	name: `Sessione ${ordinal}`,
	ordinal
});
const all = [1, 2, 3, 4, 5].map(session);
const ids = (rows: readonly SessionOrdinalRow[]) => rows.map((row) => row.id);

describe('where a session stands', () => {
	it('is the card, still to come or played, and never two of them', () => {
		// Two was played and one before it never marked: it is behind, not ahead.
		const { card, upcoming, past } = timelineOf(all, new Set(['s2']), 's3');
		expect(card?.id).toBe('s3');
		expect(ids(upcoming)).toEqual(['s4', 's5']);
		expect(ids(past)).toEqual(['s2', 's1']);
	});

	it('keeps the one being played out of the lists, whatever its number', () => {
		const { card, upcoming, past } = timelineOf(all, new Set(['s1', 's3']), 's1');
		expect(card?.id).toBe('s1');
		expect(ids(upcoming)).toEqual(['s4', 's5']);
		expect(ids(past)).toEqual(['s3', 's2']);
	});

	it('is all still to come before anything was played', () => {
		expect(ids(timelineOf(all, new Set(), 's1').upcoming)).toEqual(['s2', 's3', 's4', 's5']);
	});
});
