/**
 * Issue #73/#72: a page outside the desk brings a place, a session or a scene to the table
 * (`BringToTable.svelte`), which starts or moves the running evening.
 */
import { runningSessionContext, SessionContextEntityError, setRunningScene } from '@canonry/db';
import { declareContextAndPin } from '@canonry/warm';
import { error } from '@sveltejs/kit';
import { db } from '#lib/server/db.ts';
import { messages } from '#lib/i18n/index.ts';
import { requestPreparation } from '#lib/server/jobs/index.ts';
import { publishTableEvent } from '#lib/server/table-stream.ts';
import { bringToEvening } from '../_server/deeds.ts';
import { requireTableAccess } from '../_server/guard.js';
import type { RequestHandler } from './$types';

interface DeclareBody {
	placeEntityId?: string | null;
	sessionEntityId?: string | null;
	/** The scene the table is opened from; left out, the running evening keeps its own. */
	workNodeId?: string | null;
	moment?: string;
	situation?: string;
}

function isDeclareBody(value: unknown): value is DeclareBody {
	return typeof value === 'object' && value !== null;
}

export const POST: RequestHandler = async (event) => {
	const access = await requireTableAccess(event);
	const raw: unknown = await event.request.json().catch(() => ({}));
	const body = isDeclareBody(raw) ? raw : {};

	const conn = db();
	const declare = () =>
		declareContextAndPin(conn, {
			universeId: access.universe.id,
			placeEntityId: body.placeEntityId ?? null,
			sessionEntityId: body.sessionEntityId ?? null,
			workNodeId: body.workNodeId,
			moment: body.moment ?? '',
			situation: body.situation ?? ''
		}).catch((err: unknown) => {
			if (err instanceof SessionContextEntityError) error(404, err.message);
			throw err;
		});
	// An evening already running goes on (LOR-2283): what is brought comes to it.
	const running = await runningSessionContext(conn, access.universe.id);
	let context;
	if (running) {
		await bringToEvening(
			conn,
			{ universeId: access.universe.id, userId: access.userId, locale: event.locals.locale },
			running,
			body.placeEntityId ?? null,
			body.sessionEntityId ?? null
		);
		if (body.workNodeId) await setRunningScene(conn, access.universe.id, body.workNodeId);
		context = await runningSessionContext(conn, access.universe.id);
	} else {
		context = (await declare()).context;
	}
	if (!context) error(409, messages(event.locals.locale).table.server.eveningGone);

	const payload = {
		context: {
			id: context.id,
			placeEntityId: context.placeEntityId,
			sessionEntityId: context.sessionEntityId
		}
	};

	publishTableEvent(access.universe.id, 'context', payload);
	if (context.placeEntityId && access.universe.aiEnabled) {
		void requestPreparation(conn, {
			universeId: access.universe.id,
			reason: 'declare',
			entityId: context.placeEntityId,
			locale: event.locals.locale
		});
	}

	return Response.json(payload);
};
