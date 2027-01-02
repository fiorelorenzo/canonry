// The queue of the local sound worker (LOR-2292): one row per render asked of our own machine.
// A row holds no world, no user and nothing a person wrote: its prompt is composed from the
// closed word list of @canonry/media. The web process writes it, the worker renders it one at a
// time under a lease and leaves the audio on the row, and the web process deletes the row once
// it has read it.
import { sql } from 'drizzle-orm';
import {
	check,
	customType,
	index,
	integer,
	pgEnum,
	pgTable,
	text,
	timestamp,
	uuid
} from 'drizzle-orm/pg-core';

const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' });

export const soundJobStatusEnum = pgEnum('sound_job_status', [
	'pending',
	'claimed',
	'done',
	'failed'
]);

export const soundJob = pgTable(
	'sound_job',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		status: soundJobStatusEnum('status').notNull().default('pending'),
		prompt: text('prompt').notNull(),
		seconds: integer('seconds').notNull(),
		seed: integer('seed').notNull(),
		leaseHolder: text('lease_holder'),
		leaseExpiresAt: timestamp('lease_expires_at', { withTimezone: true }),
		attemptCount: integer('attempt_count').notNull().default(0),
		/** A code such as `timeout`, never the runner's output, which repeats the prompt. */
		error: text('error'),
		/** The render, as WAV. */
		audio: bytea('audio'),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		index('sound_job_claim_idx').on(t.status, t.createdAt),
		check('sound_job_seconds_bounded', sql`${t.seconds} between 1 and 70`),
		check('sound_job_prompt_bounded', sql`length(${t.prompt}) <= 400`)
	]
);
