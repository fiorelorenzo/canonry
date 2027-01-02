/** LOR-2284: what the sheet asks before it starts, and where the sign of a recording shows. */
import type { RecordingList, Source, Status } from './api.ts';
import type { RecorderState } from './recording.svelte.ts';

/** Answers to the consent question stand for one evening: the server refuses older ones. */
const EVENING_MS = 12 * 3_600_000;

/**
 * The drafts of this session and source left by earlier openings of the sheet: one from this
 * evening, which the GM is asked about, and older ones, whose answers are never used again.
 */
export function earlierDrafts(
	recordings: RecordingList['recordings'],
	source: Source,
	sessionEntityId: string | null,
	now: number
): { tonight: string | null; stale: string[] } {
	const drafts = recordings.filter(
		(one) =>
			one.source === source &&
			(one.state === 'awaiting_consent' || one.state === 'draft') &&
			(sessionEntityId === null || one.sessionEntityId === sessionEntityId)
	);
	const recent = drafts.filter((one) => now - Date.parse(one.createdAt) < EVENING_MS);
	const tonight = recent[0]?.id ?? null;
	return { tonight, stale: drafts.flatMap((one) => (one.id === tonight ? [] : [one.id])) };
}

/** Everybody who agreed and still does, as the GM of a call confirms them. */
export const heardNames = (status: Pick<Status, 'consent'>): string =>
	status.consent.answers
		.filter((one) => one.agreed && !one.withdrawnAt)
		.map((one) => one.name)
		.join(', ');

/** The desk of the world being recorded has its own strip, and on that world's other pages the
 * rail and the phone's bar say the recording's state on "Sessioni" while a session runs
 * (LOR-2287); every other page gets the sign. */
export function signShows(
	state: RecorderState,
	world: string | null,
	routeId: string | null,
	pageWorld: string | undefined,
	sessionMarked = false
): boolean {
	if (state !== 'on' && state !== 'paused' && state !== 'trouble') return false;
	const there = pageWorld === world && (routeId?.startsWith('/w/[universe]') ?? false);
	return !(there && (sessionMarked || routeId === '/w/[universe]/table'));
}
