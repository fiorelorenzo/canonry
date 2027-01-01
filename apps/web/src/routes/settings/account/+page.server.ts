/**
 * `/settings/account`: profile and sign-in. Name, password and public handle are server actions
 * since #262, so a submit before hydration is a POST that works rather than a GET with a
 * password in its query string. Sign out everywhere stays on `authClient`: it submits no field.
 */
import { fail } from '@sveltejs/kit';
import { APIError } from 'better-auth/api';
import { clearUserHandle, handleForUser, setUserHandle } from '@canonry/db';
import { auth } from '#lib/server/auth.ts';
import { mayAttempt } from '#lib/server/attempt-limits.ts';
import { forwardAuthCookies } from '#lib/server/auth-forms.ts';
import { db } from '#lib/server/db.ts';
import { PASSWORD_MAX, PASSWORD_MIN } from '#lib/components/auth/password.ts';
import { messages } from '#lib/i18n/index.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) return { handle: null };
	return { handle: await handleForUser(db(), locals.user.id) };
};

export const actions: Actions = {
	saveName: async ({ request, locals }) => {
		if (!locals.user) return fail(401);
		const t = messages(locals.locale).settings.account;
		const formData = await request.formData();
		const name = formData.get('name');
		if (typeof name !== 'string' || name.trim().length === 0) {
			return fail(400, { nameError: t.nameRequired });
		}

		try {
			await auth().api.updateUser({ headers: request.headers, body: { name: name.trim() } });
		} catch (err) {
			if (err instanceof APIError) {
				return fail(400, { nameError: t.nameSaveFailedFallback });
			}
			throw err;
		}
		return { nameSaved: true };
	},
	changePassword: async (event) => {
		const { request, cookies, locals } = event;
		if (!locals.user) return fail(401);
		const t = messages(locals.locale).settings.account;
		const formData = await request.formData();
		const currentPassword = formData.get('currentPassword');
		const newPassword = formData.get('newPassword');
		if (
			typeof currentPassword !== 'string' ||
			currentPassword.length === 0 ||
			typeof newPassword !== 'string' ||
			newPassword.length === 0
		) {
			return fail(400, { passwordError: t.passwordRequired });
		}
		if (!mayAttempt(event, 'confirmPassword', locals.user.id)) {
			return fail(429, { passwordError: messages(locals.locale).auth.fields.tooManyAttempts });
		}

		try {
			// Better Auth reissues the session cookie on a password change, so the headers it
			// hands back have to reach the browser or this tab is left holding the old token.
			const { headers } = await auth().api.changePassword({
				headers: request.headers,
				body: { currentPassword, newPassword },
				returnHeaders: true
			});
			forwardAuthCookies(headers, cookies);
		} catch (err) {
			if (err instanceof APIError) {
				const fields = messages(locals.locale).auth.fields;
				const passwordError =
					err.body?.code === 'PASSWORD_TOO_SHORT'
						? fields.passwordTooShort(PASSWORD_MIN)
						: err.body?.code === 'PASSWORD_TOO_LONG'
							? fields.passwordTooLong(PASSWORD_MAX)
							: err.body?.code === 'INVALID_PASSWORD'
								? t.passwordWrong
								: t.passwordSaveFailedFallback;
				return fail(400, { passwordError });
			}
			throw err;
		}
		return { passwordSaved: true };
	},
	/**
	 * Issue #158: taking, changing or giving up the handle behind `/u/<handle>`. A form
	 * action rather than a client call for the same reason `saveName` became one in #262, and
	 * it goes through `setUserHandle` (`@canonry/db`) rather than Better Auth's `updateUser`,
	 * because the reserved list, the format and the case-insensitive uniqueness all live with
	 * the column and there is no version of them Better Auth could enforce.
	 *
	 * `setUserHandle` answers rather than throws, so every refusal - reserved word, bad
	 * shape, somebody already has it - arrives here as a `reason` and leaves as one sentence
	 * from the catalogue. `handleError` is a total function over that union, so a seventh
	 * reason added to the query layer fails to compile here instead of rendering nothing.
	 */
	saveHandle: async ({ request, locals }) => {
		if (!locals.user) return fail(401);
		const t = messages(locals.locale).settings.account;
		const formData = await request.formData();
		const handle = formData.get('handle');
		if (typeof handle !== 'string') return fail(400, { handleError: t.handleError('empty') });

		const result = await setUserHandle(db(), locals.user.id, handle);
		if (!result.ok) return fail(400, { handleError: t.handleError(result.reason) });
		return { handleSaved: result.handle };
	},
	removeHandle: async ({ locals }) => {
		if (!locals.user) return fail(401);
		await clearUserHandle(db(), locals.user.id);
		return { handleRemoved: true };
	}
};
