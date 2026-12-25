/**
 * Issue #80, guardrail 1 at the table: "a quick note taken at the table becomes a
 * proposal, never a direct write, and it is marked as one." No model involved - capture is
 * a deterministic append onto the target entity's current body, computed once here and
 * stored as the proposal's full `after` text, the same "diff computed once, applied exactly
 * as shown on accept" shape every other proposal in this product already uses. Per decision
 * G8 = B, table mode never surfaces this for review while the session is open; it lands in
 * the ordinary proposal inbox, silent until the GM leaves the table (SPEC.md §8, "notes
 * taken during play turn into entry proposals after the session, not during it").
 */
import { error } from '@sveltejs/kit';
import {
	createProposalPlan,
	recordProposalDiff,
	runningSessionContext,
	setProposalPlanStatus
} from '@canonry/db';
import { VERBATIM_CAPTURE_MODEL_ID } from '@canonry/db/schema';
import { dateFormat, messages } from '#lib/i18n/index.ts';
import { db } from '#lib/server/db.ts';
import { publishTableEvent } from '#lib/server/table-stream.ts';
import { requireTableAccess } from '../_server/guard.js';
import type { RequestHandler } from './$types';
import { overLimit } from '#lib/server/over-limit.ts';
import { MAX_NOTE_CHARS } from '#lib/bounds.ts';

interface NoteBody {
	targetEntityId?: string;
	note?: string;
}

function isNoteBody(value: unknown): value is NoteBody {
	return typeof value === 'object' && value !== null;
}

export const POST: RequestHandler = async (event) => {
	const access = await requireTableAccess(event);
	const t = messages(event.locals.locale).table.server;
	const raw: unknown = await event.request.json().catch(() => ({}));
	const body = isNoteBody(raw) ? raw : {};

	const note = (body.note ?? '').trim();
	const targetEntityId = body.targetEntityId;
	if (!note) error(400, t.noteEmpty);
	const over = overLimit(event.locals.locale, MAX_NOTE_CHARS, note);
	if (over) error(400, over);
	if (!targetEntityId) error(400, t.pickNoteTarget);

	const conn = db();
	const target = await conn.query.entity.findFirst({
		where: (entity, { and, eq }) =>
			and(eq(entity.id, targetEntityId), eq(entity.universeId, access.universe.id)),
		columns: { id: true, name: true, body: true }
	});
	if (!target) error(404, t.entryNotFound);

	const context = await runningSessionContext(conn, access.universe.id);
	const when = dateFormat(event.locals.locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
		new Date()
	);
	const afterBody =
		target.body.length > 0
			? `${target.body}\n\n**Table note, ${when}:** ${note}`
			: `**Table note, ${when}:** ${note}`;

	const { plan, proposals } = await createProposalPlan(conn, {
		universeId: access.universe.id,
		trigger: 'table',
		// No model anywhere: the words are the GM's (guardrail 2, `proposal.origin`).
		origin: 'gm',
		triggerEntityId: target.id,
		summary: `A quick table note about ${target.name}`,
		candidateCap: 1,
		estimatedCredits: 0,
		candidates: [
			{
				kind: 'update',
				targetEntityId: target.id,
				rationale: t.quickNoteRationale(Boolean(context?.placeEntityId)),
				evidence: {
					source: 'table-quick-note',
					sessionContextId: context?.id ?? null,
					note,
					capturedAt: new Date().toISOString()
				},
				rank: 0
			}
		]
	});
	const created = proposals[0];
	if (!created) error(500, t.noteProposalFailed);

	const proposal = await recordProposalDiff(conn, {
		proposalId: created.id,
		patch: { summary: `Table note: ${note.slice(0, 80)}`, before: target.body, after: afterBody },
		provider: 'canonry-table',
		modelId: VERBATIM_CAPTURE_MODEL_ID,
		credits: 0
	});
	// Issue #345: the note's full `after` text is written above, so this plan has nothing
	// left to generate. Left at `ready` the review surfaces show C3's checklist and a
	// "Generate diffs" button for a candidate that already carries its prose.
	await setProposalPlanStatus(conn, plan.id, 'spent');

	publishTableEvent(access.universe.id, 'proposal', {
		proposalId: proposal.id,
		kind: proposal.kind,
		targetEntityId: target.id,
		targetName: target.name,
		preview: note.slice(0, 120),
		via: 'quick-note'
	});

	return Response.json({ ok: true, proposal });
};
