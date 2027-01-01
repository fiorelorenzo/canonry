/**
 * The count beside "To decide", in the rail and on the phone's bar, is the one the
 * Loremaster's face says: the fresher one when it has been read since the page loaded.
 */
import { createRawSnippet } from 'svelte';
import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';
import { loremasterSignals } from '#lib/components/loremaster/signals.svelte.ts';
import AppShell from './AppShell.svelte';

vi.mock('$app/state', () => {
	const universe = {
		id: 'u',
		name: 'Valdoria',
		slug: 'valdoria',
		kind: 'homebrew',
		baseUniverseName: null,
		entityCount: 3
	};
	return {
		page: {
			data: {
				user: { id: 'gm', name: 'GM', email: 'gm@canonry.invalid' },
				locale: 'en',
				universes: [universe],
				current: universe,
				universeSlug: 'valdoria',
				navCounts: { entries: 3, proposals: 7 },
				loremaster: { aiEnabled: true, savePlanRunning: false },
				shellQuota: null,
				railChoice: null
			},
			route: { id: '/w/[universe]/entries' },
			url: new URL('http://canonry.invalid/w/valdoria/entries'),
			params: { universe: 'valdoria' }
		},
		navigating: { to: null }
	};
});

describe('the count of what waits to be decided', () => {
	it('is the fresher one in the rail and on the phone bar, as in the face', () => {
		loremasterSignals.counts = {
			universeSlug: 'valdoria',
			savePlanRunning: false,
			pending: 2,
			importSign: null
		};
		const { body } = render(AppShell, {
			props: { children: createRawSnippet(() => ({ render: () => '<p>page</p>' })) }
		});
		const links = body.match(/<a [^>]*href="[^"]*proposals"[^>]*>[\s\S]*?<\/a>/g) ?? [];
		expect(links).toHaveLength(2);
		for (const link of links) {
			const text = link.replace(/<[^>]*>/g, ' ');
			expect(text).toContain('2');
			expect(text).not.toContain('7');
		}
		expect(body).toContain('Proposals waiting.');
	});
});
