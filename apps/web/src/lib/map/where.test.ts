import { claimHoldsAt } from '@canonry/db/schema';
import { atSession, type MapData } from '@canonry/map';
import { describe, expect, it } from 'vitest';
import { whereOf } from './where.ts';

describe('which predicates say where something is (LOR-2235)', () => {
	it('are the two shipped ones, never a GM’s own of the same key', () => {
		expect(whereOf('located_in', true)).toBe('at');
		expect(whereOf('part_of', true)).toBe('within');
		expect(whereOf('located_in', false)).toBeUndefined();
		expect(whereOf('lives_in', true)).toBeUndefined();
	});
});

describe('a link holds at a session on the map as it does in the database', () => {
	it('agrees for every start, end and session', () => {
		const bounds = [null, 1, 2, 3];
		for (const from of bounds) {
			for (const to of bounds) {
				const map = { links: [{ from, to }] } as MapData;
				for (const session of [null, 1, 2, 3, 4]) {
					expect([from, to, session, atSession(map, session).link(0)]).toEqual([
						from,
						to,
						session,
						claimHoldsAt({ validFrom: from, validTo: to }, session)
					]);
				}
			}
		}
	});
});
