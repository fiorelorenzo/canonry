/** LOR-2216: a declared withdrawal is finished and confirmed however often Stripe or the mail
 * fails, and each part is done once. */
import { randomUUID } from 'node:crypto';
import {
	closeDb,
	createDb,
	declareWithdrawal,
	eq,
	markWithdrawal,
	withdrawalFrom,
	type Db
} from '@canonry/db';
import { user } from '@canonry/db/schema';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { finishWithdrawal, finishWithdrawalsOf } from './withdrawals.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';

let db: Db;
const id = `withdrawing-${randomUUID().slice(0, 8)}`;

beforeAll(async () => {
	db = createDb(DATABASE_URL, { max: 2 });
	await db.insert(user).values({ id, name: 'Ada', email: `${id}@example.test` });
});
afterAll(async () => {
	await db.delete(user).where(eq(user.id, id));
	await closeDb(db);
});

it('confirms at once what Stripe has not finished, and comes back only for that', async () => {
	const log = vi.spyOn(console, 'error').mockImplementation(() => {});
	const subscription = `sub_${id}`;
	const input = {
		userId: id,
		stripeSubscriptionId: subscription,
		plan: 'plus',
		boughtAt: new Date()
	};
	const declared = await declareWithdrawal(db, input);
	expect((await declareWithdrawal(db, input)).declaredAt).toEqual(declared.declaredAt);

	let mails = 0;
	const transport = { send: async () => ({ id: `mail_${++mails}` }) };
	const settleWithdrawal = vi.fn(async () => {
		throw new Error('Stripe is away');
	});
	const result = await finishWithdrawal({ db, transport, billing: { settleWithdrawal } }, declared);
	expect(result).toEqual({ settled: false, receiptSent: true });
	// Its account cannot be deleted while the money is owed.
	const deps = { db, transport, billing: { settleWithdrawal } };
	await expect(finishWithdrawalsOf(deps, id)).rejects.toThrow(/not finished/);
	expect(log).toHaveBeenCalledWith(expect.stringContaining('NOT refunded'), expect.any(Error));

	const later = vi.fn(async () => markWithdrawal(db, declared.id, 'settledAt'));
	const again = (await withdrawalFrom(db, subscription))!;
	expect(again.receiptSentAt).not.toBeNull();
	await finishWithdrawalsOf({ db, transport, billing: { settleWithdrawal: later } }, id);
	expect(later).toHaveBeenCalledOnce();
	expect(mails).toBe(1);
	expect(await withdrawalFrom(db, subscription)).toMatchObject({
		settledAt: expect.any(Date),
		receiptSentAt: expect.any(Date)
	});
	log.mockRestore();
});
