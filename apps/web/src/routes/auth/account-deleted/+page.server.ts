/**
 * `/auth/account-deleted` (#154): where Better Auth's `/delete-user/callback` redirects
 * once the emailed link actually deletes the account - `+page.server.ts`'s
 * `requestDeletion` action passes `callbackURL: '/auth/account-deleted'` on the same
 * shape `/auth/forgot-password`'s `redirectTo: '/auth/reset-password'` already uses.
 * No `load`: the account is gone by the time this renders, so there is nothing left to
 * check a session against. `setLocale` is the one every auth page has: `AuthShell`'s footer
 * renders `LocaleSwitcher`, which always posts to `?/setLocale` on whichever page it is on.
 */
import { chooseLocale } from '#lib/server/auth-forms.ts';
import type { Actions } from './$types';

export const actions: Actions = { setLocale: chooseLocale };
