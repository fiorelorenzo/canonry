import { afterEach, describe, expect, it, vi } from 'vitest';
import { variables } from '../env.ts';

vi.mock('$app/paths', () => ({ resolve: (path: string) => `/${path}` }));
vi.mock('$app/state', () => ({
	page: { url: new URL('http://localhost/'), route: { id: null }, data: {}, form: null }
}));

afterEach(() => {
	vi.doUnmock('$app/env/public');
	vi.resetModules();
});

/** The sign-in page's links, and the terms' addresses, under a stack's `PUBLIC_SITE_ORIGIN`. */
async function linksWith(declared: string | undefined) {
	const parsed = await variables.PUBLIC_SITE_ORIGIN.schema['~standard'].validate(declared);
	if (parsed.issues) throw new Error('the schema refused the value');
	vi.resetModules();
	vi.doMock('$app/env/public', () => ({ PUBLIC_SITE_ORIGIN: parsed.value }));
	const { render } = await import('svelte/server');
	const { default: SignIn } = await import('../routes/auth/sign-in/+page.svelte');
	const { TERMS_URL } = await import('./terms.ts');
	const { body } = render(SignIn, {
		props: { data: { locale: 'en', oauthQuery: null, providers: [] } as never, form: null }
	});
	return { body, TERMS_URL };
}

describe('the links to the public site', () => {
	it.each([
		[undefined, 'https://canonry.io'],
		['', 'https://canonry.io'],
		['https://landing-preview.canonry.io/', 'https://landing-preview.canonry.io']
	])('follow PUBLIC_SITE_ORIGIN=%s', { timeout: 60_000 }, async (declared, origin) => {
		const { body, TERMS_URL } = await linksWith(declared);
		expect(TERMS_URL).toEqual({ en: `${origin}/terms`, it: `${origin}/it/terms` });
		// The brand, "What Canonry is" and the terms.
		expect(body.split(`href="${origin}"`)).toHaveLength(3);
		expect(body).toContain(`href="${origin}/terms"`);
	});
});
