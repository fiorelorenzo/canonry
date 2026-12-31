/** The withdrawals from a purchase (LOR-2216): declared once, then settled and confirmed. */
import { and, desc, eq, isNull, or } from 'drizzle-orm';
import type { Db } from '../client.js';
import { withdrawal } from '../schema/billing.js';

export type Withdrawal = typeof withdrawal.$inferSelect;

/** Keeps the first declaration for a subscription: its date is the one that counts. */
export async function declareWithdrawal(
	db: Db,
	input: Pick<Withdrawal, 'userId' | 'stripeSubscriptionId' | 'plan' | 'boughtAt'>
): Promise<Withdrawal> {
	await db.insert(withdrawal).values(input).onConflictDoNothing();
	const row = await withdrawalFrom(db, input.stripeSubscriptionId);
	if (!row) throw new Error(`the withdrawal from ${input.stripeSubscriptionId} was not kept`);
	return row;
}

export async function withdrawalFrom(
	db: Db,
	stripeSubscriptionId: string
): Promise<Withdrawal | undefined> {
	const [row] = await db
		.select()
		.from(withdrawal)
		.where(eq(withdrawal.stripeSubscriptionId, stripeSubscriptionId));
	return row;
}

/** When the account last withdrew from a purchase. */
export async function lastWithdrawalAt(db: Db, userId: string): Promise<Date | undefined> {
	const [row] = await db
		.select({ declaredAt: withdrawal.declaredAt })
		.from(withdrawal)
		.where(eq(withdrawal.userId, userId))
		.orderBy(desc(withdrawal.declaredAt))
		.limit(1);
	return row?.declaredAt;
}

/** Those that still owe the buyer the money, the end of the plan or the confirmation: every
 * account's, or one's. */
export async function unfinishedWithdrawals(db: Db, userId?: string): Promise<Withdrawal[]> {
	return db
		.select()
		.from(withdrawal)
		.where(
			and(
				or(isNull(withdrawal.settledAt), isNull(withdrawal.receiptSentAt)),
				userId ? eq(withdrawal.userId, userId) : undefined
			)
		)
		.orderBy(withdrawal.declaredAt)
		.limit(100);
}

export async function markWithdrawal(
	db: Db,
	id: string,
	done: 'settledAt' | 'receiptSentAt'
): Promise<void> {
	await db
		.update(withdrawal)
		.set({ [done]: new Date() })
		.where(eq(withdrawal.id, id));
}
