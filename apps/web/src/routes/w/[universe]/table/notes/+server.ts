/**
 * Issue #80, guardrail 1 at the table: "a quick note taken at the table becomes a
 * proposal, never a direct write, and it is marked as one." No model involved - capture is
 * a deterministic append onto the target entity's current body, in a secret block (LOR-2272),
 * computed once here and
 * stored as the proposal's full `after` text, the same "diff computed once, applied exactly
 * as shown on accept" shape every other proposal in this product already uses. Per decision
 * G8 = B, table mode never surfaces this for review while the session is open; it lands in
 * the ordinary proposal inbox, silent until the GM leaves the table (SPEC.md §8, "notes
 * taken during play turn into entry proposals after the session, not during it").
 *
 * `GET` answers every entry of the world by name, asked for when the note form opens, since a
 * note can be about any of them (LOR-2253). The device gives each note an id, so one sent again
 * after its answer was lost is the note already filed and not a second one.
 */
import { error } from '@sveltejs/kit';
import { asSecretBlock } from '@canonry/lang';
import {
	and,
	asc,
	createProposalPlan,
	eq,
	recordProposalDiff,
	runningSessionContext,
	setProposalPlanStatus,
	sql,
	type Db
} from '@canonry/db';
import { entity, proposal, VERBATIM_CAPTURE_MODEL_ID } from '@canonry/db/schema';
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
	/** The device's own id for this note, the same each time it is sent again. */
	clientId?: string;
}

function isNoteBody(value: unknown): value is NoteBody {
	return typeof value === 'object' && value !== null;
}

export const GET: RequestHandler = async (event) => {
	const access = await requireTableAccess(event);
	const entries = await db()
		.select({
			id: entity.id,
			name: entity.name,
			slug: entity.slug,
			onlyYou: sql<boolean>`${entity.visibility} = 'gm_only'`
		})
		.from(entity)
		.where(eq(entity.universeId, access.universe.id))
		.orderBy(asc(entity.name));
	return Response.json({ entries }, { headers: { 'cache-control': 'no-store' } });
};

export const POST: RequestHandler = async (event) => {
	const access = await requireTableAccess(event);
	const t = messages(event.locals.locale).table.server;
	const raw: unknown = await event.request.json().catch(() => ({}));
	const body = isNoteBody(raw) ? raw : {};

	const note = (body.note ?? '').trim();
	const targetEntityId = body.targetEntityId;
	const clientId = typeof body.clientId === 'string' ? body.clientId.slice(0, 64) : null;
	if (!note) error(400, t.noteEmpty);
	const over = overLimit(event.locals.locale, MAX_NOTE_CHARS, note);
	if (over) error(400, over);
	if (!targetEntityId) error(400, t.pickNoteTarget);

	const conn = db();
	const target = await conn.query.entity.findFirst({
		where: (entity, { and, eq }) =>
			and(eq(entity.id, targetEntityId), eq(entity.universeId, access.universe.id)),
		columns: { id: true, name: true, body: true, visibility: true }
	});
	if (!target) error(404, t.entryNotFound);

	const context = await runningSessionContext(conn, access.universe.id);
	const when = dateFormat(event.locals.locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
		new Date()
	);
	// LOR-2272: what the GM noticed at the table is theirs, so it goes in hidden from players.
	const block = asSecretBlock(`${t.noteLabel(when)}: ${note}`);
	const afterBody = target.body.length > 0 ? `${target.body}\n\n${block}` : block;

	const { proposal: filed, again } = await conn.transaction(async (tx) => {
		const db = tx as unknown as Db;
		if (clientId) {
			// Two sends of one note at once: the second waits here and finds the first.
			await tx.execute(
				sql`select pg_advisory_xact_lock(hashtextextended(${`canonry:table-note:${clientId}`}, 0))`
			);
			const [sent] = await tx
				.select()
				.from(proposal)
				.where(
					and(
						eq(proposal.universeId, access.universe.id),
						eq(proposal.trigger, 'table'),
						sql`${proposal.evidence} ->> 'clientId' = ${clientId}`
					)
				)
				.limit(1);
			if (sent) return { proposal: sent, again: true };
		}

		const { plan, proposals } = await createProposalPlan(db, {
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
						clientId,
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

		const drafted = await recordProposalDiff(db, {
			proposalId: created.id,
			patch: { summary: `Table note: ${note.slice(0, 80)}`, before: target.body, after: afterBody },
			provider: 'canonry-table',
			modelId: VERBATIM_CAPTURE_MODEL_ID,
			credits: 0
		});
		// Issue #345: the note's full `after` text is written above, so this plan has nothing
		// left to generate. Left at `ready` the review surfaces show C3's checklist and a
		// "Generate diffs" button for a candidate that already carries its prose.
		await setProposalPlanStatus(db, plan.id, 'spent');

		return { proposal: drafted, again: false };
	});
	if (again) return Response.json({ ok: true, proposal: filed });

	publishTableEvent(access.universe.id, 'proposal', {
		proposalId: filed.id,
		kind: filed.kind,
		targetEntityId: target.id,
		targetName: target.name,
		targetOnlyYou: target.visibility === 'gm_only',
		preview: note.slice(0, 120),
		via: 'quick-note'
	});

	return Response.json({ ok: true, proposal: filed });
};
