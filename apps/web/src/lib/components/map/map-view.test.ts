import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import type { MapData } from '@canonry/map';
import MapView from './MapView.svelte';

const map: MapData = {
	center: 0,
	nodes: [
		{
			id: 'a',
			slug: 'inn',
			name: 'Inn',
			kind: 'place',
			x: 0,
			y: 0,
			depth: 0,
			since: null,
			cover: null
		}
	],
	predicates: [],
	links: [],
	whole: true,
	total: 1,
	counts: { place: 1 },
	sessions: [1, 2, 3].map((ordinal) => ({ ordinal, name: `Session ${ordinal}` })),
	dated: []
};

const shown = (at: { now: number; was: number } | null) =>
	render(MapView, {
		props: {
			initial: map,
			universeSlug: 'w',
			locale: 'en',
			at,
			onmove: () => {}
		}
	}).body;

describe('the session a map opens at (LOR-1274)', () => {
	it('is the latest, against the one before', () => {
		expect(shown(null)).toContain('At session 3');
		expect(shown(null)).toContain('From session 2 to session 3');
	});

	it('is the one the GM was on when the map under it is loaded again', () => {
		const body = shown({ now: 1, was: 2 });
		expect(body).toContain('At session 1');
		expect(body).toContain('From session 2 to session 1');
	});

	it('falls back to the latest when that session is gone', () => {
		expect(shown({ now: 9, was: 2 })).toContain('At session 3');
	});
});

/** An entry proposed to be linked to another from session 3 on. */
const linked: MapData = {
	...map,
	nodes: [
		...map.nodes,
		{
			id: 'b',
			slug: 'ann',
			name: 'Ann',
			kind: 'character',
			x: 1,
			y: 0,
			depth: 1,
			since: null,
			cover: null
		}
	],
	total: 2,
	predicates: [{ key: 'lives_in', label: 'lives in' }] as MapData['predicates'],
	links: [
		{ a: 1, b: 0, p: 0, style: 'proposed', byModel: true, read: false, from: null, to: null }
	],
	dated: [
		{
			a: { name: 'Ann', slug: 'ann' },
			b: { name: 'Inn', slug: 'inn' },
			p: 0,
			style: 'proposed',
			byModel: true,
			from: 3,
			to: null
		}
	] as MapData['dated']
};

describe('the list says what the canvas shows (LV5)', () => {
	const body = render(MapView, {
		props: { initial: linked, universeSlug: 'w', locale: 'en', at: null, onmove: () => {} }
	}).body;

	it('names the kind of each entry it draws as a shape', () => {
		expect(body).toMatch(/<h3[^>]*>.*?Place\s*<\/h3>/s);
		expect(body).toMatch(/<h3[^>]*>.*?Character\s*<\/h3>/s);
	});

	it('says in words that a change is only proposed', () => {
		expect(body).toMatch(/class="sr-only">\(Proposed\)<\/span>/);
	});
});

describe('the places of a world sent in part (LOR-2235)', () => {
	it('are not said until the rest arrives: nobody is called unplaced meanwhile', () => {
		const body = render(MapView, {
			props: {
				initial: { ...linked, whole: false, total: 400 },
				universeSlug: 'w',
				locale: 'en',
				at: null,
				view: 'places',
				onmove: () => {}
			}
		}).body;
		expect(body).toContain('Loading');
		expect(body).not.toContain('Not placed');
	});
});
