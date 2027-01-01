import { describe, expect, it } from 'vitest';
import { agreement, median, pictureUsable, retouchUsable, type RetouchVerdict } from './score.js';

const clean = { anatomy: false, lettering: false, signature: false, border: false };
const good: RetouchVerdict = { people: 4, style: 4, change: 3, untouched: 3, ...clean };

describe('what the judges add up to', () => {
	it('keeps a retouch only when both judges pass every question', () => {
		expect(retouchUsable([good, good])).toBe(true);
		expect(retouchUsable([good, { ...good, people: 2 }])).toBe(false);
		expect(retouchUsable([])).toBe(false);
	});

	it('counts a flaw when both judges see it, not when one does', () => {
		const picture = { style: 4, text: 4, ...clean };
		expect(pictureUsable([picture, { ...picture, lettering: true }])).toBe(true);
		expect(
			pictureUsable([
				{ ...picture, lettering: true },
				{ ...picture, lettering: true }
			])
		).toBe(false);
	});

	it('reads agreement past chance: two judges who say yes to everything have shown nothing', () => {
		expect(
			agreement([
				[4, 4],
				[3, 4]
			])
		).toEqual({ n: 2, exact: 0.5, close: 1, kappa: null });
		const split = agreement([
			[true, true],
			[false, false],
			[true, false],
			[false, false]
		]);
		expect(split.exact).toBe(0.75);
		expect(split.kappa).toBeCloseTo(0.5);
	});

	it('takes the median of an even count between the two middle values', () => {
		expect(median([9, 1, 5, 3])).toBe(4);
		expect(median([])).toBeNull();
	});
});
