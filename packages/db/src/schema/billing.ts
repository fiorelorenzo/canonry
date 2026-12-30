// SPEC.md §15 and §11.5. What a user has, what they spent it on, and the key they brought
// themselves. The price of an operation lives in `operation_price` (see prices.ts); this is
// the balance side, which is deliberately separate: a price is a product decision an admin
// edits, a balance is an account fact only a payment or a spend may change.
import { sql } from 'drizzle-orm';
import {
	boolean,
	index,
	integer,
	numeric,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	uuid
} from 'drizzle-orm/pg-core';
import { user } from './auth.js';
import { creditTransactionKindEnum } from './enums.js';
import { modelCall } from './model.js';
import { universe } from './universe.js';

// SPEC.md §15: included quota, never "unlimited", with a stated ceiling. Two balances
// rather than one, following ai-game: the subscription's monthly allowance is spent first
// and expires with the period, while purchased credits do not expire. Collapsing them into
// one number makes a refund ambiguous and makes "what do I lose if I cancel" unanswerable.
export const userBilling = pgTable('user_billing', {
	userId: text('user_id')
		.primaryKey()
		.references(() => user.id, { onDelete: 'cascade' }),
	subscriptionCredits: numeric('subscription_credits', {
		precision: 12,
		scale: 4,
		mode: 'number'
	})
		.notNull()
		.default(0),
	purchasedCredits: numeric('purchased_credits', { precision: 12, scale: 4, mode: 'number' })
		.notNull()
		.default(0),
	/** LOR-1974: what this period's included credits started from when that is not the plan's
	 * own figure, which an upgrade in the middle of a period makes it. Null otherwise. */
	subscriptionCeiling: numeric('subscription_ceiling', {
		precision: 12,
		scale: 4,
		mode: 'number'
	}),
	// The warm cache draws on its own budget (SPEC.md §8.1, §15), because it spends when
	// nobody is watching and an invisible spend is how a quota loses its meaning.
	warmBudgetCredits: numeric('warm_budget_credits', { precision: 12, scale: 4, mode: 'number' })
		.notNull()
		.default(0),
	warmBudgetSpent: numeric('warm_budget_spent', { precision: 12, scale: 4, mode: 'number' })
		.notNull()
		.default(0),
	// SPEC.md §6.7 wants a per-user import quota "in jobs and documents as well as in
	// currency", because one enormous world can consume a month without exceeding any
	// euro ceiling. Null means no cap of this kind, which is not the same as unlimited:
	// the currency ceiling and the queue still apply, and §15 forbids ever saying
	// unlimited to a user. Usage is counted from import_job rows over the period rather
	// than kept as a running total, so a cancelled job cannot leak quota.
	importJobsQuota: integer('import_jobs_quota').default(100),
	importDocumentsQuota: integer('import_documents_quota').default(20_000),
	/** LOR-2014: the GM's switch for preparing material ahead of play (their own preparation line,
	 * every world of theirs). */
	prepareEnabled: boolean('prepare_enabled').notNull().default(true),
	/** When the included credits and the preparation line last started over. A free account has
	 * no renewal event, so they start again on the first spend or read of a new calendar month. */
	linesResetAt: timestamp('lines_reset_at', { withTimezone: true }).notNull().defaultNow(),
	/** LOR-1323: what is left of the imported pages the account is not charged for
	 * (`FREE_IMPORT_PAGES`), once per account: no renewal and no deleted world gives any back. */
	freeImportPages: integer('free_import_pages').notNull().default(200),
	periodStart: timestamp('period_start', { withTimezone: true }).notNull().defaultNow(),
	periodEnd: timestamp('period_end', { withTimezone: true }),
	plan: text('plan').notNull().default('free'),
	/** LOR-1974: the account's Stripe customer, made before its first checkout and kept. */
	stripeCustomerId: text('stripe_customer_id').unique(),
	/** The one live subscription, as Stripe last described it; all empty when there is none.
	 * `plan` above is what was paid for, which only a paid invoice or the end changes. */
	stripeSubscriptionId: text('stripe_subscription_id'),
	subscriptionStatus: text('subscription_status'),
	/** When it was bought: the 14 days to withdraw run from here (LOR-2216). */
	subscriptionStartedAt: timestamp('subscription_started_at', { withTimezone: true }),
	/** The end of the period Stripe is in, or the date the subscription ends when cancelled. */
	subscriptionPeriodEnd: timestamp('subscription_period_end', { withTimezone: true }),
	subscriptionCancelAtPeriodEnd: boolean('subscription_cancel_at_period_end')
		.notNull()
		.default(false),
	/** The plan of the subscription's price, which is what renews: below `plan` while a
	 * downgrade waits for the end of the period. */
	subscriptionPlan: text('subscription_plan'),
	updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});

/** LOR-2216: a buyer's withdrawal from a purchase, written the moment it is declared and before
 * Stripe is asked for anything: from then on it is owed, whatever fails after. A sweep finishes
 * what the press could not. */
export const withdrawal = pgTable('withdrawal', {
	id: uuid('id').primaryKey().defaultRandom(),
	userId: text('user_id')
		.notNull()
		.references(() => user.id, { onDelete: 'cascade' }),
	stripeSubscriptionId: text('stripe_subscription_id').notNull().unique(),
	plan: text('plan').notNull(),
	boughtAt: timestamp('bought_at', { withTimezone: true }).notNull(),
	declaredAt: timestamp('declared_at', { withTimezone: true }).notNull().defaultNow(),
	/** The payments are given back and the subscription is over. */
	settledAt: timestamp('settled_at', { withTimezone: true }),
	receiptSentAt: timestamp('receipt_sent_at', { withTimezone: true })
});

/** LOR-1972: credits set aside for work that has not finished. What is held cannot be spent by
 * anything else; a charge takes its amount out of the hold, and what is left is released. A hold
 * nobody settles (the process died) stops counting at `expires_at`, so it never costs a GM
 * anything: no balance moves until a charge. */
export const creditHold = pgTable(
	'credit_hold',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		operation: text('operation').notNull(),
		credits: numeric('credits', { precision: 12, scale: 4, mode: 'number' }).notNull(),
		/** LOR-1985: held on the warm line (`warm_budget_credits`) rather than on the balance. */
		warm: boolean('warm').notNull().default(false),
		/** LOR-1323: free imported pages set aside, beside the credits for the pages to pay. */
		freePages: integer('free_pages').notNull().default(0),
		expiresAt: timestamp('expires_at', { withTimezone: true }).notNull()
	},
	(t) => [index('credit_hold_user_idx').on(t.userId)]
);

// Every movement, in both directions, with the call it paid for. The idempotency key is
// what makes a retried payment webhook or a retried spend safe, which ai-game learned by
// putting a unique index on its own external reference.
export const creditTransaction = pgTable(
	'credit_transaction',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		universeId: uuid('universe_id').references(() => universe.id, { onDelete: 'set null' }),
		kind: creditTransactionKindEnum('kind').notNull(),
		// Negative for a spend, positive for a grant or a refund, so the balance is the sum
		// and a mistake is visible as a row rather than as a missing one.
		credits: numeric('credits', { precision: 12, scale: 4, mode: 'number' }).notNull(),
		operation: text('operation'),
		modelCallId: uuid('model_call_id').references(() => modelCall.id, { onDelete: 'set null' }),
		// Stripe's event id, an import job id, whatever the caller can repeat safely.
		idempotencyKey: text('idempotency_key'),
		note: text('note').notNull().default(''),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		index('credit_transaction_user_created_idx').on(t.userId, t.createdAt),
		uniqueIndex('credit_transaction_idempotency_key')
			.on(t.kind, t.idempotencyKey)
			.where(sql`${t.idempotencyKey} is not null`)
	]
);

// SPEC.md §15: bring your own key stays available and is never the default. Stored
// encrypted at rest with a key from the environment, which is why only the ciphertext and
// the last four characters live here: the last four are for the settings page to show
// which key is configured without ever decrypting to display it.
export const byoKey = pgTable(
	'byo_key',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		provider: text('provider').notNull(),
		ciphertext: text('ciphertext').notNull(),
		lastFour: text('last_four').notNull(),
		active: boolean('active').notNull().default(true),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
		/** LOR-1695: when the last call with this key failed, until one works again or the key is
		 * replaced. Where a failure in the background is seen. */
		failedAt: timestamp('failed_at', { withTimezone: true }),
		/** The HTTP status of that failure; null when the call was served on another credential. */
		failedStatus: integer('failed_status'),
		/** When a call was last confirmed to have run on this key. Null until one is, and again
		 * after a failure: while it is null one call at a time goes out, and its answer is held
		 * back until the confirmation. */
		verifiedAt: timestamp('verified_at', { withTimezone: true }),
		/** Nothing is sent with the key before this: a call could not be confirmed. */
		retryAfter: timestamp('retry_after', { withTimezone: true }),
		/** The one unconfirmed call in flight holds the key until this at the latest. */
		checkingUntil: timestamp('checking_until', { withTimezone: true })
	},
	(t) => [uniqueIndex('byo_key_user_provider_key').on(t.userId, t.provider)]
);

/** LOR-1695: each refused own-key call of an account. It stands apart from `byo_key` because
 * replacing or deleting a key must not reset the count that stops a run of refused calls. */
export const byoKeyRefusal = pgTable(
	'byo_key_refusal',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		provider: text('provider').notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [index('byo_key_refusal_user_idx').on(t.userId, t.createdAt)]
);
