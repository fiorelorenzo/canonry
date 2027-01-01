import { describe, expect, it } from 'vitest';
import { afterSaveRows, foundNothing, changeLater, readLater, stillAsked } from './after-save.ts';

const nothing = { names: [], touches: [], conflicts: [] };
const all = { names: [{ id: 'n' }], touches: [{ id: 't' }], conflicts: [{ id: 'c' }] };

describe('the rows under a saved entry', () => {
	it('stand in the order of what the GM waits for, and only those with something', () => {
		expect(afterSaveRows(all, new Set())).toEqual(['names', 'touches', 'conflicts']);
		expect(afterSaveRows({ ...all, names: [] }, new Set())).toEqual(['touches', 'conflicts']);
		expect(afterSaveRows(nothing, new Set())).toEqual([]);
	});

	it('keep their place once answered', () => {
		expect(afterSaveRows(nothing, new Set(), ['names', 'conflicts'])).toEqual([
			'names',
			'conflicts'
		]);
		// One that arrives later still takes its own place.
		expect(afterSaveRows({ ...nothing, touches: [{ id: 't' }] }, new Set(), ['conflicts'])).toEqual(
			['touches', 'conflicts']
		);
	});

	it('leave the page when sent to later, until something new arrives', () => {
		const later = new Set(['n', 't', 'c']);
		expect(afterSaveRows(all, later)).toEqual([]);
		const again = { ...all, names: [{ id: 'n' }, { id: 'n2' }] };
		expect(afterSaveRows(again, later)).toEqual(['names']);
		expect(stillAsked(again.names, later)).toEqual([{ id: 'n2' }]);
	});

	it('say "nothing" only for a save that was read and found nothing', () => {
		expect(foundNothing(nothing, false)).toBe(false);
		expect(foundNothing(nothing, true)).toBe(true);
		expect(foundNothing(all, true)).toBe(false);
	});

	it('remember what was sent to later, per person and entry, and merge two tabs', () => {
		const held = new Map<string, string>();
		const storage = {
			getItem: (k: string) => held.get(k) ?? null,
			setItem: (k: string, v: string) => void held.set(k, v),
			removeItem: (k: string) => void held.delete(k)
		};
		// Two tabs, each knowing only what it sent.
		changeLater(storage, 'me', 'entry', { add: ['a'] });
		expect([...changeLater(storage, 'me', 'entry', { add: ['b'] })]).toEqual(['a', 'b']);
		expect([...readLater(storage, 'me', 'entry')]).toEqual(['a', 'b']);
		expect(readLater(storage, 'you', 'entry').size).toBe(0);
		changeLater(storage, 'me', 'entry', { remove: ['a', 'b'] });
		expect(held.size).toBe(0);
	});
});
