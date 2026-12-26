/**
 * LOR-1598: how far an import is, and when its page stops asking. A document a ceiling or a
 * cancel stopped was not read, and an answer that will not change (signed out, gone) ends the
 * polling.
 */
import { describe, expect, it, vi } from 'vitest';
import { pollEvery, pollNext } from '#lib/components/onboarding/poll.ts';
import { documentsSettled } from './onboarding.ts';

describe('documentsSettled', () => {
	it('counts the documents that were read, not the ones that stopped', () => {
		const documents = Object.fromEntries(
			['finished', 'skipped_unchanged', 'running', 'stopped_at_ceiling', 'cancelled', 'failed'].map(
				(status) => [status, { status }]
			)
		);
		expect(documentsSettled({ documents })).toBe(2);
		expect(documentsSettled(null)).toBe(0);
	});
});

describe('pollEvery', () => {
	it('asks again only after the last answer, until stopped', async () => {
		vi.useFakeTimers();
		try {
			let answer = () => {};
			const ask = vi.fn(() => new Promise<void>((resolve) => (answer = resolve)));
			const stop = pollEvery(1000, ask);
			await vi.advanceTimersByTimeAsync(5000);
			expect(ask).toHaveBeenCalledTimes(1);
			answer();
			await vi.advanceTimersByTimeAsync(1000);
			expect(ask).toHaveBeenCalledTimes(2);
			stop();
			answer();
			await vi.advanceTimersByTimeAsync(5000);
			expect(ask).toHaveBeenCalledTimes(2);
		} finally {
			vi.useRealTimers();
		}
	});
});

describe('pollNext', () => {
	it('keeps asking through a network or server failure and stops at a refusal', () => {
		expect(pollNext(200)).toBe('read');
		expect(pollNext(null)).toBe('retry');
		expect(pollNext(502)).toBe('retry');
		expect(pollNext(401)).toBe('stop');
		expect(pollNext(404)).toBe('stop');
	});
});
