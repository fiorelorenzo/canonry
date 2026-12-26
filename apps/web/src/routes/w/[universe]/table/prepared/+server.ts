/** LOR-2014: what one press of "Show the character" asks for, for the declared place only. */
import { error } from '@sveltejs/kit';
import { markShown, runningSessionContext } from '@canonry/db';
import { db } from '#lib/server/db.ts';
import { requireTableAccess } from '../_server/guard.js';
import { preparedCharacter } from '../_server/prepared.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	const access = await requireTableAccess(event);
	const conn = db();
	const placeId = (await runningSessionContext(conn, access.universe.id))?.placeEntityId;
	const draft = placeId ? await preparedCharacter(conn, access.universe.id, placeId) : null;
	if (!placeId || !draft) error(404);
	// Read, so it was used (SPEC §14).
	await markShown(conn, {
		universeId: access.universe.id,
		kind: 'npc_draft',
		subjectEntityIds: [placeId]
	});
	return Response.json(draft, { headers: { 'cache-control': 'no-store' } });
};
