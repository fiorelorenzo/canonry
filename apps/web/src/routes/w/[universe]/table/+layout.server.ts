/**
 * E1 = B: table mode is a mode this whole subtree renders. The desk (LOR-2283) loads the
 * running evening in `+page.server.ts`; this is what every screen under it shares, and what the
 * leave guard reads.
 */
import { runningSessionContext } from '@canonry/db';
import { db } from '#lib/server/db.ts';
import { lastTableEventId } from '#lib/server/table-stream.ts';
import { requireTableAccess } from './_server/guard.js';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async (event) => {
	const access = await requireTableAccess(event);
	// Read before the queries, so anything published while they run still counts as news.
	const streamHead = lastTableEventId(access.universe.id);
	const running = await runningSessionContext(db(), access.universe.id);
	return {
		universeId: access.universe.id,
		universeSlug: access.universe.slug,
		universeName: access.universe.name,
		userId: access.userId,
		streamHead,
		context: running && {
			id: running.id,
			placeEntityId: running.placeEntityId,
			sessionEntityId: running.sessionEntityId,
			workNodeId: running.workNodeId,
			startedAt: running.startedAt.toISOString()
		}
	};
};
