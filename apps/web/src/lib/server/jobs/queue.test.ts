import { afterEach, describe, expect, it, vi } from 'vitest';
import { DurableJobPoller } from './queue.ts';

describe('DurableJobPoller', () => {
	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	it('goes on after the store was unreachable, asking less often while it is', async () => {
		vi.useFakeTimers();
		const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
		const ran: string[] = [];
		const asked: number[] = [];
		let away = true;
		let waiting: string | null = 'after the outage';
		const poller = new DurableJobPoller<string>(
			{ pollIntervalMs: 100, maxConcurrent: 1 },
			{
				claimNext: async () => {
					asked.push(Date.now());
					if (away) throw new Error('CONNECTION_ENDED');
					const row = waiting;
					waiting = null;
					return row;
				},
				run: async (row) => {
					ran.push(row);
				}
			}
		);

		poller.start();
		await vi.advanceTimersByTimeAsync(30_000);
		const gaps = asked.slice(1).map((at, i) => at - asked[i]!);
		expect(gaps.slice(0, 7)).toEqual([200, 400, 800, 1600, 3200, 5000, 5000]);
		expect(logged).toHaveBeenCalledTimes(asked.length);

		away = false;
		await vi.advanceTimersByTimeAsync(5_000);
		expect(ran).toEqual(['after the outage']);

		// Reached again, it asks at its own pace.
		const before = asked.length;
		await vi.advanceTimersByTimeAsync(1_000);
		expect(asked.length - before).toBe(10);

		const stopped = poller.stop();
		await vi.advanceTimersByTimeAsync(100);
		await stopped;
	});
});
