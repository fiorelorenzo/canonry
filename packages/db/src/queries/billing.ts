// SPEC.md §15 and §8.1, issues #87, #88, #89. The write side of quota enforcement: what
// a user has, what a call spends it on, and the warm cache's own separate line. `billing.ts`
// (the schema) is the tables; this is the only place that writes to them, mirroring how
// `usage.ts` in @canonry/ai is the only place that writes `model_call`.
import { and, count, desc, eq, gt, isNotNull, isNull, lt, lte, ne, or, sql } from 'drizzle-orm';
import type { Db } from '../client.js';
import {
	byoKey,
	byoKeyRefusal,
	creditHold,
	creditTransaction,
	userBilling
} from '../schema/billing.js';
import { modelCall } from '../schema/model.js';
import {
	FREE_PLAN_SUBSCRIPTION_CREDITS,
	FREE_PLAN_WARM_BUDGET_CREDITS,
	getSubscriptionPlan
} from '../plans.js';
import type { ModelCallAgent, WarmArtifactKind } from '../schema/enums.js';

export { FREE_PLAN_SUBSCRIPTION_CREDITS, FREE_PLAN_WARM_BUDGET_CREDITS };
/** LOR-1323: the imported pages an account is not charged for, once, whatever its plan. A
 * document of an import counts one page for every started 10,000 characters of its text, a PDF
 * page with none counting as 2,500. */
export const FREE_IMPORT_PAGES = 200;

export interface Balance {
	userId: string;
	subscriptionCredits: number;
	/** What `subscriptionCredits` started the period from. */
	subscriptionCeiling: number;
	purchasedCredits: number;
	/** subscriptionCredits + purchasedCredits: the interactive ceiling issue #88 checks
	 * before expensive work. Warm spend (issue #89) never touches this and this never
	 * touches warm - that separation is the entire point of #89. */
	totalCredits: number;
	warmBudgetCredits: number;
	warmBudgetSpent: number;
	warmBudgetRemaining: number;
	/** What is left of the free imported pages (`FREE_IMPORT_PAGES`). */
	freeImportPages: number;
	plan: string;
	periodEnd: Date | null;
	renewal: Renewal;
	/** LOR-2014: the account's switch for preparing material ahead of play. */
	prepareEnabled: boolean;
}

/** A free account is never renewed, so its included credits and its preparation line start again
 * with the calendar month (UTC). A paid one starts again when its subscription renews. */
async function openMonth(
	tx: Queryable,
	row: typeof userBilling.$inferSelect
): Promise<typeof userBilling.$inferSelect> {
	const now = new Date();
	const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth()));
	if (row.plan !== 'free' || row.linesResetAt >= monthStart) return row;
	const [updated] = await tx
		.update(userBilling)
		.set({
			subscriptionCredits: FREE_PLAN_SUBSCRIPTION_CREDITS,
			warmBudgetCredits: FREE_PLAN_WARM_BUDGET_CREDITS,
			warmBudgetSpent: 0,
			linesResetAt: now
		})
		.where(
			and(
				eq(userBilling.userId, row.userId),
				eq(userBilling.plan, 'free'),
				lt(userBilling.linesResetAt, monthStart)
			)
		)
		.returning();
	if (updated) return updated;
	// Somebody else opened the month between the read and this write.
	const [opened] = await tx.select().from(userBilling).where(eq(userBilling.userId, row.userId));
	return opened!;
}

/** What becomes of the included credits: only `renews` gets new ones on `date`. */
export type Renewal =
	| { kind: 'renews'; date: Date }
	/** Cancelled: the paid plan ends on `date`, and Free's credits take its place. */
	| { kind: 'ends'; date: Date }
	/** A payment has not gone through; nothing renews until it does. */
	| { kind: 'unpaid' }
	/** A paid plan with no subscription behind it, its period over. */
	| { kind: 'ended' }
	| null;

function renewalOf(row: typeof userBilling.$inferSelect, periodEnd: Date | null): Renewal {
	// A free account is renewed by the calendar, whatever Stripe says of a purchase.
	if (row.plan === 'free') return periodEnd && { kind: 'renews', date: periodEnd };
	if (!row.stripeSubscriptionId || !row.subscriptionStatus) {
		return periodEnd && periodEnd < new Date() ? { kind: 'ended' } : null;
	}
	if (row.subscriptionStatus !== 'active' && row.subscriptionStatus !== 'trialing') {
		return { kind: 'unpaid' };
	}
	if (row.subscriptionCancelAtPeriodEnd) {
		return row.subscriptionPeriodEnd && { kind: 'ends', date: row.subscriptionPeriodEnd };
	}
	return periodEnd && { kind: 'renews', date: periodEnd };
}

export function toBalance(row: typeof userBilling.$inferSelect): Balance {
	const now = new Date();
	// A free account's period is the calendar month (`openMonth`).
	const periodEnd =
		row.plan === 'free'
			? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1))
			: row.periodEnd;
	return {
		userId: row.userId,
		subscriptionCredits: row.subscriptionCredits,
		// A plan this deployment stopped selling has no figure, so what is left is the whole.
		subscriptionCeiling:
			row.subscriptionCeiling ??
			getSubscriptionPlan(row.plan)?.subscriptionCreditsPerPeriod ??
			row.subscriptionCredits,
		purchasedCredits: row.purchasedCredits,
		totalCredits: row.subscriptionCredits + row.purchasedCredits,
		warmBudgetCredits: row.warmBudgetCredits,
		warmBudgetSpent: row.warmBudgetSpent,
		warmBudgetRemaining: row.warmBudgetCredits - row.warmBudgetSpent,
		freeImportPages: row.freeImportPages,
		plan: row.plan,
		periodEnd,
		renewal: renewalOf(row, periodEnd),
		prepareEnabled: row.prepareEnabled
	};
}

/** Structural rather than `Db`, so a transaction handle (`tx` inside `db.transaction`)
 * satisfies it too - `Db` itself carries `$client` and `transaction`, which neither a
 * transaction handle has nor these helpers need. */
type Queryable = Pick<Db, 'select' | 'insert' | 'update' | 'delete'>;

/** Inserts the free-plan default row for a user who has none yet, or returns the row
 * that is already there, its month opened. Shared by every function below that needs a `user_billing`
 * row to exist before it reads or writes one - ensureBilling, the free-credit path in
 * recordAndCharge, and the locked read in recordAndCharge/spendCredits/spendWarmBudget
 * all go through here, so "what a brand new account starts with" is defined in exactly
 * one place (SPEC.md §15's stated ceiling).
 *
 * `lock` adds `SELECT ... FOR UPDATE` to the fallback read, for a caller about to spend
 * against the row; skip it for a read-only caller (getBalance, the zero-credit path)
 * since a lock held to the end of the transaction for nothing serializes callers that
 * do not need to be. A row this call itself just inserted needs no separate lock - this
 * transaction is the only one that can see it until it commits. */
async function loadOrCreateBillingRow(
	tx: Queryable,
	userId: string,
	lock: boolean
): Promise<typeof userBilling.$inferSelect> {
	const [inserted] = await tx
		.insert(userBilling)
		.values({
			userId,
			subscriptionCredits: FREE_PLAN_SUBSCRIPTION_CREDITS,
			warmBudgetCredits: FREE_PLAN_WARM_BUDGET_CREDITS,
			plan: 'free'
		})
		.onConflictDoNothing({ target: userBilling.userId })
		.returning();
	if (inserted) return inserted;

	const query = tx.select().from(userBilling).where(eq(userBilling.userId, userId));
	const [existing] = await (lock ? query.for('update') : query).limit(1);
	if (!existing)
		throw new Error(`loadOrCreateBillingRow: no user_billing row for ${userId} after insert raced`);
	return openMonth(tx, existing);
}

/** True when a 'spend' credit_transaction already exists for `idempotencyKey` - the
 * retry-safety check shared by recordAndCharge, spendCredits and spendWarmBudget, and by an
 * import that must not set credits aside for a document it has already charged. */
export async function hasSpentIdempotencyKey(
	tx: Pick<Db, 'select'>,
	idempotencyKey: string
): Promise<boolean> {
	const existing = await tx
		.select()
		.from(creditTransaction)
		.where(
			and(eq(creditTransaction.kind, 'spend'), eq(creditTransaction.idempotencyKey, idempotencyKey))
		)
		.limit(1);
	return existing.length > 0;
}

/** Deducts `credits` from an already-locked balance row - subscription credits first,
 * then purchased (SPEC.md §15: purchased credits do not expire, so they are what a
 * user keeps if they stop paying, and spending them last is what makes that promise
 * mean anything on the day the subscription resets). Shared by recordAndCharge and
 * spendCredits, which differ only in what else lands in the same transaction. */
async function deductInteractiveBalance(
	tx: Queryable,
	locked: typeof userBilling.$inferSelect,
	credits: number
): Promise<typeof userBilling.$inferSelect> {
	const subscriptionSpend = Math.min(Math.max(locked.subscriptionCredits, 0), credits);
	const purchasedSpend = credits - subscriptionSpend;

	const [updated] = await tx
		.update(userBilling)
		.set({
			subscriptionCredits: locked.subscriptionCredits - subscriptionSpend,
			purchasedCredits: locked.purchasedCredits - purchasedSpend,
			updatedAt: new Date()
		})
		.where(eq(userBilling.userId, locked.userId))
		.returning();
	if (!updated) throw new Error('deductInteractiveBalance: user_billing update returned no row');
	return updated;
}

/** Creates the billing row a brand new account needs so quota enforcement has a real
 * ceiling from its first request (SPEC.md §15). Called from the Better Auth
 * `user.create.after` hook (apps/web/src/lib/server/auth.ts). Also the fallback
 * `getBalance` calls for a user who predates that hook or a test that never seeded one:
 * calling this twice is safe and never resets a balance that already moved. */
export async function ensureBilling(db: Db, userId: string): Promise<Balance> {
	return toBalance(await loadOrCreateBillingRow(db, userId, false));
}

/** The balance issue #88's "remaining balance is visible" reads from. Auto-creates a
 * free-plan row on first read rather than erroring - see ensureBilling. */
export async function getBalance(db: Db, userId: string): Promise<Balance> {
	return toBalance(await loadOrCreateBillingRow(db, userId, false));
}

export class InsufficientCreditsError extends Error {
	constructor(
		public readonly userId: string,
		public readonly required: number,
		public readonly available: number
	) {
		super(`user ${userId} has ${available} credits, needs ${required}`);
		this.name = 'InsufficientCreditsError';
	}
}

export class WarmBudgetExhaustedError extends Error {
	constructor(
		public readonly userId: string,
		public readonly required: number,
		public readonly available: number
	) {
		super(`warm budget for user ${userId} has ${available} credits remaining, needs ${required}`);
		this.name = 'WarmBudgetExhaustedError';
	}
}

/** LOR-1972: how long a hold counts before it is taken for abandoned. Longer than any one model
 * run; a long job renews its own. */
export const CREDIT_HOLD_TTL_MS = 15 * 60_000;

/** Credits have four decimals. */
const toCredits = (value: number) => Math.round(value * 10_000) / 10_000;

/** What `userId` has held on one line and not yet settled. `except` leaves one hold out: a job
 * reading its own. */
async function heldCredits(
	tx: Queryable,
	userId: string,
	warm: boolean,
	except?: string
): Promise<number> {
	const [row] = await tx
		.select({ held: sql<string>`coalesce(sum(${creditHold.credits}), 0)` })
		.from(creditHold)
		.where(
			and(
				eq(creditHold.userId, userId),
				eq(creditHold.warm, warm),
				gt(creditHold.expiresAt, new Date()),
				except ? ne(creditHold.id, except) : undefined
			)
		);
	return Number(row?.held ?? 0);
}

/** The balance less what is held for work still running: what new work can be paid from. */
export async function availableCredits(db: Db, userId: string, except?: string): Promise<number> {
	const balance = await getBalance(db, userId);
	return toCredits(balance.totalCredits - (await heldCredits(db, userId, false, except)));
}

/** The free imported pages other running work has set aside. */
async function heldFreePages(tx: Queryable, userId: string, except?: string): Promise<number> {
	const [row] = await tx
		.select({ held: sql<number>`coalesce(sum(${creditHold.freePages}), 0)::int` })
		.from(creditHold)
		.where(
			and(
				eq(creditHold.userId, userId),
				gt(creditHold.expiresAt, new Date()),
				except ? ne(creditHold.id, except) : undefined
			)
		);
	return row?.held ?? 0;
}

/** The free imported pages new work can count on. `except` leaves one hold out: a job's own.
 * Writes nothing: a quote is read before anything is asked for. */
export async function freeImportPagesLeft(
	db: Db,
	userId: string,
	except?: string
): Promise<number> {
	const [row] = await db
		.select({ pages: userBilling.freeImportPages })
		.from(userBilling)
		.where(eq(userBilling.userId, userId));
	const pages = row?.pages ?? FREE_IMPORT_PAGES;
	return Math.max(0, pages - (await heldFreePages(db, userId, except)));
}

export interface HoldInput {
	userId: string;
	operation: string;
	/** The price of one unit. */
	credits: number;
	/** How many units the work wants. */
	units: number;
	/** A caller's own id for the hold, which replaces any hold already under it: an import job,
	 * whose restarted run takes over what the dead one held. */
	id?: string;
	/** The units are imported pages: the account's free ones are set aside first, and credits
	 * for the rest. */
	freePages?: boolean;
}

export interface CreditHold {
	id: string;
	/** How many whole units the balance covered, at most the number asked for. */
	units: number;
}

/**
 * LOR-1972: sets credits aside before a model runs, under the account's row lock, so parallel
 * requests are admitted one at a time against what is left. Holds as many whole units as the
 * free pages (`freePages`) and the available balance cover; null when they cover none.
 *
 * Nothing is deducted: the charge does that (`recordAndCharge`, `spendCredits`), taking its
 * amount out of the hold, and `releaseHold` drops the rest.
 */
export async function holdUnits(db: Db, input: HoldInput): Promise<CreditHold | null> {
	return db.transaction(async (tx) => {
		const locked = await loadOrCreateBillingRow(tx, input.userId, true);
		await tx
			.delete(creditHold)
			.where(
				and(
					eq(creditHold.userId, input.userId),
					input.id
						? or(eq(creditHold.id, input.id), lt(creditHold.expiresAt, new Date()))
						: lt(creditHold.expiresAt, new Date())
				)
			);
		const available =
			locked.subscriptionCredits +
			locked.purchasedCredits -
			(await heldCredits(tx, input.userId, false));
		const freeUnits = input.freePages
			? Math.min(
					input.units,
					Math.max(0, locked.freeImportPages - (await heldFreePages(tx, input.userId)))
				)
			: 0;
		const paidUnits = Math.max(
			0,
			Math.min(input.units - freeUnits, Math.floor(toCredits(available) / input.credits + 1e-9))
		);
		const units = freeUnits + paidUnits;
		if (units < 1) return null;
		const [row] = await tx
			.insert(creditHold)
			.values({
				...(input.id ? { id: input.id } : {}),
				userId: input.userId,
				operation: input.operation,
				credits: toCredits(input.credits * paidUnits),
				freePages: freeUnits,
				expiresAt: new Date(Date.now() + CREDIT_HOLD_TTL_MS)
			})
			.returning({ id: creditHold.id });
		if (!row) throw new Error('holdUnits: insert returned no row');
		return { id: row.id, units };
	});
}

/** One price held for one run of `operation`, or null for a free one, which needs no balance.
 * Throws InsufficientCreditsError when the available balance cannot cover it. */
export async function holdCredits(
	db: Db,
	userId: string,
	operation: string,
	credits: number
): Promise<string | null> {
	if (credits <= 0) return null;
	const hold = await holdUnits(db, { userId, operation, credits, units: 1 });
	if (!hold) {
		throw new InsufficientCreditsError(userId, credits, await availableCredits(db, userId));
	}
	return hold.id;
}

/**
 * LOR-1985: the warm line's hold, under the same lock. `allows` is the line's own rule over what
 * is neither spent nor held (`warmSpendAllowed` keeps a reserve per tier); null when it
 * refuses. `spendWarmBudget` takes the charge out of it and `releaseHold` drops it.
 */
export async function holdWarmCredits(
	db: Db,
	input: { userId: string; operation: string; credits: number },
	allows: (line: { total: number; remaining: number }) => boolean
): Promise<string | null> {
	return db.transaction(async (tx) => {
		const locked = await loadOrCreateBillingRow(tx, input.userId, true);
		await tx
			.delete(creditHold)
			.where(and(eq(creditHold.userId, input.userId), lt(creditHold.expiresAt, new Date())));
		const remaining = toCredits(
			locked.warmBudgetCredits -
				locked.warmBudgetSpent -
				(await heldCredits(tx, input.userId, true))
		);
		if (!allows({ total: locked.warmBudgetCredits, remaining })) return null;
		const [row] = await tx
			.insert(creditHold)
			.values({
				userId: input.userId,
				operation: input.operation,
				credits: input.credits,
				warm: true,
				expiresAt: new Date(Date.now() + CREDIT_HOLD_TTL_MS)
			})
			.returning({ id: creditHold.id });
		if (!row) throw new Error('holdWarmCredits: insert returned no row');
		return row.id;
	});
}

/** Keeps a long job's hold counting. */
export async function renewHold(db: Db, id: string): Promise<void> {
	await db
		.update(creditHold)
		.set({ expiresAt: new Date(Date.now() + CREDIT_HOLD_TTL_MS) })
		.where(eq(creditHold.id, id));
}

/** Drops what is left of a hold. Safe for one already used up, or none. */
export async function releaseHold(db: Db, id: string | null | undefined): Promise<void> {
	if (id) await db.delete(creditHold).where(eq(creditHold.id, id));
}

/** A charge taken out of its hold, in the charge's own transaction, so the same credits (or
 * free pages) are never both spent and held. */
async function useHold(tx: Queryable, id: string, credits: number, freePages = 0): Promise<void> {
	await tx
		.update(creditHold)
		.set({
			credits: sql`${creditHold.credits} - ${credits}`,
			freePages: sql`greatest(${creditHold.freePages} - ${freePages}, 0)`
		})
		.where(eq(creditHold.id, id));
	await tx
		.delete(creditHold)
		.where(and(eq(creditHold.id, id), lte(creditHold.credits, 0), lte(creditHold.freePages, 0)));
}

/** Read-only check that the available balance covers `credits`, for a path that records a call
 * and charges nothing itself. Work that is charged holds its price instead (`holdCredits`). */
export async function previewCharge(db: Db, userId: string, credits: number): Promise<void> {
	if (credits <= 0) return;
	const available = await availableCredits(db, userId);
	if (available < credits) {
		throw new InsufficientCreditsError(userId, credits, available);
	}
}

export interface ChargeInput {
	// Nullable since migration 0014: model_call.user_id is now on delete set null,
	// nullable to begin with, for a system-attributed call (nightly warming,
	// universe-scoped indexing) that runs for a universe rather than for somebody.
	// A null userId means there is no balance to charge - see the function doc for
	// what that implies about `credits`.
	userId: string | null;
	universeId: string | null;
	agent: ModelCallAgent;
	operation: string;
	provider: string;
	modelId: string;
	inputTokens: number;
	outputTokens: number;
	embeddingTokens: number;
	/** Already resolved (chargeFor) by the caller. Zero for a free/reading operation -
	 * recordAndCharge still writes the model_call row but spends nothing. Must be zero
	 * when userId is null: a chargeable operation with nobody to charge is a caller
	 * error, not a silent no-op. */
	credits: number;
	costEur: number;
	latencyMs: number;
	requestId: string | null;
	/** A provider's own metered unit for this call (ElevenLabs credits today, issue #116),
	 * mirroring model_call.provider_credits exactly. Omit or pass null when the provider
	 * bills some other way - the column stays null, not zero, which is "not applicable"
	 * rather than "billed nothing". */
	providerCredits?: number | null;
	/** Retry safety (issue #88): a second call with the same key spends once. Omit only
	 * for a call with no realistic retry path (e.g. a background job with its own
	 * dedup). Ignored when credits is 0 - there is nothing to double-spend. */
	idempotencyKey?: string | null;
	/** The hold the charge is taken out of (`holdCredits`). */
	holdId?: string | null;
	/** What the movement was for; kept as the ledger row's note. */
	note?: string | undefined;
}

export interface ChargeResult {
	modelCallId: string;
	/** Null exactly when the call was recorded with no userId - there is no balance to
	 * report because there was nobody to charge. */
	balance: Balance | null;
	/** True when an existing credit_transaction for this idempotencyKey was found and
	 * reused instead of spending again - the retry case the acceptance criteria tests
	 * for. A fresh model_call row is still written either way (see the function doc). */
	alreadyCharged: boolean;
}

/** Issues #87 and #88's write side: records the model_call row and, when `credits` is
 * greater than zero, spends it from the user's balance in the same transaction, so the
 * two can never land separately. Idempotent on `idempotencyKey`: a retry that reuses
 * the key returns the transaction already on record (`alreadyCharged: true`) rather
 * than spending twice.
 *
 * A fresh model_call row is written on every call, retries included, even when the
 * charge itself is skipped as a duplicate: the retried attempt may have cost real
 * provider tokens again even though the user is only charged once, and SPEC.md §15's
 * margin question ("free to the user is not free to us") is answered from those rows
 * and nowhere else, so none of them may be dropped.
 *
 * For a caller whose credits are not priced per real model call - SPEC.md §6.7's import
 * extraction charges a flat price per document, not the sum of what the document's
 * individual model calls actually cost (issue #133) - use `spendCredits` instead; it
 * does the same balance write without inventing a model_call row no real call produced,
 * and can still point the resulting credit_transaction row at a real one via its own
 * `modelCallId` parameter.
 *
 * `userId: null` (migration 0014, a system-attributed call - nightly warming or
 * universe-scoped indexing run for a universe rather than for somebody) skips the
 * balance entirely: there is nobody to charge, so `credits` must be zero (a
 * chargeable operation with no payer throws rather than silently landing on nobody's
 * balance) and `balance` comes back null.
 *
 * Deliberately does not throw InsufficientCreditsError: the hold is the gate that runs
 * before the expensive work happens (issue #88), and by the time this function runs that
 * work is already done - the real cost already exists whether or not the balance can
 * currently cover it. Rolling back here would delete the one record of that cost. A charge
 * whose hold expired first is recorded honestly: purchasedCredits may go negative, which
 * the next hold reads and refuses. */
export async function recordAndCharge(db: Db, input: ChargeInput): Promise<ChargeResult> {
	if (input.userId === null && input.credits > 0) {
		throw new Error('recordAndCharge: credits > 0 requires a userId to charge - nobody to bill');
	}

	return db.transaction(async (tx) => {
		const [call] = await tx
			.insert(modelCall)
			.values({
				userId: input.userId,
				universeId: input.universeId,
				agent: input.agent,
				operation: input.operation,
				provider: input.provider,
				modelId: input.modelId,
				inputTokens: input.inputTokens,
				outputTokens: input.outputTokens,
				embeddingTokens: input.embeddingTokens,
				credits: input.credits,
				costEur: input.costEur,
				latencyMs: input.latencyMs,
				requestId: input.requestId,
				providerCredits: input.providerCredits ?? null
			})
			.returning({ id: modelCall.id });
		if (!call) throw new Error('recordAndCharge: model_call insert returned no row');

		if (input.userId === null) {
			return { modelCallId: call.id, balance: null, alreadyCharged: false };
		}

		if (input.credits <= 0) {
			const balance = toBalance(await loadOrCreateBillingRow(tx, input.userId, false));
			return { modelCallId: call.id, balance, alreadyCharged: false };
		}

		if (input.idempotencyKey && (await hasSpentIdempotencyKey(tx, input.idempotencyKey))) {
			const balance = toBalance(await loadOrCreateBillingRow(tx, input.userId, false));
			return { modelCallId: call.id, balance, alreadyCharged: true };
		}

		const locked = await loadOrCreateBillingRow(tx, input.userId, true);
		const updated = await deductInteractiveBalance(tx, locked, input.credits);
		if (input.holdId) await useHold(tx, input.holdId, input.credits);

		await tx.insert(creditTransaction).values({
			userId: input.userId,
			universeId: input.universeId,
			kind: 'spend',
			credits: -input.credits,
			operation: input.operation,
			modelCallId: call.id,
			idempotencyKey: input.idempotencyKey ?? null,
			note: input.note
		});

		return { modelCallId: call.id, balance: toBalance(updated), alreadyCharged: false };
	});
}

export interface SpendCreditsInput {
	userId: string;
	universeId: string | null;
	operation: string;
	credits: number;
	idempotencyKey?: string | null;
	/** issue #133: the balance move a caller like this often has a real `model_call` row
	 * sitting next to it - not the row this spend's own token/cost came from (there is no
	 * single such row for a flat, per-document price like `import.document`; see
	 * `job-runner.ts`'s handleEvent for which one it picks), but a real one from the same
	 * document's run all the same, so the credit_transaction row this writes is never left
	 * pointing at nothing the way an import's spend used to. Omit for a caller with no
	 * model_call row to attach to at all. */
	modelCallId?: string | null;
	/** The hold the charge is taken out of (`holdCredits`). */
	holdId?: string | null;
}

export interface SpendCreditsResult {
	balance: Balance;
	alreadyCharged: boolean;
}

/** The balance-only half of recordAndCharge, for a caller whose credits are not priced
 * per model call - SPEC.md §6.7's import extraction charges a flat price per document
 * (`operation_price('import.document')`), not the sum of what the document's individual
 * model calls actually cost, so charging it through recordAndCharge would mean inventing
 * a model_call row with a credits figure no real call produced. `modelCallId` lets the
 * caller point the resulting credit_transaction row at a real model_call row from the
 * same unit of work anyway (issue #133), without pretending that row's own credits field
 * is what got charged. Same subscription-then-purchased order and idempotency-key retry
 * safety as recordAndCharge; the only difference is that nothing else is written in the
 * same transaction. Also does not throw InsufficientCreditsError, for the same reason
 * recordAndCharge does not - see its doc comment. */
export async function spendCredits(db: Db, input: SpendCreditsInput): Promise<SpendCreditsResult> {
	if (input.credits <= 0) {
		return { balance: await getBalance(db, input.userId), alreadyCharged: false };
	}

	return db.transaction(async (tx) => {
		if (input.idempotencyKey && (await hasSpentIdempotencyKey(tx, input.idempotencyKey))) {
			return {
				balance: toBalance(await loadOrCreateBillingRow(tx, input.userId, false)),
				alreadyCharged: true
			};
		}

		const locked = await loadOrCreateBillingRow(tx, input.userId, true);
		const updated = await deductInteractiveBalance(tx, locked, input.credits);
		if (input.holdId) await useHold(tx, input.holdId, input.credits);

		await tx.insert(creditTransaction).values({
			userId: input.userId,
			universeId: input.universeId,
			kind: 'spend',
			credits: -input.credits,
			operation: input.operation,
			modelCallId: input.modelCallId ?? null,
			idempotencyKey: input.idempotencyKey ?? null
		});

		return { balance: toBalance(updated), alreadyCharged: false };
	});
}

export interface ImportChargeInput {
	userId: string;
	universeId: string;
	operation: string;
	/** The price of one page. */
	pricePerPage: number;
	/** How many pages the document counts as. */
	pages: number;
	idempotencyKey: string;
	modelCallId: string | null;
	/** The job's hold. */
	holdId: string;
}

/** LOR-1323: the charge of one imported document. Its pages come out of the account's free
 * imported pages while it has any that no other work holds, and the rest out of the balance,
 * so a document may be partly free. One spend is written either way, of nothing when every
 * page was free, under the key that makes a retry charge nothing again. */
export async function chargeImportDocument(
	db: Db,
	input: ImportChargeInput
): Promise<SpendCreditsResult> {
	if (input.pricePerPage <= 0) {
		return { balance: await getBalance(db, input.userId), alreadyCharged: false };
	}

	return db.transaction(async (tx) => {
		if (await hasSpentIdempotencyKey(tx, input.idempotencyKey)) {
			return {
				balance: toBalance(await loadOrCreateBillingRow(tx, input.userId, false)),
				alreadyCharged: true
			};
		}

		const locked = await loadOrCreateBillingRow(tx, input.userId, true);
		const freeLeft = locked.freeImportPages - (await heldFreePages(tx, input.userId, input.holdId));
		const free = Math.min(input.pages, Math.max(0, freeLeft));
		const credits = toCredits((input.pages - free) * input.pricePerPage);
		let updated = locked;
		if (free > 0) {
			const [row] = await tx
				.update(userBilling)
				.set({ freeImportPages: locked.freeImportPages - free, updatedAt: new Date() })
				.where(eq(userBilling.userId, input.userId))
				.returning();
			updated = row!;
		}
		if (credits > 0) updated = await deductInteractiveBalance(tx, updated, credits);
		await useHold(tx, input.holdId, credits, free);

		await tx.insert(creditTransaction).values({
			userId: input.userId,
			universeId: input.universeId,
			kind: 'spend',
			credits: credits > 0 ? -credits : 0,
			operation: input.operation,
			modelCallId: input.modelCallId,
			idempotencyKey: input.idempotencyKey,
			...(free > 0 ? { note: `${free} free imported pages` } : {})
		});

		return { balance: toBalance(updated), alreadyCharged: false };
	});
}

export interface WarmSpendInput {
	userId: string;
	universeId: string | null;
	kind: WarmArtifactKind;
	credits: number;
	modelCallId?: string | null;
	idempotencyKey?: string | null;
	/** The hold the charge is taken out of (`holdWarmCredits`). */
	holdId?: string | null;
}

/** Issue #89's write side: spends against the warm line (`user_billing.warm_budget_spent`)
 * only, never against subscription or purchased credits - the two budgets never touch
 * each other, which is the entire point of a separate line (SPEC.md §8.1: "an invisible
 * spend is how a quota loses its meaning"). Idempotent on `idempotencyKey`, same as
 * `recordAndCharge`.
 *
 * Enforces the hard ceiling - `warm_budget_spent` may never exceed `warm_budget_credits`
 * - by throwing WarmBudgetExhaustedError and rolling back. That is safe to do here,
 * unlike in recordAndCharge: warm generation's own cost record lives on the
 * `warm_artifact` row the caller writes separately, not inside this transaction, so
 * nothing is lost by refusing the spend. The softer, tier-based degradation order
 * (media first, then drafts, text last) is a decision the caller makes before
 * generating anything at all, via `warmTierOf`/`warmSpendAllowed` in @canonry/ai; this
 * function only ever performs a spend the caller already decided to make, and this
 * throw is the backstop for when that decision turns out to have been made against a
 * stale balance. */
export async function spendWarmBudget(db: Db, input: WarmSpendInput): Promise<Balance> {
	if (input.credits <= 0) return getBalance(db, input.userId);

	return db.transaction(async (tx) => {
		if (input.idempotencyKey && (await hasSpentIdempotencyKey(tx, input.idempotencyKey))) {
			return toBalance(await loadOrCreateBillingRow(tx, input.userId, false));
		}

		const locked = await loadOrCreateBillingRow(tx, input.userId, true);

		const remaining = locked.warmBudgetCredits - locked.warmBudgetSpent;
		if (remaining < input.credits) {
			throw new WarmBudgetExhaustedError(input.userId, input.credits, remaining);
		}

		const [updated] = await tx
			.update(userBilling)
			.set({
				warmBudgetSpent: sql`${userBilling.warmBudgetSpent} + ${input.credits}`,
				updatedAt: new Date()
			})
			.where(eq(userBilling.userId, input.userId))
			.returning();
		if (!updated) throw new Error('spendWarmBudget: user_billing update returned no row');
		if (input.holdId) await useHold(tx, input.holdId, input.credits);

		await tx.insert(creditTransaction).values({
			userId: input.userId,
			universeId: input.universeId,
			kind: 'spend',
			credits: -input.credits,
			operation: `warm:${input.kind}`,
			modelCallId: input.modelCallId ?? null,
			idempotencyKey: input.idempotencyKey ?? null
		});

		return toBalance(updated);
	});
}

// SPEC.md §15, issue #90: bring-your-own-key rows. This file never sees a plaintext key -
// packages/ai's byo-key.ts encrypts before calling upsertByoKey and decrypts only what
// activeByoKeySecret returns, so a settings-page listing (listByoKeys) can never leak a
// decryptable value even by accident, because it never selects the ciphertext column.
export interface ByoKeyRow {
	id: string;
	provider: string;
	lastFour: string;
	active: boolean;
	createdAt: Date;
	lastUsedAt: Date | null;
	failedAt: Date | null;
	failedStatus: number | null;
	verifiedAt: Date | null;
	retryAfter: Date | null;
}

const BYO_KEY_ROW = {
	id: byoKey.id,
	provider: byoKey.provider,
	lastFour: byoKey.lastFour,
	active: byoKey.active,
	createdAt: byoKey.createdAt,
	lastUsedAt: byoKey.lastUsedAt,
	failedAt: byoKey.failedAt,
	failedStatus: byoKey.failedStatus,
	verifiedAt: byoKey.verifiedAt,
	retryAfter: byoKey.retryAfter
};

/** Every provider a user has ever configured, active or not - the settings page (#90)
 * lists both so turning a key back off and on again is visible history, not a silent
 * toggle. Never selects `ciphertext`. */
export async function listByoKeys(db: Db, userId: string): Promise<ByoKeyRow[]> {
	return db
		.select(BYO_KEY_ROW)
		.from(byoKey)
		.where(eq(byoKey.userId, userId))
		.orderBy(byoKey.provider);
}

/** Stores a new key or replaces the existing one for this user+provider (the table's own
 * unique index). Always reactivates: pasting a fresh key is how a user turns BYO key back
 * on for a provider they had previously switched off, without a separate control for it.
 * Takes `ciphertext`/`lastFour` already computed - the plaintext itself never reaches
 * @canonry/db, only @canonry/ai's byo-key.ts ever sees it. */
export async function upsertByoKey(
	db: Db,
	input: { userId: string; provider: string; ciphertext: string; lastFour: string }
): Promise<ByoKeyRow> {
	const [row] = await db
		.insert(byoKey)
		.values({
			userId: input.userId,
			provider: input.provider,
			ciphertext: input.ciphertext,
			lastFour: input.lastFour,
			active: true
		})
		.onConflictDoUpdate({
			target: [byoKey.userId, byoKey.provider],
			set: {
				ciphertext: input.ciphertext,
				lastFour: input.lastFour,
				active: true,
				failedAt: null,
				failedStatus: null,
				verifiedAt: null,
				retryAfter: null,
				checkingUntil: null
			}
		})
		.returning(BYO_KEY_ROW);
	if (!row) throw new Error('upsertByoKey: insert did not return a row');
	return row;
}

/** One stored key as a call takes it: the row and the ciphertext it had, which together say
 * which key a verdict belongs to. A call still running on a replaced key writes nothing. */
export interface ByoKeyVersion {
	id: string;
	ciphertext: string;
}

export interface ByoKeySecret extends ByoKeyVersion {
	failedAt: Date | null;
	verifiedAt: Date | null;
	retryAfter: Date | null;
}

/** The one function allowed to read `ciphertext` back out of the table - internal to the
 * decrypt path (@canonry/ai), never called from a settings-page loader. Null means no active
 * key for this user+provider, which a caller treats exactly like "never configured": fall back
 * to platform routing and full pricing. */
export async function activeByoKeySecret(
	db: Db,
	userId: string,
	provider: string
): Promise<ByoKeySecret | null> {
	const [row] = await db
		.select({
			id: byoKey.id,
			ciphertext: byoKey.ciphertext,
			failedAt: byoKey.failedAt,
			verifiedAt: byoKey.verifiedAt,
			retryAfter: byoKey.retryAfter
		})
		.from(byoKey)
		.where(and(eq(byoKey.userId, userId), eq(byoKey.provider, provider), eq(byoKey.active, true)))
		.limit(1);
	return row ?? null;
}

const sameKey = (key: ByoKeyVersion) =>
	and(eq(byoKey.id, key.id), eq(byoKey.ciphertext, key.ciphertext));

/** LOR-1695: takes the single slot of an unconfirmed key, or false when another call has it or
 * the key is no longer to be sent. `reopen` is a GM testing the key: what stopped it is cleared
 * in the same write. */
export async function claimByoKeyCheck(
	db: Db,
	key: ByoKeyVersion,
	until: Date,
	options: { reopen?: boolean } = {}
): Promise<boolean> {
	const now = new Date();
	const rows = await db
		.update(byoKey)
		.set(
			options.reopen
				? {
						checkingUntil: until,
						failedAt: null,
						failedStatus: null,
						verifiedAt: null,
						retryAfter: null
					}
				: { checkingUntil: until }
		)
		.where(
			and(
				sameKey(key),
				or(isNull(byoKey.checkingUntil), lt(byoKey.checkingUntil, now)),
				options.reopen
					? undefined
					: and(isNull(byoKey.failedAt), or(isNull(byoKey.retryAfter), lt(byoKey.retryAfter, now)))
			)
		)
		.returning({ id: byoKey.id });
	return rows.length > 0;
}

/** The call ended without saying anything about the key: the slot is free again. */
export async function releaseByoKeyCheck(db: Db, key: ByoKeyVersion): Promise<void> {
	await db
		.update(byoKey)
		.set({ checkingUntil: null })
		.where(and(sameKey(key), isNotNull(byoKey.checkingUntil)));
}

/** A call ran on this key: it is confirmed, and whatever was held against it is over. */
export async function markByoKeyVerified(db: Db, key: ByoKeyVersion): Promise<void> {
	await db
		.update(byoKey)
		.set({
			verifiedAt: new Date(),
			failedAt: null,
			failedStatus: null,
			retryAfter: null,
			checkingUntil: null
		})
		.where(sameKey(key));
}

/** LOR-1695: a call with this key failed, `status` null when it was served on another
 * credential. A text key is then not sent again until it is replaced or tested. */
export async function markByoKeyFailed(
	db: Db,
	key: ByoKeyVersion,
	status: number | null
): Promise<void> {
	await db
		.update(byoKey)
		.set({ failedAt: new Date(), failedStatus: status, verifiedAt: null, checkingUntil: null })
		.where(sameKey(key));
}

/** A call could not be confirmed either way: nothing is held against the key, and nothing is
 * sent with it before `retryAfter`. */
export async function holdByoKey(db: Db, key: ByoKeyVersion, retryAfter: Date): Promise<void> {
	await db
		.update(byoKey)
		.set({ retryAfter, verifiedAt: null, checkingUntil: null })
		.where(sameKey(key));
}

export async function addByoKeyRefusal(db: Db, userId: string, provider: string): Promise<void> {
	await db.insert(byoKeyRefusal).values({ userId, provider });
}

export async function countByoKeyRefusals(db: Db, userId: string, since: Date): Promise<number> {
	const [row] = await db
		.select({ refusals: count() })
		.from(byoKeyRefusal)
		.where(and(eq(byoKeyRefusal.userId, userId), gt(byoKeyRefusal.createdAt, since)));
	return row!.refusals;
}

/** Records that a key was actually used for a call - the settings page's "last used"
 * column (#90). Fire-and-forget from the caller's point of view: a failure to record
 * this is never a reason to fail the call that already went out on the user's key. */
export async function touchByoKeyUsage(db: Db, id: string): Promise<void> {
	await db.update(byoKey).set({ lastUsedAt: new Date() }).where(eq(byoKey.id, id));
}

/** The settings page's on/off toggle (#90), kept separate from delete: a user switching
 * a key off keeps the stored ciphertext so switching back on needs no re-entry. */
export async function setByoKeyActive(
	db: Db,
	userId: string,
	provider: string,
	active: boolean
): Promise<void> {
	await db
		.update(byoKey)
		.set({ active })
		.where(and(eq(byoKey.userId, userId), eq(byoKey.provider, provider)));
}

/** The settings page's "forget this key" control (#90) - unlike setByoKeyActive(false),
 * this removes the ciphertext entirely rather than just switching routing off. */
export async function deleteByoKey(db: Db, userId: string, provider: string): Promise<void> {
	await db.delete(byoKey).where(and(eq(byoKey.userId, userId), eq(byoKey.provider, provider)));
}

/** One line of the account's movements, as a person would tell it. */
export interface CreditMovement {
	id: string;
	kind: (typeof creditTransaction.$inferSelect)['kind'];
	operation: string | null;
	credits: number;
	createdAt: Date;
	/** The entry a save was of. */
	subject: string | null;
	/** An import's free pages. */
	freePages: number;
}

/** The latest movements, newest first: one line for a save, whatever its checks cost, and one
 * for an import, whatever its documents cost. Grouped before the limit, so no line is cut. */
export async function recentCreditMovements(
	db: Db,
	userId: string,
	limit = 10
): Promise<CreditMovement[]> {
	const { operation, idempotencyKey, kind, id, note } = creditTransaction;
	// A save's checks share the saved revision as their request id.
	const save = sql`${kind} = 'spend' and ${operation} in ('propagate.plan', 'audit.flag')`;
	// `import-document:<job>:<document>`
	const group = sql<string>`case
		when ${kind} = 'spend' and ${operation} = 'import.document'
			then coalesce('import:' || nullif(split_part(${idempotencyKey}, ':', 2), ''), ${id}::text)
		when ${save} then coalesce('save:' || ${modelCall.requestId}, ${id}::text)
		else ${id}::text
	end`;
	const rows = db
		.select({
			id: sql<string>`${id}`.as('movement_id'),
			kind: sql<CreditMovement['kind']>`${kind}`.as('movement_kind'),
			operation: sql<string | null>`${operation}`.as('movement_operation'),
			credits: sql<string>`${creditTransaction.credits}`.as('movement_credits'),
			createdAt: sql<Date>`${creditTransaction.createdAt}`.as('movement_at'),
			subject: sql<string | null>`case when ${save} then nullif(${note}, '') end`.as(
				'movement_subject'
			),
			freePages:
				sql<number>`coalesce(substring(${note} from '^([0-9]+) free imported pages$')::int, 0)`.as(
					'movement_free_pages'
				),
			group: group.as('movement_group')
		})
		.from(creditTransaction)
		.leftJoin(modelCall, eq(modelCall.id, creditTransaction.modelCallId))
		.where(eq(creditTransaction.userId, userId))
		.as('movement');
	const latest = sql`max(${rows.createdAt})`;
	return db
		.select({
			id: sql<string>`(array_agg(${rows.id} order by ${rows.createdAt} desc))[1]`,
			kind: rows.kind,
			operation: sql<
				string | null
			>`(array_agg(${rows.operation} order by ${rows.createdAt} desc))[1]`,
			credits: sql<number>`sum(${rows.credits})`.mapWith(Number),
			createdAt: latest.mapWith(creditTransaction.createdAt),
			subject: sql<string | null>`max(${rows.subject})`,
			freePages: sql<number>`sum(${rows.freePages})::int`
		})
		.from(rows)
		.groupBy(rows.group, rows.kind)
		.orderBy(desc(latest))
		.limit(limit);
}

/** What other work has set aside on the balance, and whether an import is among it. */
export async function heldWork(
	db: Db,
	userId: string
): Promise<{ credits: number; importing: boolean }> {
	const [row] = await db
		.select({
			credits: sql<string>`coalesce(sum(${creditHold.credits}), 0)`,
			importing: sql<boolean>`coalesce(bool_or(${creditHold.operation} = 'import.document'), false)`
		})
		.from(creditHold)
		.where(
			and(
				eq(creditHold.userId, userId),
				eq(creditHold.warm, false),
				gt(creditHold.expiresAt, new Date())
			)
		);
	return { credits: Number(row?.credits ?? 0), importing: row?.importing ?? false };
}
