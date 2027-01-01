/**
 * LOR-1606: what the consent page says and how it says it. It offers no language switch (the
 * switch would drop the signed request), says everything "read" gives, promises nothing no
 * tool does, and ties a refusal to the boxes it is about.
 */
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { messages, type Locale } from '#lib/i18n/index.ts';
import Consent from './+page.svelte';

function page(locale: Locale, form: unknown = null) {
	const data = {
		locale,
		oauthQuery: 'sig=x',
		problem: null,
		view: {
			client: { name: 'Claude', host: 'claude.ai' },
			request: { scopes: ['canon:read', 'canon:propose', 'session:submit'] },
			universes: [
				{ id: 'u1', name: 'Valdoria', assistantsAllowed: true },
				{ id: 'u2', name: 'Ashmark', assistantsAllowed: false }
			],
			redirectTarget: 'claude.ai'
		}
	};
	return render(Consent, { props: { data, form } as never }).body;
}

describe('/auth/consent page', () => {
	it('offers no language switch', () => {
		expect(page('en')).not.toContain('?/setLocale');
	});

	it.each(['en', 'it'] as const)(
		'says in %s that reading reaches what players never see',
		(locale) => {
			const read = messages(locale).auth.consent.scopes['canon:read'].detail;
			for (const word of locale === 'en'
				? ['secrets', 'GM notes', 'GM-only', 'proposals', 'flags']
				: ['segreti', 'note del GM', 'solo GM', 'proposte', 'segnalazioni']) {
				expect(read.toLowerCase()).toContain(word.toLowerCase());
			}
			expect(page(locale)).toContain(read);
			expect(page(locale)).toContain(messages(locale).auth.consent.scopes['session:submit'].detail);
		}
	);

	it('promises nothing for the scope no tool uses', () => {
		expect(messages('en').auth.consent.scopes['session:submit'].detail).toContain('No tool');
	});

	it.each(['en', 'it'] as const)('cannot tick in %s a world with assistants off', (locale) => {
		const body = page(locale);
		// The attribute, not the `disabled:` class names every checkbox carries.
		const disabled = /\sdisabled(=""|[\s/>])/;
		expect(body.match(/<input[^>]*value="u1"[^>]*>/)![0]).not.toMatch(disabled);
		expect(body.match(/<input[^>]*value="u2"[^>]*>/)![0]).toMatch(disabled);
		expect(body).toContain(messages(locale).auth.consent.assistantsOff);
	});

	it('posts back to its own request, so a refused choice can be corrected', () => {
		// A refused POST loads the page again from the address it was posted to.
		const posted = page('en').match(/<form[^>]*action="([^"]*)"/)![1]!;
		expect(posted).toBe('?/decide&amp;sig=x');
	});

	it('ties a refusal to its boxes', () => {
		for (const [field, name] of [
			['universe', 'universe'],
			['scope', 'scope']
		]) {
			const body = page('en', { error: 'Tick one.', field, universe: [], scope: [] });
			const id = body.match(new RegExp(`id="(${field}-error)"`))?.[1];
			expect(id).toBeDefined();
			const boxes = body.match(new RegExp(`<input[^>]*name="${name}"[^>]*>`, 'g'))!;
			expect(boxes.length).toBeGreaterThan(0);
			for (const box of boxes) {
				expect(box).toContain(`aria-describedby="${id}"`);
				expect(box).toContain('aria-invalid="true"');
			}
		}
	});
});
