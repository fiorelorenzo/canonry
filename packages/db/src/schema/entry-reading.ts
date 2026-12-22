import { boolean, integer, jsonb, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core';
import { entity } from './entity.js';
import { universe } from './universe.js';

/** A sentence that names something no entry goes by (or more than one does): it is read again
 * once the name names exactly one entry. */
export interface UnresolvedName {
	/** md5 of the sentence (`sentenceHash`). */
	sentence: string;
	name: string;
}

// LOR-1299: what the reading pass has already read of an entry, sentence by sentence. A sentence
// that states nothing leaves no claim, so the claims cannot say what was read, and without this a
// retry or an untouched sentence would be sent to the model again and could come back different.
// An entry has no row until it is first read, and a sentence of its body that is not listed here
// is one nothing has read yet. `waiting` (LOR-1303) says a run left a sentence of the GM's unread,
// with generation off or a call that failed: the entry is "not read yet", and switching generation
// on queues it.
export const entryReading = pgTable('entry_reading', {
	entityId: uuid('entity_id')
		.primaryKey()
		.references(() => entity.id, { onDelete: 'cascade' }),
	universeId: uuid('universe_id')
		.notNull()
		.references(() => universe.id, { onDelete: 'cascade' }),
	/** md5 of each sentence read, one item per occurrence. */
	sentences: jsonb('sentences').$type<string[]>().notNull(),
	unresolved: jsonb('unresolved').$type<UnresolvedName[]>().notNull(),
	/** Moves with every write, so a reading that was computed against an older state is dropped. */
	version: integer('version').notNull(),
	waiting: boolean('waiting').notNull().default(false),
	readAt: timestamp('read_at', { withTimezone: true }).notNull().defaultNow()
});
