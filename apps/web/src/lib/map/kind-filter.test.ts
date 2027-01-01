import type { MapData } from '@canonry/map';
import { createRawSnippet } from 'svelte';
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import KindFilter from '#lib/components/map/KindFilter.svelte';
import { withoutKinds } from './kind-filter.ts';

const map = {
	nodes: [{ kind: 'place' }, { kind: 'character' }, { kind: 'character' }],
	links: [
		{ a: 1, b: 0 },
		{ a: 1, b: 2 }
	]
} as MapData;
const all = { link: () => true, node: () => true };

describe('the map without some kinds (LOR-2269)', () => {
	it('drops the entries of a hidden kind and every link that reaches one', () => {
		const left = withoutKinds(map, new Set(['place']), null, all);
		expect([0, 1, 2].filter(left.node)).toEqual([1, 2]);
		expect([0, 1].filter(left.link)).toEqual([1]);
	});

	it('keeps the entry in hand and its links to what is shown', () => {
		const left = withoutKinds(map, new Set(['place', 'character']), 1, all);
		expect([0, 1, 2].filter(left.node)).toEqual([1]);
		expect([0, 1].filter(left.link)).toEqual([]);
	});

	it('says how many of each kind there are, and which are off', () => {
		const { body } = render(KindFilter, {
			props: {
				counts: { character: 2, place: 1 },
				hidden: new Set(['place'] as const),
				wide: true,
				locale: 'en',
				legend: createRawSnippet(() => ({ render: () => '<li></li>' })),
				ontoggle: () => {}
			}
		});
		expect(body).toMatch(/aria-pressed="true"[^>]*aria-label="Character: 2"/);
		expect(body).toMatch(/aria-pressed="false"[^>]*aria-label="Place: 1"/);
		expect(body).not.toContain('data-kind-filter="faction"');
	});
});
