// SPEC.md §4.4 and §10. `revelation` is what the players have discovered and in which
// session, and the players' wiki is a **join** on it rather than a per-entry flag somebody
// has to remember to flip. That is the whole design: if it came up at the table, it shows
// up, with no curation step to forget.
//
// Guardrail 6 is enforced by the absence of a row. Nothing is visible to players because
// an entry says so; it is visible because a revelation exists for it. A row is written by a tap during
// play (decision E5, RD11), and
// decision E7 chose to render an undiscovered entry as an honest gap page.
import { sql } from 'drizzle-orm';
import {
	boolean,
	check,
	index,
	integer,
	jsonb,
	pgTable,
	primaryKey,
	text,
	timestamp,
	uniqueIndex,
	uuid
} from 'drizzle-orm/pg-core';
import type { EntityAlias } from '@canonry/lang';
import { user } from './auth.js';
import { entity } from './entity.js';
import { authorKindEnum, claimSourceKindEnum, revelationKindEnum } from './enums.js';
import { universe } from './universe.js';

export const revelation = pgTable(
	'revelation',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		universeId: uuid('universe_id')
			.notNull()
			.references(() => universe.id, { onDelete: 'cascade' }),
		kind: revelationKindEnum('kind').notNull(),
		// Exactly one of these two is set, the one `kind` names, which the check constraints
		// below enforce. LOR-1233 folded `fact_id` and `relation_id` into `claim_id`: a
		// revelation of a fact or of a relation is a revelation of a claim, and keeps pointing at
		// the same id it pointed at before (the claim took the fact's or the relation's id).
		entityId: uuid('entity_id').references(() => entity.id, { onDelete: 'cascade' }),
		// No foreign key (LOR-1583): what the players were told outlives the claim, which an edit
		// can delete long before the GM reveals again.
		claimId: uuid('claim_id'),
		// Which session it came up in. A session is an entity of type 'session' (SPEC.md
		// §4.2 lists session among the six types), so this points at the entity table
		// rather than inventing a parallel notion of a session.
		sessionEntityId: uuid('session_entity_id').references(() => entity.id, {
			onDelete: 'set null'
		}),
		// When the reveal reached the players: the read path takes only rows that have it.
		confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
		// The session's name when this was revealed in it: what the diary calls a session whose
		// own entry was never revealed.
		sessionName: text('session_name'),
		confirmedBy: text('confirmed_by').references(() => user.id, { onDelete: 'set null' }),
		note: text('note').notNull().default(''),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		index('revelation_universe_idx').on(t.universeId, t.createdAt),
		index('revelation_session_idx').on(t.sessionEntityId),
		// Revealing the same thing twice in the same session is a no-op, not two rows.
		uniqueIndex('revelation_entity_session_key').on(t.entityId, t.sessionEntityId),
		uniqueIndex('revelation_claim_session_key').on(t.claimId, t.sessionEntityId),
		check('revelation_entity_kind', sql`(${t.kind} = 'entity') = (${t.entityId} is not null)`),
		check('revelation_claim_kind', sql`(${t.kind} = 'claim') = (${t.claimId} is not null)`)
	]
);

/** A `[[Name]]` of a revealed text and the entry it named when it was revealed, with that entry's
 * shipped kind, which is all the players' wiki says of one they have not discovered. */
export interface RevealedLink {
	written: string;
	entityId: string;
	kind: string;
}

/** A line that opens a secret or GM-note block (`OPEN_FENCE`). */
const HIDDEN_BLOCK = sql.raw(String.raw`'(^|\n)[ \t\r]*:::(secret|gmnote)[ \t\r]*(\n|$)'`);

/**
 * LOR-1583: an entry as its players read it, copied at the reveal and replaced only when the GM
 * reveals it again. The players' wiki takes every word from here, never from `entity`. The one
 * write that needs no reveal takes text away: a sentence the GM has since fenced off
 * (`withdrawHiddenText`).
 */
export const revealedEntry = pgTable(
	'revealed_entry',
	{
		entityId: uuid('entity_id')
			.primaryKey()
			.references(() => entity.id, { onDelete: 'cascade' }),
		universeId: uuid('universe_id')
			.notNull()
			.references(() => universe.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		aliases: jsonb('aliases').$type<EntityAlias[]>().notNull(),
		// Keys, not foreign keys: deleting a kind must not wait on what players have read.
		kindKey: text('kind_key').notNull(),
		rootKindKey: text('root_kind_key').notNull(),
		/** A universe's own kind as it was worded then, null for a shipped one, whose words are the
		 * interface's, with its readings per locale. */
		kindLabel: text('kind_label'),
		kindTranslations: jsonb('kind_translations').$type<Record<string, string>>().notNull(),
		/** The markdown players read: nothing hidden is in it (LOR-2291), and every reader strips it
		 * again on the way to a player. */
		body: text('body').notNull(),
		/** What the entry hid when the copy was taken, for the GM's side to compare with. No read a
		 * player's page makes may select it. */
		withheld: text('withheld').notNull().default(''),
		links: jsonb('links').$type<RevealedLink[]>().notNull(),
		/** LOR-1601: for a copy holding only some of the entry's sentences, each one's session (null
		 * outside one) by its `revealParts` key. Null when the whole entry was revealed. */
		told: jsonb('told').$type<Record<string, string | null>>(),
		imageIds: jsonb('image_ids').$type<string[]>().notNull(),
		coverAssetId: uuid('cover_asset_id'),
		revealedAt: timestamp('revealed_at', { withTimezone: true }).notNull().defaultNow(),
		/** Set by a database trigger when the entry's body changes while it holds a fence, cleared by
		 * `withdrawHiddenText`: a writer of bodies that skips it hides the copy instead of leaving
		 * text the GM has fenced off on the wiki. */
		secretsPending: boolean('secrets_pending').notNull().default(false)
	},
	(t) => [check('revealed_entry_holds_nothing_hidden', sql`${t.body} !~ ${HIDDEN_BLOCK}`)]
);

/**
 * LOR-1583: a claim as its players read it, one fact or relation. `claimId` is no foreign key,
 * for the reason `revelation.claim_id` is none.
 */
export const revealedClaim = pgTable(
	'revealed_claim',
	{
		claimId: uuid('claim_id').primaryKey(),
		/** The claim a reading wrote for this one's edited sentence, which revealing again reads. */
		successorClaimId: uuid('successor_claim_id'),
		universeId: uuid('universe_id')
			.notNull()
			.references(() => universe.id, { onDelete: 'cascade' }),
		subjectEntityId: uuid('subject_entity_id')
			.notNull()
			.references(() => entity.id, { onDelete: 'cascade' }),
		objectEntityId: uuid('object_entity_id').references(() => entity.id, { onDelete: 'cascade' }),
		/** The two names and shipped kinds as revealed, used for an entry nobody has discovered. */
		subjectName: text('subject_name').notNull(),
		objectName: text('object_name'),
		subjectKind: text('subject_kind').notNull(),
		objectKind: text('object_kind'),
		sourceKind: claimSourceKindEnum('source_kind').notNull(),
		authorKind: authorKindEnum('author_kind').notNull(),
		predicateKey: text('predicate_key').notNull(),
		/** A shipped predicate is worded from the catalogue in the reader's language. */
		predicateShipped: boolean('predicate_shipped').notNull(),
		label: text('label').notNull(),
		inverseLabel: text('inverse_label').notNull(),
		translations: jsonb('translations')
			.$type<Record<string, { label: string; inverseLabel: string }>>()
			.notNull(),
		value: jsonb('value').$type<{ value: string | number | boolean; lang?: string }>(),
		validFrom: integer('valid_from'),
		validTo: integer('valid_to'),
		/** The entry whose sentence the claim was read from, with that entry's text then and where
		 * the sentence sits in it. Null for a claim with no sentence. */
		sourceEntityId: uuid('source_entity_id').references(() => entity.id, { onDelete: 'cascade' }),
		sourceBody: text('source_body'),
		/** As `revealed_entry.withheld`, for `sourceBody`. */
		withheld: text('withheld').notNull().default(''),
		spanStart: integer('span_start'),
		spanEnd: integer('span_end'),
		revealedAt: timestamp('revealed_at', { withTimezone: true }).notNull().defaultNow(),
		secretsPending: boolean('secrets_pending').notNull().default(false),
		// LOR-1895: the GM keeps the link this copy says, so nobody reads it. The players' reads
		// may not select a claim (LOR-1583), so the mark is mirrored here by whoever sets it.
		kept: boolean('kept').notNull().default(false)
	},
	(t) => [
		index('revealed_claim_subject_idx').on(t.subjectEntityId),
		index('revealed_claim_object_idx').on(t.objectEntityId),
		index('revealed_claim_source_idx').on(t.sourceEntityId),
		check('revealed_claim_holds_nothing_hidden', sql`${t.sourceBody} !~ ${HIDDEN_BLOCK}`)
	]
);

/**
 * LOR-2289: a sentence that was a secret until the GM gave it from where it stood. It is ordinary
 * text of the entry now; taken back from the players, it goes under a secret block again.
 */
export const givenSecret = pgTable(
	'given_secret',
	{
		entityId: uuid('entity_id')
			.notNull()
			.references(() => entity.id, { onDelete: 'cascade' }),
		/** Its `revealParts` key, which a press on "Hide" names. */
		key: text('key').notNull(),
		/** The sentence as it was given, and which of those that read the same it was. */
		text: text('text').notNull(),
		nth: integer('nth').notNull(),
		/** Taken back and not put under a block, since it could not be alone: marked for the GM. */
		taken: boolean('taken').notNull().default(false)
	},
	(table) => [primaryKey({ columns: [table.entityId, table.key] })]
);
