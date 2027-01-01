/**
 * Issue #80, guardrail 1 at the table: a note becomes a proposal, never a direct write, and it
 * is marked as the GM's own words. No model: the words are appended to the entry in a secret
 * block (LOR-2272) and filed as the diff the GM accepts later. Per decision G8 = B the queue
 * says nothing while the evening runs.
 */
import { asSecretBlock } from '@canonry/lang';
import {
	and,
	createProposalPlan,
	eq,
	recordProposalDiff,
	setProposalPlanStatus,
	sql,
	type Db
} from '@canonry/db';
import { proposal, proposalPlan, VERBATIM_CAPTURE_MODEL_ID } from '@canonry/db/schema';
import { dateFormat, messages, type Locale } from '#lib/i18n/index.ts';

export interface TableNote {
	universeId: string;
	targetEntityId: string;
	note: string;
	/** The device's own id, so the same note sent again is the one already filed. */
	clientId: string;
	eveningId: string;
	at: Date;
	locale: Locale;
}

const sent = (universeId: string, clientId: string) =>
	and(
		eq(proposal.universeId, universeId),
		eq(proposal.trigger, 'table'),
		sql`${proposal.evidence} ->> 'clientId' = ${clientId}`
	);

/** The proposal of a note, filed now or already; `null` when the entry is not in this world. */
export async function fileNote(conn: Db, input: TableNote) {
	const t = messages(input.locale).table.server;
	const target = await conn.query.entity.findFirst({
		where: (entity, { and, eq }) =>
			and(eq(entity.id, input.targetEntityId), eq(entity.universeId, input.universeId)),
		columns: { id: true, name: true, body: true }
	});
	if (!target) return null;

	const [filed] = await conn
		.select()
		.from(proposal)
		.where(sent(input.universeId, input.clientId))
		.limit(1);
	if (filed) return filed;

	const when = dateFormat(input.locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
		input.at
	);
	// What the GM noticed at the table is theirs, so it goes in hidden from players.
	const block = asSecretBlock(`${t.noteLabel(when)}: ${input.note}`);
	const afterBody = target.body.length > 0 ? `${target.body}\n\n${block}` : block;

	const { plan, proposals } = await createProposalPlan(conn, {
		universeId: input.universeId,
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
				rationale: t.quickNoteRationale(true),
				evidence: {
					source: 'table-quick-note',
					clientId: input.clientId,
					sessionContextId: input.eveningId,
					note: input.note,
					capturedAt: input.at.toISOString()
				},
				rank: 0
			}
		]
	});
	const created = proposals[0];
	if (!created) throw new Error('fileNote: createProposalPlan returned no candidate');
	const drafted = await recordProposalDiff(conn, {
		proposalId: created.id,
		patch: {
			summary: `Table note: ${input.note.slice(0, 80)}`,
			before: target.body,
			after: afterBody
		},
		provider: 'canonry-table',
		modelId: VERBATIM_CAPTURE_MODEL_ID,
		credits: 0
	});
	// Issue #345: the note's full text is written above, so the plan has nothing left to generate.
	await setProposalPlanStatus(conn, plan.id, 'spent');
	return drafted;
}

/** A note the GM took back before deciding it leaves no trace: it was never an answer to a
 * proposal of the Loremaster's, so it is not counted as one rejected. */
export async function dropNote(conn: Db, universeId: string, clientId: string): Promise<void> {
	const rows = await conn
		.select({ planId: proposal.planId })
		.from(proposal)
		.where(and(sent(universeId, clientId), eq(proposal.outcome, 'pending')));
	for (const { planId } of rows) {
		if (planId) await conn.delete(proposalPlan).where(eq(proposalPlan.id, planId));
	}
}
