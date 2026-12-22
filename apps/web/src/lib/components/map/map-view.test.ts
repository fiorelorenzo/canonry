import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import type { MapData } from '#lib/map/types.ts';
import MapView from './MapView.svelte';

const map: MapData = {
	center: 0,
	nodes: [{ id: 'a', slug: 'inn', name: 'Inn', kind: 'place', x: 0, y: 0, depth: 0 }],
	predicates: [],
	links: [],
	whole: true,
	total: 1,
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
			view: 'list',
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
