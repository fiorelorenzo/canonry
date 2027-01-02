/**
 * Issue #74: the two-tier dock's three named actions (decision E3 = C). Every action that
 * writes reaches this one POST with a `kind` discriminator, so the client's dock component
 * stays a thin set of buttons and the guardrail-1 boundary (proposal, never a direct write,
 * except the reveal path which never was canon-writing to begin with) lives in one place.
 */
import { error } from '@sveltejs/kit';
import {
	EntryHiddenError,
	revealChosen,
	revealedDrift,
	revealOffer,
	secretOpens,
	runningSessionContext,
	tapChoice,
	tapOffer,
	undoable,
	type Db,
	type RevealChosenInput,
	type RevealOffer
} from '@canonry/db';
import { plainWords } from '@canonry/lang';
import { fold } from '#lib/command/match.ts';
import type { Action } from '#lib/desk/evening.ts';
import { messages } from '#lib/i18n/index.ts';
import { playersParagraphs } from '@canonry/lang';
import { identityGateway, modelFactory } from '#lib/server/copilot.js';
import { db } from '#lib/server/db.ts';
import { commitSecret, keepUndo, previewReveal, undoReveal } from '#lib/server/reveal.ts';
import { publishTableEvent } from '#lib/server/table-stream.ts';
import { appendAction } from '../_server/deeds.js';
import { requireTableAccess } from '../_server/guard.js';
import {
	fireCreateChildLocation,
	fireMarkAsRevealed,
	fireNpcHere,
	NoSessionDeclaredError
} from '../_server/quick-actions.js';
import type { RequestHandler } from './$types';
import { overLimit } from '#lib/server/over-limit.ts';
import { MAX_NAME_CHARS } from '#lib/bounds.ts';

interface ActionBody {
	kind?: 'npc' | 'location' | 'reveal' | 'undo';
	/** Who or what the GM asked the Loremaster for, in their words. */
	hint?: string;
	label?: string;
	/** The place on the screen the button was pressed on. */
	placeEntityId?: string;
	/** Who or what `reveal` publishes; the declared place when absent. */
	entityId?: string;
	/** One sentence of the entry, as the desk showed it, in place of the whole entry. */
	sentence?: string;
	/** The desk's id for this press and its evening, which files the reveal in the log. */
	actionId?: string;
	evening?: string;
	/** Names what the screen's question was about, so the press is held to it. */
	asked?: string;
	/** LOR-2289: names the one secret sentence `reveal` gives, as the screen was shown it. */
	secret?: string;
	/** The GM ticked the entry's pictures. Without it none go. */
	pictures?: boolean;
	/** The GM ticked the sentences that may give the plot away. Without it none go. */
	marked?: boolean;
	/** Names the reveal `undo` takes back. */
	token?: string;
}

function isActionBody(value: unknown): value is ActionBody {
	return typeof value === 'object' && value !== null;
}

const NO_PLACE = '00000000-0000-0000-0000-000000000000';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The offered sentence that says `sentence`, whatever its marks. */
function sentenceNamed(offer: RevealOffer, sentence: string) {
	const said = fold(plainWords(sentence));
	return offer.parts.find(
		(part) => part.kind === 'sentence' && !part.known && fold(plainWords(part.text)) === said
	) as Extract<RevealOffer['parts'][number], { kind: 'sentence' }> | undefined;
}

/** What a reveal of one entry from the table would give its players and what would stay, with
 * the page they would read, for the question the screen asks (LOR-2272, LOR-2283). */
export const GET: RequestHandler = async (event) => {
	const access = await requireTableAccess(event);
	const t = messages(event.locals.locale).table.server;
	const conn = db();
	const entityId = event.url.searchParams.get('entity') ?? '';
	const tap = UUID.test(entityId) ? await tapOffer(conn, access.universe.id, entityId) : undefined;
	if (!tap) error(404, t.entryNotFound);
	if (tap!.offer.kept) error(400, t.gmOnly(tap!.offer.entity.name));
	const sentence = event.url.searchParams.get('sentence');
	const part = sentence ? sentenceNamed(tap!.offer, sentence) : undefined;
	// LOR-2289: a secret one is given on its own press, from what it would leave behind.
	const give =
		sentence && (!part || part.fence)
			? tap!.offer.secrets.find((one) => fold(plainWords(one.text)) === fold(plainWords(sentence)))
			: undefined;
	// Asked of the one pressed alone: one that would take more with it keeps its secret.
	const opens = give && (await secretOpens(conn, entityId, give.asked));
	const key = part?.fence ? undefined : part?.key;
	const ticked = {
		pictures: event.url.searchParams.get('pictures') === '1',
		marked: event.url.searchParams.get('marked') === '1'
	};
	const choice: Omit<RevealChosenInput, 'universeId' | 'entityId' | 'sessionEntityId'> | undefined =
		!sentence
			? tapChoice(tap!, ticked)
			: key
				? { sentences: [key], headings: [], claimIds: [] }
				: undefined;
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
				{ universeSlug: access.universe.slug, entitySlug: tap!.offer.entity.slug },
				event.locals.locale
			)
		: null;
	return Response.json(
		{
			...(sentence
				? {
						sentences: key ? 1 : 0,
						marked: 0,
						pictures: 0,
						names: 0,
						secret: !!part?.fence || !!give,
						give: opens ? give : null
					}
				: {
						sentences: tap!.sentences.length,
						marked: tap!.marked.length,
						pictures: tap!.pictures.length,
						names: tap!.names
					}),
			asked: tap!.asked,
			page: preview?.preview.view ?? null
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
	// Taken back from wherever the table is now: it names what it undoes.
	if (body.kind === 'undo') {
		const undone = await undoReveal(
			conn,
			{
				userId: access.userId,
				universeId: access.universe.id,
				token: String(body.token ?? '')
			},
			event.locals.locale
		);
		if (!undone) error(409, messages(event.locals.locale).reveal.undoFailed);
		return Response.json({ ok: true });
	}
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
						body: playersParagraphs(patch.body ?? ''),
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
		const ticked = {
			pictures: body.pictures === true,
			marked: body.marked === true,
			asked: String(body.asked ?? '')
		};
		const secret = typeof body.secret === 'string' ? body.secret : null;
		/** What the GM held of a secret, for the line under the room. */
		let said = body.sentence ?? null;
		/** Says the reveal to every screen, and keeps it on the session's log. */
		const revealed = async (token: string, older: boolean) => {
			publishTableEvent(access.universe.id, 'reveal', {
				entityId: target.id,
				name: target.name,
				confirmedAt: new Date().toISOString(),
				older
			});
			const action: Action | null =
				UUID.test(body.actionId ?? '') && body.evening === context.id
					? {
							id: body.actionId!,
							evening: context.id,
							at: new Date().toISOString(),
							kind: 'reveal',
							entityId: target.id,
							name: target.name,
							sentence: said,
							...(secret !== null && { secret: true }),
							token
						}
					: null;
			if (action) {
				await appendAction(conn, access.universe.id, action);
				publishTableEvent(access.universe.id, 'deed', { action });
			}
			return Response.json({ ok: true, undo: token, action });
		};
		try {
			if (secret) {
				const offer = await revealOffer(conn, access.universe.id, target.id);
				said = offer?.secrets.find((one) => one.asked === secret)?.text ?? null;
				const made = await commitSecret(
					conn,
					{
						universeId: access.universe.id,
						entityId: target.id,
						sessionEntityId: context.sessionEntityId,
						asked: secret,
						confirmedBy: access.userId
					},
					event.locals.locale
				);
				if (made.outcome !== 'revealed') {
					const words = messages(event.locals.locale).reveal;
					error(409, made.outcome === 'closed' ? words.secretHow : words.changed);
				}
				return revealed(made.undo, false);
			}
			const { result, snapshot } = await undoable(
				conn,
				{
					universeId: access.universe.id,
					entityId: target.id,
					sessionEntityId: context.sessionEntityId
				},
				async (tx: Db) => {
					if (!body.sentence) {
						return fireMarkAsRevealed(
							{ ...actionContext, db: tx },
							target.id,
							access.userId,
							ticked
						);
					}
					const offer = await revealOffer(tx, access.universe.id, target.id);
					const key = offer && sentenceNamed(offer, body.sentence)?.key;
					if (!key || !context.sessionEntityId) return 'changed';
					return revealChosen(tx, {
						universeId: access.universe.id,
						entityId: target.id,
						sessionEntityId: context.sessionEntityId,
						confirmedBy: access.userId,
						sentences: [key],
						headings: [],
						claimIds: []
					});
				}
			);
			// Nothing was written: no device is told of a reveal that did not happen.
			if (result === 'changed') {
				const tap = await tapOffer(conn, access.universe.id, target.id);
				const things = messages(event.locals.locale).reveal.things({
					sentences: (tap?.sentences.length ?? 0) + (ticked.marked ? (tap?.marked.length ?? 0) : 0),
					pictures: ticked.pictures ? (tap?.pictures.length ?? 0) : 0
				});
				error(409, t.askedChanged(target.name, things));
			}
			// Told before and edited since: a tap leaves players on the copy they had (RD11).
			const older = (await revealedDrift(conn, access.universe.id, target.id)).length > 0;
			if (result === 'nothing') {
				const home = messages(event.locals.locale).table.home;
				error(409, older ? home.revealedOlder(target.name) : t.nothingToGive(target.name));
			}
			return revealed(keepUndo(access.userId, snapshot), older);
		} catch (err) {
			if (err instanceof NoSessionDeclaredError) error(400, err.message);
			if (err instanceof EntryHiddenError) {
				error(400, messages(event.locals.locale).table.server.placeKept);
			}
			throw err;
		}
	}

	error(400, t.unknownActionKind(String(body.kind)));
};
