/**
 * What follows a declared withdrawal (LOR-2216): the money back, the end of the plan and the
 * email that confirms it. The press on the billing page does it at once, and a sweep comes back
 * to whatever Stripe or the mail refused, for as long as it takes.
 */
import { markWithdrawal, unfinishedWithdrawals, type Db, type Withdrawal } from '@canonry/db';
import { env } from '#lib/server/runtime-env.ts';
import { db } from '../db.js';
import { sendWithdrawalReceipt } from '../mail/purchase.js';
import { buildMailTransport, type MailTransport } from '../mail/transport.js';
import { billing, paymentsConfigured, type Billing } from './subscription.js';

const SWEEP_MS = 10 * 60_000;

export interface WithdrawalDeps {
	db: Db;
	billing: Pick<Billing, 'settleWithdrawal'>;
	transport: MailTransport;
}

export const withdrawalDeps = (): WithdrawalDeps => ({
	db: db(),
	billing: billing(),
	transport: buildMailTransport(env)
});

/** Does what is still owed, each part on its own, and says what is done now. */
export async function finishWithdrawal(
	deps: WithdrawalDeps,
	declared: Withdrawal
): Promise<{ settled: boolean; receiptSent: boolean }> {
	const done = {
		settled: declared.settledAt !== null,
		receiptSent: declared.receiptSentAt !== null
	};
	if (!done.settled) {
		try {
			await deps.billing.settleWithdrawal(declared);
			done.settled = true;
		} catch (err) {
			console.error(`billing: withdrawal ${declared.id} is declared and NOT refunded yet:`, err);
		}
	}
	if (!done.receiptSent) {
		try {
			await sendWithdrawalReceipt(deps, declared);
			await markWithdrawal(deps.db, declared.id, 'receiptSentAt');
			done.receiptSent = true;
		} catch (err) {
			console.error(`billing: withdrawal ${declared.id} is not confirmed by email yet:`, err);
		}
	}
	return done;
}

/** Before an account is deleted, which takes the record of what it is owed with it. Throws while
 * anything is left, and then the account is not deleted. */
export async function finishWithdrawalsOf(deps: WithdrawalDeps, userId: string): Promise<void> {
	for (const declared of await unfinishedWithdrawals(deps.db, userId)) {
		const { settled, receiptSent } = await finishWithdrawal(deps, declared);
		if (!settled || !receiptSent) throw new Error(`withdrawal ${declared.id} is not finished`);
	}
}

export async function sweepWithdrawals(deps: WithdrawalDeps): Promise<void> {
	for (const declared of await unfinishedWithdrawals(deps.db))
		await finishWithdrawal(deps, declared);
}

let timer: ReturnType<typeof setInterval> | undefined;

/** Called once from `hooks.server.ts`. Does nothing where nothing is sold. */
export function startWithdrawalSweep(): void {
	if (timer || !paymentsConfigured(env)) return;
	timer = setInterval(() => {
		sweepWithdrawals(withdrawalDeps()).catch((err) =>
			console.error('billing: the withdrawal sweep failed:', err)
		);
	}, SWEEP_MS);
	timer.unref();
}
