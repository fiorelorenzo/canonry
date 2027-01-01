/** LOR-2267: a page below a section's first says the way back above its title. */
import { render } from 'svelte/server';
import { createRawSnippet } from 'svelte';
import { describe, expect, it, vi } from 'vitest';

vi.mock('$app/state', () => ({ page: { data: { locale: 'en' } } }));
const { default: Page } = await import('./page.svelte');

describe('the page header', () => {
	it('lists its ancestors as links, before the title', () => {
		const { body } = render(Page, {
			props: {
				width: 'working',
				title: 'Settings',
				crumbs: [{ label: 'Valdoria', href: '/w/valdoria' }],
				children: createRawSnippet(() => ({ render: () => '<p>x</p>' }))
			}
		});
		expect(body).toMatch(/<a href="\/w\/valdoria"[^>]*>Valdoria<\/a>[\s\S]*<h1/);
		expect(body).toContain('aria-label="Breadcrumb"');
	});
});
