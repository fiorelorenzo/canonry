/**
 * "Exit table mode" on the context strip (E1's mock, both A and B options draw this
 * button). Closes the running `session_context` - the table breaks - and tells every
 * connected client so the strip can show G8 = B's exit-time proposal count and stop
 * pretending a context is still declared.
 */
import { endSessionContext, runningSessionContext } from '@canonry/db';
import { db } from '#lib/server/db.ts';
import { publishTableEvent } from '#lib/server/table-stream.ts';
import { eveningWaiting } from '../_server/arrivals.js';
import { requireTableAccess } from '../_server/guard.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async (event) => {
	const access = await requireTableAccess(event);
	const conn = db();
	// Counted before the evening closes, which is what says where it began.
	const running = await runningSessionContext(conn, access.universe.id);
	const waiting = running ? await eveningWaiting(conn, access.universe.id, running) : 0;
	const ended = await endSessionContext(conn, access.universe.id);

	publishTableEvent(access.universe.id, 'session-ended', {
		contextId: ended?.id ?? null,
		endedAt: ended?.endedAt?.toISOString() ?? new Date().toISOString(),
		waiting
	});

	return Response.json({ ok: true, ended, waiting });
};
