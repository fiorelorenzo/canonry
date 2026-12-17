import { sql } from 'drizzle-orm';
import {
	check,
	index,
	integer,
	jsonb,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	uuid
} from 'drizzle-orm/pg-core';
import { authorKindEnum, claimSourceKindEnum, claimStatusEnum } from './enums.js';
import { entity } from './entity.js';
import { proposal } from './proposal.js';
import { relationType } from './relation.js';
import { revision } from './revision.js';
import { universe } from './universe.js';

/** The object of a claim of a literal predicate. `lang` is the language the value is written
 * in when that matters (a title, a statement; names are never translated), absent for a number
 * or a boolean. */
export interface ClaimLiteral {
	value: string | number | boolean;
	lang?: string;
}

// LOR-1233, design "Claims": the graph. A claim is a subject, a predicate, an object that is an
// entry or a value, a source and a status. It replaces `fact` (an atomic statement with a span)
// and `relation` (one row between two entries), which both migrated into it with the same ids.
//
// What a claim must satisfy is its predicate's: the subject's kind in the domain
// (`allowed_from`), an entry object's kind in the range (`allowed_to`), a value of the
// predicate's `value_type`, and an object of the kind the predicate says it takes. That is
// `claim_check_trigger` (migration 0004), so no writer can get past it, and `validateClaim`
// (`claim-rules.ts`) is the same rules as codes a form or a tool can explain. Nothing reasons
// over `functional`, `symmetric` or `transitive` yet: a second value of a functional predicate
// is stored, and flagging it is LOR-1306.
//
// Time (LOR-1234, decisions B18 to B22): `valid_from` and `valid_to` are session ordinals
// (`entity.session_ordinal`), both inclusive, either null for "as far as the canon says" on that
// side, so a claim that ended at session 5 holds at session 5 and not at 6 (`claimHoldsAt`,
// `claim-interval.ts`, is the one definition, and the SQL twin is `claimHoldsAtSql`).
// `valid_label` is the in-world date as the GM writes it, free text that nothing orders or
// compares. A claim says from which session the canon says it, not when it happened in the world.
export const claim = pgTable(
	'claim',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		universeId: uuid('universe_id')
			.notNull()
			.references(() => universe.id, { onDelete: 'cascade' }),
		subjectEntityId: uuid('subject_entity_id')
			.notNull()
			.references(() => entity.id, { onDelete: 'cascade' }),
		// `no action`, like `relation.relation_type_id` was: a predicate with claims is merged
		// (`mergeRelationTypes` moves them first), never deleted from under them.
		predicateId: uuid('predicate_id')
			.notNull()
			.references(() => relationType.id),
		// Exactly one of the two objects is set, and which one is the predicate's `object_kind`.
		objectEntityId: uuid('object_entity_id').references(() => entity.id, { onDelete: 'cascade' }),
		objectLiteral: jsonb('object_literal').$type<ClaimLiteral>(),
		sourceKind: claimSourceKindEnum('source_kind').notNull(),
		status: claimStatusEnum('status').notNull().default('active'),
		// The evidence span, character offsets into `source_revision_id`'s `body` (UTF-16 code
		// units, as the copilot writes them). Set for a reading, and for a fact that migrated in
		// with one. Guardrail 3: a claim shows the sentence it came from.
		sourceRevisionId: uuid('source_revision_id').references(() => revision.id, {
			onDelete: 'cascade'
		}),
		spanStart: integer('span_start'),
		spanEnd: integer('span_end'),
		// The first and the last session the claim holds at (ordinals, inclusive); null on a side
		// is open on that side, null on both is what every claim was before time existed.
		validFrom: integer('valid_from'),
		validTo: integer('valid_to'),
		// The in-world date, as written ("the third winter of the Concord"). Display only.
		validLabel: text('valid_label'),
		// The proposal the GM accepted to write this claim, for `proposal` and `import`. The
		// evidence the GM read is on the proposal; `set null` keeps the claim if the proposal is
		// ever cleared away.
		proposalId: uuid('proposal_id').references(() => proposal.id, { onDelete: 'set null' }),
		authorKind: authorKindEnum('author_kind').notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		// One active claim per (subject, predicate, object, interval) per source, which is how
		// "said in two places" stays visible as two rows, and how "king until session 5, king
		// again from session 8" is two rows of one source (B12 and B19). An open side is compared
		// as the widest value it could be, so two open-ended claims are one. A literal is compared
		// by its text (a statement can be longer than a btree entry allows), and by its span too,
		// so two sentences in one entry that say the same thing are two claims.
		uniqueIndex('claim_entity_active_key')
			.on(
				t.predicateId,
				t.subjectEntityId,
				t.objectEntityId,
				t.sourceKind,
				sql`coalesce(${t.validFrom}, 0)`,
				sql`coalesce(${t.validTo}, 2147483647)`
			)
			.where(sql`${t.status} = 'active' and ${t.objectEntityId} is not null`),
		uniqueIndex('claim_literal_active_key')
			.on(
				t.predicateId,
				t.subjectEntityId,
				sql`md5(${t.objectLiteral}::text)`,
				t.sourceKind,
				sql`coalesce(${t.sourceRevisionId}, '00000000-0000-0000-0000-000000000000'::uuid)`,
				sql`coalesce(${t.spanStart}, -1)`,
				sql`coalesce(${t.validFrom}, 0)`,
				sql`coalesce(${t.validTo}, 2147483647)`
			)
			.where(sql`${t.status} = 'active' and ${t.objectLiteral} is not null`),
		index('claim_subject_idx').on(t.subjectEntityId, t.status),
		index('claim_object_entity_idx')
			.on(t.objectEntityId)
			.where(sql`${t.objectEntityId} is not null`),
		index('claim_universe_predicate_idx').on(t.universeId, t.predicateId),
		index('claim_source_revision_idx')
			.on(t.sourceRevisionId)
			.where(sql`${t.sourceRevisionId} is not null`),
		index('claim_proposal_idx')
			.on(t.proposalId)
			.where(sql`${t.proposalId} is not null`),
		check('claim_one_object', sql`(${t.objectEntityId} is null) <> (${t.objectLiteral} is null)`),
		check(
			'claim_subject_ne_object',
			sql`${t.objectEntityId} is null or ${t.subjectEntityId} <> ${t.objectEntityId}`
		),
		check(
			'claim_literal_shape',
			sql`${t.objectLiteral} is null or jsonb_typeof(${t.objectLiteral} -> 'value') in ('string', 'number', 'boolean')`
		),
		check(
			'claim_span_valid',
			sql`(${t.sourceRevisionId} is null) = (${t.spanStart} is null) and (${t.spanStart} is null) = (${t.spanEnd} is null) and (${t.spanStart} is null or ${t.spanEnd} > ${t.spanStart})`
		),
		// A reading is a sentence's reading, so it has the sentence.
		check(
			'claim_reading_has_span',
			sql`${t.sourceKind} <> 'reading' or ${t.sourceRevisionId} is not null`
		),
		// Guardrail 1: what a model proposed reaches canon through an accept, which writes
		// `ai_accepted`; and what the GM asserted is theirs. A `reading` is neither, and may be
		// either, since the GM can correct one.
		check(
			'claim_proposal_is_ai_accepted',
			sql`${t.sourceKind} not in ('proposal', 'import') or ${t.authorKind} = 'ai_accepted'`
		),
		check('claim_valid_from_positive', sql`${t.validFrom} is null or ${t.validFrom} >= 1`),
		check('claim_valid_to_positive', sql`${t.validTo} is null or ${t.validTo} >= 1`),
		check(
			'claim_interval_ordered',
			sql`${t.validFrom} is null or ${t.validTo} is null or ${t.validFrom} <= ${t.validTo}`
		),
		check(
			'claim_valid_label_shape',
			sql`${t.validLabel} is null or (length(btrim(${t.validLabel})) > 0 and length(${t.validLabel}) <= 200)`
		),
		check('claim_gm_is_human', sql`${t.sourceKind} <> 'gm' or ${t.authorKind} = 'human'`)
	]
);
