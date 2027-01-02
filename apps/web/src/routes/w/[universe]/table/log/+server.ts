/** LOR-2283: the desk's actions. A `+server.ts` inherits no layout's check (`_server/guard.ts`). */
import { error, json } from '@sveltejs/kit';
import { requestPreparation } from '#lib/server/jobs/index.ts';
import { db } from '#lib/server/db.ts';
import { ActionInput, eveningActions, fileAction } from '../_server/deeds.ts';
import { requireTableAccess } from '../_server/guard.ts';
import type { RequestHandler } from './$types';

const NO_STORE = { headers: { 'cache-control': 'no-store' } };

export const GET: RequestHandler = async (event) => {
	const access = await requireTableAccess(event);
	const evening = event.url.searchParams.get('evening') ?? '';
	if (!/^[0-9a-f-]{36}$/i.test(evening)) error(400, 'No session.');
	return json({ actions: await eveningActions(db(), access.universe.id, evening) }, NO_STORE);
};

export const POST: RequestHandler = async (event) => {
	const access = await requireTableAccess(event);
	const parsed = ActionInput.safeParse(await event.request.json().catch(() => null));
	if (!parsed.success) error(400, 'Not a desk action.');
	const conn = db();
	const action = await fileAction(
		conn,
		{ universeId: access.universe.id, userId: access.userId, locale: event.locals.locale },
		parsed.data
	);
	// The same session was already running (pressed twice, or on two devices): the device moves
	// what it still holds there.
	if (action.evening !== parsed.data.evening) {
		return json({ actions: [], joined: action.evening }, NO_STORE);
	}
	// What the place needs ready is prepared as the party arrives (LOR-2014).
	if (
		(action.kind === 'start' || action.kind === 'place') &&
		action.placeId &&
		access.universe.aiEnabled
	) {
		void requestPreparation(conn, {
			universeId: access.universe.id,
			reason: 'declare',
			entityId: action.placeId,
			locale: event.locals.locale
		});
	}
	return json({ actions: [action] }, NO_STORE);
};
