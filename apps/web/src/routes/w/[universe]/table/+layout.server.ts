/**
 * E1 = B: table mode is a mode this whole subtree renders, not a drawer over the wiki.
 * Every page under /table shares the running `session_context`, its instant-lane pins
 * (#73) and each pin's warm status (#73's card, sharing E2's warm/warming/cold vocabulary
 * with the material #77's triggers pre-compute) - loaded once here so every child page and
 * the persistent context strip agree on one snapshot per request.
 */
import {
	and,
	asc,
	type Db,
	desc,
	entityKindIsUnder,
	entriesRevealedInPart,
	eq,
	latestArtifact,
	offScreenClaimIds,
	offScreenEntries,
	or,
	pinnedNeighbors,
	runningSessionContext,
	sessionOrdinalOf,
	sql
} from '@canonry/db';
import { claim, entity } from '@canonry/db/schema';
import { isAmbientPackPayload } from '#lib/server/ambient-pack.js';
import { db } from '#lib/server/db.ts';
import { lastTableEventId } from '#lib/server/table-stream.ts';
import { sceneRef } from '../campaign/_server/campaign.js';
import { requireTableAccess } from './_server/guard.js';
import { pinCardsFor, revealedAmong, screenBrief } from './_server/pin-cards.js';
import type { LayoutServerLoad } from './$types';

/** LOR-1795: the place's brief is written from its own text, and its `context_pack` from its
 * neighbours' too, so either is withheld when what it was written from holds something.
 *
 * #529: they are the same warm artifacts a pin reads, subject to the place's own entity id
 * rather than a neighbor's, so "missing" and "stale but still shown" are one vocabulary. */
async function placeOnScreen(
	conn: Db,
	universeId: string,
	placeId: string | null,
	without: ReadonlySet<string>
) {
	if (!placeId) return { onlyYou: false, held: false, brief: null, context: null };
	const ties = await conn
		.select({ from: claim.subjectEntityId, to: claim.objectEntityId })
		.from(claim)
		.where(
			and(
				eq(claim.universeId, universeId),
				eq(claim.status, 'active'),
				or(eq(claim.subjectEntityId, placeId), eq(claim.objectEntityId, placeId))
			)
		);
	const around = new Set(ties.flatMap((tie) => (tie.to ? [tie.from, tie.to] : [tie.from])));
	around.add(placeId);
	const off = await offScreenEntries(conn, [...around], without);
	const held = off.held.has(placeId);
	const [brief, context] = await Promise.all([
		screenBrief(conn, universeId, 'brief', placeId, held),
		screenBrief(conn, universeId, 'context_pack', placeId, off.held.size > 0)
	]);
	return { onlyYou: off.onlyYou.has(placeId), held, brief, context };
}

export const load: LayoutServerLoad = async (event) => {
	const access = await requireTableAccess(event);
	const conn = db();
	// Read before the queries, so anything published while they run still counts as news.
	const streamHead = lastTableEventId(access.universe.id);

	const context = await runningSessionContext(conn, access.universe.id);
	const placeId = context?.placeEntityId ?? null;

	const pinStart = performance.now();
	// LOR-1234 (B22): the instant lane pins from the claims that hold at the session the GM
	// declared for this table; a claim that ended at session 5 is not a pin at session 6. No
	// declared session means every active claim, as before.
	// LOR-1795: this screen is on the table. What was read from a secret pins nobody.
	const [atSession, without] = await Promise.all([
		context?.sessionEntityId ? sessionOrdinalOf(conn, context.sessionEntityId) : null,
		offScreenClaimIds(conn, access.universe.id)
	]);
	const pins = context?.placeEntityId
		? await pinnedNeighbors(conn, context.placeEntityId, {
				atSession,
				locale: event.locals.locale,
				without
			})
		: [];
	const pinnedElapsedMs = Math.round((performance.now() - pinStart) * 100) / 100;

	const [pinCards, place, places, sessions, revealedPlaces, partialPlaces, ambientArtifact, scene] =
		await Promise.all([
			// #477: shared with the declare route (`context/+server.ts`) and its SSE broadcast,
			// so a pin never reaches the client without the `warm` field the card reads.
			pinCardsFor(conn, access.universe.id, pins, {
				atSession,
				locale: event.locals.locale,
				without
			}),
			placeOnScreen(conn, access.universe.id, placeId, without),
			// The declaration control's candidate list (decision E1's #72 lock-in: "an autocomplete
			// over place-typed entities", never a free-text box). Small by construction - most
			// universes hold a few dozen places at most - so listing them outright rather than
			// requiring a keystroke first is the honest instant-lane behaviour.
			// A tavern is a place and a recap is a session: each list is the kind and everything
			// the universe has put under it (LOR-1230).
			conn
				.select({
					id: entity.id,
					name: entity.name,
					slug: entity.slug,
					onlyYou: sql<boolean>`${entity.visibility} = 'gm_only'`
				})
				.from(entity)
				.where(
					and(eq(entity.universeId, access.universe.id), entityKindIsUnder(entity.kindId, 'place'))
				)
				.orderBy(asc(entity.name))
				.limit(50),
			// Newest session first, by its place on the table's timeline (LOR-1234), which is what
			// the interval of a claim is read against; the ordinal rides along so the control can
			// say which number it is declaring.
			conn
				.select({
					id: entity.id,
					name: entity.name,
					slug: entity.slug,
					ordinal: entity.sessionOrdinal,
					onlyYou: sql<boolean>`${entity.visibility} = 'gm_only'`
				})
				.from(entity)
				.where(
					and(
						eq(entity.universeId, access.universe.id),
						entityKindIsUnder(entity.kindId, 'session')
					)
				)
				.orderBy(desc(entity.sessionOrdinal))
				.limit(20),
			placeId ? revealedAmong(conn, [placeId]) : new Set<string>(),
			placeId ? entriesRevealedInPart(conn, [placeId]) : new Set<string>(),
			// Issue #69: the declared place's most recent ambient pack, if one has ever been
			// generated for it - summary only (id, description, layer count), never the layers
			// themselves. `AmbientPlayer.svelte` fetches the full layer list from
			// `w/[universe]/ambient/[id]` only once the GM actually presses play, so declaring a
			// place that already has a pack costs one indexed lookup here, not a fetch of every
			// layer's bytes.
			placeId
				? latestArtifact(conn, {
						universeId: access.universe.id,
						kind: 'ambient_pack',
						subjectEntityId: placeId
					})
				: null,
			sceneRef(conn, context?.workNodeId ?? null, { openOnly: true })
		]);

	const placeEntity = placeId ? (places.find((p) => p.id === placeId) ?? null) : null;
	const sessionEntity = context?.sessionEntityId
		? (sessions.find((s) => s.id === context.sessionEntityId) ?? null)
		: null;
	const ambientPack =
		ambientArtifact && isAmbientPackPayload(ambientArtifact.payload)
			? {
					id: ambientArtifact.id,
					// LOR-1795: a place that holds something keeps the pack's words off too.
					description: place.held ? '' : ambientArtifact.payload.description,
					quiet: place.held,
					layerCount: ambientArtifact.payload.layers.length,
					stale: ambientArtifact.stale
				}
			: null;

	return {
		universeId: access.universe.id,
		universeSlug: access.universe.slug,
		universeName: access.universe.name,
		userId: access.userId,
		streamHead,
		scene,
		context: context
			? {
					id: context.id,
					placeEntityId: context.placeEntityId,
					placeName: placeEntity?.name ?? null,
					placeSlug: placeEntity?.slug ?? null,
					placeOnlyYou: place.onlyYou,
					sessionOnlyYou: sessionEntity?.onlyYou ?? false,
					placeRevealed: placeId !== null && revealedPlaces.has(placeId),
					placePartial: partialPlaces.size > 0,
					sessionEntityId: context.sessionEntityId,
					sessionName: sessionEntity?.name ?? null,
					moment: context.moment,
					situation: context.situation,
					startedAt: context.startedAt.toISOString()
				}
			: null,
		pins: pinCards,
		pinnedElapsedMs,
		placeBrief: place.brief,
		placeContext: place.context,
		places,
		sessions,
		ambientPack
	};
};
