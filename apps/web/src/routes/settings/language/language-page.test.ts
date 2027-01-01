import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';
import { messages } from '#lib/i18n/index.ts';
import LanguagePage from './+page.svelte';

vi.mock('$app/paths', () => ({ resolve: (path: string) => `/${path}` }));

describe('the language settings', () => {
	it('names what is translated once', () => {
		const html = render(LanguagePage, {
			props: { data: { locale: 'it', signedIn: false }, form: null } as never
		}).body;

		expect(html.split(messages('it').docsLanguages.title)).toHaveLength(2);
	});
});
