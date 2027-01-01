/**
 * What the pictures page does with a call (LOR-2265): the wait, the failure and what it says,
 * the notice for a GM who left, and a delete that waits for its Undo.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toasts } from '#lib/components/ui/toast/toasts.svelte.ts';
import { refreshAll } from '$app/navigation';
import { deleteOnLeave, jobs, removed, removePicture, startPictureJob } from './jobs.svelte.ts';

const where = vi.hoisted(() => ({ url: new URL('http://localhost/elsewhere') }));
vi.mock('$app/state', () => ({ page: where }));
vi.mock('$app/navigation', () => ({
	refreshAll: vi.fn(async () => {}),
	invalidate: vi.fn(),
	goto: vi.fn()
}));

const copy = { ready: 'Ready.', reused: 'Free.', lost: 'Lost.' };
const words = { removed: 'Deleted.', failed: 'Not deleted.' };
const request = { kind: 'draw', again: false } as const;
const answer = (status: number, body: object) => new Response(JSON.stringify(body), { status });

describe('picture jobs', () => {
	const fetch = vi.fn();
	beforeEach(() => {
		vi.stubGlobal('fetch', fetch);
		fetch.mockReset();
		jobs.clear();
		removed.clear();
		toasts.current = null;
		where.url = new URL('http://localhost/elsewhere');
	});

	it('waits once, then gives the new picture and tells a GM who left', async () => {
		let arrive!: (response: Response) => void;
		fetch.mockReturnValue(new Promise<Response>((resolve) => (arrive = resolve)));
		const first = startPictureJob('/p', request, copy, []);
		await startPictureJob('/p', request, copy, []);
		expect(jobs.get('/p')?.state).toBe('drawing');
		expect(fetch).toHaveBeenCalledTimes(1);

		arrive(answer(200, { asset: { id: 'new' } }));
		await first;
		expect(jobs.get('/p')).toMatchObject({ state: 'done', assetId: 'new' });
		expect(toasts.current).toMatchObject({ text: 'Ready.' });
	});

	it('keeps the server’s words for a failure, and its own when nothing answers', async () => {
		fetch.mockResolvedValueOnce(answer(402, { message: 'Not enough credits.' }));
		await startPictureJob('/p', request, copy, []);
		expect(jobs.get('/p')).toMatchObject({
			state: 'failed',
			error: { words: 'Not enough credits.', outOfCredits: true }
		});

		fetch.mockRejectedValueOnce(new Error('offline'));
		await startPictureJob('/p', request, copy, []);
		expect(jobs.get('/p')?.error).toEqual({ words: 'Lost.', outOfCredits: false });
		// The page is read again before another try is offered.
		expect(refreshAll).toHaveBeenCalled();
		expect(jobs.get('/p')?.lost).toBe(true);
	});

	it('says when a picture cost nothing because it was drawn before', async () => {
		where.url = new URL('http://localhost/p');
		fetch.mockResolvedValue(answer(200, { asset: { id: 'old' }, reusedFromCache: true }));
		await startPictureJob('/p', request, copy, []);
		expect(toasts.current?.text).toBe('Free.');
	});

	it('leaves a pending delete alone when the page is only set aside', () => {
		removePicture('/p/3', words);
		deleteOnLeave({ persisted: true });
		expect(fetch).not.toHaveBeenCalled();
		fetch.mockResolvedValue(answer(200, {}));
		deleteOnLeave({ persisted: false });
		expect(fetch).toHaveBeenCalledWith('/p/3', { method: 'DELETE', keepalive: true });
		toasts.current?.undo?.();
	});

	it('deletes only once Undo is gone', async () => {
		removePicture('/p/1', words);
		toasts.current?.undo?.();
		expect(removed.has('/p/1')).toBe(false);
		expect(fetch).not.toHaveBeenCalled();

		fetch.mockResolvedValue(answer(200, {}));
		removePicture('/p/2', words);
		expect(removed.has('/p/2')).toBe(true);
		toasts.current?.gone?.();
		await vi.waitFor(() => expect(removed.has('/p/2')).toBe(false));
		expect(fetch).toHaveBeenCalledWith('/p/2', { method: 'DELETE' });
	});
});
