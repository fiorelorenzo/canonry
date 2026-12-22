/**
 * Issue #345: the write seam every in-place review surface uses, so reviewing a proposal
 * where it was born needs no per-page copy of the four form actions the plan screen has.
 *
 * The proposal id is in the path, and that is the guardrail-1 statement this file makes
 * structurally rather than by validation: one request decides exactly one proposal, there
 * is no array parameter to widen, no `all` verb to add, and a caller that wants to accept
 * two proposals has to make two requests and read two diffs to get there. Accept still
 * goes through `@canonry/db`'s `acceptProposal`, the single place a proposal's content
 * reaches canon, so nothing here is a second accept path either.
 *
 * `GET` exists for a surface that knows a proposal id and nothing else (Ask's drafted
 * card): it returns the same enriched candidate the queue renders, so what a GM reads
 * before accepting inline is byte-for-byte what the inbox would have shown them.
 */
import { error } from '@sveltejs/kit';
import {
	RelationTypeInvalidError,
	RelationTypeInverseUnavailableError,
	RelationTypeLabelConflictError,
	universeAccessBySlug
} from '@canonry/db';
import { messages } from '#lib/i18n/index.ts';
import { db } from '#lib/server/db.ts';
import { scheduleIndexAfterAccept } from '#lib/server/jobs/index.ts';
import {
	acceptAnyProposalForUniverse,
	rejectProposal,
	reviewableProposalById,
	setRejectReason,
	undoAcceptedProposal,
	ProposalAlreadyDecidedError,
	ProposalCannotBeAcceptedError,
	ProposalNotAcceptedError,
	ProposalNotFoundError,
	UndoNotPossibleError,
	movedOnRefusal
} from '#lib/server/proposals.ts';
import { requireProposalDecider } from '#lib/server/proposal-gate.ts';
import type { RequestHandler } from './$types';

const ACTIONS = ['accept', 'reject', 'reason', 'undo'] as const;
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

export const GET: RequestHandler = async ({ params, locals }) => {
	const { conn, access, t } = await requireUniverse(locals, params.universe);
	const candidate = await reviewableProposalById(conn, access.universe.id, params.proposal);
	if (!candidate) error(404, t.proposals.errors.proposalNotFound);
	return Response.json({ candidate });
};

export const POST: RequestHandler = async ({ params, request, locals }) => {
	const { conn, access, userId, t } = await requireUniverse(locals, params.universe);
	requireProposalDecider(access, locals.locale);

	const raw: unknown = await request.json().catch(() => null);
	const body = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
	if (!isAction(body.action)) error(400, t.proposals.errors.unknownAction);

	// Universe-scoped before anything is written: `acceptProposal` takes an id and would
	// happily apply a proposal belonging to a universe this session cannot see.
	const candidate = await reviewableProposalById(conn, access.universe.id, params.proposal);
	if (!candidate) error(404, t.proposals.errors.proposalNotFound);

	try {
		switch (body.action) {
			case 'accept': {
				const accepted = await acceptAnyProposalForUniverse(
					conn,
					access.universe.id,
					params.proposal,
					userId
				);
				// Issue #703: keep the index in step with a body this accept just rewrote. Index
				// engine only, so an accepted AI write still never triggers propagation.
				await scheduleIndexAfterAccept(conn, accepted, { userId, locale: locals.locale });
				return Response.json({ id: accepted.id, outcome: accepted.outcome });
			}
			case 'reject': {
				const rejected = await rejectProposal(conn, {
					universeId: access.universe.id,
					proposalId: params.proposal,
					reason: null,
					decidedBy: userId
				});
				return Response.json({ id: rejected.id, outcome: rejected.outcome });
			}
			case 'reason': {
				const reason = body.reason;
				if (typeof reason !== 'string' || reason.length === 0) {
					error(400, t.proposals.errors.missingRejectReason);
				}
				const updated = await setRejectReason(conn, {
					universeId: access.universe.id,
					proposalId: params.proposal,
					reason
				});
				if (!updated) error(409, t.proposals.errors.notRejected);
				return Response.json({ id: updated.id, reason: updated.rejectReason });
			}
			case 'undo': {
				const undone = await undoAcceptedProposal(conn, {
					universeId: access.universe.id,
					proposalId: params.proposal
				});
				return Response.json({ id: undone.id, outcome: undone.outcome });
			}
		}
	} catch (err) {
		const refusal = movedOnRefusal(err, locals.locale);
		if (refusal) {
			return Response.json({ message: refusal.error, movedOn: refusal.movedOn }, { status: 409 });
		}
		if (err instanceof ProposalNotFoundError) error(404, err.message);
		if (err instanceof RelationTypeInvalidError) error(409, t.proposals.errors.predicateInvalid);
		if (err instanceof RelationTypeInverseUnavailableError) {
			error(409, t.proposals.errors.predicateInverseGone);
		}
		if (err instanceof RelationTypeLabelConflictError) {
			error(409, t.proposals.errors.predicateLabelTaken);
		}
		if (
			err instanceof ProposalAlreadyDecidedError ||
			err instanceof ProposalCannotBeAcceptedError ||
			err instanceof ProposalNotAcceptedError ||
			err instanceof UndoNotPossibleError
		) {
			error(409, err.message);
		}
		throw err;
	}
};
