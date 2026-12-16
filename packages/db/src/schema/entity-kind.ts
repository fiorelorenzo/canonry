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

/** The six kinds Canonry ships, with the ids migration 0001 gives them. They are the old
 * `entity_type` enum's values, and a fixed id per row is what lets a seed, a fixture or a
 * caller that only knows "a place" write one without a lookup; a test asserts the
 * migration's rows and this list never drift. The English `label` is what the row stores
 * (as `relation_type`'s shipped rows do); what a GM reads comes from the i18n bundle. */
export const SHIPPED_ENTITY_KINDS = [
	{ key: 'character', id: '00000000-0000-4000-8000-000000000101', label: 'Character' },
	{ key: 'place', id: '00000000-0000-4000-8000-000000000102', label: 'Place' },
	{ key: 'faction', id: '00000000-0000-4000-8000-000000000103', label: 'Faction' },
	{ key: 'item', id: '00000000-0000-4000-8000-000000000104', label: 'Item' },
	{ key: 'event', id: '00000000-0000-4000-8000-000000000105', label: 'Event' },
	{ key: 'session', id: '00000000-0000-4000-8000-000000000106', label: 'Session' }
] as const;

export type ShippedEntityKind = (typeof SHIPPED_ENTITY_KINDS)[number]['key'];

export const SHIPPED_ENTITY_KIND_KEYS: readonly ShippedEntityKind[] = SHIPPED_ENTITY_KINDS.map(
	(kind) => kind.key
);

export const SHIPPED_ENTITY_KIND_ID: Readonly<Record<ShippedEntityKind, string>> =
	Object.fromEntries(SHIPPED_ENTITY_KINDS.map((kind) => [kind.key, kind.id])) as Record<
		ShippedEntityKind,
		string
	>;

export function isShippedEntityKind(key: string): key is ShippedEntityKind {
	return (SHIPPED_ENTITY_KIND_KEYS as readonly string[]).includes(key);
}

/** An entity kind's `key`: one of the six shipped ones or a universe's own. A plain
 * string on purpose, since the set is data now; narrow with `isShippedEntityKind`. */
export type EntityKindKey = string;

/** What the hierarchy needs of one kind. `parentKey` is null for a shipped root. */
export interface EntityKindNode {
	key: EntityKindKey;
	parentKey: EntityKindKey | null;
}

/** The kind hierarchy of one universe (the shipped six plus its own kinds), read once and
 * asked many questions. Pure and free of any database type, so the web client can build
 * it from a loaded catalogue the same way a query does: "is a tavern a place", "which
 * shipped kind does this one render as", "which kinds does filtering by place include". */
export interface EntityKindIndex {
	has(key: EntityKindKey): boolean;
	/** The kind itself first, then each ancestor up to its shipped root. An unknown key is
	 * its own whole ancestry rather than an error, because a stale key in an old payload
	 * has to degrade to "only matches itself", not throw. */
	ancestry(key: EntityKindKey): EntityKindKey[];
	/** The shipped kind at the top of `key`'s ancestry, or null when `key` is unknown. */
	rootKey(key: EntityKindKey): ShippedEntityKind | null;
	/** True when `key` is `ancestorKey` or sits anywhere below it. */
	isUnder(key: EntityKindKey, ancestorKey: EntityKindKey): boolean;
	/** `key` and every kind below it, in catalogue order. */
	subtree(key: EntityKindKey): EntityKindKey[];
}

export function buildEntityKindIndex(nodes: readonly EntityKindNode[]): EntityKindIndex {
	const parentOf = new Map(nodes.map((node) => [node.key, node.parentKey]));
	const ancestry = (key: EntityKindKey): EntityKindKey[] => {
		const chain: EntityKindKey[] = [key];
		let current = parentOf.get(key) ?? null;
		// The parent of a row never changes (`entity_kind_scope_trigger`), so a cycle cannot
		// exist; the bound is for a hand-built input, not for the database.
		while (current !== null && chain.length <= nodes.length) {
			chain.push(current);
			current = parentOf.get(current) ?? null;
		}
		return chain;
	};
	return {
		has: (key) => parentOf.has(key),
		ancestry,
		rootKey(key) {
			if (!parentOf.has(key)) return null;
			const root = ancestry(key).at(-1);
			return root !== undefined && isShippedEntityKind(root) ? root : null;
		},
		isUnder: (key, ancestorKey) => ancestry(key).includes(ancestorKey),
		subtree: (key) => nodes.filter((node) => ancestry(node.key).includes(key)).map((n) => n.key)
	};
}

/** Whether a relation type's `allowed_from`/`allowed_to` admits an entry of `kindKey`: the
 * kind itself or any of its ancestors being listed is enough, so a type that admits
 * `place` admits a tavern without every descendant being written into the array. */
export function entityKindAdmitted(
	allowed: readonly EntityKindKey[],
	kindKey: EntityKindKey,
	index: EntityKindIndex
): boolean {
	return index.ancestry(kindKey).some((key) => allowed.includes(key));
}
