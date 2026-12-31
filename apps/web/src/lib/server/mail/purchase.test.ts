/** LOR-2216: what a buyer receives to keep, in their language, with what the law asks for. */
import { randomUUID } from 'node:crypto';
import { closeDb, createDb, eq, type Db } from '@canonry/db';
import { user } from '@canonry/db/schema';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { sendPurchaseTerms, sendWithdrawalReceipt } from './purchase.js';
import type { MailMessage } from './transport.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';

let db: Db;
const ids: string[] = [];
const sent: MailMessage[] = [];
const transport = {
	send: async (message: MailMessage) => {
		sent.push(message);
		return { id: 'mail_1' };
	}
};

beforeAll(() => {
	db = createDb(DATABASE_URL, { max: 2 });
});
afterAll(async () => {
	for (const id of ids) await db.delete(user).where(eq(user.id, id));
	await closeDb(db);
});

async function buyer(locale: 'en' | 'it'): Promise<string> {
	const id = `buyer-${randomUUID().slice(0, 8)}`;
	await db.insert(user).values({ id, name: 'Ada <b>', email: `${id}@example.test`, locale });
	ids.push(id);
	return id;
}

it('sends the terms of the purchase, once per subscription', async () => {
	const userId = await buyer('it');
	await sendPurchaseTerms(
		{ db, transport },
		{ userId, subscriptionId: 'sub_9', planId: 'plus', boughtAt: new Date('2026-12-30T23:30:00Z') }
	);
	const mail = sent.pop()!;
	expect(mail.to).toBe(`${userId}@example.test`);
	expect(mail.idempotencyKey).toBe('purchase-sub_9');
	// Half past midnight in Italy: the date of the purchase is the seller's.
	expect(mail.text).toContain('31 dicembre 2026');
	for (const part of [
		'9,00',
		'1.200 crediti',
		'recedere entro 14 giorni',
		'Recedere dal contratto qui',
		'https://canonry.io/it/terms'
	]) {
		expect(mail.text.replace(/\u00a0/g, ' ')).toContain(part);
	}
});

it('confirms a withdrawal with its date, its time and what was declared', async () => {
	const userId = await buyer('en');
	await sendWithdrawalReceipt(
		{ db, transport },
		{
			id: 'w1',
			userId,
			stripeSubscriptionId: 'sub_8',
			plan: 'plus',
			boughtAt: new Date('2026-12-30T10:00:00Z'),
			declaredAt: new Date('2027-01-05T14:20:07Z'),
			settledAt: null,
			receiptSentAt: null
		}
	);
	const mail = sent.pop()!;
	expect(mail.idempotencyKey).toBe('withdrawal-sub_8');
	expect(mail.text).toMatch(/January 5, 2027|5 January 2027/);
	expect(mail.text).toMatch(/0?3:20:07 PM|15:20:07/);
	expect(mail.text).toMatch(/again from (January 5, 2028|5 January 2028)/);
	expect(mail.text).toContain(`I, Ada <b> (${userId}@example.test), withdraw`);
	expect(mail.html).toContain('Ada &lt;b&gt;');
});
