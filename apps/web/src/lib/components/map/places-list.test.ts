import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { placesAt } from '#lib/map/places.ts';
import type { MapData, MapNode } from '#lib/map/types.ts';
import PlacesList from './PlacesList.svelte';

const node = (name: string, kind: MapNode['kind']): MapNode => ({
	id: name,
	slug: name,
	name,
	kind,
	x: 0,
	y: 0,
	depth: 0,
	since: null
});

describe('the places view in words (LOR-2235)', () => {
	it('builds a world of hundreds of places forty at a time, and says how many are left', () => {
		const map: MapData = {
			center: 0,
			nodes: [
				...Array.from({ length: 100 }, (_, i) =>
					node(`Town ${String(i).padStart(3, '0')}`, 'place')
				),
				node('Ann', 'character')
			],
			predicates: [],
			links: [],
			whole: true,
			total: 101,
			sessions: [],
			dated: []
		};
		const body = render(PlacesList, {
			props: { map, places: placesAt(map, null), locale: 'en', onnode: () => {} }
		}).body;
		expect(body).toContain('Town 039');
		expect(body).not.toContain('Town 040');
		expect(body).toContain('60 more places');
		// Those placed nowhere are not places: they are listed however many places there are.
		expect(body).toContain('Ann');
	});
});
