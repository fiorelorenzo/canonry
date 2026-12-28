// SPEC.md §4.6, §6.4, §7. Everything about where canon came from: the import run, the
// reference that makes a second import an update instead of a duplicate world, and the
// indexed corpora a derived universe reads.
import { sql } from 'drizzle-orm';
import {
	boolean,
	index,
	integer,
	jsonb,
	numeric,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	uuid
} from 'drizzle-orm/pg-core';
import { user } from './auth.js';
import { entity } from './entity.js';
import { dataSourceStatusEnum, dataSourceTypeEnum, importJobStatusEnum } from './enums.js';
import { universe } from './universe.js';

/** One document of an import as it is counted (LOR-1323). */
export interface ImportDocumentPages {
	/** One for every started 10,000 characters of its readable text, at least one. */
	pages: number;
	/** A PDF with pages that have no text: the characters of the others, and how many have none.
	 * Such a page is charged only once a model has looked at it. */
	scan?: { textChars: number; scanned: number };
	/** An earlier import of the world had read it unchanged when this one was asked for. */
	unchanged?: boolean;
	/** Where the document is in the upload, which names it on a screen. */
	path?: string;
	/** LOR-2077: left unread by the start or Continue that asked for a part of the import, until
	 * a Continue asks for it. */
	waits?: boolean;
	/** LOR-2077: on its own it takes more than the account's plan gives in a month, so the part
	 * was read without it and nothing waits for it. */
	passed?: boolean;
	/** LOR-2091: recognised as a rules page, and what the GM chose: kept as a rules page, or left
	 * out. Either way no model reads it and it is not charged. Unset on a document read as any. */
	rules?: 'keep' | 'leave';
	/** LOR-2091: an import with generation off keeping rules pages of a format only a model reads:
	 * this document is not read by it. */
	unread?: boolean;
}

// SPEC.md §4.6: one run of the import agent, which is what makes a run resumable,
// auditable and billable. The playbook version is part of the fingerprint that decides
// whether a later run is an update or a no-op (§6.2, §6.4).
export const importJob = pgTable(
	'import_job',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		universeId: uuid('universe_id')
			.notNull()
			.references(() => universe.id, { onDelete: 'cascade' }),
		createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
		sourceType: text('source_type').notNull(),
		playbook: text('playbook').notNull(),
		playbookVersion: integer('playbook_version').notNull(),
		// Where the uploaded export lives while the job runs, under the app's own storage.
		artefactPath: text('artefact_path').notNull(),
		artefactBytes: integer('artefact_bytes').notNull().default(0),
		artefactSha256: text('artefact_sha256').notNull(),
		documentCount: integer('document_count').notNull().default(0),
		// LOR-2027: what each document counts as, by document id, taken at admission and never
		// counted differently after: the quote, the hold and the charge all read it here.
		documentPages: jsonb('document_pages')
			.$type<Record<string, ImportDocumentPages>>()
			.notNull()
			.default({}),
		// SPEC.md §6.7: a per-job ceiling, an estimate before the run, and a clean stop when
		// it is reached with the proposals so far intact.
		budgetCredits: numeric('budget_credits', { precision: 12, scale: 4, mode: 'number' })
			.notNull()
			.default(0),
		spentCredits: numeric('spent_credits', { precision: 12, scale: 4, mode: 'number' })
			.notNull()
			.default(0),
		inputTokens: integer('input_tokens').notNull().default(0),
		outputTokens: integer('output_tokens').notNull().default(0),
		// SPEC.md §6.1: progress is checkpointed per document, so a crash costs one document
		// rather than an afternoon. Shape is the driver's, and the database does not read it.
		checkpoint: jsonb('checkpoint').notNull().default({}),
		status: importJobStatusEnum('status').notNull().default('queued'),
		// Why it stopped, in words a GM can act on, for a failure or a ceiling.
		outcomeNote: text('outcome_note').notNull().default(''),
		proposalsEmitted: integer('proposals_emitted').notNull().default(0),
		// LOR-1714: what a start needs when it happens later than the request that asked for it.
		// `runBy` is whose run it is: who created it, or who last continued it. It pays, and null
		// means that account is gone.
		locale: text('locale'),
		runBy: text('run_by').references(() => user.id, { onDelete: 'set null' }),
		// Who reads the documents, as quoted when the job was queued or continued: a model, or a
		// parser for nothing. Null on a job from before the queue, which is never started.
		reading: text('reading').$type<'model' | 'rules'>(),
		// The process running it and until when it is believed to, renewed while it runs: a
		// `running` job past this was left behind by a restart.
		leaseHolder: text('lease_holder'),
		leaseExpiresAt: timestamp('lease_expires_at', { withTimezone: true }),
		// How many times a restart put it back in the queue.
		restarts: integer('restarts').notNull().default(0),
		startedAt: timestamp('started_at', { withTimezone: true }),
		finishedAt: timestamp('finished_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		index('import_job_universe_created_idx').on(t.universeId, t.createdAt),
		index('import_job_status_idx').on(t.status)
	]
);

// SPEC.md §4.2 and §6.4: where an entity came from, and the content hash of what we last
// imported. This is what makes a second import update instead of duplicate, and the
// matching order of §6.4 starts with the external id in this table because that match is
// exact, free, and involves no model at all.
export const entitySourceRef = pgTable(
	'entity_source_ref',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		// The world of `entityId`, repeated here because it is part of the key: two worlds, of
		// two accounts, import files at the same path.
		universeId: uuid('universe_id')
			.notNull()
			.references(() => universe.id, { onDelete: 'cascade' }),
		entityId: uuid('entity_id')
			.notNull()
			.references(() => entity.id, { onDelete: 'cascade' }),
		sourceSystem: text('source_system').notNull(),
		externalId: text('external_id'),
		sourceUrl: text('source_url'),
		// Hash of the source document as we last saw it, so an unchanged document is a
		// no-op rather than a diff to review.
		contentHash: text('content_hash').notNull(),
		// SPEC.md §6.4: an entity that disappeared from the source is never deleted. It is
		// marked, and the GM decides.
		missingInSource: boolean('missing_in_source').notNull().default(false),
		lastImportJobId: uuid('last_import_job_id').references(() => importJob.id, {
			onDelete: 'set null'
		}),
		lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		// The exact match of §6.4 step 1. Unique per world and source system, so two systems can
		// both claim the same entity and two worlds the same path without colliding.
		uniqueIndex('entity_source_ref_external_key').on(t.universeId, t.sourceSystem, t.externalId),
		index('entity_source_ref_entity_idx').on(t.entityId)
	]
);

// SPEC.md §7: the pre-indexed universes, tracked the way ai-game tracks them, with the
// licence review that has to happen **before** indexing recorded next to the data itself.
// Not all wikis carry the same licence, so this is a per-source fact, never a global
// assumption.
export const dataSource = pgTable(
	'data_source',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		// Null for a shared official corpus that several derived universes read.
		universeId: uuid('universe_id').references(() => universe.id, { onDelete: 'cascade' }),
		type: dataSourceTypeEnum('type').notNull(),
		name: text('name').notNull(),
		url: text('url'),
		config: jsonb('config').notNull().default({}),
		// Starts unreviewed, which is the point: SPEC.md §7 wants the licence review to
		// happen before indexing, so the default state has to be the one that refuses to be
		// indexed. Defaulting to 'pending' here would have made the guard opt-in.
		status: dataSourceStatusEnum('status').notNull().default('licence_review_pending'),
		// Issue #61 and SPEC.md §7: the licence, who reviewed it and when. An unreviewed
		// source must not be indexed, and this is where that is auditable rather than
		// remembered.
		licence: text('licence'),
		licenceUrl: text('licence_url'),
		licenceReviewedAt: timestamp('licence_reviewed_at', { withTimezone: true }),
		licenceReviewedBy: text('licence_reviewed_by').references(() => user.id, {
			onDelete: 'set null'
		}),
		licenceNotes: text('licence_notes').notNull().default(''),
		// Attribution shown on every answer that used this source (SPEC.md §7, issue #60).
		attribution: text('attribution').notNull().default(''),
		lastIndexedAt: timestamp('last_indexed_at', { withTimezone: true }),
		// A status of 'failed' with nothing saying why is a status nobody can act on, and
		// issue #59 asks for the error itself. Cleared back to null on a successful index so
		// a stale message never outlives the failure it described.
		lastError: text('last_error'),
		chunkCount: integer('chunk_count').notNull().default(0),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		index('data_source_universe_idx').on(t.universeId, t.status),
		// Issue #164: one "Own canon" row per universe - the row `ownCanonDataSource`
		// (queries/sources.ts) finds or creates so a homebrew universe's own indexing has a
		// real data_source id to write against (`retrieveForUniverse` loads the source to
		// apply its exclusion patterns, so a synthetic id fails every query). Scoped to this
		// one literal name, not a general (universe_id, name) uniqueness, so it can never
		// conflict with a wiki source an admin already named however they liked.
		uniqueIndex('data_source_universe_own_canon_key')
			.on(t.universeId)
			.where(sql`${t.name} = 'Own canon'`)
	]
);

// SPEC.md §7: "an exclusion list, honoured on request". A pattern rather than an id,
// because the request arrives as "stop using this wiki" or "stop using these pages".
export const dataSourceExclusion = pgTable(
	'data_source_exclusion',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		dataSourceId: uuid('data_source_id').references(() => dataSource.id, {
			onDelete: 'cascade'
		}),
		// Matched against a chunk's page url at retrieval time (issue #62). A row with no
		// data source excludes the pattern everywhere.
		urlPattern: text('url_pattern').notNull(),
		reason: text('reason').notNull().default(''),
		requestedBy: text('requested_by').notNull().default(''),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [index('data_source_exclusion_source_idx').on(t.dataSourceId)]
);

// SPEC.md §4.1: a derived universe may declare that one of its entries **supersedes** a
// specific source page, which then disappears from retrieval for that universe. Without
// this, a GM who diverges from the published canon gets it quoted back at them.
export const supersede = pgTable(
	'supersede',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		universeId: uuid('universe_id')
			.notNull()
			.references(() => universe.id, { onDelete: 'cascade' }),
		entityId: uuid('entity_id')
			.notNull()
			.references(() => entity.id, { onDelete: 'cascade' }),
		dataSourceId: uuid('data_source_id')
			.notNull()
			.references(() => dataSource.id, { onDelete: 'cascade' }),
		// The page this entry replaces, by url, since that is what retrieval filters on.
		sourceUrl: text('source_url').notNull(),
		note: text('note').notNull().default(''),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [uniqueIndex('supersede_universe_url_key').on(t.universeId, t.sourceUrl)]
);
