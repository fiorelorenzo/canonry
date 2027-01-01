/** LOR-2253: a missing page of a world's wiki leads the players back to their diary. */
import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';
import { messages } from '#lib/i18n/index.ts';
import ErrorBoundary from './[universe]/+error.svelte';

vi.mock('$app/paths', () => ({ resolve: (path: string) => `/${path}` }));
vi.mock('$app/state', () => ({
	page: {
		status: 404,
		data: { locale: 'it', universe: { name: 'Valdoria Reach', slug: 'valdoria-reach' } }
	}
}));

describe('a wiki address with nothing at it', () => {
	it('offers the world’s diary and nothing of the product', () => {
		const html = render(ErrorBoundary).body;

		expect(html).toMatch(
			new RegExp(
				`href="/p/valdoria-reach"[^>]*>(<!--[^>]*-->)*${messages('it').players.backToDiary}`
			)
		);
		expect(html.match(/href=/g)).toHaveLength(1);
	});
});
