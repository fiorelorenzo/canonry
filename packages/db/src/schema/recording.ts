// LOR-1263: a recording of a played session. Sound lives on disk, encrypted, and never in this
// database: what is here is who agreed, what the device sent, the transcript until the GM deletes
// it, and what was read from it. Nothing here is canon (guardrail 1): the reading files proposals.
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
import { user } from './auth.js';
import { entity } from './entity.js';
import {
	recordingConsentHowEnum,
	recordingSourceEnum,
	recordingStateEnum,
	recordingWithdrawEnum
} from './enums.js';
import { proposalPlan } from './proposal.js';
import { universe } from './universe.js';

/** One line of a transcript: when it is said, in milliseconds from the start of the recording,
 * which voice said it, and the words. */
export interface TranscriptLine {
	startMs: number;
	endMs: number;
	voice: string;
	text: string;
}

/** What the device says it recorded, checked against what arrived. */
export interface ExpectedChunks {
	track: number;
	segment: number;
	chunks: number;
}

/** A device that held the recording, from a moment of it until the next one took it over. */
export interface Holder {
	id: string;
	fromMs: number;
}

export const recording = pgTable(
	'recording',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		universeId: uuid('universe_id')
			.notNull()
			.references(() => universe.id, { onDelete: 'cascade' }),
		sessionEntityId: uuid('session_entity_id').references(() => entity.id, {
			onDelete: 'set null'
		}),
		// Who started it, and who pays.
		createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
		source: recordingSourceEnum('source').notNull(),
		state: recordingStateEnum('state').notNull().default('draft'),
		language: text('language').notNull(),
		// The secret of the page players open to answer.
		consentCode: text('consent_code').notNull(),
		// The recording's own key, wrapped by the server's: null once the sound is deleted.
		dataKey: text('data_key'),
		holdId: uuid('hold_id'),
		// Length of the recorded sound, known once it is decoded.
		seconds: integer('seconds'),
		expected: jsonb('expected').$type<ExpectedChunks[]>(),
		// Who records it, in the order they took it: one at a time, the last one now.
		holders: jsonb('holders').$type<Holder[]>(),
		// Names the GM gave to the voices of one microphone.
		voices: jsonb('voices').$type<Record<string, string>>(),
		// LOR-1321: what was read, for the screens. Nothing in it is applied.
		reading: jsonb('reading'),
		planId: uuid('plan_id').references(() => proposalPlan.id, { onDelete: 'set null' }),
		// The GM kept the quoted sentences of accepted entries when deleting.
		quotesKept: boolean('quotes_kept'),
		failedStage: text('failed_stage'),
		failure: text('failure'),
		attempts: integer('attempts').notNull().default(0),
		runAfter: timestamp('run_after', { withTimezone: true }),
		leaseHolder: uuid('lease_holder'),
		leaseExpiresAt: timestamp('lease_expires_at', { withTimezone: true }),
		startedAt: timestamp('started_at', { withTimezone: true }),
		stoppedAt: timestamp('stopped_at', { withTimezone: true }),
		// The last sign of the device: a chunk, or a state it sent.
		lastSignAt: timestamp('last_sign_at', { withTimezone: true }).notNull().defaultNow(),
		stateChangedAt: timestamp('state_changed_at', { withTimezone: true }).notNull().defaultNow(),
		audioDeletedAt: timestamp('audio_deleted_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		uniqueIndex('recording_consent_code_key').on(t.consentCode),
		index('recording_universe_idx').on(t.universeId, t.createdAt),
		index('recording_due_idx')
			.on(t.state, t.runAfter)
			.where(sql`${t.state} in ('queued', 'transcribing', 'naming_speakers', 'proposing')`),
		check('recording_language', sql`${t.language} in ('en', 'it')`)
	]
);

export const recordingTranscript = pgTable('recording_transcript', {
	recordingId: uuid('recording_id')
		.primaryKey()
		.references(() => recording.id, { onDelete: 'cascade' }),
	lines: jsonb('lines').$type<TranscriptLine[]>().notNull(),
	createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
});

// One microphone, one voice's own track, or an uploaded file.
export const recordingTrack = pgTable(
	'recording_track',
	{
		recordingId: uuid('recording_id')
			.notNull()
			.references(() => recording.id, { onDelete: 'cascade' }),
		track: integer('track').notNull(),
		// The voice's name for a track of its own, the file's name for an upload.
		name: text('name')
	},
	(t) => [primaryKey({ columns: [t.recordingId, t.track] })]
);

// One run of the device's recorder: only its first chunk can be decoded alone.
export const recordingSegment = pgTable(
	'recording_segment',
	{
		recordingId: uuid('recording_id')
			.notNull()
			.references(() => recording.id, { onDelete: 'cascade' }),
		track: integer('track').notNull(),
		segment: integer('segment').notNull(),
		// Where it starts, from the start of the recording.
		startMs: integer('start_ms').notNull()
	},
	(t) => [primaryKey({ columns: [t.recordingId, t.track, t.segment] })]
);

export const recordingChunk = pgTable(
	'recording_chunk',
	{
		recordingId: uuid('recording_id')
			.notNull()
			.references(() => recording.id, { onDelete: 'cascade' }),
		track: integer('track').notNull(),
		segment: integer('segment').notNull(),
		seq: integer('seq').notNull(),
		sha256: text('sha256').notNull(),
		bytes: integer('bytes').notNull(),
		receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [primaryKey({ columns: [t.recordingId, t.track, t.segment, t.seq] })]
);

// Who agreed, how, to which words, when. No age is asked: Canonry limits nothing by age (a lawyer
// reads the texts before this is turned on anywhere).
export const recordingConsent = pgTable(
	'recording_consent',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		recordingId: uuid('recording_id')
			.notNull()
			.references(() => recording.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		how: recordingConsentHowEnum('how').notNull(),
		agreed: boolean('agreed').notNull(),
		wordingVersion: text('wording_version').notNull(),
		language: text('language').notNull(),
		// The models they were told their sound and words go to (`recipientsKey`).
		recipients: text('recipients').notNull(),
		// SHA-256 of the receipt a player's own device keeps, to withdraw with.
		receipt: text('receipt'),
		answeredAt: timestamp('answered_at', { withTimezone: true }).notNull().defaultNow(),
		withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
		withdrawRequest: recordingWithdrawEnum('withdraw_request'),
		// The voices that are theirs, once a name matched them or the GM said: null while unknown.
		removedVoices: jsonb('removed_voices').$type<string[]>(),
		// When the GM settled a withdrawal whose voice was not known yet.
		settledAt: timestamp('settled_at', { withTimezone: true })
	},
	(t) => [index('recording_consent_recording_idx').on(t.recordingId)]
);

// Marks and notes of the GM, and the pauses and gaps of the sound. Times are milliseconds from the
// start of the recording.
export const recordingEvent = pgTable(
	'recording_event',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		recordingId: uuid('recording_id')
			.notNull()
			.references(() => recording.id, { onDelete: 'cascade' }),
		kind: text('kind').notNull(),
		atMs: integer('at_ms').notNull(),
		// The end of a pause or a gap: null while a pause is open.
		endMs: integer('end_ms'),
		text: text('text'),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		index('recording_event_recording_idx').on(t.recordingId, t.atMs),
		check('recording_event_kind', sql`${t.kind} in ('mark', 'note', 'pause', 'gap')`)
	]
);
