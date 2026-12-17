import { createProposalPlan } from '@canonry/db';
import { isProposalOrigin } from '@canonry/db/schema';
import { z } from 'zod';
import type { ToolContext } from '../context.js';
import type { StoredEvidence } from '../evidence.js';
import { ToolError } from '../tool.js';

/** What every propose tool answers: where the proposal is, that nothing has changed, and who the
 * GM will see it came from. Guardrail 1 is in the wording a model reads back: it cannot accept. */
const PROPOSED_KINDS = ['draft_entity', 'update', 'relation', 'value_claim'] as const;
type ProposedKind = (typeof PROPOSED_KINDS)[number];

export const ProposalFiledSchema = z.object({
	proposalId: z.uuid(),
	kind: z.enum(PROPOSED_KINDS),
	status: z.literal('pending'),
	/** Who the proposal is recorded as coming from: shown on its card. */
	origin: z.string(),
	note: z.string()
});

export const FILED_NOTE =
	'Filed for the GM to review in Canonry. It is a proposal only: nothing in the world has changed, ' +
	'and it changes only if the GM accepts it.';

/**
 * The one way a propose tool writes: the existing proposal writer (`createProposalPlan`, which the
 * import loop, Ask and propagation all use, and which `acceptProposal` is the only reader of), with
 * the diff already in the candidate so it is never visible as one waiting for a diff. Never `entity`,
 * `revision` or `claim`: guardrail 1 is that this function cannot reach canon, and
 * `propose-tools.test.ts` holds it to that by comparing the canon tables before and after.
 *
 * The plan carries the trigger `tool` and the call's origin. The text was drafted by the caller's own
 * model, outside Canonry, so nothing is priced: `estimatedCredits` is 0.
 */
export async function fileProposal(
	ctx: ToolContext,
	input: {
		kind: ProposedKind;
		/** The entry the proposal is about: the one an edit changes, a claim's subject. Null for a new entry. */
		targetEntityId: string | null;
		relationTypeId?: string;
		relatedEntityId?: string;
		/** Why, in the caller's words: the plan's summary and the proposal's rationale. */
		rationale: string;
		evidence: readonly StoredEvidence[];
		patch: unknown;
	}
): Promise<z.infer<typeof ProposalFiledSchema>> {
	if (!isProposalOrigin(ctx.origin)) {
		throw new ToolError(
			'internal',
			`The call's origin ${JSON.stringify(ctx.origin)} cannot be recorded on a proposal.`
		);
	}
	const { proposals } = await createProposalPlan(ctx.db, {
		universeId: ctx.universe.id,
		trigger: 'tool',
		origin: ctx.origin,
		triggerEntityId: input.targetEntityId,
		summary: input.rationale,
		candidateCap: 1,
		estimatedCredits: 0,
		status: 'spent',
		locale: ctx.locale,
		candidates: [
			{
				kind: input.kind,
				targetEntityId: input.targetEntityId,
				relationTypeId: input.relationTypeId ?? null,
				relatedEntityId: input.relatedEntityId ?? null,
				rationale: input.rationale,
				evidence: input.evidence,
				patch: input.patch,
				rank: 0
			}
		]
	});
	const filed = proposals[0];
	if (!filed) throw new ToolError('internal', 'No proposal was written.');
	return {
		proposalId: filed.id,
		kind: input.kind,
		status: 'pending',
		origin: filed.origin,
		note: FILED_NOTE
	};
}
