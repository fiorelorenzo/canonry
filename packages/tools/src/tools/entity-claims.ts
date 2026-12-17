import { and, eq } from '@canonry/db';
import { relationType } from '@canonry/db/schema';
import { z } from 'zod';
import { claimTouches, collectClaims } from '../queries/claims.js';
import { entryRef, findEntry, mayRead } from '../queries/entries.js';
import { requireKnownPredicates } from '../queries/vocabulary.js';
import { ClaimViewSchema, EntryRefSchema, entryReference, pageInput } from '../schemas.js';
import { defineTool, ToolError } from '../tool.js';

export const entityClaims = defineTool({
	name: 'entity_claims',
	title: 'Claims about an entry',
	description:
		'Everything the world currently states about one entry, as claims: a subject, a predicate and ' +
		'an object that is another entry or a value ("status: dead", "title: Queen of Valdris"). Every ' +
		'claim carries its evidence: what made it (the GM, a reading of a sentence the GM wrote, an ' +
		'accepted proposal or import, or a rule: a claim marked derived was produced from other claims, ' +
		'nobody wrote it, and its chain lists the claims it stands on), and where there is one the sentence itself with the entry it is ' +
		"in (and, for the GM, its character span in that entry's stored text). Only active claims are " +
		'returned. For the GM each also carries the interval of sessions it holds at (validFrom and ' +
		'validTo, inclusive, null for open), so a claim may have ended: use world_at_session to see ' +
		'which hold at one session. Use direction "out" for claims where the entry is the subject, "in" ' +
		'for claims that name it as their object. A claim is what the text says, not a verdict that it ' +
		'is true or that the canon agrees with itself. For a caller who is not the GM only claims the ' +
		"players have discovered and that hold at the table's current session are returned, with " +
		'evidence that is not inside a secret, quoted without a span.',
	inputSchema: z.object({
		entry: entryReference,
		direction: z
			.enum(['out', 'in', 'both'])
			.default('both')
			.describe('"out": the entry is the subject. "in": the entry is the object. "both".'),
		predicate: z
			.string()
			.min(1)
			.max(100)
			.optional()
			.describe('Only claims of this predicate, by its key, for example "located_in".'),
		...pageInput
	}),
	outputSchema: z.object({
		entry: EntryRefSchema,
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
		const found = await findEntry(ctx, input.entry);
		// Everything about an undiscovered entry is behind its gap page, for a caller outside the GM side.
		if (!found || !mayRead(ctx, found)) {
			throw new ToolError('not_found', `No entry "${input.entry}" in this world.`);
		}
		if (input.predicate) await requireKnownPredicates(ctx, [input.predicate]);
		const where = input.predicate
			? and(claimTouches(found.id, input.direction), eq(relationType.key, input.predicate))
			: claimTouches(found.id, input.direction);
		const page = await collectClaims(ctx, { where, offset: input.offset, limit: input.limit });
		return { entry: entryRef(found), claims: page.claims, hasMore: page.hasMore };
	}
});
