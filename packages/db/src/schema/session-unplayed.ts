import { pgTable, timestamp, uuid } from 'drizzle-orm/pg-core';
import { entity } from './entity.js';

// LOR-2287: a session the GM said was not played. It stands until it is taken back, or until
// something is done in the session after `marked_at`.
export const sessionUnplayed = pgTable('session_unplayed', {
	entityId: uuid('entity_id')
		.primaryKey()
		.references(() => entity.id, { onDelete: 'cascade' }),
	markedAt: timestamp('marked_at', { withTimezone: true }).notNull().defaultNow()
});
