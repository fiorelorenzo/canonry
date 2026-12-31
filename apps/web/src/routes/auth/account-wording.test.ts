import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';
import SignIn from './sign-in/+page.svelte';
import SignUp from './sign-up/+page.svelte';

vi.mock('$app/paths', () => ({ resolve: (path: string) => `/${path}` }));
vi.mock('$app/state', () => ({
	page: { url: new URL('http://localhost/'), route: { id: null }, data: {}, form: null }
}));

const pages = (locale: 'en' | 'it', oauthQuery: string | null) =>
	[SignIn, SignUp].map((page) =>
		render(page, {
			props: { data: { locale, oauthQuery, providers: [] } as never, form: null }
		})
	);

describe('what a new account is called on the way in', () => {
	it.each([
		['en', 'Create your account', 'Create your world'],
		['it', 'Crea il tuo account', 'Crea il tuo mondo']
	] as const)('promises a world only when one follows (%s)', (locale, account, world) => {
		const [signIn, signUp] = pages(locale, 'client_id=assistant');
		for (const html of [signIn!.body, signUp!.body, signUp!.head]) {
			expect(html).toContain(account);
			expect(html).not.toContain(world);
		}
		for (const { body } of pages(locale, null)) {
			expect(body).toContain(world);
			expect(body).not.toContain(account);
		}
	});
});
