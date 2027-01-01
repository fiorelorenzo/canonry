/** LOR-2234: what the address asks the map page for. */
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import type { PageProps } from '../../../routes/w/[universe]/map/$types';
import Page from '../../../routes/w/[universe]/map/+page.svelte';

const inn = {
	id: 'a',
	slug: 'inn',
	name: 'Inn',
	kind: 'place' as const,
	x: 0,
	y: 0,
	depth: 0,
	since: null,
	cover: null
};

/** The page as the server draws it for `?entry=<asked>`: the centre is the entry it found. */
const page = (asked: string | null) =>
	render(Page, {
		props: {
			data: {
				asked,
				locale: 'en',
				current: { id: 'w', slug: 'w', name: 'World' },
				map: {
					center: 0,
					nodes: [inn],
					predicates: [],
					links: [],
					counts: { place: 1 },
					whole: true,
					total: 1,
					sessions: [],
					dated: []
				}
			} as unknown as PageProps['data']
		} as PageProps
	}).body;

/** The button that lets a gathered entry go. */
const GATHERED = 'Show every entry';

describe('the entry named in the address', () => {
	it('is gathered when the world has it', () => {
		expect(page('inn')).toContain(GATHERED);
	});

	it('gathers nothing when it is unknown or gone, or when none is named', () => {
		expect(page('no-such-entry')).not.toContain(GATHERED);
		expect(page(null)).not.toContain(GATHERED);
	});
});
