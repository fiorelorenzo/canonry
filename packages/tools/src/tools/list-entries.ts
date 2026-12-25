import {
	and,
	asc,
	entityKindIsUnder,
	entityRevealedExists,
	eq,
	not,
	publiclyVisible,
	sql,
	type SQL
} from '@canonry/db';
import { entity, entityKind, revealedEntry } from '@canonry/db/schema';
import { z } from 'zod';
import { audienceOf } from '../context.js';
import { seenByPlayers } from '../queries/entries.js';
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
		'List the world’s entries by name, a page at a time, optionally one kind (with the kinds ' +
		'under it: "place" lists taverns too) or a text in the name or an alias. It does not search ' +
		'the prose (search_canon does). A caller who is not the GM gets the players’ view: no GM-only ' +
		'or session entries, an undiscovered one as a name and a shipped kind.',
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
		// A non-GM knows a discovered entry by what it was last revealed as, and an undiscovered one
		// by what they have read of it (LOR-1583). One they have read nothing of is not listed, as
		// its page answers like one that does not exist (LOR-1975).
		const seen = gm ? undefined : await seenByPlayers(ctx);
		const name = seen
			? sql<string>`coalesce(case when ${revealed} then ${revealedEntry.name} end, ${seen.name})`
			: sql<string>`${entity.name}`;
		const rootKind = seen
			? sql<string>`coalesce(${seen.type}, entity_kind_root_key(${entity.kindId}))`
			: sql<string>`entity_kind_root_key(${entity.kindId})`;
		const aliases = gm ? entity.aliases : revealedEntry.aliases;
		const conditions: SQL[] = [eq(entity.universeId, ctx.universe.id)];
		if (!gm) {
			// `listPublicEntities`' rules: never a GM-only entry, and a session is when things were
			// discovered, not something to discover.
			conditions.push(
				publiclyVisible(entity.visibility),
				sql`not ${entityKindIsUnder(entity.kindId, 'session')}`,
				sql`${name} is not null`
			);
		}
		if (input.kind) {
			await requireKnownKind(ctx, input.kind);
			// An undiscovered entry shows only its shipped root kind, so that is all a non-GM may
			// filter it by: its own kind (`tavern`) is revealed with the entry, not before.
			conditions.push(
				gm
					? entityKindIsUnder(entity.kindId, input.kind)
					: sql`(case when ${revealed} then exists (
							select 1 from ${entityKind} as k
							where k.key = ${revealedEntry.kindKey}
								and (k.universe_id is null or k.universe_id = ${ctx.universe.id})
								and ${entityKindIsUnder(sql`k.id`, input.kind)}
						) else ${rootKind} = ${input.kind} end)`
			);
		}
		if (input.nameContains) {
			const pattern = likePattern(input.nameContains);
			// Aliases are revealed with the entry too: a non-GM matches an undiscovered entry by
			// its name alone.
			const aliasMatch = sql`exists (select 1 from jsonb_array_elements(${aliases}) a where a ->> 'text' ilike ${pattern})`;
			conditions.push(
				gm
					? sql`(${name} ilike ${pattern} or ${aliasMatch})`
					: sql`(${name} ilike ${pattern} or (${revealed} and ${aliasMatch}))`
			);
		}

		const rows = await ctx.db
			.select({
				id: entity.id,
				slug: entity.slug,
				name,
				kind: gm
					? sql<string>`${entityKind.key}`
					: sql<string>`coalesce(${revealedEntry.kindKey}, ${entityKind.key})`,
				rootKind,
				revealed
			})
			.from(entity)
			.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
			.leftJoin(
				revealedEntry,
				and(eq(revealedEntry.entityId, entity.id), not(revealedEntry.secretsPending))
			)
			.where(and(...conditions))
			.orderBy(sql`lower(${name})`, asc(entity.id))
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
