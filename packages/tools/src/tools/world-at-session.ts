import { and, entityKindIsUnder, eq, type SQL } from '@canonry/db';
import { entity } from '@canonry/db/schema';
import { z } from 'zod';
import { collectClaims, claimTouches } from '../queries/claims.js';
import { entryRef, findEntry, mayRead } from '../queries/entries.js';
import { ClaimViewSchema, EntryRefSchema, entryReference, pageInput } from '../schemas.js';
import { defineTool, ToolError } from '../tool.js';

export const worldAtSession = defineTool({
	name: 'world_at_session',
	title: 'The world at a session',
	description:
		'The world as the canon states it, for a named session entry. IMPORTANT, what it returns ' +
		'today: claims do not carry a validity interval yet, so the canon cannot say what held at ' +
		'one session and not at another. This tool therefore does not filter by session: it checks ' +
		'that the session entry exists and returns every active claim as the canon currently states ' +
		'it, each with its evidence, and sets timeline to "not_recorded" to say so. Do not present ' +
		'its answer as a past state of the world. When timeline is "recorded" the claims are those ' +
		'holding at the session. Pass "entry" to see only the claims that name one entry. For a ' +
		'caller who is not the GM only claims the players have discovered are returned.',
	inputSchema: z.object({
		session: entryReference.describe('The session entry, by slug or id. It must be a session.'),
		entry: entryReference
			.optional()
			.describe('Only claims that have this entry as subject or object.'),
		...pageInput
	}),
	outputSchema: z.object({
		session: EntryRefSchema,
		/** "not_recorded": claims carry no time interval, so nothing was placed at this session
		 * and the claims are the canon as it stands. "recorded": the claims are those holding at
		 * the session. */
		timeline: z.enum(['not_recorded', 'recorded']),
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
		const session = await findEntry(ctx, input.session);
		if (!session || !mayRead(ctx, session)) {
			throw new ToolError('not_found', `No session "${input.session}" in this world.`);
		}
		const [isSession] = await ctx.db
			.select({ id: entity.id })
			.from(entity)
			.where(and(eq(entity.id, session.id), entityKindIsUnder(entity.kindId, 'session')))
			.limit(1);
		if (!isSession) {
			throw new ToolError('invalid_input', `"${session.name}" is not a session entry.`);
		}

		let where: SQL | undefined;
		if (input.entry) {
			const about = await findEntry(ctx, input.entry);
			if (!about || !mayRead(ctx, about)) {
				throw new ToolError('not_found', `No entry "${input.entry}" in this world.`);
			}
			where = claimTouches(about.id, 'both');
		}
		const page = await collectClaims(ctx, { where, offset: input.offset, limit: input.limit });
		return {
			session: entryRef(session),
			timeline: 'not_recorded' as const,
			claims: page.claims,
			hasMore: page.hasMore
		};
	}
});
