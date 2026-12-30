import { describe, expect, it } from 'vitest';
import { readSavedCard } from './saved-card.js';

const visa = { brand: 'visa', last4: '4242' };
const known = { account: 'me', method: visa };
const answers = (body: unknown, status = 200) =>
	(async () => new Response(JSON.stringify(body), { status })) as typeof fetch;
const offline = (async () => {
	throw new TypeError('offline');
}) as typeof fetch;

describe('the card named on a second opening', () => {
	it.each([
		['is refused by Stripe', answers({ message: 'no' }, 502)],
		['is unreadable', (async () => new Response('<html>')) as typeof fetch],
		['never answers', offline]
	])('is the first one when the read %s', async (_, second) => {
		await expect(readSavedCard('/card', 'me', known, second)).resolves.toEqual(known);
	});

	it.each([
		['the read names no card', 'me', answers({ card: null })],
		['the reader is signed out', 'me', answers({ message: 'no' }, 401)],
		['the read fails for another account', 'someone else', offline]
	])('is none when %s', async (_, account, second) => {
		await expect(readSavedCard('/card', account, known, second)).resolves.toBeNull();
	});

	it('is the new one when the card changed', async () => {
		const changed = { brand: 'mastercard', last4: '4444' };
		await expect(readSavedCard('/card', 'me', known, answers({ card: changed }))).resolves.toEqual({
			account: 'me',
			method: changed
		});
	});
});
