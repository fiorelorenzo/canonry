import { and, createProposalPlan, eq, inArray, or, sql } from '@canonry/db';
import { proposal } from '@canonry/db/schema';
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
 * The plan carries the call's origin and the trigger `tool`. An assistant drafted the text in its
 * own model, outside Canonry, so nothing is priced: `estimatedCredits` is 0.
 *
 * With `ctx.request` (Ask) the plan is an `ask` plan carrying what the person is charged, their
 * message is the first evidence, a quoted entry sentence stays only if `request.cites` lets it,
 * and the rationale says so when none is left.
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
		/** The text being proposed, which `ctx.request` weighs a cited sentence against. */
		draft?: string;
	}
): Promise<z.infer<typeof ProposalFiledSchema>> {
	const { request } = ctx;
	let { evidence, rationale } = input;
	if (request) {
		const canon = evidence.filter(
			(item) => item.kind === 'entry_quote' && request.cites(item.entityName, input.draft ?? '')
		);
		evidence = [{ kind: 'instruction', instruction: request.text.trim() }, ...canon];
		if (canon.length === 0) rationale = `${rationale} ${request.uncitedNote}`;
	}
	if (!isProposalOrigin(ctx.origin)) {
		throw new ToolError(
			'internal',
			`The call's origin ${JSON.stringify(ctx.origin)} cannot be recorded on a proposal.`
		);
	}
	await request?.beforeFiling?.();
	const { proposals } = await createProposalPlan(ctx.db, {
		universeId: ctx.universe.id,
		trigger: request ? 'ask' : 'tool',
		origin: ctx.origin,
		triggerEntityId: input.targetEntityId,
		summary: rationale,
		candidateCap: 1,
		estimatedCredits: request?.credits ?? 0,
		status: 'spent',
		locale: ctx.locale,
		candidates: [
			{
				kind: input.kind,
				targetEntityId: input.targetEntityId,
				relationTypeId: input.relationTypeId ?? null,
				relatedEntityId: input.relatedEntityId ?? null,
				rationale,
				evidence,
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

export const DUPLICATE_NOTE =
	'The same proposal from you is already waiting for the GM, so nothing new was filed. ' +
	'It is a proposal only: nothing in the world has changed, and it changes only if the GM accepts it.';

/** A pending proposal this caller's origin already filed, for a retry to land on instead of
 * filing twice. Only the caller's own origin is looked at, so an answer never says what anyone
 * else has waiting in the GM's queue. */
async function pendingOf(ctx: ToolContext, kinds: readonly ('draft_entity' | 'create')[]) {
	return ctx.db
		.select({ id: proposal.id, kind: proposal.kind, patch: proposal.patch })
		.from(proposal)
		.where(
			and(
				eq(proposal.universeId, ctx.universe.id),
				eq(proposal.outcome, 'pending'),
				eq(proposal.origin, ctx.origin),
				inArray(proposal.kind, [...kinds]),
				// Ask shares its origin with what a saved entry's reading files (a name with no
				// entry), which is not a draft the GM asked for.
				ctx.request ? eq(proposal.trigger, 'ask') : undefined
			)
		);
}

/** The pending change this caller already filed to the same entry with the same result. */
export async function pendingEditLike(
	ctx: ToolContext,
	targetEntityId: string,
	after: string
): Promise<string | undefined> {
	const [row] = await ctx.db
		.select({ id: proposal.id })
		.from(proposal)
		.where(
			and(
				eq(proposal.universeId, ctx.universe.id),
				eq(proposal.outcome, 'pending'),
				eq(proposal.origin, ctx.origin),
				eq(proposal.kind, 'update'),
				eq(proposal.targetEntityId, targetEntityId),
				sql`${proposal.patch} ->> 'after' = ${after}`,
				ctx.request ? eq(proposal.trigger, 'ask') : undefined
			)
		)
		.limit(1);
	return row?.id;
}

/** The slugs a new entry may not take: those of pending drafts, which are not entries yet and so
 * are invisible to `uniqueEntitySlug`. Two drafts with one slug would, on the second accept, fold
 * onto the first one's entry and overwrite it. */
export async function pendingDraftSlugs(ctx: ToolContext, root: string): Promise<Set<string>> {
	const rows = await ctx.db
		.select({ slug: sql<string>`${proposal.patch} ->> 'slug'` })
		.from(proposal)
		.where(
			and(
				eq(proposal.universeId, ctx.universe.id),
				eq(proposal.outcome, 'pending'),
				inArray(proposal.kind, ['create', 'draft_entity']),
				or(
					sql`${proposal.patch} ->> 'slug' = ${root}`,
					sql`${proposal.patch} ->> 'slug' like ${`${root}-%`}`
				)
			)
		);
	return new Set(rows.map((row) => row.slug));
}

/** The pending draft this caller already filed under the same name, if any. */
export async function pendingEntryNamed(
	ctx: ToolContext,
	name: string
): Promise<{ id: string; patch: Record<string, unknown> } | undefined> {
	const lowered = name.trim().toLowerCase();
	for (const row of await pendingOf(ctx, ['draft_entity', 'create'])) {
		const patch = (typeof row.patch === 'object' && row.patch !== null ? row.patch : {}) as Record<
			string,
			unknown
		>;
		if (typeof patch.name === 'string' && patch.name.trim().toLowerCase() === lowered) {
			return { id: row.id, patch };
		}
	}
	return undefined;
}

/** The pending claim this caller already filed, identical to the one about to be (same kind,
 * subject, predicate, object and patch). */
export async function pendingClaimLike(
	ctx: ToolContext,
	input: {
		kind: 'relation' | 'value_claim';
		targetEntityId: string;
		relationTypeId: string;
		relatedEntityId?: string;
		patch: unknown;
	}
): Promise<string | undefined> {
	const [row] = await ctx.db
		.select({ id: proposal.id })
		.from(proposal)
		.where(
			and(
				eq(proposal.universeId, ctx.universe.id),
				eq(proposal.outcome, 'pending'),
				eq(proposal.origin, ctx.origin),
				eq(proposal.kind, input.kind),
				eq(proposal.targetEntityId, input.targetEntityId),
				eq(proposal.relationTypeId, input.relationTypeId),
				input.relatedEntityId === undefined
					? sql`${proposal.relatedEntityId} is null`
					: eq(proposal.relatedEntityId, input.relatedEntityId),
				sql`${proposal.patch} = ${JSON.stringify(input.patch)}::jsonb`
			)
		)
		.limit(1);
	return row?.id;
}

/** What a tool answers for a proposal that was already waiting. */
export function alreadyFiled(
	ctx: ToolContext,
	proposalId: string,
	kind: z.infer<typeof ProposalFiledSchema>['kind']
): z.infer<typeof ProposalFiledSchema> {
	return { proposalId, kind, status: 'pending', origin: ctx.origin, note: DUPLICATE_NOTE };
}
