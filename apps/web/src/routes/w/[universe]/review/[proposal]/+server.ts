/**
 * One proposal: what a surface shows of it (`GET`) and the one decision taken on it (`POST`).
 * The queue, the entry's pane and Ask's drafted card all read and write here.
 *
 * The proposal id is in the path, and that is the guardrail-1 statement this file makes
 * structurally rather than by validation: one request decides exactly one proposal, there
 * is no array parameter to widen, no `all` verb to add, and a caller that wants to accept
 * two proposals has to make two requests and read two diffs to get there. Accept still
 * goes through `@canonry/db`'s `acceptProposal`, the single place a proposal's content
 * reaches canon, so nothing here is a second accept path either.
 *
 * A page address that used to be here (`/review/<id>`) leads to the queue with that
 * proposal open (RD8).
 */
import { error, redirect } from '@sveltejs/kit';
import {
	IDEA_ASPECTS,
	InsufficientCreditsError,
	takeDraftIdea,
	and,
	editPendingProposal,
	eq,
	inArray,
	markReadingWrong,
	ProposalNameTakenError,
	ProposalNotEditableError,
	pendingLinkRows,
	unmarkReadingWrong,
	READING_WRONG_REASON,
	ReadingCorrectionError,
	RelationTypeInvalidError,
	RelationTypeInverseUnavailableError,
	RelationTypeLabelConflictError,
	RelationTypeNotAdmittedError,
	SameAsNotOfferedError,
	openKeptPassages,
	settlePlot,
	universeAccessBySlug,
	type Db,
	type ProposalRow
} from '@canonry/db';
import { proposal } from '@canonry/db/schema';
import { leftOffNotice, writeIdea } from '@canonry/copilot';
import { identityGateway, modelFactory } from '#lib/server/copilot.ts';
import { messages, type Locale } from '#lib/i18n/index.ts';
import { db } from '#lib/server/db.ts';
import { decisionCard, priceOffers } from '#lib/server/decision-card.ts';
import { dropUndrafted } from '#lib/server/entry-review.ts';
import { kindCatalogueFor } from '#lib/server/kinds.ts';
import { scheduleIndexAfterAccept } from '#lib/server/jobs/index.ts';
import {
	acceptAnyProposalForUniverse,
	getProposal,
	rejectProposal,
	reopenProposal,
	setRejectReason,
	undoAcceptedProposal,
	ProposalAlreadyDecidedError,
	ProposalCannotBeAcceptedError,
	ProposalHasDiffError,
	ProposalNotAcceptedError,
	ProposalNotFoundError,
	RelationEndpointNotAcceptedError,
	UndoNotPossibleError,
	movedOnRefusal
} from '#lib/server/proposals.ts';
import { asUuid } from '#lib/server/uuid.ts';
import type { RequestHandler } from './$types';

const ACTIONS = [
	'accept',
	'removeSentences',
	'widenAndAccept',
	'reject',
	'reason',
	'undo',
	'readingWrong',
	'drop',
	'openKept',
	'keepPlot',
	'showPlot',
	'sameAs',
	'edit',
	'idea',
	'takeIdea'
] as const;
type Action = (typeof ACTIONS)[number];

function isAction(value: unknown): value is Action {
	return typeof value === 'string' && (ACTIONS as readonly string[]).includes(value);
}

async function requireUniverse(locals: App.Locals, universeSlug: string) {
	const t = messages(locals.locale);
	if (!locals.user) error(404, t.entry.errors.universeNotFound(universeSlug));
	const conn = db();
	const access = await universeAccessBySlug(conn, universeSlug, locals.user.id);
	if (!access) error(404, t.entry.errors.universeNotFound(universeSlug));
	return { conn, access, userId: locals.user.id, t };
}

export const GET: RequestHandler = async ({ params, request, locals }) => {
	if (request.headers.get('accept')?.includes('text/html')) {
		redirect(303, `/w/${params.universe}/proposals?item=${encodeURIComponent(params.proposal)}`);
	}
	const { conn, access, t } = await requireUniverse(locals, params.universe);
	if (!asUuid(params.proposal)) error(404, t.proposals.errors.proposalNotFound);
	const card = await decisionCard(conn, access.universe.id, params.proposal, locals.locale);
	if (!card) error(404, t.proposals.errors.proposalNotFound);
	await priceOffers(conn, locals.user!.id, card);
	return Response.json(card);
};

/** The links an accepted link type queued, with the ends that say which is which: the card of
 * an entry accepts its own right after. */
async function queuedLinks(conn: Db, accepted: ProposalRow) {
	const applied = (accepted.patch as { applied?: { unblocked?: { id: string }[] } } | null)
		?.applied;
	const ids = applied?.unblocked?.map((one) => one.id) ?? [];
	if (ids.length === 0) return [];
	const rows = await conn.select().from(proposal).where(inArray(proposal.id, ids));
	return rows.map((row) => ({
		id: row.id,
		fromEnd: row.targetEntityProposalId ?? row.targetEntityId,
		toEnd: row.relatedEntityProposalId ?? row.relatedEntityId
	}));
}

/** Issue #628: the type refused this pair of ends. Both ends are only known once accepted, so
 * this is the first moment the check can run; the card offers to widen what it admits. */
async function notAdmittedRefusal(
	conn: Db,
	universeId: string,
	locale: Locale,
	err: RelationTypeNotAdmittedError
) {
	const t = messages(locale);
	// An end can be a kind of the world's own, which has no bundle word (LOR-1230).
	const kinds = await kindCatalogueFor(conn, universeId, locale);
	const kindLabel = (key: string): string => kinds.label(key, t.proposals.diffCard.entityTypeLabel);
	const typeLabel = t.relationTypeLabel(err.typeKey)?.label ?? err.typeLabel;
	return Response.json(
		{
			message: t.import.review.errors.notAdmitted(
				typeLabel,
				kindLabel(err.fromType),
				kindLabel(err.toType)
			),
			notAdmitted: {
				relationTypeId: err.relationTypeId,
				typeLabel: err.typeLabel,
				typeKey: err.typeKey,
				fromType: err.fromType,
				toType: err.toType,
				addFrom: err.addFrom,
				addTo: err.addTo,
				shipped: err.shipped
			}
		},
		{ status: 409 }
	);
}

export const POST: RequestHandler = async ({ params, request, locals }) => {
	const { conn, access, userId, t } = await requireUniverse(locals, params.universe);
	const universeId = access.universe.id;
	const proposalId = params.proposal;

	const raw: unknown = await request.json().catch(() => null);
	const body = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
	if (!isAction(body.action)) error(400, t.proposals.errors.unknownAction);

	// Universe-scoped before anything is written: `acceptProposal` takes an id and would
	// happily apply a proposal belonging to a universe this session cannot see.
	const row = asUuid(proposalId) ? await getProposal(conn, universeId, proposalId) : null;
	if (!row) error(404, t.proposals.errors.proposalNotFound);

	const accept = async (
		choice: { removeSentences?: boolean; sameAsId?: string; widen?: boolean } = {}
	) => {
		const accepted = await acceptAnyProposalForUniverse(conn, universeId, proposalId, userId, {
			...choice,
			// LOR-1895: the card's "Only you", for a proposal that writes a link or a fact.
			onlyYou: body.onlyYou === true,
			// LOR-2259: the card's pictures the GM unticked.
			leftPictures: Array.isArray(body.leftPictures)
				? body.leftPictures.filter((id): id is string => typeof id === 'string')
				: [],
			// LOR-2006: the card the GM was shown; one an import has changed since is not accepted.
			seenVersion: typeof body.version === 'number' ? body.version : 0
		});
		// Issue #703: keep the index in step with a body this accept just rewrote. Index
		// engine only, so an accepted AI write still never triggers propagation.
		await scheduleIndexAfterAccept(conn, accepted, { userId, locale: locals.locale });
		// LOR-2078: the card the GM read may have had a name this accept left off.
		const notice = leftOffNotice(row.evidence, accepted.evidence, locals.locale);
		const queued = await queuedLinks(conn, accepted);
		return Response.json({
			id: accepted.id,
			outcome: accepted.outcome,
			...(notice ? { notice } : {}),
			...(queued.length > 0 ? { queued } : {})
		});
	};

	try {
		switch (body.action) {
			case 'accept':
				return await accept();
			case 'removeSentences':
				return await accept({ removeSentences: true });
			case 'sameAs': {
				const sameAsId = asUuid(body.sameAsId);
				if (!sameAsId) error(400, t.proposals.errors.unknownAction);
				return await accept({ sameAsId });
			}
			case 'widenAndAccept':
				// The widening comes from the admission check, never from the request: it adds what
				// the refusal of a plain accept showed the GM (guardrail 1).
				return await accept({ widen: true });
			case 'reject': {
				// The links, and link types, that may fall with a new entry, so the queue can take
				// them off and say so.
				const held =
					row.kind === 'create' || row.kind === 'draft_entity'
						? (await pendingLinkRows(conn, universeId, proposalId)).map((link) => link.id)
						: [];
				const rejected = await rejectProposal(conn, {
					universeId,
					proposalId,
					reason: null,
					decidedBy: userId
				});
				const dropped =
					held.length > 0
						? await conn
								.select({ id: proposal.id })
								.from(proposal)
								.where(and(inArray(proposal.id, held), eq(proposal.outcome, 'superseded')))
						: [];
				return Response.json({
					id: rejected.id,
					outcome: rejected.outcome,
					...(dropped.length > 0 ? { dropped: dropped.map((one) => one.id) } : {})
				});
			}
			case 'reason': {
				const reason = body.reason;
				if (typeof reason !== 'string' || reason.length === 0) {
					error(400, t.proposals.errors.missingRejectReason);
				}
				const updated = await setRejectReason(conn, { universeId, proposalId, reason });
				if (!updated) error(409, t.proposals.errors.notRejected);
				return Response.json({ id: updated.id, reason: updated.rejectReason });
			}
			case 'undo': {
				// A "no" taken back too: a rejection, a dropped candidate, a corrected reading.
				// Already waiting is what an undo asks for.
				if (row.outcome === 'pending') {
					return Response.json({ id: proposalId, outcome: 'pending' });
				}
				const decided = row.rejectReason === READING_WRONG_REASON ? 'readingWrong' : row.outcome;
				if (decided !== (body.undoing ?? 'accepted')) error(409, t.proposals.errors.cannotUndo);
				if (decided === 'readingWrong') {
					await unmarkReadingWrong(conn, { universeId, flagProposalId: proposalId });
					return Response.json({ id: proposalId, outcome: 'pending' });
				}
				const undo = row.outcome === 'accepted' ? undoAcceptedProposal : reopenProposal;
				const undone = await undo(conn, { universeId, proposalId });
				return Response.json({ id: undone.id, outcome: undone.outcome });
			}
			case 'readingWrong': {
				const claimId = asUuid(body.claimId);
				if (!claimId) error(400, t.proposals.errors.unknownAction);
				await markReadingWrong(conn, {
					universeId,
					flagProposalId: proposalId,
					claimId,
					decidedBy: userId
				});
				return Response.json({ id: proposalId });
			}
			case 'edit': {
				const text = (value: unknown) => (typeof value === 'string' ? value : undefined);
				const type = text(body.type);
				if (type !== undefined) {
					const kinds = await kindCatalogueFor(conn, universeId, locals.locale);
					if (!kinds.has(type)) error(400, t.proposals.errors.unknownAction);
				}
				await editPendingProposal(conn, {
					universeId,
					proposalId,
					edit: { name: text(body.name), type, body: text(body.body) },
					seenVersion: typeof body.version === 'number' ? body.version : 0
				});
				const card = await decisionCard(conn, universeId, proposalId, locals.locale);
				return Response.json(await priceOffers(conn, userId, card));
			}
			case 'idea':
			case 'takeIdea': {
				const aspect = IDEA_ASPECTS.find((one) => one === body.aspect);
				if (!aspect) error(400, t.proposals.errors.unknownAction);
				if (body.action === 'takeIdea') {
					await takeDraftIdea(conn, { universeId, proposalId, aspect });
				} else {
					try {
						await writeIdea({
							db: conn,
							userId,
							universeId,
							proposalId,
							aspect,
							locale: locals.locale,
							modelFactory,
							gateway: identityGateway
						});
					} catch (err) {
						if (err instanceof InsufficientCreditsError) {
							error(402, t.universe.ask.noCredits.title);
						}
						if (err instanceof ProposalNotFoundError) throw err;
						if (err instanceof ProposalAlreadyDecidedError) throw err;
						console.error('idea failed', err);
						error(502, t.universe.ask.idea.failed);
					}
				}
				return Response.json({ id: proposalId });
			}
			case 'drop':
				return Response.json({
					id: proposalId,
					// The candidates that went together, which an undo brings back one by one.
					ids: await dropUndrafted(conn, universeId, proposalId)
				});
			case 'openKept':
			case 'keepPlot':
			case 'showPlot': {
				// LOR-1979, LOR-2085: the GM writes a kept passage in the open, or settles the
				// marked sentences; the card is read again.
				if (body.action === 'openKept') await openKeptPassages(conn, { universeId, proposalId });
				else {
					const choice = body.action === 'keepPlot' ? 'keep' : 'show';
					await settlePlot(conn, {
						universeId,
						proposalId,
						choice,
						// The card the GM was shown, as for an accept.
						seenVersion: typeof body.version === 'number' ? body.version : 0
					});
				}
				const card = await decisionCard(conn, universeId, proposalId, locals.locale);
				if (card?.type !== 'change') error(404, t.proposals.errors.proposalNotFound);
				return Response.json({ diff: card.candidate.diff, marks: card.candidate.marks });
			}
		}
	} catch (err) {
		const refusal = movedOnRefusal(err, locals.locale);
		if (refusal) {
			return Response.json(
				{ message: refusal.error, movedOn: refusal.movedOn, cardChanged: refusal.cardChanged },
				{ status: 409 }
			);
		}
		if (err instanceof RelationTypeNotAdmittedError) {
			return notAdmittedRefusal(conn, universeId, locals.locale, err);
		}
		if (err instanceof ProposalNameTakenError) {
			error(409, t.proposals.errors.nameTaken(err.takenBy));
		}
		if (err instanceof ProposalNotEditableError) error(409, t.proposals.errors.notEditable);
		// Every message below is the reader's own: an error's own text is English and names ids.
		if (err instanceof ProposalNotFoundError) error(404, t.proposals.errors.proposalNotFound);
		if (err instanceof RelationEndpointNotAcceptedError) {
			error(409, t.import.review.errors.relationEndpointNotAccepted);
		}
		if (err instanceof ReadingCorrectionError) {
			error(
				409,
				err.code === 'textChanged'
					? t.entry.audit.readingUndoTooLate
					: t.entry.audit.readingCorrectionRefused
			);
		}
		if (err instanceof UndoNotPossibleError && err.reason === 'typeInUse') {
			error(409, t.proposals.errors.undoTypeInUse);
		}
		if (err instanceof UndoNotPossibleError && err.reason === 'cannotUndo') {
			error(409, t.proposals.errors.cannotUndo);
		}
		if (err instanceof UndoNotPossibleError && err.reason === 'busy') {
			error(409, t.proposals.errors.undoBusy);
		}
		if (err instanceof RelationTypeInvalidError) error(409, t.proposals.errors.predicateInvalid);
		if (err instanceof RelationTypeInverseUnavailableError) {
			error(409, t.proposals.errors.predicateInverseGone);
		}
		if (err instanceof RelationTypeLabelConflictError) {
			error(409, t.proposals.errors.predicateLabelTaken);
		}
		if (err instanceof ProposalHasDiffError) error(409, t.entry.review.cannotDrop);
		if (err instanceof SameAsNotOfferedError) error(409, t.proposals.errors.sameAsNotOffered);
		if (err instanceof ProposalAlreadyDecidedError) {
			error(409, t.proposals.errors.alreadyDecided);
		}
		if (err instanceof ProposalCannotBeAcceptedError) {
			error(409, t.proposals.errors.cannotAccept);
		}
		if (err instanceof ProposalNotAcceptedError) error(409, t.proposals.errors.nothingToUndo);
		if (err instanceof UndoNotPossibleError) error(409, t.proposals.errors.cannotUndo);
		throw err;
	}
};
