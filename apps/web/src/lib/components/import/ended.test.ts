import { describe, expect, it } from 'vitest';
import { importNews } from './ended.ts';

const finished = { jobId: 'j1', state: 'finished', pending: 25 } as const;
const stopped = { jobId: 'j1', state: 'stopped' } as const;

describe('an import that ended is said once', () => {
	it('is news the first time it is seen ended, and not again', () => {
		expect(importNews(finished, null)).toBe('j1:finished');
		expect(importNews(finished, 'j1:finished')).toBeNull();
	});

	it('is news again when a stopped one goes on to finish', () => {
		expect(importNews(stopped, null)).toBe('j1:stopped');
		expect(importNews(finished, 'j1:stopped')).toBe('j1:finished');
	});

	it('is nothing while it runs, or with no import', () => {
		expect(importNews({ jobId: 'j1', state: 'running', read: 1, total: 3 }, null)).toBeNull();
		expect(importNews({ jobId: 'j1', state: 'queued' }, null)).toBeNull();
		expect(importNews(null, null)).toBeNull();
	});
});
