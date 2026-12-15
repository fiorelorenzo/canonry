/**
 * "Exit table mode" on the context strip (E1's mock, both A and B options draw this
 * button). Closes the running `session_context` - the table breaks - and tells every
 * connected client so the strip can show G8 = B's exit-time proposal count and stop
 * pretending a context is still declared.
 */
import { endSessionContext } from '@canonry/db';
import { db } from '#lib/server/db.ts';
import { publishTableEvent } from '#lib/server/table-stream.ts';
import { requireTableAccess } from '../_server/guard.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async (event) => {
	const access = await requireTableAccess(event);
	const ended = await endSessionContext(db(), access.universe.id);

	publishTableEvent(access.universe.id, 'session-ended', {
		contextId: ended?.id ?? null,
		endedAt: ended?.endedAt?.toISOString() ?? new Date().toISOString()
	});

	return Response.json({ ok: true, ended });
};
