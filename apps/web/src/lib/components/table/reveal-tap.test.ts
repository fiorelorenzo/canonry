import { describe, expect, it } from 'vitest';
import { en } from '#lib/i18n/en.ts';
import { it as italian } from '#lib/i18n/it.ts';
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

describe('LOR-2085: leaving marked sentences in the open', () => {
	it('speaks of one sentence as one', () => {
		expect([italian.plot.show(1), italian.plot.show(2)]).toEqual([
			'Lasciala nel testo aperto',
			'Lasciale nel testo aperto'
		]);
		expect([en.plot.show(1), en.plot.show(2)]).toEqual([
			'Leave it in the open',
			'Leave them in the open'
		]);
	});
});
