/**
 * The pictures being drawn (LOR-2265). They live here and not in the page, so a GM who leaves
 * while the model draws comes back to the same wait, or to the picture, and is told when it is
 * ready.
 */
import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import { page } from '$app/state';
import { refreshAll } from '$app/navigation';
import { refreshCredits } from '#lib/components/credits/refresh.ts';
import { toast } from '#lib/components/ui/toast/index.ts';
import { refusalSentence } from '#lib/utils/refusal.ts';
import type { Region } from '@canonry/media';

export type PictureRequest =
	| { kind: 'draw'; words?: string; again: boolean }
	| { kind: 'retouch'; assetId: string; instruction: string; region?: Region };

export interface PictureJob {
	/** None for one this page did not ask for: the server says it is drawing. */
	request?: PictureRequest;
	/** The pictures the entry had when it was asked. */
	known: string[];
	/** No answer came back, so the picture may still arrive. */
	lost?: boolean;
	state: 'drawing' | 'done' | 'failed';
	/** The new version, once it is there. */
	assetId?: string;
	error?: { words: string; outOfCredits: boolean };
}

/** One job per entry, by the address of its pictures. */
export const jobs = new SvelteMap<string, PictureJob>();

export async function startPictureJob(
	base: string,
	request: PictureRequest,
	copy: { ready: string; reused: string; lost: string },
	known: string[]
): Promise<void> {
	if (jobs.get(base)?.state === 'drawing') return;
	jobs.set(base, { request, known, state: 'drawing' });
	const { kind, ...fields } = request;
	try {
		const res = await fetch(`${base}/${kind === 'draw' ? 'generate' : 'retouch'}`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(kind === 'draw' ? { ...fields, feature: 'portrait' } : fields)
		});
		if (!res.ok) {
			jobs.set(base, {
				request,
				known,
				state: 'failed',
				error: {
					words: await refusalSentence(res, copy.lost),
					outOfCredits: res.status === 402
				}
			});
			return;
		}
		const { asset, reusedFromCache } = (await res.json()) as {
			asset: { id: string };
			reusedFromCache?: boolean;
		};
		jobs.set(base, { request, known, state: 'done', assetId: asset.id });
		if (reusedFromCache) toast(copy.reused);
		else if (page.url.pathname !== base) toast(copy.ready);
		await Promise.all([refreshAll(), refreshCredits()]);
	} catch {
		// The page is read again first: the picture, or the wait for it, may be there.
		await refreshAll().catch(() => {});
		jobs.set(base, {
			request,
			known,
			lost: true,
			state: 'failed',
			error: { words: copy.lost, outOfCredits: false }
		});
	}
}

/** Pictures taken out of a row and not yet deleted: the toast's Undo can still bring them back. */
export const removed = new SvelteSet<string>();

/** A tab closed while the toast is up still deletes what was asked. A page only set aside, to
 * come back as it was, does not: its Undo is still there. */
export function deleteOnLeave(event: { persisted: boolean }): void {
	if (event.persisted) return;
	for (const url of removed) void fetch(url, { method: 'DELETE', keepalive: true });
}

if (typeof window !== 'undefined') window.addEventListener('pagehide', deleteOnLeave);

/** Takes a picture out of the row at once and deletes it when the Undo is gone (LOR-2265). */
export function removePicture(url: string, copy: { removed: string; failed: string }): void {
	removed.add(url);
	toast(
		copy.removed,
		() => removed.delete(url),
		async () => {
			const res = await fetch(url, { method: 'DELETE' }).catch(() => null);
			if (!res?.ok) toast(res ? await refusalSentence(res, copy.failed) : copy.failed);
			await refreshAll();
			removed.delete(url);
		}
	);
}
