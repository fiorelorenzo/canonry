/** LV6: what a swipe over the card may decide. */
import { describe, expect, it } from 'vitest';
import { Swipe, swipeable, swipeSide, swipeThreshold } from './swipe.ts';

const card = { waitingOnEntries: [], currentText: null, mention: null };
const pending = { card: 'change', outcome: 'pending' };

describe('swipeable', () => {
	it('offers no accept where the card has no accept button', () => {
		expect(swipeable(pending, card)).toEqual({ accept: true, reject: true });
		expect(swipeable(pending, { ...card, waitingOnEntries: ['Mira'] }).accept).toBe(false);
		expect(swipeable(pending, { ...card, currentText: 'moved on' }).accept).toBe(false);
		expect(swipeable(pending, { ...card, mention: { linked: false } }).accept).toBe(false);
		expect(swipeable({ ...pending, card: 'flag' }, null)).toEqual({ accept: false, reject: true });
	});

	it('decides nothing on a card that is not open, or still to be drafted', () => {
		for (const row of [
			{ ...pending, outcome: 'accepted' },
			{ ...pending, settled: true },
			{ ...pending, card: 'undrafted' }
		]) {
			expect(swipeable(row, card)).toEqual({ accept: false, reject: false });
		}
	});
});

describe('swipeSide', () => {
	const both = { accept: true, reject: true };

	it('decides only past the threshold, so dragging back cancels', () => {
		const far = swipeThreshold(360);
		expect(swipeSide(far, 360, both)).toBe('right');
		expect(swipeSide(-far, 360, both)).toBe('left');
		expect(swipeSide(far - 1, 360, both)).toBeNull();
		expect(swipeSide(0, 360, both)).toBeNull();
	});

	it('does not decide a side the card does not offer', () => {
		expect(swipeSide(300, 360, { accept: false, reject: true })).toBeNull();
	});
});

describe('Swipe', () => {
	const both = { accept: true, reject: true };
	const dragged = () => {
		const swipe = new Swipe();
		swipe.down('a', 1, 0, 0);
		swipe.move('a', 1, 200, 0);
		return swipe;
	};

	it('decides the card it began on', () => {
		expect(dragged().up('a', 1, 200, 360, both)).toBe('right');
	});

	it('never decides the card that took its place under the finger', () => {
		const swipe = dragged();
		expect(swipe.move('b', 1, 220, 0)).toBeNull();
		expect(swipe.up('b', 1, 220, 360, both)).toBeNull();
	});

	it('leaves a scroll alone', () => {
		const swipe = new Swipe();
		swipe.down('a', 1, 0, 0);
		expect(swipe.move('a', 1, 5, 40)).toBeNull();
		expect(swipe.up('a', 1, 200, 360, both)).toBeNull();
	});
});
