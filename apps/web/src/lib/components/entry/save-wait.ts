/**
 * LOR-1594: how the page waits for the background read of a save.
 */
import type { SaveJob } from '#lib/server/jobs/store.ts';

/** The save the page is waiting to hear about: the revision it wrote, and when (epoch ms). */
export interface SavedMark {
	revisionId: string;
	at: number;
	/** An empty entry saved empty: no job will ever answer for it. */
	nothingToRead?: boolean;
}

/** Whether a job speaks for this save. Its own does, and so does a later revision's: saves close
 * together are read by one job under the last one's revision, and another tab can save while
 * this page waits, after which no job ever carries this page's revision. */
export function speaksFor(job: SaveJob, saved: SavedMark | null): boolean {
	return (
		saved === null ||
		job.revisionId === saved.revisionId ||
		(job.revisionAt !== null && job.revisionAt >= saved.at)
	);
}

/** Asks until a finished job speaks for `saved`, then hands it to `settle`. A question or a
 * settling that fails is asked again. One question is out at a time, so an answer never
 * overtakes a later one. Returns the way to stop. */
export function watchSave(watch: {
	saved: SavedMark | null;
	read: () => Promise<SaveJob | null>;
	settle: (job: SaveJob) => Promise<void>;
	/** A part of the running read has answered. */
	progress?: () => Promise<void>;
	gaveUp: () => void;
}): () => void {
	let stopped = false;
	let tries = 0;
	let ready = 0;
	const ask = async () => {
		try {
			const job = await watch.read();
			if (stopped) return;
			if (job && job.state !== 'running' && speaksFor(job, watch.saved)) {
				await watch.settle(job);
				return;
			}
			if (job?.state === 'running' && speaksFor(job, watch.saved) && (job.ready ?? 0) > ready) {
				await watch.progress?.();
				ready = job.ready!;
			}
		} catch {
			// Asked again below.
		}
		if (stopped) return;
		if (++tries === 90) watch.gaveUp();
		else timer = setTimeout(ask, tries < 30 ? 1000 : 4000);
	};
	let timer = setTimeout(ask, 1000);
	return () => {
		stopped = true;
		clearTimeout(timer);
	};
}
