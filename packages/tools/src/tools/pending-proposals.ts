import type { ProposalKind } from '@canonry/db/schema';
import { z } from 'zod';
import { requireGm } from '../context.js';
import { findEntry } from '../queries/entries.js';
import {
	ProposalEvidenceSchema,
	entryRefsById,
	pendingProposalRows,
	proposalEvidence
} from '../queries/proposals.js';
import { EntryRefSchema, entryReference, pageInput } from '../schemas.js';
import { defineTool, ToolError } from '../tool.js';

/** Every proposal kind but `flag`, which has its own tool: an audit flag is a question, not a
 * change waiting to be accepted. */
const PROPOSAL_KINDS = [
	'create',
	'update',
	'relation',
	'draft_entity',
	'relation_type_reuse',
	'relation_type_widen',
	'relation_type_new',
	'value_claim'
] as const satisfies readonly ProposalKind[];

export const pendingProposals = defineTool({
	name: 'pending_proposals',
	title: 'Pending proposals',
	description:
		'The changes drafted for the GM that the GM has not accepted or rejected yet, newest first: ' +
		'a new entry, an edit to an entry, a relation between two entries, a claim whose object is a ' +
		'value, a draft entry, a new kind of relation. Each says what kind of change it is, who it came ' +
		'from (the Loremaster, an import, a session, or an assistant connected over MCP), which entries it touches, why it was ' +
		"proposed and the evidence behind it (a quoted sentence or the GM's own request, when the " +
		'producer recorded one). It does not return the proposed text itself, and it cannot accept ' +
		'or reject anything: a human decides in Canonry. Audit flags are not listed here, use ' +
		'open_flags. GM only: anyone else gets forbidden.',
	inputSchema: z.object({
		entry: entryReference.optional().describe('Only proposals that touch this entry.'),
		kind: z.enum(PROPOSAL_KINDS).optional().describe('Only this kind of proposal.'),
		...pageInput
	}),
	outputSchema: z.object({
		proposals: z.array(
			z.object({
				id: z.uuid(),
				kind: z.enum(PROPOSAL_KINDS),
				/** What produced it: save, complete, import, table, ask, manual, tool. */
				trigger: z.string(),
				/** Who it came from: loremaster, import, session, gm or mcp:<client name>. */
				origin: z.string(),
				target: EntryRefSchema.nullable(),
				related: EntryRefSchema.nullable(),
				/** For a relation, the key of its predicate. */
				predicateKey: z.string().nullable(),
				rationale: z.string(),
				evidence: z.array(ProposalEvidenceSchema),
				proposedAt: z.iso.datetime()
			})
		),
		hasMore: z.boolean()
	}),
	annotations: {
		readOnlyHint: true,
		destructiveHint: false,
		idempotentHint: true,
		openWorldHint: false
	},
	scope: 'canon:read',
	async run(ctx, input) {
		requireGm(ctx, 'The list of pending proposals');
		let entryId: string | undefined;
		if (input.entry) {
			const found = await findEntry(ctx, input.entry);
			if (!found) throw new ToolError('not_found', `No entry "${input.entry}" in this world.`);
			entryId = found.id;
		}
		const rows = await pendingProposalRows(ctx.db, {
			universeId: ctx.universe.id,
			flags: false,
			// A recorded session's recap and quotes are words said at the table: never to an
			// assistant connected over MCP (LOR-1263).
			withoutOrigin: ctx.origin.startsWith('mcp:') ? 'session' : undefined,
			entryId,
			kinds: input.kind ? [input.kind] : undefined,
			offset: input.offset,
			limit: input.limit + 1
		});
		const page = rows.slice(0, input.limit);
		const refs = await entryRefsById(
			ctx.db,
			ctx.universe.id,
			page.flatMap((row) => [row.targetEntityId, row.relatedEntityId]).filter((id) => id !== null)
		);
		return {
			proposals: page.map((row) => ({
				id: row.id,
				// `flags: false` above already excluded `flag`.
				kind: row.kind as (typeof PROPOSAL_KINDS)[number],
				trigger: row.trigger,
				origin: row.origin,
				target: row.targetEntityId ? (refs.get(row.targetEntityId) ?? null) : null,
				related: row.relatedEntityId ? (refs.get(row.relatedEntityId) ?? null) : null,
				predicateKey: row.predicateKey,
				rationale: row.rationale,
				evidence: proposalEvidence(row.trigger, row.evidence),
				proposedAt: row.createdAt.toISOString()
			})),
			hasMore: rows.length > input.limit
		};
	}
});
