/**
 * LOR-2287: how the sessions page lays out a world's sessions, so each stands in one place: the
 * card (the one being played, else the next), those still to come, and those played.
 */
import type { SessionOrdinalRow } from '@canonry/db';

export interface Timeline {
	/** The one on the card; `null` when the next one is still to be made. */
	card: SessionOrdinalRow | null;
	/** After the last one played, or said not to have been, in order. */
	upcoming: SessionOrdinalRow[];
	/** Up to the last one played, newest first. */
	past: SessionOrdinalRow[];
}

export function timelineOf(
	/** In table order. */
	sessions: readonly SessionOrdinalRow[],
	played: { has(id: string): boolean },
	cardId: string | null,
	/** Said not to have been played: still to come, wherever they stand. */
	unplayed: { has(id: string): boolean } = new Set()
): Timeline {
	const lastPlayed = sessions.findLastIndex((session) => played.has(session.id));
	const toCome = (session: SessionOrdinalRow, at: number) =>
		at > lastPlayed || (unplayed.has(session.id) && !played.has(session.id));
	const others = (list: readonly SessionOrdinalRow[]) =>
		list.filter((session) => session.id !== cardId);
	return {
		card: sessions.find((session) => session.id === cardId) ?? null,
		upcoming: others(sessions.filter(toCome)),
		past: others(sessions.filter((session, at) => !toCome(session, at))).reverse()
	};
}
