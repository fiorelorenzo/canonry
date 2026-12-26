/**
 * Issue #73/#72: "the GM declares context, which sets session_context and the instant lane
 * pins the place's main characters." One POST, one round trip: `declareContextAndPin`
 * (packages/warm) writes `session_context` and runs the 2-hop graph query in the same call,
 * and the response carries the server-measured elapsed time so the client renders the real
 * number rather than a promise about it (decision E2 rejects any promised timing).
 */
import { offScreenClaimIds, SessionContextEntityError, sessionOrdinalOf } from '@canonry/db';
import { declareContextAndPin } from '@canonry/warm';
import { error } from '@sveltejs/kit';
import { db } from '#lib/server/db.ts';
import { requestPreparation } from '#lib/server/jobs/index.ts';
import { publishTableEvent } from '#lib/server/table-stream.ts';
import { requireTableAccess } from '../_server/guard.js';
import { pinCardsFor } from '../_server/pin-cards.js';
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
	const start = performance.now();
	// LOR-1795: what was read from a secret pins nobody and is said of nobody.
	const without = await offScreenClaimIds(conn, access.universe.id);
	const { context, pinned } = await declareContextAndPin(
		conn,
		{
			universeId: access.universe.id,
			placeEntityId: body.placeEntityId ?? null,
			sessionEntityId: body.sessionEntityId ?? null,
			workNodeId: body.workNodeId,
			moment: body.moment ?? '',
			situation: body.situation ?? ''
		},
		{ locale: event.locals.locale, without }
	).catch((err: unknown) => {
		if (err instanceof SessionContextEntityError) error(404, err.message);
		throw err;
	});
	const elapsedMs = Math.round((performance.now() - start) * 100) / 100;

	const payload = {
		context: {
			id: context.id,
			placeEntityId: context.placeEntityId,
			sessionEntityId: context.sessionEntityId,
			moment: context.moment,
			situation: context.situation,
			startedAt: context.startedAt.toISOString()
		},
		// #477: `declareContextAndPin` returns the raw `PinnedNeighbor[]` shape, not the
		// `PinCard[]` `WhoIsHere.svelte` reads - a hand-rolled map here once left the
		// `warm` field off both this response and the SSE `context` event it broadcasts
		// below, so the very declare that fills the lane made it throw. Shared with
		// `+layout.server.ts`'s initial load so the two can't drift apart again.
		pinned: await pinCardsFor(conn, access.universe.id, pinned, {
			atSession: context.sessionEntityId
				? await sessionOrdinalOf(conn, context.sessionEntityId)
				: null,
			locale: event.locals.locale,
			without
		}),
		elapsedMs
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
