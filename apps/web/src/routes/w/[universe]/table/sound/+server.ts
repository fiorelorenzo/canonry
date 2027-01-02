/**
 * LOR-72: the "Create the sound" button of the table screen. Only the world's GMs reach it
 * (`requireTableAccess`, and `gateRoute` refuses a viewer), and only for the place the table
 * is at, so a screen that has not caught up with the party pays for nothing.
 */
import { error } from '@sveltejs/kit';
import { InsufficientCreditsError } from '@canonry/ai';
import { runningSessionContext, SoundQueueFullError } from '@canonry/db';
import { messages } from '#lib/i18n/index.ts';
import { db } from '#lib/server/db.ts';
import { ownKeyMessage } from '#lib/server/own-key.ts';
import { createPlaceSound, type PlaceSoundOutcome } from '#lib/server/place-sound.ts';
import { publishTableEvent } from '#lib/server/table-stream.ts';
import { requireTableAccess } from '../_server/guard.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async (event) => {
	const access = await requireTableAccess(event);
	const t = messages(event.locals.locale).table.server;
	const body: unknown = await event.request.json().catch(() => null);

	const conn = db();
	const context = await runningSessionContext(conn, access.universe.id);
	if (!context?.placeEntityId) error(400, t.declareBeforeAction);
	const onScreen =
		body !== null && typeof body === 'object' && 'placeEntityId' in body && body.placeEntityId;
	if (onScreen !== context.placeEntityId) error(409, t.placeMoved);
	if (!access.universe.aiEnabled) error(409, t.soundAiOff);

	let outcome: PlaceSoundOutcome;
	try {
		outcome = await createPlaceSound(conn, {
			universe: access.universe,
			userId: access.userId,
			placeId: context.placeEntityId,
			locale: event.locals.locale
		});
	} catch (err) {
		if (err instanceof InsufficientCreditsError) error(402, t.soundNoCredits);
		if (err instanceof SoundQueueFullError) error(503, t.soundQueueFull);
		const keyFailed = ownKeyMessage(event.locals.locale, err);
		if (keyFailed) error(502, keyFailed);
		console.error('place_sound_failed', err);
		error(502, t.soundFailed);
	}
	if (outcome.status === 'running') error(409, t.soundRunning);
	if (outcome.status === 'short') error(402, t.soundNoCreditsToStart);

	// Every screen of this table redraws with the sound in it.
	publishTableEvent(access.universe.id, 'prepared', {});
	return Response.json({ failed: outcome.failed });
};
