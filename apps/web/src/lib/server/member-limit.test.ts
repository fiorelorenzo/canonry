import { describe, expect, it } from 'vitest';
import { MEMBER_LIMITS, memberMay } from './member-limit.ts';

describe('memberMay (LOR-1972)', () => {
	it('lets a minute of fast typing at the table through, a search per character', () => {
		// Eight characters a second, each gap longer than the field's 120 ms pause.
		for (let i = 0; i < 8 * 60; i += 1) {
			expect(memberMay('tableSearch', 'typist', 5_000_000 + i * 125)).toBe(true);
		}
	});

	it('refuses a member past the limit until the window moves, and nobody else', () => {
		const now = 1_000_000;
		for (let i = 0; i < MEMBER_LIMITS.tableSearch; i += 1) {
			expect(memberMay('tableSearch', 'gm', now)).toBe(true);
		}
		expect(memberMay('tableSearch', 'gm', now + 1)).toBe(false);
		expect(memberMay('tableSearch', 'another-gm', now + 1)).toBe(true);
		expect(memberMay('tableSearch', 'gm', now + 60_000)).toBe(true);
	});
});
