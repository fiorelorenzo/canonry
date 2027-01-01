import { describe, expect, it } from 'vitest';
import { en } from '#lib/i18n/en.ts';
import { it as italian } from '#lib/i18n/it.ts';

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
