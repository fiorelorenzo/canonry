/** LV6: the map never draws another card's picture beside the one in view. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HELD_MS, MapHold } from './map-hold.ts';

describe('MapHold', () => {
	beforeEach(() => void vi.useFakeTimers());
	afterEach(() => void vi.useRealTimers());

	const shown: Array<string | null> = [];
	const hold = () => {
		shown.length = 0;
		return new MapHold<{ id: string }>((drawn) => shown.push(drawn?.id ?? null));
	};
	const no = () => false;
	const yes = () => true;

	it('keeps the decided picture a moment before the next one', () => {
		const map = hold();
		map.view('a', { id: 'a' }, no);
		map.view('b', { id: 'b' }, yes);
		expect(shown).toEqual(['a']);
		vi.advanceTimersByTime(HELD_MS);
		expect(shown).toEqual(['a', 'b']);
	});

	it('drops the next picture when its card is no longer in view, as after a failed write', () => {
		const map = hold();
		map.view('a', { id: 'a' }, no);
		map.view('b', { id: 'b' }, yes);
		map.view('a', { id: 'a' }, no);
		vi.advanceTimersByTime(HELD_MS * 2);
		expect(shown.at(-1)).toBe('a');
	});
});
