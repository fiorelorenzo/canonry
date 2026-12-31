/**
 * `/w/[universe]`: the world home (O1 = C, #283), rebuilt as LOR-1596: what waits for the GM,
 * what changed, the next session and the recent entries.
 *
 * Nothing here is worked out by a model and nothing is guessed. What waits is the queue's own
 * list (`decisionQueue`), counted, told apart by where it came from and with its first few
 * named; the page decides nothing and links into the queue (guardrail 1, RD8). A session is named only when the table is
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
	strongestEntries,
	weeklyChangeCounts,
	type Db
} from '@canonry/db';
import type { Locale } from '#lib/i18n/index.ts';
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

/** How many of the waiting decisions the overview names, in the queue's order. */
const DECISIONS_SHOWN = 3;

/** How many entries the overview's map draws: the most linked, few enough to read by name. */
const MAP_ENTRIES = 18;

/** The most linked entries as the small map takes them: links by their place in the list. */
async function pictureFor(database: Db, universeId: string) {
	const rows = await strongestEntries(database, universeId, MAP_ENTRIES);
	const at = new Map(rows.map((row, index) => [row.id, index]));
	return {
		entries: rows.map(({ id, slug, name, kind }) => ({ id, slug, name, type: kind })),
		links: rows.flatMap((row, a) =>
			row.links.map(({ to, style, read }) => ({
				a,
				b: at.get(to)!,
				style,
				byModel: false,
				read,
				// A small map opens no line, so no line says anything.
				words: ''
			}))
		)
	};
}

/** What waits, told apart by where it came from. The total is the queue's own length. */
async function waitingFor(database: Db, universeId: string, locale: Locale) {
	const { groups, items } = await decisionQueue(database, universeId, { locale });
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
	const first = items
		.slice(0, DECISIONS_SHOWN)
		.map(({ id, title, card, kind, endsTie, manySides }) => ({
			id,
			title,
			card,
			kind,
			endsTie,
			manySides
		}));
	return { total: items.length, first, fromEntries, fromImport, fromOther: items.length - named };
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
	if (!locals.user) error(404, `no world called "${current.slug}"`);
	const database = db();

	const [waiting, session, recent, activity, pulseWeeks, picture] = await Promise.all([
		waitingFor(database, current.id, locals.locale),
		sessionFor(database, current.id),
		listEntitiesForUniverse(database, current.id, { limit: RECENT_LIMIT }),
		recentActivity(database, current.id, { limit: ACTIVITY_LIMIT, locale: locals.locale }),
		weeklyChangeCounts(database, current.id, { weeks: PULSE_WEEKS }),
		pictureFor(database, current.id)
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
		pulseWeeks,
		picture
	};
};
