/** LOR-2286: a delete that still offers Undo is not lost with the page, the session or the
 * connection. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetDelete, sendWaitingDeletes, waitDelete, waitingDeletes } from './pending-deletes.ts';

const store = new Map<string, string>();

beforeEach(() => {
	vi.stubGlobal('localStorage', {
		getItem: (key: string) => store.get(key) ?? null,
		setItem: (key: string, value: string) => void store.set(key, value)
	});
});
afterEach(() => {
	store.clear();
	vi.unstubAllGlobals();
});

const answering = (status: number) =>
	vi.fn<typeof fetch>(async () => new Response(null, { status }));

describe('deletes that wait for their Undo to go', () => {
	it('are sent, and gone once the server has them', async () => {
		waitDelete('a', 'valdoria');
		waitDelete('b', 'valdoria');
		forgetDelete('b');
		const fetcher = answering(204);
		await sendWaitingDeletes(fetcher);
		expect(fetcher.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
			['/w/valdoria/ask/conversations/a', 'DELETE']
		]);
		expect(waitingDeletes()).toEqual({});
	});

	it('stay for the next time while there is no connection', async () => {
		waitDelete('a', 'valdoria');
		await sendWaitingDeletes(
			vi.fn(async () => {
				throw new TypeError('offline');
			})
		);
		await sendWaitingDeletes(answering(503));
		expect(waitingDeletes()).toEqual({ a: 'valdoria' });
		await sendWaitingDeletes(answering(404));
		expect(waitingDeletes()).toEqual({});
	});
});
