/**
 * LOR-1600: a page calls an event news when its id is above the one it loaded at, so ids have
 * to keep rising across a server restart.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
	vi.useRealTimers();
});

describe('table stream ids', () => {
	it('keeps rising after a restart', async () => {
		vi.useFakeTimers();
		const before = await import('./table-stream.ts');
		before.publishTableEvent('universe', 'context', {});
		const last = before.publishTableEvent('universe', 'context', {}).id;

		vi.advanceTimersByTime(5_000);
		vi.resetModules();
		const after = await import('./table-stream.ts');
		expect(after.publishTableEvent('universe', 'context', {}).id).toBeGreaterThan(last);
	});
});
