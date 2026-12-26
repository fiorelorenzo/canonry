import { sql } from 'drizzle-orm';
import type { EntityAlias } from '@canonry/lang';
import {
	check,
	jsonb,
	index,
	pgTable,
	text,
	timestamp,
	uuid,
	type AnyPgColumn
} from 'drizzle-orm/pg-core';
import { authorKindEnum } from './enums.js';
import { entity } from './entity.js';
import { proposal } from './proposal.js';
import { universe } from './universe.js';

// SPEC.md §4.4: per-entry history, `author_kind` = `human` | `ai_accepted`. This is
// guardrail 2's persistence half - AI text stays tracked as such after acceptance.
export const revision = pgTable(
	'revision',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		universeId: uuid('universe_id')
			.notNull()
			.references(() => universe.id, { onDelete: 'cascade' }),
		entityId: uuid('entity_id')
			.notNull()
			.references(() => entity.id, { onDelete: 'cascade' }),
		parentRevisionId: uuid('parent_revision_id').references((): AnyPgColumn => revision.id),
		authorKind: authorKindEnum('author_kind').notNull(),
		// Set when author_kind = 'human'; null for an accepted AI proposal, which has no human
		// author, only a human acceptor recorded by the (later) proposal outcome.
		authorUserId: text('author_user_id'),
		// No fk yet: proposals land in #47.
		// Set once a revision came from an accepted proposal, which is the other half of
		// guardrail 2: the text stays traceable to the proposal that offered it, not only to
		// its author kind. Set null on delete so pruning proposals never rewrites history.
		proposalId: uuid('proposal_id').references((): AnyPgColumn => proposal.id, {
			onDelete: 'set null'
		}),
		// Snapshot the history view needs, so historyFor never has to replay a diff chain.
		name: text('name').notNull(),
		// LOR-1232: the entry's aliases as they were, language tags included, so a restore brings
		// back what the GM had and not a list that has forgotten which name is which language.
		aliases: jsonb('aliases')
			.$type<EntityAlias[]>()
			.notNull()
			.default(sql`'[]'::jsonb`),
		body: text('body').notNull().default(''),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		check('revision_aliases_valid', sql`entity_aliases_valid(${t.aliases})`),
		index('revision_entity_idx').on(t.entityId),
		// LOR-1994: the versions with a fence in them, found without reading bodies.
		index('revision_fenced_idx')
			.on(t.universeId)
			.where(sql`${t.body} like '%:::%'`)
	]
);
