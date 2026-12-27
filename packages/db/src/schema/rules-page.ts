// LOR-2090: a world's rules pages (price lists, house rules, weapon tables), kept as written and
// outside canon: no kind, claims, readings, propagation, mentions or audit. GM only on every
// reader.
import { sql } from 'drizzle-orm';
import { check, index, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { universe } from './universe.js';

/** The url a page's points are stored under, for what reads them (`@canonry/vector`). */
export { RULES_PAGE_URL_PREFIX } from '@canonry/lang';

/** Who the text is from: the GM typing it, or an import that kept a page of theirs. Never a
 * model: nothing writes a rules page from generated text. */
export type RulesPageOrigin = 'gm' | 'import';

export const rulesPage = pgTable(
	'rules_page',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		universeId: uuid('universe_id')
			.notNull()
			.references(() => universe.id, { onDelete: 'cascade' }),
		title: text('title').notNull(),
		/** Markdown, as written. */
		body: text('body').notNull().default(''),
		origin: text('origin').$type<RulesPageOrigin>().notNull(),
		/** Where an import read it from, which is what a second import finds it by. */
		sourceSystem: text('source_system'),
		externalId: text('external_id'),
		/** The hash of the title and text an import last wrote. A page that no longer hashes to it
		 * was edited since, and no import overwrites it. */
		importHash: text('import_hash'),
		// Milliseconds, as a JavaScript date holds them: the indexer compares this with the time its
		// points carry.
		createdAt: timestamp('created_at', { withTimezone: true, precision: 3 }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true, precision: 3 }).notNull().defaultNow()
	},
	(t) => [
		index('rules_page_universe_idx').on(t.universeId, t.title),
		uniqueIndex('rules_page_source_key').on(t.universeId, t.sourceSystem, t.externalId),
		check('rules_page_title_present', sql`length(btrim(${t.title})) > 0`),
		check('rules_page_origin_known', sql`${t.origin} in ('gm', 'import')`)
	]
);
