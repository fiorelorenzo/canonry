import { index, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { user } from './auth.js';
import { entity } from './entity.js';

// LOR-2287: the entries a person opened, newest first, for the sidebar. One row per person and
// entry, so a second opening only moves it up. The world is the entry's own, and a deleted entry or
// account takes its rows with it.
export const entryVisit = pgTable(
	'entry_visit',
	{
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		entityId: uuid('entity_id')
			.notNull()
			.references(() => entity.id, { onDelete: 'cascade' }),
		visitedAt: timestamp('visited_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		primaryKey({ columns: [t.userId, t.entityId] }),
		index('entry_visit_user_idx').on(t.userId, t.visitedAt),
		index('entry_visit_entity_idx').on(t.entityId)
	]
);
