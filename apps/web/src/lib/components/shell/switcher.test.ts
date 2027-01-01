/** LOR-2266: many worlds, one switcher: the one being read first, a search over a long list,
 * and the way to every world from inside one. */
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import UniverseSwitcher from './UniverseSwitcher.svelte';
import type { UniverseSummary } from './types';

const world = (name: string): UniverseSummary => ({
	id: name,
	name,
	slug: name.toLowerCase(),
	kind: 'homebrew',
	baseUniverseName: null,
	entityCount: 0
});
const many = ['Aethermoor', 'Brumafonda', 'Costa', 'Dust', 'Eldoria', 'Fenmarch', 'Valdoria'].map(
	world
);

const panel = (universes: UniverseSummary[], current: UniverseSummary) =>
	render(UniverseSwitcher, { props: { current, universes, locale: 'en', open: true } }).body;

describe('the open switcher', () => {
	it('puts the world being read first and offers a search over a long list', () => {
		const body = panel(many, many[6]!);
		const rows = [...body.matchAll(/href="[^"]*w\/([a-z]+)"/g)].map((match) => match[1]);
		expect(rows[0]).toBe('valdoria');
		expect(rows).toHaveLength(7);
		expect(body).toContain('Search worlds');
		expect(body).toContain('All worlds');
	});

	it('has no search over a few', () => {
		expect(panel(many.slice(0, 3), many[0]!)).not.toContain('Search worlds');
	});
});
