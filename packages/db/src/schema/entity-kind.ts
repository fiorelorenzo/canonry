import { sql } from 'drizzle-orm';
import {
	check,
	pgTable,
	text,
	timestamp,
	unique,
	uuid,
	type AnyPgColumn
} from 'drizzle-orm/pg-core';
import { authorKindEnum } from './enums.js';
import { universe } from './universe.js';

// The ontology's first half (docs: the knowledge-model redesign, "Ontology as data"):
// `entity_kind` replaces the fixed six-value `entity_type` enum, so adding a kind is a row
// and never a migration. It is shaped like `relation_type` on purpose - `universe_id` null
// is the shipped catalogue, a row with a universe is that universe's own kind, and a
// shipped row is read-only to every query below it - with one addition the relation
// catalogue has no use for: a `parent`. A tavern sits under building under place, and an
// entry of a kind reads, filters and renders as every ancestor of that kind does.
//
// `key` is the stable, language-independent identity, exactly as `relation_type.key` is
// (decision L1): the six shipped keys are the old enum values, set once by migration and
// never renamed, a universe's own kind gets one derived from its authored label at
// creation (`entity_kind_derive_key_trigger`) and keeps it through a rename. Code, URLs,
// proposal patches and the vector payload all carry the key, never the row id. Unlike
// `relation_type`, a universe's key may not equal a shipped key, because the key is the
// only thing most callers hold and "which place" has to have one answer
// (`entity_kind_scope_trigger` refuses it).
//
// A kind's parent never changes after the row exists (the same trigger refuses an update
// of `parent_id`), which is what makes a cycle impossible without a recursive check on
// every write: a row can only point at a row that was already there.
export const entityKind = pgTable(
	'entity_kind',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		universeId: uuid('universe_id').references(() => universe.id, { onDelete: 'cascade' }),
		parentId: uuid('parent_id').references((): AnyPgColumn => entityKind.id),
		key: text('key').notNull().default(''),
		label: text('label').notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		unique('entity_kind_universe_key_key').on(t.universeId, t.key).nullsNotDistinct(),
		unique('entity_kind_universe_label_key').on(t.universeId, t.label).nullsNotDistinct(),
		// A universe's own kind always sits under another kind, because "a kind under an
		// existing one" is the whole point of the hierarchy: it is what lets an entry of
		// that kind read, filter and render like its shipped ancestor without a second
		// list of icons and colours to keep. Only the shipped roots have no parent.
		check('entity_kind_own_has_parent', sql`${t.universeId} is null or ${t.parentId} is not null`)
	]
);

// A universe's own kind displays as authored in every interface language by default
// (SPEC.md §17 rule 3), and this table is what lets a bilingual GM add a per-locale
// reading on top of that default, `relation_type_label`'s exact mirror. The shipped six
// never get a row here: their strings live in the i18n bundle, and
// `entity_kind_label_owned_only_trigger` makes a row for one impossible rather than
// merely discouraged. `locale` is free text for the reason `relation_type_label.locale`
// is: the set of shipped locales lives in `@canonry/lang`, not in Postgres.
export const entityKindLabel = pgTable(
	'entity_kind_label',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		entityKindId: uuid('entity_kind_id')
			.notNull()
			.references(() => entityKind.id, { onDelete: 'cascade' }),
		locale: text('locale').notNull(),
		label: text('label').notNull(),
		authorKind: authorKindEnum('author_kind').notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [unique('entity_kind_label_kind_locale_key').on(t.entityKindId, t.locale)]
);

// The shipped kinds and the hierarchy's rules use no database, so a component can import them
// from `@canonry/db/rules` (LOR-2282).
export * from './shipped-kinds.js';
