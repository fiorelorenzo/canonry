/** LOR-1973: the account forms refuse the attempt after the limit, before Better Auth is asked. */
import { randomUUID } from 'node:crypto';
import { isActionFailure } from '@sveltejs/kit';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ATTEMPT_LIMITS, mayAttempt } from '#lib/server/attempt-limits.ts';
import { actions as signIn } from './sign-in/+page.server.js';
import { actions as signUp } from './sign-up/+page.server.js';
import { actions as forgot } from './forgot-password/+page.server.js';

const asked = vi.hoisted(() => vi.fn());
vi.mock('#lib/server/auth.ts', () => {
	const refuse = async () => {
		asked();
		throw new Error('asked');
	};
	return {
		buildSocialProviders: () => ({}),
		auth: () => ({
			api: { signInEmail: refuse, signUpEmail: refuse, requestPasswordReset: refuse }
		})
	};
});
vi.mock('#lib/server/mail/transport.ts', () => ({ isMailTransportConfigured: () => true }));

let address: string;
const event = (fields: Record<string, string>, headers: Record<string, string> = {}) => {
	const body = new FormData();
	for (const [key, value] of Object.entries(fields)) body.set(key, value);
	return {
		request: new Request('http://localhost/auth', { method: 'POST', body, headers }),
		cookies: {},
		locals: { locale: 'en' },
		getClientAddress: () => address
	} as never;
};
const mail = () => `${randomUUID()}@canonry.invalid`;

/** How many tries were let through before the form said to wait. */
async function letThrough(post: (event: never) => unknown, fields: () => Record<string, string>) {
	asked.mockClear();
	for (;;) {
		const outcome = await Promise.resolve(post(event(fields()))).catch((err: Error) => err.message);
		if (outcome === 'asked') continue;
		expect(isActionFailure(outcome) && [outcome.status, outcome.data]).toEqual([
			429,
			expect.objectContaining({ error: 'tooManyAttempts' })
		]);
		return asked.mock.calls.length;
	}
}

describe('the account forms', () => {
	beforeEach(() => {
		address = `test-${randomUUID()}`;
	});

	it('stop an address, whatever the account', async () => {
		const password = 'a-long-enough-password';
		expect(await letThrough(signIn.signIn, () => ({ email: mail(), password }))).toBe(
			ATTEMPT_LIMITS.signIn.address.max
		);
		expect(await letThrough(signUp.signUp, () => ({ name: 'G', email: mail(), password }))).toBe(
			ATTEMPT_LIMITS.signUp.address.max
		);
		expect(await letThrough(forgot.requestReset, () => ({ email: mail() }))).toBe(
			ATTEMPT_LIMITS.requestReset.address.max
		);
	});

	it('stop an account tried from many addresses, however its email is written', async () => {
		const email = mail();
		let n = 0;
		const post = (e: never) => {
			address = `test-${randomUUID()}`;
			return forgot.requestReset(e);
		};
		expect(await letThrough(post, () => ({ email: n++ % 2 ? email : email.toUpperCase() }))).toBe(
			ATTEMPT_LIMITS.requestReset.account.max
		);
	});
});

describe('mayAttempt', () => {
	it('counts an IPv6 client by its /64, however the address is written', () => {
		const prefix = `2001:db8:${Math.floor(Math.random() * 0xffff).toString(16)}`;
		const from = (ip: string) => event({}, { 'x-forwarded-for': ip });
		const { max } = ATTEMPT_LIMITS.signUp.address;
		const forms = [`${prefix}::1`, `${prefix}:0:aa:bb:cc:dd`, `${prefix}:0000::ffff:2`];
		for (let i = 0; i < max; i++) {
			expect(mayAttempt(from(forms[i % forms.length]!), 'signUp', mail())).toBe(true);
		}
		for (const ip of forms) expect(mayAttempt(from(ip), 'signUp', mail())).toBe(false);
		expect(mayAttempt(from(`${prefix}:1::1`), 'signUp', mail())).toBe(true);
	});

	it('opens again when the window ends, and believes only the last hop', () => {
		const start = Date.now();
		const real = `198.51.100.${Math.floor(Math.random() * 250)}-${randomUUID()}`;
		const from = (claimed: string) => event({}, { 'x-forwarded-for': `${claimed}, ${real}` });
		const { max, seconds } = ATTEMPT_LIMITS.signUp.address;
		for (let i = 0; i < max; i++) {
			expect(mayAttempt(from(`10.0.0.${i}`), 'signUp', mail(), start)).toBe(true);
		}
		expect(mayAttempt(from('10.0.0.99'), 'signUp', mail(), start)).toBe(false);
		expect(mayAttempt(from('10.0.0.99'), 'signUp', mail(), start + seconds * 1000)).toBe(true);
	});
});
