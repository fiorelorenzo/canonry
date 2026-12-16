import { sql } from 'drizzle-orm';
import {
	boolean,
	check,
	pgTable,
	text,
	timestamp,
	unique,
	uniqueIndex,
	uuid,
	type AnyPgColumn
} from 'drizzle-orm/pg-core';
import {
	authorKindEnum,
	predicateObjectKindEnum,
	predicateValueTypeEnum,
	relationCardinalityEnum
} from './enums.js';
import { entity } from './entity.js';
import { universe } from './universe.js';

// SPEC.md §4.2 catalogue: label, inverse label, cardinality, allowed types at each end.
// `universe_id` null means the shipped catalogue; a row means a universe's own type.
//
// LOR-1231: this is also the knowledge model's predicate (design, "Ontology as data": the
// predicate "grows out of `relation_type`"), evolved in place rather than renamed, so no
// reader of the table moves. `allowed_from` is the predicate's domain and `allowed_to` its
// range, both kind keys that admit their descendants. What the row gains is what a machine
// can reason with: `inverse_of`, `symmetric`, `transitive`, `functional`, `temporal`, and
// whether the object is an entity or a literal. They are stored and refused when they
// contradict one another, and nothing reasons over them yet (claims and the rule engine are
// later cards). A row from before this issue reads as an entity predicate with no
// characteristics, which is exactly what it meant.
//
// The combinations the database refuses, each as a CHECK so no writer can get past it, with
// the two that need another row (`inverse_of` being mutual, the kinds being real and
// connecting) as triggers in migration 0002:
//   - `symmetric` is `inverse_of = id`: a symmetric predicate is its own inverse, and a
//     predicate that is its own inverse is symmetric. Either alone is a contradiction.
//   - a symmetric predicate reads the same from both ends, so its two ends admit the same
//     kinds and its cardinality is not lopsided (`one_to_many` read backwards is
//     `many_to_one`, which is not the same predicate).
//   - `functional` is one value per subject, so the cardinality has to say the subject end
//     takes one (`one_to_one` or `many_to_one`).
//   - `transitive`, `symmetric` and an inverse only mean something between two entries, so a
//     literal predicate carries none of them (`functional` it may: one value per subject at
//     any moment is exactly what a `status` is), and a literal has a value type
//     and no range where an entity predicate has a range and no value type.
export const relationType = pgTable(
	'relation_type',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		universeId: uuid('universe_id').references(() => universe.id, { onDelete: 'cascade' }),
		// Decision L1, issue #195: stable, language-independent identity, split off from
		// `label` because a display string cannot also be a database key once it gets
		// translated. The ten shipped keys are hand-picked API surface, set once by
		// migration 0032 and never renamed. A universe's own type gets a key derived from
		// its authored label at creation (0032's `relation_type_derive_key_trigger`) and
		// keeps that key through a rename - `renameRelationType` only ever writes
		// `label`/`inverseLabel`. The `default('')` below exists only so an insert that
		// omits `key` (every existing call site, and the trigger's own normal path) still
		// type-checks as optional; Postgres never actually stores an empty key, the
		// trigger overwrites it before the row lands.
		key: text('key').notNull().default(''),
		label: text('label').notNull(),
		inverseLabel: text('inverse_label').notNull(),
		cardinality: relationCardinalityEnum('cardinality').notNull(),
		// Entity kind keys (`entity_kind.key`), not ids: the shipped keys are stable API and a
		// universe's own type may only name kinds that universe can see. A kind admits its
		// descendants too (a tavern is a place), which `kindAdmitted` in `queries/entity-kinds`
		// resolves against the hierarchy rather than this array growing a row per descendant.
		allowedFrom: text('allowed_from').array().notNull(),
		allowedTo: text('allowed_to').array().notNull(),
		// The predicate this one reads backwards as, when that is a row of its own. Mutual (the
		// target points back here) and in the same scope (shipped with shipped, a universe's own
		// with its own), which `relation_type_inverse_trigger` enforces; `symmetric` is the case
		// where the target is this row. Null is the ordinary case: the inverse is only a label.
		// `set null` so removing one half of a pair (a merge) does not leave the other pointing
		// at nothing.
		inverseOf: uuid('inverse_of').references((): AnyPgColumn => relationType.id, {
			onDelete: 'set null'
		}),
		symmetric: boolean('symmetric').notNull().default(false),
		transitive: boolean('transitive').notNull().default(false),
		// One value per subject at any moment. The rule that flags a second value is a later
		// card; this is only the declaration.
		functional: boolean('functional').notNull().default(false),
		// Whether a claim of this predicate holds over an interval of game time.
		temporal: boolean('temporal').notNull().default(false),
		objectKind: predicateObjectKindEnum('object_kind').notNull().default('entity'),
		valueType: predicateValueTypeEnum('value_type'),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		check(
			'relation_type_symmetric_is_own_inverse',
			sql`${t.symmetric} = (${t.inverseOf} is not distinct from ${t.id})`
		),
		check(
			'relation_type_symmetric_cardinality',
			sql`not ${t.symmetric} or ${t.cardinality} in ('one_to_one', 'many_to_many')`
		),
		check(
			'relation_type_symmetric_ends',
			sql`not ${t.symmetric} or (${t.allowedFrom} <@ ${t.allowedTo} and ${t.allowedTo} <@ ${t.allowedFrom})`
		),
		check(
			'relation_type_functional_cardinality',
			sql`not ${t.functional} or ${t.cardinality} in ('one_to_one', 'many_to_one')`
		),
		check(
			'relation_type_literal_has_no_entity_characteristics',
			sql`${t.objectKind} = 'entity' or not (${t.symmetric} or ${t.transitive} or ${t.inverseOf} is not null)`
		),
		check(
			'relation_type_literal_value_type',
			sql`(${t.objectKind} = 'literal') = (${t.valueType} is not null)`
		),
		check(
			'relation_type_literal_no_range',
			sql`${t.objectKind} = 'entity' or (cardinality(${t.allowedTo}) = 0 and ${t.cardinality} in ('many_to_one', 'many_to_many'))`
		),
		unique('relation_type_universe_key_key').on(t.universeId, t.key).nullsNotDistinct(),
		// Kept alongside the key constraint rather than replaced by it: a key survives a
		// rename by design (that is the whole point of #195), so two of a universe's own
		// types could still end up reading identically after a rename even though their
		// keys differ. This is what still stops that - a GM must never see two catalogue
		// entries with the same display label, whatever their underlying keys are.
		unique('relation_type_universe_label_key').on(t.universeId, t.label).nullsNotDistinct()
	]
);

// Issue #198 (decision L1's opt-in half): a universe's own type displays as authored in
// every interface language by default (SPEC.md §17 rule 3) - this table is what lets a
// bilingual GM add a per-locale reading on top of that default without it ever becoming
// automatic. One row per (relation_type, locale): `label`/`inverseLabel` mirror
// `relation_type`'s own pair so the perspective-resolved rendering RelationView already
// does needs no new branch, just a different source row. `authorKind` reuses
// `author_kind` rather than inventing a second enum - guardrail 1's distinction between
// human and accepted-from-a-model is the same distinction here, on a smaller unit than a
// whole revision.
//
// The shipped ten never get a row here - their strings live in the i18n bundle (#196),
// and a translation sitting in both places could disagree with nothing to reconcile
// them. Made impossible, not merely discouraged, by
// `relation_type_label_owned_only_trigger` in this table's migration: a shipped type's
// `universe_id` is null, and the trigger below rejects any insert or update whose
// `relation_type_id` points at one. A `CHECK` constraint cannot reach across tables to
// enforce this in Postgres, which is why it is a trigger and not a constraint on this
// table's own columns, matching 0032_relation_type_key.sql's precedent for the same
// reason.
//
// `locale` is free text, not an enum - every other locale column in this schema
// (`proposal.locale`, `canon_save_job.locale`, `user.locale`) makes the same choice: the
// set of shipped locales lives in `@canonry/lang`'s `LOCALES`, not in Postgres, so
// adding a language never needs a migration here.
export const relationTypeLabel = pgTable(
	'relation_type_label',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		relationTypeId: uuid('relation_type_id')
			.notNull()
			.references(() => relationType.id, { onDelete: 'cascade' }),
		locale: text('locale').notNull(),
		label: text('label').notNull(),
		inverseLabel: text('inverse_label').notNull(),
		authorKind: authorKindEnum('author_kind').notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [unique('relation_type_label_type_locale_key').on(t.relationTypeId, t.locale)]
);

// SPEC.md §4.2: "one row between two entities. The opposite entry renders the inverse
// label from relation_type. One row, never two, so the two sides cannot drift apart."
export const relation = pgTable(
	'relation',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		universeId: uuid('universe_id')
			.notNull()
			.references(() => universe.id, { onDelete: 'cascade' }),
		relationTypeId: uuid('relation_type_id')
			.notNull()
			.references(() => relationType.id),
		fromEntityId: uuid('from_entity_id')
			.notNull()
			.references(() => entity.id, { onDelete: 'cascade' }),
		toEntityId: uuid('to_entity_id')
			.notNull()
			.references(() => entity.id, { onDelete: 'cascade' }),
		authorKind: authorKindEnum('author_kind').notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		// One row per relationship, never two.
		uniqueIndex('relation_type_from_to_key').on(t.relationTypeId, t.fromEntityId, t.toEntityId),
		check('relation_from_ne_to', sql`${t.fromEntityId} <> ${t.toEntityId}`)
	]
);
