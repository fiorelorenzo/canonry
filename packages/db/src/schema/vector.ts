// SPEC.md §11.3, LOR-1766: the vectors live in Canonry's own Postgres, with `pgvector`. Read
// and written through `@canonry/vector` only, whose reads all name a universe and an embedding
// model: one table holds every world's points, and that filter is what keeps them apart.
//
// `halfvec` with no width, so that a change of embedding model needs no new column: rows of two
// models stand side by side and every read names one. There is no vector index: a search is an
// exact scan of one universe's rows (docs/retrieval-store.md has the size at which that stops
// fitting).
import { sql } from 'drizzle-orm';
import {
	check,
	customType,
	index,
	pgTable,
	primaryKey,
	text,
	timestamp,
	uuid
} from 'drizzle-orm/pg-core';
import { entity } from './entity.js';
import { dataSource } from './source.js';
import { universe } from './universe.js';

export const halfvec = customType<{ data: number[]; driverData: string }>({
	dataType: () => 'halfvec',
	toDriver: (value) => `[${value.join(',')}]`,
	fromDriver: (value) => value.slice(1, -1).split(',').map(Number)
});

/** One chunk of an entry or of a wiki page, or one entry's name point (issue #703). */
export const lorePoint = pgTable(
	'lore_point',
	{
		id: uuid('id').notNull(),
		/** `provider/model_id` of the model that made the vector. */
		embeddingModel: text('embedding_model').notNull(),
		universeId: uuid('universe_id')
			.notNull()
			.references(() => universe.id, { onDelete: 'cascade' }),
		dataSourceId: uuid('data_source_id')
			.notNull()
			.references(() => dataSource.id, { onDelete: 'cascade' }),
		/** Null for a wiki page's chunk, which belongs to no entry. */
		entityId: uuid('entity_id').references(() => entity.id, { onDelete: 'cascade' }),
		url: text('url').notNull(),
		pointKind: text('point_kind').$type<'body' | 'entity'>().notNull(),
		entityType: text('entity_type'),
		language: text('language'),
		text: text('text').notNull(),
		breadcrumb: text('breadcrumb').notNull(),
		pageTitle: text('page_title').notNull(),
		pageUpdatedAt: timestamp('page_updated_at', { withTimezone: true }).notNull(),
		indexedAt: timestamp('indexed_at', { withTimezone: true }).notNull(),
		sectionSummary: text('section_summary').notNull(),
		questions: text('questions').array().notNull(),
		excerptKeywords: text('excerpt_keywords').array().notNull(),
		embedding: halfvec('embedding').notNull()
	},
	(t) => [
		primaryKey({ columns: [t.id, t.embeddingModel] }),
		index('lore_point_scope_idx').on(t.universeId, t.embeddingModel, t.dataSourceId, t.url),
		// The backfill asks, per entry, whether its name point exists; the two cascades below
		// would otherwise scan the table.
		index('lore_point_entity_idx').on(t.entityId, t.embeddingModel),
		index('lore_point_source_idx').on(t.dataSourceId),
		check('lore_point_kind_check', sql`${t.pointKind} in ('body', 'entity')`)
	]
);

/** The similarity caches of `@canonry/media`: a generated prompt's vector and what it made. */
export const promptPoint = pgTable(
	'prompt_point',
	{
		id: uuid('id').primaryKey(),
		embeddingModel: text('embedding_model').notNull(),
		universeId: uuid('universe_id')
			.notNull()
			.references(() => universe.id, { onDelete: 'cascade' }),
		/** The image feature, or `audio-loop` / `audio-once`. */
		kind: text('kind').notNull(),
		/** Images only: the shape the cached pictures were drawn at (#366). */
		aspectRatio: text('aspect_ratio'),
		mediaAssetIds: uuid('media_asset_ids').array().notNull(),
		embedding: halfvec('embedding').notNull()
	},
	(t) => [index('prompt_point_scope_idx').on(t.universeId, t.embeddingModel, t.kind)]
);
