import {
	and,
	asc,
	entityKindIsUnder,
	entityRevealedExists,
	eq,
	publiclyVisible,
	sql,
	type SQL
} from '@canonry/db';
import { entity, entityKind } from '@canonry/db/schema';
import { z } from 'zod';
import { audienceOf } from '../context.js';
import { requireKnownKind } from '../queries/vocabulary.js';
import { EntryRefSchema, pageInput } from '../schemas.js';
import { defineTool } from '../tool.js';

const ListedEntry = EntryRefSchema.extend({
	/** Whether the players have discovered the entry. For a caller who is not the GM an
	 * undiscovered one is a name and a shipped kind only; the rest is behind get_entry's "gap". */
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
		const gm = audience === 'gm';
		const revealed = entityRevealedExists(entity.id);
		const conditions: SQL[] = [eq(entity.universeId, ctx.universe.id)];
		if (!gm) {
			// `listPublicEntities`' rules: never a GM-only entry, and a session is when things were
			// discovered, not something to discover.
			conditions.push(
				publiclyVisible(entity.visibility),
				sql`not ${entityKindIsUnder(entity.kindId, 'session')}`
			);
		}
		if (input.kind) {
			await requireKnownKind(ctx, input.kind);
			// An undiscovered entry shows only its shipped root kind, so that is all a non-GM may
			// filter it by: its own kind (`tavern`) is revealed with the entry, not before.
			conditions.push(
				gm
					? entityKindIsUnder(entity.kindId, input.kind)
					: sql`(case when ${revealed} then ${entityKindIsUnder(entity.kindId, input.kind)} else entity_kind_root_key(${entity.kindId}) = ${input.kind} end)`
			);
		}
		if (input.nameContains) {
			const pattern = likePattern(input.nameContains);
			// Aliases are revealed with the entry too: a non-GM matches an undiscovered entry by
			// its name alone.
			const aliasMatch = sql`exists (select 1 from jsonb_array_elements(${entity.aliases}) a where a ->> 'text' ilike ${pattern})`;
			conditions.push(
				gm
					? sql`(${entity.name} ilike ${pattern} or ${aliasMatch})`
					: sql`(${entity.name} ilike ${pattern} or (${revealed} and ${aliasMatch}))`
			);
		}

		const rows = await ctx.db
			.select({
				id: entity.id,
				slug: entity.slug,
				name: entity.name,
				kind: entityKind.key,
				rootKind: sql<string>`entity_kind_root_key(${entity.kindId})`,
				revealed
			})
			.from(entity)
			.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
			.where(and(...conditions))
			.orderBy(sql`lower(${entity.name})`, asc(entity.id))
			.limit(input.limit + 1)
			.offset(input.offset);

		return {
			entries: rows.slice(0, input.limit).map((row) => {
				const visible = gm || row.revealed;
				return {
					id: row.id,
					slug: row.slug,
					name: row.name,
					kind: visible ? row.kind : row.rootKind,
					revealed: row.revealed
				};
			}),
			hasMore: rows.length > input.limit
		};
	}
});
