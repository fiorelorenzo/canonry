/**
 * `/w/[universe]`: the world home (O1 = C, #283), rebuilt as LOR-1596: what waits for the GM,
 * what changed, the next session and the recent entries.
 *
 * Nothing here is worked out by a model and nothing is guessed. What waits is the inbox's own
 * count (`pendingProposalCount`), told apart by where it came from; the page decides nothing
 * and links into the queue (guardrail 1, RD8). A session is named only when the table is
 * running one, or when one follows the last one played on the timeline
 * (`nextSessionAfterPlayed`, which the Campaign page shares); otherwise the page says nothing
 * about sessions.
 */
import { error } from '@sveltejs/kit';
import {
	entitiesWithKindByIds,
	listEntitiesForUniverse,
	nextSessionAfterPlayed,
	recentActivity,
	runningSessionContext,
	weeklyChangeCounts,
	type Db
} from '@canonry/db';
import { db } from '#lib/server/db.ts';
import { decisionQueue } from '#lib/server/decision-queue.ts';
import { PULSE_WEEKS } from '#lib/components/entries/world-pulse.ts';
import type { PageServerLoad } from './$types';

/** The last few entries touched, not a second browser. */
const RECENT_LIMIT = 6;

/** The feed is a glance, not a log. */
const ACTIVITY_LIMIT = 8;

/** How many entries are named as the source of what waits before the rest are "elsewhere". */
const SOURCES_NAMED = 3;

/** What waits, told apart by where it came from. The total is the queue's own length. */
async function waitingFor(database: Db, universeId: string) {
	const { groups, items } = await decisionQueue(database, universeId);
	const byEntry = new Map<string, number>();
	let fromImport = 0;
	for (const group of groups) {
		const pending = items.filter((item) => item.group === group.key).length;
		if (group.source.type === 'import') fromImport += pending;
		else if (group.source.type === 'edit' && group.source.entryName !== null) {
			byEntry.set(group.source.entryName, (byEntry.get(group.source.entryName) ?? 0) + pending);
		}
	}
	const fromEntries = [...byEntry]
		.slice(0, SOURCES_NAMED)
		.map(([name, pending]) => ({ name, pending }));
	const named = fromEntries.reduce((sum, source) => sum + source.pending, fromImport);
	return { total: items.length, fromEntries, fromImport, fromOther: items.length - named };
}

async function sessionFor(database: Db, universeId: string) {
	const running = await runningSessionContext(database, universeId);
	if (running) {
		const ids = [running.sessionEntityId, running.placeEntityId].filter((id) => id !== null);
		const rows = await entitiesWithKindByIds(database, ids);
		const byId = new Map(rows.map((row) => [row.id, row]));
		const session = running.sessionEntityId ? byId.get(running.sessionEntityId) : undefined;
		return {
			state: 'running' as const,
			session: session
				? { name: session.name, slug: session.slug, ordinal: session.sessionOrdinal }
				: null,
			placeName: (running.placeEntityId && byId.get(running.placeEntityId)?.name) || null
		};
	}
	const next = await nextSessionAfterPlayed(database, universeId);
	return next
		? {
				state: 'next' as const,
				session: { name: next.name, slug: next.slug, ordinal: next.ordinal }
			}
		: null;
}

export const load: PageServerLoad = async ({ parent, locals }) => {
	const { current } = await parent();
	if (!locals.user) error(404, `no universe called "${current.slug}"`);
	const database = db();

	const [waiting, session, recent, activity, pulseWeeks] = await Promise.all([
		waitingFor(database, current.id),
		sessionFor(database, current.id),
		listEntitiesForUniverse(database, current.id, { limit: RECENT_LIMIT }),
		recentActivity(database, current.id, { limit: ACTIVITY_LIMIT, locale: locals.locale }),
		weeklyChangeCounts(database, current.id, { weeks: PULSE_WEEKS })
	]);

	return {
		waiting,
		session,
		recent: recent.map((row) => ({
			id: row.id,
			name: row.name,
			type: row.type,
			slug: row.slug,
			updatedAt: row.updatedAt
		})),
		activity,
		pulseWeeks
	};
};
