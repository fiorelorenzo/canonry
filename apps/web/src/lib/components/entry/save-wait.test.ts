import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SaveJob } from '#lib/server/jobs/store.ts';
import { watchSave, type SavedMark } from './save-wait.js';

const job = (revisionId: string, revisionAt: number, state: SaveJob['state']): SaveJob => ({
	revisionId,
	revisionAt,
	state
});

describe('waiting for the read of a save', () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	const settler = () => vi.fn<(job: SaveJob) => Promise<void>>(async () => {});
	function watch(saved: SavedMark | null, read: () => Promise<SaveJob | null>) {
		const settle = settler();
		const stop = watchSave({ saved, read, settle, gaveUp: () => {} });
		return { settle, stop };
	}
	const answering = (...answers: (SaveJob | null)[]) =>
		vi.fn(async () => (answers.length > 1 ? answers.shift()! : answers[0]!));
	const aWhile = () => vi.advanceTimersByTimeAsync(60_000);

	it('ends on a job that had finished before the first question', async () => {
		const read = answering(job('r1', 10, 'done'));
		const { settle } = watch({ revisionId: 'r1', at: 10 }, read);
		await aWhile();
		expect(settle.mock.calls).toEqual([[job('r1', 10, 'done')]]);
		expect(read).toHaveBeenCalledTimes(1);
	});

	it('does not take the first save’s job for the second’s', async () => {
		const read = answering(
			job('r1', 10, 'done'),
			job('r1', 10, 'done'),
			job('r2', 20, 'running'),
			job('r2', 20, 'done')
		);
		const { settle } = watch({ revisionId: 'r2', at: 20 }, read);
		await aWhile();
		expect(settle.mock.calls).toEqual([[job('r2', 20, 'done')]]);
	});

	it('ends when a later save took this one’s place, whose revision is never this page’s', async () => {
		const { settle } = watch({ revisionId: 'r1', at: 10 }, answering(job('r2', 20, 'done')));
		await aWhile();
		expect(settle.mock.calls).toEqual([[job('r2', 20, 'done')]]);
	});

	it('asks one question at a time, so a late answer cannot overtake', async () => {
		const answer = Promise.withResolvers<SaveJob>();
		const read = vi.fn(() => answer.promise);
		const { settle } = watch({ revisionId: 'r1', at: 10 }, read);
		await aWhile();
		expect(read).toHaveBeenCalledTimes(1);
		answer.resolve(job('r1', 10, 'done'));
		await aWhile();
		expect(settle).toHaveBeenCalledTimes(1);
	});

	it('asks again after a question or a reload that failed', async () => {
		const read = vi.fn(async () => job('r1', 10, 'done'));
		read.mockRejectedValueOnce(new Error('offline'));
		const settle = settler();
		settle.mockRejectedValueOnce(new Error('reload failed'));
		watchSave({ saved: { revisionId: 'r1', at: 10 }, read, settle, gaveUp: () => {} });
		await aWhile();
		expect(settle).toHaveBeenCalledTimes(2);
		expect(read).toHaveBeenCalledTimes(3);
	});

	it('ignores an answer that lands after it was stopped', async () => {
		const answer = Promise.withResolvers<SaveJob>();
		const { settle, stop } = watch(null, () => answer.promise);
		await aWhile();
		stop();
		answer.resolve(job('r1', 10, 'done'));
		await aWhile();
		expect(settle).not.toHaveBeenCalled();
	});
});
