/** LOR-2283: an evening replayed from what was done in it, and what undo takes back. */
import { describe, expect, it } from 'vitest';
import { lastUndoable, reduce, type Action, type Deed } from './evening.ts';

let n = 0;
const did = (deed: Deed): Action =>
	({ ...deed, id: `a${++n}`, evening: 'e', at: '2027-01-01T20:00:00.000Z' }) as Action;

describe('an evening replayed', () => {
	it('moves the party, keeps who was there and takes back what is undone', () => {
		const start = did({ kind: 'start', sessionId: 's', placeId: 'rat', present: ['sennah'] });
		const move = did({ kind: 'place', placeId: 'docks', present: ['corvin'] });
		const added = did({ kind: 'here', entityId: 'aldric', present: true });
		const state = reduce([start, move, added]);
		expect(state.placeId).toBe('docks');
		expect(state.previousPlaceId).toBe('rat');
		expect(state.present).toEqual(['corvin', 'aldric']);
		expect(state.appeared).toEqual(['sennah', 'corvin', 'aldric']);

		const back = reduce([start, move, added, did({ kind: 'undo', of: move.id })]);
		expect(back.placeId).toBe('rat');
		expect(back.present).toEqual(['sennah', 'aldric']);
	});

	it('sorts the turns, adds to them and keeps whose turn it is', () => {
		const set = did({
			kind: 'turns',
			order: [
				{ name: 'Mara', score: 12 },
				{ name: 'Iselde', score: 17 }
			]
		});
		const state = reduce([
			set,
			did({ kind: 'next' }),
			did({ kind: 'turns', order: [{ name: 'Corvin', score: 20 }] })
		]);
		expect(state.turns!.order.map((one) => one.name)).toEqual(['Corvin', 'Iselde', 'Mara']);
		expect(state.turns!.order[state.turns!.at].name).toBe('Mara');
	});

	it('undoes the last thing done that can be, and neither hiding nor closing', () => {
		const note = did({ kind: 'note', text: 'x', aboutId: null });
		const state = reduce([note, did({ kind: 'hide', entityId: 'a' }), did({ kind: 'close' })]);
		expect(lastUndoable(state)?.id).toBe(note.id);
	});
});
