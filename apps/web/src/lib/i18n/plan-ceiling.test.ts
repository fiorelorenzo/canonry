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

	// The note above the plans says it, and it depends on the operator's switch (LOR-1695).
	it("leaves the GM's own keys to the page's note", () => {
		for (const locale of ['en', 'it'] as const) {
			const paid = messages(locale).settings.billing.planCeiling(false, 5000, 600);
			expect(paid).not.toMatch(/Replicate|ElevenLabs/);
		}
	});
});
