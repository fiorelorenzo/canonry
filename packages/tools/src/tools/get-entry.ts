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
		'Read one entry: name, kind, aliases, language and whole text. For the graph around it use ' +
		'entity_claims and neighbours. The GM’s text includes secret and GM-note blocks, and other ' +
		'tools’ character spans are offsets into it. Others get it without secrets, an undiscovered ' +
		'entry as status "gap" (name and shipped kind) and a GM-only one as not found.',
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
