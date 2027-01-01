import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { placesAt, type MapData, type MapLink, type MapNode } from '@canonry/map';
import PlacesList from './PlacesList.svelte';

const node = (name: string, kind: MapNode['kind']): MapNode => ({
	id: name,
	slug: name,
	name,
	kind,
	x: 0,
	y: 0,
	depth: 0,
	since: null,
	cover: null
});

const listed = (map: MapData) =>
	render(PlacesList, {
		props: {
			map,
			places: placesAt(map, null),
			links: map.links,
			words: (link: MapLink) => map.predicates[link.p]!.label,
			locale: 'en',
			onnode: () => {}
		}
	}).body;

/** Who is said to be where, or anything else about a place. */
function said(links: Array<[a: number, p: number, b: number, style?: MapLink['style']]>): MapData {
	return {
		center: 0,
		nodes: [node('Inn', 'place'), node('Dock', 'place'), node('Ann', 'character')],
		predicates: [
			{ key: 'located_in', label: 'located in', where: 'at' },
			{ key: 'lives_in', label: 'lives in' }
		],
		links: links.map(([a, p, b, style = 'written']) => ({
			a,
			b,
			p,
			style,
			read: false,
			byModel: false,
			from: null,
			to: null
		})),
		counts: {},
		whole: true,
		total: 3,
		sessions: [],
		dated: []
	};
}

describe('the places view in words (LOR-2235)', () => {
	it('never says a proposed second place as fact', () => {
		const body = listed(
			said([
				[2, 0, 0],
				[2, 0, 1, 'proposed']
			])
		);
		expect(body.replace(/<!--.*?-->/g, '')).toContain('Also in Dock (Proposed)');
	});

	it('says what one that is not placed says of a place, and what places one', () => {
		const body = listed(said([[2, 1, 0]])).replace(/<!--.*?-->|\s+/g, ' ');
		expect(body).toContain('Not placed');
		expect(body).toContain('Only “located in” places an entry.');
		expect(body).toMatch(/lives in\s+Inn/);
	});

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
			counts: {},
			whole: true,
			total: 101,
			sessions: [],
			dated: []
		};
		const body = listed(map);
		expect(body).toContain('Town 039');
		expect(body).not.toContain('Town 040');
		expect(body).toContain('60 more places');
		// Those placed nowhere are not places: they are listed however many places there are.
		expect(body).toContain('Ann');
	});
});
