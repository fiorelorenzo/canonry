/**
 * LOR-2283: what the desk shows before the local copy of the world says the rest: the running
 * evening and what was done in it, or what the next one starts from.
 */
import { and, desc, eq, isNotNull, markShown, sessionsForUniverse, type Db } from '@canonry/db';
import { sessionContext } from '@canonry/db/schema';
import { AMBIENT_LAYER_OPERATION, AMBIENT_MAX_LAYERS, ELEVENLABS_PROVIDER } from '@canonry/media';
import { coveredWorld } from '#lib/desk/covered.ts';
import { reduce } from '#lib/desk/evening.ts';
import { toBring } from '#lib/desk/prepare.ts';
import { indexWorld } from '#lib/desk/world.ts';
import { db } from '#lib/server/db.ts';
import { requestPreparation } from '#lib/server/jobs/index.ts';
import { priceShown, providerFor } from '#lib/server/own-key.ts';
import { recordingEnabled } from '#lib/server/recordings.ts';
import { DESK_COVER_COOKIE } from '#lib/theme.ts';
import { sceneRef, tableTarget } from '../campaign/_server/campaign.js';
import { eveningDrafts } from './_server/arrivals.js';
import { ensureStart, eveningActions } from './_server/deeds.js';
import { preparedCharacter } from './_server/prepared.js';
import { deskWorld } from './_server/world.js';
import type { PageServerLoad } from './$types';

async function lastEvening(conn: Db, universeId: string) {
	const [row] = await conn
		.select()
		.from(sessionContext)
		.where(and(eq(sessionContext.universeId, universeId), isNotNull(sessionContext.endedAt)))
		.orderBy(desc(sessionContext.startedAt))
		.limit(1);
	if (!row) return null;
	return {
		id: row.id,
		sessionId: row.sessionEntityId,
		placeId: row.placeEntityId,
		startedAt: row.startedAt.toISOString(),
		actions: await eveningActions(conn, universeId, row.id)
	};
}

export const load: PageServerLoad = async (event) => {
	const { universeId, userId, context } = await event.parent();
	const conn = db();
	const locale = event.locals.locale;
	const access = event.locals.user!;
	const [universeRow, sessions] = await Promise.all([
		conn.query.universe.findFirst({
			where: (universe, { eq }) => eq(universe.id, universeId),
			columns: { aiEnabled: true }
		}),
		sessionsForUniverse(conn, universeId)
	]);
	const aiEnabled = universeRow?.aiEnabled ?? false;
	// A desk the players can see is drawn covered from the server; `shell` is the copy kept for a
	// reload without a network, which is covered whatever the screen was.
	const covered =
		event.cookies.get(DESK_COVER_COOKIE) === '1' || event.url.searchParams.has('shell');
	// What the page draws with before the device has read the whole world.
	const firstWorld = async (ids: (string | null | undefined)[], atSession: number | null) => {
		const world = await deskWorld(conn, universeId, {
			atSession,
			locale,
			only: [...new Set(ids.filter((id) => id != null))]
		});
		return covered ? coveredWorld(world) : world;
	};
	const ordinalOf = (id: string | null) => sessions.find((one) => one.id === id)?.ordinal ?? null;
	const common = {
		covered,
		aiEnabled,
		recording: recordingEnabled(),
		sessions: sessions.map(({ id, name, ordinal }) => ({ id, name, ordinal })),
		// "Person on the fly" written by the Loremaster, and a sound for a place: what each costs.
		npcPrice: aiEnabled
			? await priceShown(conn, access.id, 'warm.npc_draft', await providerFor(conn, 'cheap'))
			: 0,
		soundPrice: aiEnabled
			? (await priceShown(conn, userId, AMBIENT_LAYER_OPERATION, ELEVENLABS_PROVIDER)) *
				AMBIENT_MAX_LAYERS
			: 0
	};

	if (!context) {
		const [target, last] = await Promise.all([
			tableTarget(conn, universeId),
			lastEvening(conn, universeId)
		]);
		// A session played before the desk kept evenings still says where they stopped.
		const played = target.sessions.findLast((one) => target.playedOn.has(one.id));
		// Who the next evening starts with may be named anywhere, so the whole world is read
		// here, and only what the page draws of it is sent.
		const atSession = ordinalOf(target.next?.id ?? null);
		const world = await deskWorld(conn, universeId, { atSession, locale });
		const index = indexWorld(world);
		const drawn = new Set(
			[
				...toBring(index, last, target.lastPlace?.id ?? null, target.next?.id ?? null),
				...index.entries.filter((one) => one.kind === 'place')
			].map((one) => one.id)
		);
		for (const id of [target.next?.id, last?.sessionId, played?.id]) if (id) drawn.add(id);
		const first = {
			entries: world.entries.filter((one) => drawn.has(one.id)),
			ties: world.ties.filter((one) => drawn.has(one.from) && drawn.has(one.to)),
			rules: world.rules,
			sounds: world.sounds
		};
		return {
			...common,
			first: covered ? coveredWorld(first) : first,
			evening: null,
			prepare: {
				next: target.next && {
					id: target.next.id,
					name: target.next.name,
					ordinal: target.next.ordinal
				},
				lastPlaceId: target.lastPlace?.id ?? null,
				last:
					last ??
					(played
						? {
								id: null,
								sessionId: played.id,
								placeId: target.lastPlace?.id ?? null,
								startedAt: null,
								actions: []
							}
						: null)
			}
		};
	}

	const placeId = context.placeEntityId;
	// An evening begun before the desk kept a log gets its start from the context.
	await ensureStart(conn, { universeId, userId, locale }, context);
	const [actions, drafts, scene, prepared, last] = await Promise.all([
		eveningActions(conn, universeId, context.id),
		eveningDrafts(conn, universeId, context),
		sceneRef(conn, context.workNodeId, { openOnly: true }),
		placeId ? preparedCharacter(conn, universeId, placeId) : null,
		lastEvening(conn, universeId)
	]);
	// LOR-2014: opening the desk asks for what is not ready yet; what is on screen was used.
	if (placeId) {
		if (aiEnabled) {
			void requestPreparation(conn, { universeId, reason: 'open', entityId: placeId, locale });
		}
		void markShown(conn, { universeId, kind: 'brief', subjectEntityIds: [placeId] }).catch(
			(error: unknown) => console.error('preparation_mark_failed', error)
		);
	}
	const running = reduce(actions);
	return {
		...common,
		first: await firstWorld(
			[running.placeId, running.previousPlaceId, ...running.present],
			ordinalOf(context.sessionEntityId)
		),
		prepare: null,
		evening: {
			actions,
			drafts,
			scene,
			preparedCharacterId: prepared?.proposalId ?? null,
			last
		}
	};
};
