import { sessionOrdinalOf } from '@canonry/db';
import type { SQL } from '@canonry/db';
import { z } from 'zod';
import { requireGm } from '../context.js';
import { claimTouches, collectClaims } from '../queries/claims.js';
import { entryRef, findEntry } from '../queries/entries.js';
import { ClaimViewSchema, EntryRefSchema, entryReference, pageInput } from '../schemas.js';
import { defineTool, ToolError } from '../tool.js';

export const worldAtSession = defineTool({
	name: 'world_at_session',
	title: 'The world at a session',
	description:
		'The world as the canon says it stood at a named session: the active claims whose interval ' +
		"holds at that session. A claim holds at a session when the session's number is not before its " +
		'validFrom and not after its validTo (both inclusive); a claim with no interval holds at every ' +
		'session, which is "as far as the canon says", not a statement that it was true then. Each claim ' +
		'carries its interval and its evidence; a claim marked derived was produced by a rule from other ' +
		'claims that hold at that session too, and its chain lists them. The session is an entry of kind session and its number ' +
		'is returned as ordinal. Pass "entry" to see only the claims that name one entry. It is the ' +
		"GM's: a caller who is not the GM is refused, because a past state of the world would tell " +
		'the players a timeline the table has not revealed.',
	inputSchema: z.object({
		session: entryReference.describe(
			'The session entry, by name, slug or id. It must be a session.'
		),
		entry: entryReference
			.optional()
			.describe('Only claims that have this entry as subject or object.'),
		...pageInput
	}),
	outputSchema: z.object({
		session: EntryRefSchema,
		/** The session's number in this world: the ordinal claim intervals are written in. */
		ordinal: z.number().int().min(1),
		claims: z.array(ClaimViewSchema),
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
		requireGm(ctx, 'The world at a past session');
		const session = await findEntry(ctx, input.session);
		if (!session) throw new ToolError('not_found', `No session "${input.session}" in this world.`);
		const ordinal = await sessionOrdinalOf(ctx.db, session.id);
		if (ordinal === null) {
			throw new ToolError('invalid_input', `"${session.name}" is not a session entry.`);
		}

		let where: SQL | undefined;
		if (input.entry) {
			const about = await findEntry(ctx, input.entry);
			if (!about) throw new ToolError('not_found', `No entry "${input.entry}" in this world.`);
			where = claimTouches(about.id, 'both');
		}
		const page = await collectClaims(ctx, {
			where,
			holdsAt: ordinal,
			offset: input.offset,
			limit: input.limit
		});
		return { session: entryRef(session), ordinal, claims: page.claims, hasMore: page.hasMore };
	}
});
