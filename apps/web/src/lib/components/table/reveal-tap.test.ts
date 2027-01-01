import { describe, expect, it } from 'vitest';
import { revealTap } from './reveal-tap.js';

describe('the dock reveal of the place', () => {
	it('asks first where a mark would be shown, and then sends no yes to the rest', () => {
		expect(revealTap(false, ['She pays the wardens.'], 0)).toEqual({
			asks: true,
			confirmed: false
		});
		expect(revealTap(false, [], 0)).toEqual({ asks: false, confirmed: false });
		expect(revealTap(true, [], 0)).toEqual({ asks: true, confirmed: true });
		// Another name stays the GM's, and the tap says so before it reveals.
		expect(revealTap(false, [], 1)).toEqual({ asks: true, confirmed: false });
	});
});
