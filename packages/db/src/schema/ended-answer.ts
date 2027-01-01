import { pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { user } from './auth.js';
import { entity } from './entity.js';

// LOR-2260: what the GM answered "that is fine" to, among the warnings that an entry's text names
// an entry that is over. Keyed to the ending as it was said, so another status asks again.
export const endedAnswer = pgTable(
	'ended_answer',
	{
		// The entry whose text names the other.
		entityId: uuid('entity_id')
			.notNull()
			.references(() => entity.id, { onDelete: 'cascade' }),
		endedEntityId: uuid('ended_entity_id')
			.notNull()
			.references(() => entity.id, { onDelete: 'cascade' }),
		value: text('value').notNull(),
		createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [primaryKey({ columns: [t.entityId, t.endedEntityId, t.value] })]
);
