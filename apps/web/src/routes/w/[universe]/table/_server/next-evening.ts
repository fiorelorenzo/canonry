/**
 * LOR-2283, LOR-2287: what the next session starts from, as the desk and the sessions page both
 * draw it, and the start the sessions page's Gioca presses, which is the desk's own.
 */
import { lastPlayedEvening, type Db } from '@canonry/db';
import { reduce } from '#lib/desk/evening.ts';
import { lastLines, toBring, type LastEvening } from '#lib/desk/prepare.ts';
import { indexWorld } from '#lib/desk/world.ts';
import { messages, type Locale } from '#lib/i18n/index.ts';
import { requestPreparation } from '#lib/server/jobs/index.ts';
import type { TableTarget } from '../../sessions/_server/campaign.js';
import { eveningActions, fileAction, type Filing } from './deeds.js';
import { deskWorld } from './world.js';

/** The last session closed at the table with something done in it, and what that was. */
export async function lastEvening(conn: Db, universeId: string) {
	const row = await lastPlayedEvening(conn, universeId);
	if (!row) return null;
	return {
		id: row.id,
		sessionId: row.sessionEntityId,
		placeId: row.placeEntityId,
		startedAt: row.startedAt.toISOString(),
		actions: await eveningActions(conn, universeId, row.id)
	};
}

/** Where the next session picks up: the last evening, else the last session played without the
 * desk keeping one. */
export async function pickUp(
	conn: Db,
	universeId: string,
	target: TableTarget
): Promise<(LastEvening & { id: string | null; startedAt: string | null }) | null> {
	const last = await lastEvening(conn, universeId);
	if (last) return last;
	const played = target.sessions.findLast((one) => target.playedOn.has(one.id));
	return played
		? {
				id: null,
				sessionId: played.id,
				placeId: target.lastPlace?.id ?? null,
				startedAt: null,
				actions: []
			}
		: null;
}

/** How many lines of where they stopped the sessions page shows. */
const LINES = 2;

/** The next session's card: where it starts, who comes, where they stopped and when it is. */
export async function nextEvening(
	conn: Db,
	{ universeId, locale, covered }: { universeId: string; locale: Locale; covered: boolean },
	target: TableTarget
) {
	const last = await pickUp(conn, universeId, target);
	const next = target.next;
	// A session's own text may name anyone, so the whole world is read.
	const index = indexWorld(
		await deskWorld(conn, universeId, { atSession: next?.ordinal ?? null, locale })
	);
	const brought = toBring(index, last, target.lastPlace?.id ?? null, next?.id ?? null);
	const place = brought.find((entry) => entry.kind === 'place') ?? null;
	return {
		place,
		present: brought.filter((entry) => entry.kind === 'character').map((entry) => entry.id),
		lines: lastLines(index, last, messages(locale).desk.prepare, covered).slice(0, LINES),
		date: last ? reduce(last.actions).nextDate : '',
		index
	};
}

/** Starts the session the card names, with what the desk would have brought. Pressed twice, or on
 * two devices, it is one evening: the start joins the one already running. */
export async function startNext(
	conn: Db,
	filing: Filing,
	target: TableTarget,
	pressed: { sessionId: string | null; number: number; aiEnabled: boolean }
): Promise<void> {
	const { place, present } = await nextEvening(
		conn,
		{ universeId: filing.universeId, locale: filing.locale, covered: false },
		target
	);
	const evening = crypto.randomUUID();
	const filed = await fileAction(conn, filing, {
		id: crypto.randomUUID(),
		evening,
		at: new Date().toISOString(),
		kind: 'start',
		sessionId: pressed.sessionId,
		...(pressed.sessionId ? {} : { number: pressed.number }),
		placeId: place?.id ?? null,
		present
	});
	// What the place needs ready is prepared as the party arrives (LOR-2014), as from the desk.
	if (filed.evening === evening && place && pressed.aiEnabled) {
		void requestPreparation(conn, {
			universeId: filing.universeId,
			reason: 'declare',
			entityId: place.id,
			locale: filing.locale
		});
	}
}
