/** LOR-1725: what a plan is said to give, in both languages, from the catalogue's own numbers. */
import { describe, expect, it } from 'vitest';
import { messages } from './index.ts';

describe('a plan in words', () => {
	it('states the credits in the reader\'s own numerals, and never "unlimited"', () => {
		expect(messages('en').settings.billing.planCeiling(false, 5000, 600)).toContain('5,000');
		const it = messages('it').settings.billing.planCeiling(false, 5000, 600);
		expect(it).toContain('5.000');
		expect(it).not.toMatch(/credit[s ]|unlimited|illimitat/i);
	});

	it("promises a key of the GM's own for images and sound only", () => {
		for (const locale of ['en', 'it'] as const) {
			const paid = messages(locale).settings.billing.planCeiling(false, 5000, 600);
			expect(paid).toContain('Replicate');
			expect(paid).toMatch(/images and sound only|solo immagini e suoni/);
		}
	});
});
