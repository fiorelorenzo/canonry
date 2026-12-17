import { z } from 'zod';
import { audienceOf } from '../context.js';
import { entryRef, findEntry, mayRead } from '../queries/entries.js';
import { EntryRefSchema, entryReference } from '../schemas.js';
import { defineTool, ToolError } from '../tool.js';

const FullEntry = EntryRefSchema.extend({
	aliases: z
		.array(
			z.object({
				text: z.string(),
				language: z
					.string()
					.nullable()
					.describe('BCP-47 primary subtag the alias is in ("en", "it"), or null when untagged.')
			})
		)
		.describe('Every name the entry goes by besides its own, each with the language it is in.'),
	/** BCP-47 primary subtag the entry is written in, or null when unknown or mixed. */
	language: z.string().nullable(),
	visibility: z.enum(['gm_only', 'revealable']),
	/** Whether the players have discovered the entry. */
	revealed: z.boolean(),
	body: z.string().describe('The entry as written, in markdown, with [[mentions]] as typed.'),
	updatedAt: z.iso.datetime()
});

export const getEntry = defineTool({
	name: 'get_entry',
	title: 'Read an entry',
	description:
		'Read one entry of the world: its name, kind, aliases (each with its language), language and its whole text as the GM ' +
		'wrote it. It does not return the graph around the entry: use entity_claims for what the world ' +
		'says about it (each claim with the sentence it was read from) and neighbours for what it is ' +
		'connected to. For the GM the text includes secret and GM-note blocks, and a character span ' +
		'another tool returns is an offset into exactly this text. For a caller who is not the GM ' +
		'the text has its secret blocks removed, an entry the players have not discovered comes back ' +
		'as status "gap" with its name and its shipped kind only, and an entry that is GM-only ' +
		'answers not found.',
	inputSchema: z.object({ entry: entryReference }),
	outputSchema: z.discriminatedUnion('status', [
		z.object({ status: z.literal('full'), entry: FullEntry }),
		z.object({ status: z.literal('gap'), entry: EntryRefSchema })
	]),
	annotations: {
		readOnlyHint: true,
		destructiveHint: false,
		idempotentHint: true,
		openWorldHint: false
	},
	scope: 'canon:read',
	async run(ctx, input) {
		const found = await findEntry(ctx, input.entry);
		if (!found) throw new ToolError('not_found', `No entry "${input.entry}" in this world.`);
		if (!mayRead(ctx, found)) return { status: 'gap' as const, entry: entryRef(found) };
		return {
			status: 'full' as const,
			entry: {
				...entryRef(found),
				aliases: found.aliases,
				language: found.language,
				// A caller outside the GM side cannot have reached a GM-only entry above.
				visibility: audienceOf(ctx.caller) === 'gm' ? found.visibility : 'revealable',
				revealed: found.revealed,
				body: found.body,
				updatedAt: found.updatedAt.toISOString()
			}
		};
	}
});
