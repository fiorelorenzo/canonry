import { sql } from 'drizzle-orm';
import {
	check,
	index,
	jsonb,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	uuid
} from 'drizzle-orm/pg-core';
import { user } from './auth.js';
import type { ClaimLiteral } from './claim.js';
import { entity } from './entity.js';
import { proposal } from './proposal.js';
import { relationType } from './relation.js';
import { universe } from './universe.js';

// LOR-1306 (decision B94), design "Readings, and why they need no accept": what the GM told a
// reading it got wrong. A correction is about the claim and not the characters: it is keyed to the
// entry whose text was read plus the triple the reading produced (subject, predicate, object), so
// when the GM edits the sentence and the next reading yields the same triple the correction still
// applies, and when it yields another the correction lapses because the sentence now says
// something else. `sentence_hash` is the sentence it was written against, kept only to say which
// one the GM meant; nothing compares it.
//
// This card writes corrections (`markReadingWrong`, `queries/reading-corrections.ts`), from a
// flag that stands on a reading. Reading them is the reading pass's job (LOR-1299): it must not
// write a claim whose entry and triple are here (`isReadingCorrected`, `correctedTriples`).
export const readingCorrection = pgTable(
	'reading_correction',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		universeId: uuid('universe_id')
			.notNull()
			.references(() => universe.id, { onDelete: 'cascade' }),
		// The entry whose text was read, which is what the correction is keyed to.
		entityId: uuid('entity_id')
			.notNull()
			.references(() => entity.id, { onDelete: 'cascade' }),
		subjectEntityId: uuid('subject_entity_id')
			.notNull()
			.references(() => entity.id, { onDelete: 'cascade' }),
		predicateId: uuid('predicate_id')
			.notNull()
			.references(() => relationType.id),
		objectEntityId: uuid('object_entity_id').references(() => entity.id, { onDelete: 'cascade' }),
		objectLiteral: jsonb('object_literal').$type<ClaimLiteral>(),
		// md5 of the sentence the reading came from, as it was when the GM said it was wrong.
		sentenceHash: text('sentence_hash').notNull(),
		// The flag the GM was looking at, when that is where the correction came from.
		flagProposalId: uuid('flag_proposal_id').references(() => proposal.id, {
			onDelete: 'set null'
		}),
		createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		// One correction per entry and triple: telling a reading it was wrong twice is once.
		uniqueIndex('reading_correction_triple_key').on(
			t.entityId,
			t.subjectEntityId,
			t.predicateId,
			sql`coalesce(${t.objectEntityId}, '00000000-0000-0000-0000-000000000000'::uuid)`,
			sql`md5(coalesce(${t.objectLiteral}::text, ''))`
		),
		index('reading_correction_universe_idx').on(t.universeId, t.entityId),
		check(
			'reading_correction_one_object',
			sql`(${t.objectEntityId} is null) <> (${t.objectLiteral} is null)`
		)
	]
);
