/**
 * What can be wrong with an account form. The server answers with these rather than with
 * sentences, so what is on the page follows the interface language when it is switched.
 */
import { messages, type Locale } from '#lib/i18n/index.ts';
import { PASSWORD_MAX, PASSWORD_MIN } from './password.ts';

export type AuthProblem =
	| 'emailRequired'
	| 'emailInvalid'
	| 'emailTaken'
	| 'nameRequired'
	| 'passwordRequired'
	| 'passwordTooShort'
	| 'passwordTooLong'
	| 'confirmRequired'
	| 'passwordMismatch'
	| 'tooManyAttempts'
	| 'signInFailed'
	| 'signUpFailed'
	| 'sendFailed'
	| 'resetFailed';

export type AuthField = 'name' | 'email' | 'password' | 'confirmPassword';
export type FieldProblems = Partial<Record<AuthField, AuthProblem>>;

export function authMessage(locale: Locale, problem: AuthProblem | undefined): string | undefined {
	if (!problem) return undefined;
	const t = messages(locale).auth;
	const words: Record<AuthProblem, string> = {
		emailRequired: t.fields.emailRequired,
		emailInvalid: t.fields.emailInvalid,
		emailTaken: t.signUp.emailTaken,
		nameRequired: t.fields.nameRequired,
		passwordRequired: t.fields.passwordRequired,
		passwordTooShort: t.fields.passwordTooShort(PASSWORD_MIN),
		passwordTooLong: t.fields.passwordTooLong(PASSWORD_MAX),
		confirmRequired: t.resetPassword.confirmRequired,
		passwordMismatch: t.resetPassword.passwordMismatch,
		tooManyAttempts: t.fields.tooManyAttempts,
		signInFailed: t.signIn.signInFailed,
		signUpFailed: t.signUp.signUpFailed,
		sendFailed: t.forgotPassword.sendFailed,
		resetFailed: t.resetPassword.failed
	};
	return words[problem];
}
