import { z } from 'zod';
import { requireGm } from '../context.js';
import { findEntry } from '../queries/entries.js';
import { FlagStatementSchema, entryRefsById, pendingProposalRows } from '../queries/proposals.js';
import { EntryRefSchema, entryReference, pageInput } from '../schemas.js';
import { defineTool, ToolError } from '../tool.js';

const FlagStatement = z.object({
	/** The entry the sentence is in, as it is named now; null if it has since been deleted. */
	entry: EntryRefSchema.nullable(),
	/** The sentence, quoted exactly as it was when the flag was raised. */
	statement: z.string(),
	/** `[start, end)` in that entry's body at the time the flag was raised, which may have changed since. */
	span: z.object({ start: z.number().int(), end: z.number().int() })
});

export const openFlags = defineTool({
	name: 'open_flags',
	title: 'Open flags',
	description:
		'The questions the world has raised about itself that the GM has not answered yet, newest ' +
		'first: each is two sentences in two entries that may not add up, quoted with the entries and ' +
		'spans, and a short reason. IMPORTANT, what it returns today: only flags raised by the model ' +
		'audit, which compares sentences of related entries when one is edited. Rule-based flags over ' +
		'claims (a second value for a one-valued predicate, an entry in two places) do not exist yet ' +
		'and nothing here checks them. An empty list means no unanswered question has ' +
		'been raised, never that the canon is consistent, and a flag is a question, not a verdict. ' +
		'GM only: anyone else gets forbidden.',
	inputSchema: z.object({
		entry: entryReference.optional().describe('Only flags that have a sentence in this entry.'),
		...pageInput
	}),
	outputSchema: z.object({
		/** Where the flags come from. Always "model_audit" today; a second value joins it when rule-based flags exist. */
		source: z.literal('model_audit'),
		flags: z.array(
			z.object({
				id: z.uuid(),
				raisedAt: z.iso.datetime(),
				/** Why the two sentences may disagree, in the language the audit ran in. */
				reason: z.string(),
				statements: z.array(FlagStatement)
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
		requireGm(ctx, 'The list of open flags');
		let entryId: string | undefined;
		if (input.entry) {
			const found = await findEntry(ctx, input.entry);
			if (!found) throw new ToolError('not_found', `No entry "${input.entry}" in this world.`);
			entryId = found.id;
		}
		const rows = await pendingProposalRows(ctx.db, {
			universeId: ctx.universe.id,
			flags: true,
			entryId,
			offset: input.offset,
			limit: input.limit + 1
		});
		const page = rows.slice(0, input.limit);
		const parsed = page.map((row) => {
			const statements = z.array(FlagStatementSchema).safeParse(row.evidence);
			if (!statements.success) {
				throw new ToolError('internal', `Flag ${row.id} has evidence that cannot be read.`);
			}
			return { row, statements: statements.data };
		});
		const refs = await entryRefsById(
			ctx.db,
			ctx.universe.id,
			parsed.flatMap((p) => p.statements.map((s) => s.entityId))
		);
		return {
			source: 'model_audit' as const,
			flags: parsed.map(({ row, statements }) => ({
				id: row.id,
				raisedAt: row.createdAt.toISOString(),
				reason: row.rationale,
				statements: statements.map((s) => ({
					entry: refs.get(s.entityId) ?? null,
					statement: s.statement,
					span: { start: s.spanStart, end: s.spanEnd }
				}))
			})),
			hasMore: rows.length > input.limit
		};
	}
});
