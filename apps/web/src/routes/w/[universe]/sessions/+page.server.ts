/**
 * `/w/[universe]/sessions` (LOR-2287): the next session, or the one being played, as a card; those
 * still to come; those played, newest first; and the acts and scenes of one campaign. `?work=`
 * picks the campaign. Sessions are the world's: a campaign does not divide them.
 */
import { error, fail, redirect } from '@sveltejs/kit';
import {
	and,
	asc,
	createEntity,
	createWork,
	createWorkNode,
	eq,
	inArray,
	listWorksForUniverse,
	markSessionUnplayed,
	renameEntity,
	runningSessionContext,
	SessionOrdinalClaimBoundsError,
	sessionsForUniverse,
	setSessionOrdinal,
	sql,
	unmarkSessionUnplayed,
	universeAccessBySlug,
	workBySlug,
	workNodeTree,
	type Db,
	type SessionOrdinalRow
} from '@canonry/db';
import {
	entity,
	recording,
	sessionContext,
	tableAction,
	type WorkNodeKind,
	type WorkType
} from '@canonry/db/schema';
import { reduce } from '#lib/desk/evening.ts';
import { LOCALES, messages, type Locale } from '#lib/i18n/index.ts';
import { db } from '#lib/server/db.ts';
import { DESK_COVER_COOKIE } from '#lib/theme.ts';
import { nextEvening, startNext } from '../table/_server/next-evening.js';
import { eveningActions } from '../table/_server/deeds.js';
import { deskWorld } from '../table/_server/world.js';
import { excerptOf, sceneRef, sessionDiaries, tableTarget } from './_server/campaign.js';
import { timelineOf } from './timeline.js';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

const WORK_TYPES: WorkType[] = ['campaign', 'oneshot', 'module', 'story', 'novel'];
const WORK_NODE_KINDS: WorkNodeKind[] = ['act', 'chapter', 'scene', 'encounter'];

/** The line the GM left on closing each session, "where you stopped", by session. */
async function stoppedLines(conn: Db, universeId: string, sessionIds: string[]) {
	if (sessionIds.length === 0) return new Map<string, string>();
	const rows = await conn
		.select({
			sessionId: sessionContext.sessionEntityId,
			text: sql<string>`${tableAction.action}->>'text'`
		})
		.from(tableAction)
		.innerJoin(sessionContext, eq(sessionContext.id, tableAction.eveningId))
		.where(
			and(
				eq(tableAction.universeId, universeId),
				inArray(sessionContext.sessionEntityId, sessionIds),
				sql`${tableAction.action}->>'kind' = 'stopped'`
			)
		)
		.orderBy(asc(tableAction.seq));
	// The last said of a session wins.
	return new Map(rows.map((row) => [row.sessionId!, row.text.trim()]));
}

/** Recaps that wait on the GM, by session. */
async function waitingRecaps(conn: Db, universeId: string) {
	const rows = await conn
		.select({ id: recording.id, sessionId: recording.sessionEntityId, state: recording.state })
		.from(recording)
		.where(
			and(
				eq(recording.universeId, universeId),
				inArray(recording.state, ['in_review', 'naming_speakers'])
			)
		);
	return new Map(rows.map((row) => [row.sessionId, { id: row.id, state: row.state }]));
}

const coverOf = (
	slug: string,
	place: { slug: string; coverId: string | null; players: string; onlyYou: boolean } | null,
	covered: boolean
) =>
	place?.coverId && !place.onlyYou && (!covered || place.players !== 'none')
		? `/w/${slug}/e/${place.slug}/media/${place.coverId}`
		: null;

/** What a screen the players can see says of each session: their own copy of its name and text,
 * and its number where they have none. */
async function playersCopy(
	conn: Db,
	universeId: string,
	sessions: readonly SessionOrdinalRow[],
	locale: Locale
) {
	const world = sessions.length
		? await deskWorld(conn, universeId, {
				atSession: null,
				locale,
				only: sessions.map((session) => session.id)
			})
		: null;
	const known = new Map(world?.entries.map((one) => [one.id, one]));
	return new Map(
		sessions.map((session) => [
			session.id,
			{
				name:
					known.get(session.id)?.playersName ??
					messages(locale).table.server.sessionName(session.ordinal),
				text: known.get(session.id)?.playersText ?? ''
			}
		])
	);
}

/** The session being played: where they are, with whom, and since when. */
async function runningCard(
	conn: Db,
	universe: { id: string; slug: string },
	running: { id: string; startedAt: Date; sessionEntityId: string | null },
	locale: Locale,
	covered: boolean
) {
	const evening = reduce(await eveningActions(conn, universe.id, running.id));
	const ids = [evening.placeId, ...evening.present].filter((id) => id !== null);
	const world = ids.length
		? await deskWorld(conn, universe.id, { atSession: null, locale, only: ids })
		: null;
	const byId = new Map(world?.entries.map((one) => [one.id, one]));
	const nameOf = (id: string) => {
		const one = byId.get(id);
		return one ? (covered ? one.playersName : one.name) : null;
	};
	const place = evening.placeId ? (byId.get(evening.placeId) ?? null) : null;
	return {
		since: running.startedAt.toISOString(),
		place: evening.placeId ? nameOf(evening.placeId) : null,
		present: evening.present.flatMap((id) => nameOf(id) ?? []),
		cover: coverOf(universe.slug, place, covered)
	};
}

export const load: PageServerLoad = async ({ parent, url, locals, cookies }) => {
	const { current } = await parent();
	const conn = db();
	const locale = locals.locale;
	// A screen the players can see shows nothing they have not been shown.
	const covered = cookies.get(DESK_COVER_COOKIE) === '1';
	const [works, target, running, recaps] = await Promise.all([
		covered ? [] : listWorksForUniverse(conn, current.id),
		tableTarget(conn, current.id),
		runningSessionContext(conn, current.id),
		waitingRecaps(conn, current.id)
	]);
	const { card, upcoming, past } = timelineOf(
		target.sessions,
		target.playedOn,
		running ? running.sessionEntityId : (target.next?.id ?? null),
		target.unplayed
	);
	const selected =
		works.find((work) => work.slug === url.searchParams.get('work')) ??
		works.find((work) => work.type === 'campaign') ??
		works[0] ??
		null;
	const listed = [...upcoming, ...past];

	const [next, playing, tree, restart, diaries, bodies, stopped, players] = await Promise.all([
		running ? null : nextEvening(conn, { universeId: current.id, locale, covered }, target),
		running ? runningCard(conn, current, running, locale, covered) : null,
		selected ? workNodeTree(conn, selected.id) : [],
		covered || running ? null : sceneRef(conn, target.restartNodeId),
		covered ? null : sessionDiaries(conn, current.id, past, locale),
		covered || listed.length === 0
			? []
			: conn
					.select({ id: entity.id, body: entity.body })
					.from(entity)
					.where(
						inArray(
							entity.id,
							listed.map((session) => session.id)
						)
					),
		// The GM's own line stays off a screen the players can see.
		stoppedLines(conn, current.id, covered ? [] : past.map((session) => session.id)),
		covered ? playersCopy(conn, current.id, card ? [card, ...listed] : listed, locale) : null
	]);
	const named = (session: SessionOrdinalRow) => ({
		...session,
		name: players?.get(session.id)?.name ?? session.name
	});
	// What the card already quotes is not said again under it.
	const quoted = new Set(next?.lines);
	const bodyOf = new Map(bodies.map((row) => [row.id, row.body]));
	const row = (session: SessionOrdinalRow) => {
		const body = players ? players.get(session.id)!.text : (bodyOf.get(session.id) ?? '');
		const left = stopped.get(session.id) ?? '';
		return {
			...named(session),
			played: target.playedOn.has(session.id),
			day: target.playedOn.get(session.id) ?? null,
			excerpt: excerptOf(body) || (quoted.has(left) ? '' : left),
			recap: recaps.get(session.id) ?? null,
			diary: diaries?.get(session.id) ?? null
		};
	};

	return {
		covered,
		// The card is there whenever something can be pressed or is being played.
		card: {
			session: card && named(card),
			number: card?.ordinal ?? (target.sessions.at(-1)?.ordinal ?? 0) + 1,
			first: target.sessions.length === 0,
			playing,
			date: next?.date ?? '',
			lines: next?.lines ?? [],
			cover: playing ? playing.cover : coverOf(current.slug, next?.place ?? null, covered)
		},
		upcoming: upcoming.map(row),
		past: past.map(row),
		works: works.map(({ id, name, slug, type, status }) => ({ id, name, slug, type, status })),
		selected: selected && {
			name: selected.name,
			slug: selected.slug,
			type: selected.type,
			status: selected.status,
			summary: selected.summary
		},
		tree,
		restart
	};
};

async function requireMembership(locals: App.Locals, universeSlug: string) {
	if (!locals.user) error(404, `No world named "${universeSlug}"`);
	const conn = db();
	const access = await universeAccessBySlug(conn, universeSlug, locals.user.id);
	if (!access) error(404, `No world named "${universeSlug}"`);
	return { conn, access, userId: locals.user.id };
}

/** A session still called by its number takes the name of its new one, so the list keeps reading
 * in order. A name somebody wrote stays. */
async function renumberDefaultNames(
	conn: Db,
	by: { universeId: string; userId: string },
	moved: { session: SessionOrdinalRow; to: number }[]
) {
	const renames = moved.flatMap(({ session, to }) => {
		const locale = LOCALES.find(
			(one) => messages(one).table.server.sessionName(session.ordinal) === session.name
		);
		return locale ? [{ session, name: messages(locale).table.server.sessionName(to) }] : [];
	});
	if (!renames.length) return;
	const rows = await conn
		.select({ id: entity.id, aliases: entity.aliases })
		.from(entity)
		.where(
			inArray(
				entity.id,
				renames.map(({ session }) => session.id)
			)
		);
	// The names they had stay out of the other names: each belongs to the other session now.
	const aliases = new Map(rows.map((row) => [row.id, row.aliases]));
	const rename = (id: string, name: string) =>
		renameEntity(conn, {
			universeId: by.universeId,
			entityId: id,
			name,
			aliases: aliases.get(id),
			authorUserId: by.userId
		});
	// Two that trade names cannot take them one after the other: the first stands aside, with no
	// revision, since no history should show a name nobody gave it.
	if (renames.length === 2) {
		const { id } = renames[0]!.session;
		await conn.update(entity).set({ name: id }).where(eq(entity.id, id));
	}
	for (const { session, name } of renames.toReversed()) await rename(session.id, name);
}

/** Says a session of the list was not played, or takes that back. */
function sayPlayed(mark: typeof markSessionUnplayed) {
	return async ({ request, params, locals }: RequestEvent) => {
		const { conn, access } = await requireMembership(locals, params.universe);
		const form = await request.formData();
		const universeId = access.universe.id;
		const session = (await sessionsForUniverse(conn, universeId)).find(
			(one) => one.id === form.get('session')
		);
		if (!session) error(404, 'No such session.');
		await mark(conn, { universeId, entityId: session.id });
		return { said: true };
	};
}

export const actions: Actions = {
	unplayed: sayPlayed(markSessionUnplayed),
	replayed: sayPlayed(unmarkSessionUnplayed),

	/** Gioca on the card: the session begins on this press. */
	play: async ({ request, params, locals }) => {
		const { conn, access, userId } = await requireMembership(locals, params.universe);
		const universeId = access.universe.id;
		if (!(await runningSessionContext(conn, universeId))) {
			const form = await request.formData();
			const target = await tableTarget(conn, universeId);
			const pressed = target.sessions.find((one) => one.id === form.get('session'));
			await startNext(conn, { universeId, userId, locale: locals.locale }, target, {
				sessionId: pressed?.id ?? null,
				number: Number(form.get('number')) || 1,
				aiEnabled: access.universe.aiEnabled
			});
		}
		redirect(303, `/w/${params.universe}/table`);
	},

	/** One more session to prepare, numbered after the last: one more than the card shows. */
	prepare: async ({ params, locals }) => {
		const { conn, access } = await requireMembership(locals, params.universe);
		const universeId = access.universe.id;
		const [target, running] = await Promise.all([
			tableTarget(conn, universeId),
			runningSessionContext(conn, universeId)
		]);
		const last = target.sessions.at(-1)?.ordinal ?? 0;
		const add = (number: number) =>
			createEntity(conn, {
				universeId,
				type: 'session',
				name: messages(locals.locale).table.server.sessionName(number)
			});
		// A card of a session not made yet is made first, or "another" would only be that one.
		const carded = running || target.next || target.sessions.length === 0;
		if (!carded) await add(last + 1);
		const created = await add(last + (carded ? 1 : 2));
		return { added: { name: created.name, slug: created.slug } };
	},

	/** Two sessions change places. */
	swap: async ({ request, params, locals }) => {
		const { conn, access, userId } = await requireMembership(locals, params.universe);
		const universeId = access.universe.id;
		const form = await request.formData();
		const sessions = await sessionsForUniverse(conn, universeId);
		const one = sessions.find((session) => session.id === form.get('session'));
		const other = sessions.find((session) => session.id === form.get('with'));
		if (!one || !other || one.id === other.id) error(404, 'No such session.');
		try {
			await conn.transaction(async (transaction) => {
				const tx = transaction as unknown as Db;
				await setSessionOrdinal(tx, {
					universeId,
					entityId: one.id,
					ordinal: other.ordinal,
					swap: true
				});
				await renumberDefaultNames(tx, { universeId, userId }, [
					{ session: one, to: other.ordinal },
					{ session: other, to: one.ordinal }
				]);
			});
		} catch (refusal) {
			if (!(refusal instanceof SessionOrdinalClaimBoundsError)) throw refusal;
			return fail(409, {
				form: 'swap' as const,
				message: messages(locals.locale).sessions.cannotSwap(refusal.claimCount)
			});
		}
		return { swapped: true };
	},

	create: async ({ request, params, locals }) => {
		const { conn, access } = await requireMembership(locals, params.universe);
		const errors = messages(locals.locale).works.errors;
		const form = await request.formData();
		const name = form.get('name');
		const type = WORK_TYPES.find((one) => one === form.get('type'));
		const summary = form.get('summary');
		if (typeof name !== 'string' || name.trim().length === 0) {
			return fail(400, { form: 'work' as const, message: errors.workNeedsName });
		}
		if (!type) return fail(400, { form: 'work' as const, message: errors.pickWorkType });

		const work = await createWork(conn, {
			universeId: access.universe.id,
			type,
			name: name.trim(),
			summary: typeof summary === 'string' ? summary.trim() : undefined
		});

		redirect(303, `/w/${params.universe}/sessions?work=${work.slug}`);
	},

	createNode: async ({ request, params, locals }) => {
		const { conn, access } = await requireMembership(locals, params.universe);
		const errors = messages(locals.locale).works.errors;
		const form = await request.formData();
		const slug = form.get('work');
		const work = typeof slug === 'string' ? await workBySlug(conn, access.universe.id, slug) : null;
		if (!work) error(404, 'No such work');

		const title = form.get('title');
		const kind = WORK_NODE_KINDS.find((one) => one === form.get('kind'));
		if (typeof title !== 'string' || title.trim().length === 0) {
			return fail(400, { form: 'node' as const, message: errors.nodeNeedsTitle });
		}
		if (!kind) return fail(400, { form: 'node' as const, message: errors.pickNodeKind });

		const node = await createWorkNode(conn, {
			workId: work.id,
			parentId: null,
			kind,
			title: title.trim()
		});

		redirect(303, `/w/${params.universe}/works/${work.slug}/${node.id}`);
	}
};
