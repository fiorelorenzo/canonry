// Decision O3 (docs/design/DECISIONS.md, round ten) and issue #290 gave the Loremaster's
// composer two exits, "open in Ask" and "keep", with keep as the only one that wrote.
// Decision T10 (round fifteen) and issue #437 repeal that: every turn is kept
// automatically as it completes, so a row exists here because a question was asked, not
// because somebody chose to save it. `conversationId` is what keeps that honest as a
// history rather than a flat pile of loose answers - every turn asked in one open panel
// session (or one Ask-page visit that never explicitly continues another) shares one, so
// the history groups them back into the conversation they were actually part of. It has
// no `conversation` table of its own: nothing else in this schema needs to reference a
// conversation by id, so a plain grouping column (defaulted to a fresh random value,
// same as `id`, so an ungrouped caller still gets a row that groups with nothing) is the
// whole feature, not a foreign key to a row that would exist only to be pointed at.
//
// Two rules the columns below still enforce rather than describe:
//
//  1. Guardrail 1. A kept answer is a note, never a revision. Nothing here points at
//     `revision`, `proposal` or `entity.body`, and no query in packages/db writes canon
//     from one of these rows. The answer text lives in `kept_answer.answer` and reaches
//     canon only the way any other AI text does, through a proposal somebody accepts.
//  2. The sources are references, not prose. A kept answer cites entries by id, so a
//     rename shows the new name and a click still has a target for G5's side panel. What
//     *is* snapshotted is the sentence that was cited (`kept_answer_source.statement`),
//     because the answer was grounded on the wording as it read that day and a later
//     revision does not retroactively change what the Loremaster read.
import { sql } from 'drizzle-orm';
import {
	boolean,
	check,
	index,
	integer,
	pgTable,
	primaryKey,
	text,
	timestamp,
	uniqueIndex,
	uuid
} from 'drizzle-orm/pg-core';
import { user } from './auth.js';
import { entity } from './entity.js';
import { askDetailLevelEnum, keptAnswerSourceKindEnum } from './enums.js';
import { dataSource } from './source.js';
import { universe } from './universe.js';

export const keptAnswer = pgTable(
	'kept_answer',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		universeId: uuid('universe_id')
			.notNull()
			.references(() => universe.id, { onDelete: 'cascade' }),
		// The account whose note this is, and the only account that sees or deletes it. The
		// issue calls a kept answer "the GM's own note about their own world", so it is
		// scoped to the person rather than to the universe's membership: a co-editor never
		// reads somebody else's saved answers and never deletes one. Cascade, not set null:
		// a note nobody owns is not a record of anything, so deleting the account removes it
		// rather than leaving an anonymous row behind.
		keptBy: text('kept_by')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		question: text('question').notNull(),
		answer: text('answer').notNull(),
		// Which of SPEC.md §5's five detail levels produced this answer. Kept because the
		// same question at '1_line' and at 'full' are different answers, and a history that
		// showed only the text would make the short ones look like bad answers.
		detailLevel: askDetailLevelEnum('detail_level').notNull(),
		// SPEC.md §17: the answer is written in the reader's interface language whatever
		// language the canon it cites is in, so the row records which one that was.
		// `proposal.locale` exists for the same reason, and the history needs it to avoid
		// rendering an Italian answer as though the chrome's language were the text's.
		locale: text('locale').notNull(),
		// Which page it was asked from, so the history says where the question came up. O3's
		// composer floats over whatever the GM was reading, and "I asked this while reading
		// Aldric Vane" is most of what makes an old answer legible again. Path only, never an
		// absolute URL, which the check constraint below enforces.
		askedFromPath: text('asked_from_path').notNull(),
		// Guardrail 5, in the record and not only in the sentence beside it: which provider
		// actually generated this text. Both null for `runAsk`'s reading-only branch, where
		// generation is off and the answer is the GM's own sentences quoted back with no
		// model call at all, which is a materially different disclosure.
		provider: text('provider'),
		modelId: text('model_id'),
		// Issue #437, decision T10: which conversation this turn belongs to. Defaulted to a
		// fresh random value exactly like `id` - a caller that never groups anything still
		// gets a valid row, alone in a conversation of one, rather than a nullable column
		// this whole schema would then have to treat as "no conversation" everywhere it
		// reads one. Not a foreign key: nothing else ever needs to reference a conversation
		// by row, only to group and to delete by this value, and `kept_answer_conversation_idx`
		// below is what both of those actually run against.
		conversationId: uuid('conversation_id').notNull().defaultRandom(),
		// Issue #699: what the turn that produced this answer could not finish. #696 made a
		// truncated Ask turn say so while it was on screen; without these two columns that
		// sentence lived only in the dock, so reopening the conversation a week later showed a
		// paragraph stopping mid-sentence and nothing beside it, reading as an answer the
		// Loremaster chose to end there. That is the shape guardrail 3 objects to, one surface
		// over, and the shape #437 and #455 were careful about in the other direction: a kept
		// record that says less than the live turn did is a record that quietly improves the
		// answer.
		//
		// Two columns rather than one jsonb, deliberately. They read better in a query, and
		// the shape has been stable for exactly one issue, which is not long enough to commit
		// to jsonb. They mirror `AskTurnLoss`'s own two fields name for name so there is one
		// vocabulary from `runAsk` through the wire to this row.
		//
		// Nullable, and the null is load-bearing: every row written before this migration
		// predates the concept, so `null` honestly means "we do not know" rather than "it
		// finished". A turn that did finish records `false` and `0`, not null, because
		// guardrail 7 cuts both ways here and "nothing was lost" is a claim worth being able
		// to make. The `kept_answer_loss_shape` check below is what keeps those two states
		// from blurring: both columns are set or neither is, since one `AskTurnLoss`
		// resolution produces both.
		truncated: boolean('truncated'),
		lostProposals: integer('lost_proposals'),
		// The moment of keeping, not the moment of asking. Those are seconds apart and only
		// one of them is an event this product records.
		keptAt: timestamp('kept_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		// The history query, and the only one there is: this account's kept answers in this
		// universe, newest first.
		index('kept_answer_universe_kept_by_idx').on(t.universeId, t.keptBy, t.keptAt),
		// The conversation list (issue #437): every turn sharing a conversation, this
		// account, this universe, oldest turn first within the group - and the same index
		// serves `deleteKeptConversation`'s own where clause.
		index('kept_answer_conversation_idx').on(t.universeId, t.keptBy, t.conversationId, t.keptAt),
		check('kept_answer_question_present', sql`length(btrim(${t.question})) > 0`),
		check('kept_answer_answer_present', sql`length(btrim(${t.answer})) > 0`),
		// A path, so the history's own link cannot be turned into an off-site redirect by
		// whatever the caller passed. `//host` is a protocol-relative URL, so a leading
		// slash alone is not enough.
		check(
			'kept_answer_asked_from_path_relative',
			sql`${t.askedFromPath} like '/%' and ${t.askedFromPath} not like '//%'`
		),
		// Both or neither: a row with one of the two set is not a partial answer to "was this
		// turn cut off", it is a bug, and "we do not know" has to stay distinguishable from
		// "it finished" for the record to be worth keeping at all.
		check('kept_answer_loss_shape', sql`(${t.truncated} is null) = (${t.lostProposals} is null)`),
		check(
			'kept_answer_lost_proposals_non_negative',
			sql`${t.lostProposals} is null or ${t.lostProposals} >= 0`
		)
	]
);

// Guardrail 3's shape applied to a record rather than to a proposal: which entry, which
// sentence. One row per source the answer was shown with, in the order it was shown.
export const keptAnswerSource = pgTable(
	'kept_answer_source',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		keptAnswerId: uuid('kept_answer_id')
			.notNull()
			.references(() => keptAnswer.id, { onDelete: 'cascade' }),
		// The order the sources were listed in beside the answer, which is retrieval order
		// and therefore part of the evidence.
		rank: integer('rank').notNull(),
		kind: keptAnswerSourceKindEnum('kind').notNull(),
		// `own_canon`: the entry itself, so the name shown is whatever the entry is called
		// now and the click has a real target. Set null rather than cascade when the entry is
		// deleted: the citation stays in the record, with its snapshotted sentence, and the
		// surface says the entry is gone instead of quietly shortening the source list and
		// making the answer look less grounded than it was.
		entityId: uuid('entity_id').references(() => entity.id, { onDelete: 'set null' }),
		// `indexed`: the corpus the page came from. SPEC.md §7 requires attribution and the
		// licence on every answer this source appears in, and both are read live from
		// `data_source` for the same reason the entry's name is: a licence review that
		// changes must not leave a stale licence sitting in an old record.
		dataSourceId: uuid('data_source_id').references(() => dataSource.id, {
			onDelete: 'set null'
		}),
		// An indexed page has no row of its own anywhere in this schema, so its title and URL
		// are the reference. Null for `own_canon`.
		pageTitle: text('page_title'),
		url: text('url'),
		// The sentence, or the retrieved chunk, exactly as the answer was grounded on it.
		// Deliberately a snapshot: this is what was read, not what the entry says today.
		// Spans are not stored with it, because an offset into a body that has since been
		// revised points at the wrong words rather than at none.
		statement: text('statement').notNull()
	},
	(t) => [
		uniqueIndex('kept_answer_source_rank_key').on(t.keptAnswerId, t.rank),
		index('kept_answer_source_entity_idx').on(t.entityId),
		// Which columns each kind may use. Without these, an `own_canon` row whose entry was
		// deleted would be indistinguishable from a malformed `indexed` one.
		check(
			'kept_answer_source_own_canon_shape',
			sql`${t.kind} <> 'own_canon' or (${t.dataSourceId} is null and ${t.pageTitle} is null and ${t.url} is null)`
		),
		check(
			'kept_answer_source_indexed_shape',
			sql`${t.kind} <> 'indexed' or (${t.entityId} is null and ${t.pageTitle} is not null and ${t.url} is not null)`
		)
	]
);

/** LOR-2286: the name a GM gave one of their conversations. A conversation has no row of its
 * own, so this one exists only once renamed; until then its name is read from its turns. */
export const conversationTitle = pgTable(
	'conversation_title',
	{
		conversationId: uuid('conversation_id').notNull(),
		universeId: uuid('universe_id')
			.notNull()
			.references(() => universe.id, { onDelete: 'cascade' }),
		keptBy: text('kept_by')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		title: text('title').notNull()
	},
	(t) => [
		primaryKey({ columns: [t.universeId, t.keptBy, t.conversationId] }),
		check('conversation_title_present', sql`length(btrim(${t.title})) > 0`)
	]
);
