import { and, asc, entityKindIsUnder, eq, sql, type SQL } from '@canonry/db';
import { entity, entityKind } from '@canonry/db/schema';
import { z } from 'zod';
import { audienceOf } from '../context.js';
import { entryRevealed } from '../queries/entries.js';
import { EntryRefSchema, pageInput } from '../schemas.js';
import { defineTool } from '../tool.js';

const ListedEntry = EntryRefSchema.extend({
	/** False for a caller outside the GM side reading an undiscovered entry: name and shipped
	 * kind only, the rest is behind get_entry's "gap". */
	revealed: z.boolean()
});

function likePattern(text: string): string {
	return `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

export const listEntries = defineTool({
	name: 'list_entries',
	title: 'List entries',
	description:
		'List the entries of the world by name, a page at a time, optionally only one kind (a kind ' +
		'includes the kinds under it: "place" lists taverns too) or only those whose name or alias ' +
		'contains some text. It lists; it does not search the prose: use search_canon to find what the ' +
		"world says about something. For a caller who is not the GM it lists the players' view: " +
		'GM-only entries and session entries are absent and an undiscovered entry shows as a name and ' +
		'a shipped kind.',
	inputSchema: z.object({
		kind: z
			.string()
			.min(1)
			.max(100)
			.optional()
			.describe('A kind key such as "character" or "place", or one of the world\'s own kinds.'),
		nameContains: z
			.string()
			.min(1)
			.max(200)
			.optional()
			.describe('Only entries whose name or one alias contains this text, ignoring case.'),
		...pageInput
	}),
	outputSchema: z.object({
		entries: z.array(ListedEntry),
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
		const audience = audienceOf(ctx.caller);
		const conditions: SQL[] = [eq(entity.universeId, ctx.universe.id)];
		if (audience === 'table') {
			// `listPublicEntities`' rules: never a GM-only entry, and a session is when things were
			// discovered, not something to discover.
			conditions.push(
				sql`${entity.visibility} <> 'gm_only'`,
				sql`not ${entityKindIsUnder(entity.kindId, 'session')}`
			);
		}
		if (input.kind) conditions.push(entityKindIsUnder(entity.kindId, input.kind));
		if (input.nameContains) {
			const pattern = likePattern(input.nameContains);
			conditions.push(
				sql`(${entity.name} ilike ${pattern} or exists (select 1 from unnest(${entity.aliases}) a where a ilike ${pattern}))`
			);
		}

		const rows = await ctx.db
			.select({
				id: entity.id,
				slug: entity.slug,
				name: entity.name,
				kind: entityKind.key,
				rootKind: sql<string>`entity_kind_root_key(${entity.kindId})`,
				revealed: entryRevealed(entity.id)
			})
			.from(entity)
			.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
			.where(and(...conditions))
			.orderBy(sql`lower(${entity.name})`, asc(entity.id))
			.limit(input.limit + 1)
			.offset(input.offset);

		return {
			entries: rows.slice(0, input.limit).map((row) => {
				const revealed = audience === 'gm' || row.revealed;
				return {
					id: row.id,
					slug: row.slug,
					name: row.name,
					kind: revealed ? row.kind : row.rootKind,
					revealed
				};
			}),
			hasMore: rows.length > input.limit
		};
	}
});
