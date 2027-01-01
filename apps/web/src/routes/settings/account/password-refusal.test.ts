/** LOR-2267: a refused password change speaks the reader's language, never the library's. */
import { APIError } from 'better-auth/api';
import { describe, expect, it, vi } from 'vitest';
import { messages } from '#lib/i18n/index.ts';

const changePassword = vi.fn();
vi.mock('#lib/server/auth.ts', () => ({ auth: () => ({ api: { changePassword } }) }));
vi.mock('#lib/server/attempt-limits.ts', () => ({ mayAttempt: () => true }));

const { actions } = await import('./+page.server.js');

async function refusal(code: string): Promise<string> {
	changePassword.mockRejectedValueOnce(
		new APIError('BAD_REQUEST', { code, message: 'Password too short' })
	);
	const body = new FormData();
	body.set('currentPassword', 'old-password');
	body.set('newPassword', 'x');
	const result = await actions.changePassword!({
		request: new Request('http://localhost/settings/account', { method: 'POST', body }),
		cookies: {},
		locals: { user: { id: 'gm' }, locale: 'it' }
	} as never);
	return (result as unknown as { data: { passwordError: string } }).data.passwordError;
}

describe('changing the password', () => {
	it('says what is wrong in Italian', async () => {
		expect(await refusal('PASSWORD_TOO_SHORT')).toBe(
			messages('it').auth.fields.passwordTooShort(8)
		);
		expect(await refusal('INVALID_PASSWORD')).toBe(messages('it').settings.account.passwordWrong);
		expect(await refusal('SOMETHING_ELSE')).toBe(
			messages('it').settings.account.passwordSaveFailedFallback
		);
	});
});
