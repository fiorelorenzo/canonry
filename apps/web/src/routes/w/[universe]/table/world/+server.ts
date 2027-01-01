/** LOR-2283: the desk's local copy of the world (`_server/world.ts`). */
import { json } from '@sveltejs/kit';
import { runningSessionContext, sessionOrdinalOf } from '@canonry/db';
import { db } from '#lib/server/db.ts';
import { requireTableAccess } from '../_server/guard.ts';
import { deskWorld } from '../_server/world.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	const access = await requireTableAccess(event);
	const conn = db();
	const context = await runningSessionContext(conn, access.universe.id);
	// LOR-1234: ties are those that hold at the session being played.
	const atSession = context?.sessionEntityId
		? await sessionOrdinalOf(conn, context.sessionEntityId)
		: null;
	return json(
		await deskWorld(conn, access.universe.id, { atSession, locale: event.locals.locale }),
		{ headers: { 'cache-control': 'no-store' } }
	);
};
