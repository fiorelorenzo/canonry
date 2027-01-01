/**
 * Issue #74: the two-tier dock's three named actions (decision E3 = C). Every action that
 * writes reaches this one POST with a `kind` discriminator, so the client's dock component
 * stays a thin set of buttons and the guardrail-1 boundary (proposal, never a direct write,
 * except the reveal path which never was canon-writing to begin with) lives in one place.
 */
import { error } from '@sveltejs/kit';
import {
	EntryHiddenError,
	entriesRevealedInPart,
	revealedDrift,
	runningSessionContext,
	tapChoice,
	tapOffer,
	type Db,
	type RevealChosenInput,
	type RevealOffer
} from '@canonry/db';
import { plainQuote } from '@canonry/lang';
import { fold } from '#lib/command/match.ts';
import type { Action } from '#lib/desk/evening.ts';
import { messages } from '#lib/i18n/index.ts';
import { stripMentionSyntax } from '#lib/markdown.ts';
import { identityGateway, modelFactory } from '#lib/server/copilot.js';
import { db } from '#lib/server/db.ts';
import { commitReveal, previewReveal } from '#lib/server/reveal.ts';
import { publishTableEvent } from '#lib/server/table-stream.ts';
import { appendAction } from '../_server/deeds.js';
import { requireTableAccess } from '../_server/guard.js';
import { fireCreateChildLocation, fireNpcHere } from '../_server/quick-actions.js';
import type { RequestHandler } from './$types';
import { overLimit } from '#lib/server/over-limit.ts';
import { MAX_NAME_CHARS } from '#lib/bounds.ts';

interface ActionBody {
	kind?: 'npc' | 'location' | 'reveal';
	/** Who or what the GM asked the Loremaster for, in their words. */
	hint?: string;
	/** One sentence of the entry, as the desk showed it, in place of the whole entry. */
	sentence?: string;
	/** The desk's id for this press and its evening, which files the reveal in the log. */
	actionId?: string;
	evening?: string;
	label?: string;
	/** The place on the screen the button was pressed on. */
	placeEntityId?: string;
	/** Who or what `reveal` publishes; the declared place when absent. */
	entityId?: string;
	/** The GM's yes to giving players the rest of an entry they know in part. */
	confirmed?: boolean;
	/** The GM ticked the entry's pictures. Without it none go. */
	pictures?: boolean;
	/** The GM ticked the sentences that may give the plot away. Without it none go. */
	marked?: boolean;
	/** What the card showed, as `GET` named it. A reveal publishes that and nothing else. */
	fingerprint?: string;
}

function isActionBody(value: unknown): value is ActionBody {
	return typeof value === 'object' && value !== null;
}

const NO_PLACE = '00000000-0000-0000-0000-000000000000';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The offered sentence that says `sentence`, whatever its marks. */
function sentenceKey(offer: RevealOffer, sentence: string) {
	const said = fold(plainQuote(sentence));
	return offer.parts.find(
		(part) => part.kind === 'sentence' && !part.known && fold(plainQuote(part.text)) === said
	)?.key;
}

/** What a reveal from the table publishes: one sentence, or what a tap takes of the entry.
 * `choice` is missing when the sentence is no longer on offer. */
async function chosen(
	conn: Db,
	universeId: string,
	entityId: string,
	asked: { sentence: string | null; pictures: boolean; marked: boolean }
) {
	const tap = await tapOffer(conn, universeId, entityId);
	if (!tap) return undefined;
	if (!asked.sentence) return { tap, key: undefined, choice: tapChoice(tap, asked) };
	const key = sentenceKey(tap.offer, asked.sentence);
	const choice: Omit<RevealChosenInput, 'universeId' | 'entityId' | 'sessionEntityId'> | undefined =
		key ? { sentences: [key], headings: [], claimIds: [] } : undefined;
	return { tap, key, choice };
}

/** What a reveal of one entry from the table would give its players and what would stay, with
 * the page they would read, for the question the screen asks (LOR-2272, LOR-2283). */
export const GET: RequestHandler = async (event) => {
	const access = await requireTableAccess(event);
	const t = messages(event.locals.locale).table.server;
	const conn = db();
	const entityId = event.url.searchParams.get('entity') ?? '';
	const sentence = event.url.searchParams.get('sentence');
	const found = UUID.test(entityId)
		? await chosen(conn, access.universe.id, entityId, {
				sentence,
				pictures: event.url.searchParams.get('pictures') === '1',
				marked: event.url.searchParams.get('marked') === '1'
			})
		: undefined;
	if (!found) error(404, t.entryNotFound);
	const { tap, key, choice } = found!;
	const context = await runningSessionContext(conn, access.universe.id);
	const preview = choice
		? await previewReveal(
				conn,
				{
					...choice,
					universeId: access.universe.id,
					entityId,
					sessionEntityId: context?.sessionEntityId ?? null,
					confirmedBy: access.userId
				},
				{ universeSlug: access.universe.slug, entitySlug: tap.offer.entity.slug },
				event.locals.locale
			).then((made) => made.preview)
		: null;
	const words = (keys: string[]) =>
		tap.offer.parts.flatMap((part) =>
			part.kind === 'sentence' && keys.includes(part.key) ? [plainQuote(part.text)] : []
		);
	return Response.json(
		{
			...(sentence
				? {
						sentences: key ? 1 : 0,
						marked: 0,
						pictures: 0,
						names: 0,
						text: key ? words([key]) : [],
						markedText: []
					}
				: {
						sentences: tap.sentences.length,
						marked: tap.marked.length,
						pictures: tap.pictures.length,
						names: tap.names,
						text: words(tap.sentences),
						markedText: words(tap.marked)
					}),
			page: preview?.view ?? null,
			fingerprint: preview?.fingerprint ?? null
		},
		{ headers: { 'cache-control': 'no-store' } }
	);
};

export const POST: RequestHandler = async (event) => {
	const access = await requireTableAccess(event);
	const t = messages(event.locals.locale).table.server;
	const raw: unknown = await event.request.json().catch(() => ({}));
	const body = isActionBody(raw) ? raw : {};

	const conn = db();
	const context = await runningSessionContext(conn, access.universe.id);
	// A reveal names what it reveals and needs no place; the rest happens where the party is.
	if (!context || (!context.placeEntityId && body.kind !== 'reveal')) {
		error(400, t.declareBeforeAction);
	}
	// Another device may have moved the party since this screen was drawn, and a reveal
	// cannot be taken back.
	if ((body.placeEntityId ?? null) !== context.placeEntityId) error(409, t.placeMoved);

	// `language` and `body` come along because a drafted NPC's prose has to be written in the
	// place's own language rather than the GM's interface language (SPEC.md §17): the two are
	// decided here, once, where the request already knows both.
	const placeRow = await conn.query.entity.findFirst({
		where: (entity, { and, eq }) =>
			and(
				eq(entity.id, context.placeEntityId ?? NO_PLACE),
				eq(entity.universeId, access.universe.id)
			),
		columns: { name: true, language: true, body: true }
	});
	const placeName = placeRow?.name ?? 'this place';
	const placeLanguage = placeRow?.language ?? null;
	const placeBody = placeRow?.body ?? '';
	const actionContext = {
		db: conn,
		universeId: access.universe.id,
		userId: access.userId,
		placeEntityId: context.placeEntityId ?? '',
		placeName,
		locale: event.locals.locale,
		placeLanguage,
		placeBody,
		sessionEntityId: context.sessionEntityId,
		aiEnabled: access.universe.aiEnabled,
		modelFactory,
		gateway: identityGateway
	};

	if (body.kind === 'npc') {
		// SPEC.md §8.1's own timeline: "the tap is instant lane, no model involved. The NPC
		// itself drafts in the slow lane, always background, always optional." The
		// acknowledgement publishes and the response returns before `fireNpcHere` resolves;
		// the actual draft (or scaffold fallback) lands on the stream separately, whenever it
		// finishes, however long that takes.
		publishTableEvent(access.universe.id, 'quick-action', {
			action: 'npc-here',
			status: 'drafting',
			placeEntityId: context.placeEntityId
		});

		fireNpcHere({ ...actionContext, hint: String(body.hint ?? '').slice(0, MAX_NAME_CHARS) })
			.then((result) => {
				const patch = result.proposal.patch as { name?: string; body?: string };
				publishTableEvent(access.universe.id, 'proposal', {
					// Guardrail 3: the draft is read at the table with what it was drafted
					// from, which is the place's name and none of its text.
					draft: {
						name: patch.name ?? '',
						body: stripMentionSyntax(patch.body ?? ''),
						place: placeName
					},
					proposalId: result.proposal.id,
					kind: result.proposal.kind,
					rationale: result.proposal.rationale,
					drafted: result.drafted,
					unavailableReason: result.unavailableReason ?? null,
					via: 'npc-here'
				});
			})
			.catch((err: unknown) => {
				const reason = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
				publishTableEvent(access.universe.id, 'quick-action', {
					action: 'npc-here',
					status: 'failed',
					reason
				});
			});

		return Response.json({ ok: true, status: 'drafting' });
	}

	if (body.kind === 'location') {
		const label = (body.label ?? '').trim();
		if (!label) error(400, t.nameLocationBeforeCreating);
		const over = overLimit(event.locals.locale, MAX_NAME_CHARS, label);
		if (over) error(400, over);
		const proposal = await fireCreateChildLocation(actionContext, label);
		publishTableEvent(access.universe.id, 'quick-action', {
			action: 'create-child-location',
			proposalId: proposal.id,
			label
		});
		publishTableEvent(access.universe.id, 'proposal', {
			proposalId: proposal.id,
			kind: proposal.kind,
			rationale: proposal.rationale,
			via: 'create-child-location'
		});
		return Response.json({ ok: true, proposal });
	}

	if (body.kind === 'reveal') {
		const target = await conn.query.entity.findFirst({
			where: (entity, { and, eq }) =>
				and(
					eq(entity.id, body.entityId ?? (context.placeEntityId as string)),
					eq(entity.universeId, access.universe.id)
				),
			columns: { id: true, name: true, visibility: true }
		});
		if (!target) error(404, t.entryNotFound);
		// The players' wiki would drop it anyway; saying so beats a tap that does nothing.
		if (target.visibility === 'gm_only') error(400, t.gmOnly(target.name));
		// Somebody else revealed part of it since the screen was drawn: the question asked was another.
		if (
			!body.sentence &&
			body.confirmed !== true &&
			(await entriesRevealedInPart(conn, [target.id])).size > 0
		) {
			error(409, t.knownInPart(target.name));
		}
		if (!context.sessionEntityId) error(400, t.noSessionDeclared);
		const changed = messages(event.locals.locale).reveal.changed;
		const found = await chosen(conn, access.universe.id, target.id, {
			sentence: body.sentence ?? null,
			pictures: body.pictures === true,
			marked: body.marked === true
		});
		if (!found?.choice) error(409, changed);
		let made;
		try {
			made = await commitReveal(
				conn,
				{
					...found!.choice!,
					universeId: access.universe.id,
					entityId: target.id,
					sessionEntityId: context.sessionEntityId,
					confirmedBy: access.userId
				},
				{ universeSlug: access.universe.slug, entitySlug: found!.tap.offer.entity.slug },
				event.locals.locale,
				String(body.fingerprint ?? '')
			);
		} catch (err) {
			if (err instanceof EntryHiddenError) {
				error(400, messages(event.locals.locale).table.server.placeKept);
			}
			throw err;
		}
		// The words changed since the card was drawn: it asks again with the new ones.
		if (made.outcome === 'changed') error(409, changed);
		publishTableEvent(access.universe.id, 'reveal', {
			entityId: target.id,
			name: target.name,
			confirmedAt: new Date().toISOString(),
			// Told before and edited since: a tap leaves players on the copy they had (RD11).
			older: (await revealedDrift(conn, access.universe.id, target.id)).length > 0
		});
		let action: Action | null = null;
		if (made.undo && UUID.test(body.actionId ?? '') && body.evening === context.id) {
			action = {
				id: body.actionId!,
				evening: context.id,
				at: new Date().toISOString(),
				kind: 'reveal',
				entityId: target.id,
				name: target.name,
				sentence: body.sentence ?? null,
				token: made.undo
			};
			await appendAction(conn, access.universe.id, action);
			publishTableEvent(access.universe.id, 'deed', { action });
		}
		return Response.json({ ok: true, undo: made.undo ?? null, action });
	}

	error(400, t.unknownActionKind(String(body.kind)));
};
