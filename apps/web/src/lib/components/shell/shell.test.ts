import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SHORTCUTS } from '#lib/keys.ts';
import { IMPORT_ITEM, NAV_GROUPS, SETTINGS_ITEM, placeHref } from './nav.ts';
import { nearlySpent } from './quota.ts';
import { isRailOpen, parseRailChoice, railCookie } from './rail.ts';

const ROUTES = fileURLToPath(new URL('../../../routes/', import.meta.url));

describe('the places of the app (RD7)', () => {
	const places = [...NAV_GROUPS.flatMap((group) => group.items), SETTINGS_ITEM, IMPORT_ITEM];

	it('lists deciding first, then the world, then the table', () => {
		expect(NAV_GROUPS.map((group) => group.items.map((item) => item.id))).toEqual([
			['decide'],
			['home', 'entries', 'map'],
			['campaign', 'table', 'players']
		]);
	});

	it('opens the map on the entry the GM came from', () => {
		const map = places.find((item) => item.id === 'map')!;
		const on = (id: string, slug?: string) =>
			placeHref(map, 'x', { route: { id }, params: slug ? { slug } : {} });
		expect(on('/w/[universe]/e/[slug]', 'aldric-vane')).toBe('w/x/map?entry=aldric-vane');
		expect(on('/w/[universe]/e/[slug]/edit', 'aldric-vane')).toBe('w/x/map?entry=aldric-vane');
		expect(on('/w/[universe]/entries')).toBe('w/x/map');
	});

	it('links only to pages that exist', () => {
		for (const item of places) {
			const path = item.href('x').replace(/^w\/x/, 'w/[universe]');
			expect(existsSync(`${ROUTES}${path}/+page.svelte`), path).toBe(true);
		}
	});
});

describe('the rail', () => {
	const NODE = '/w/[universe]/works/[work]/[node]';
	const ENTRY = '/w/[universe]/e/[slug]';
	const LIST = '/w/[universe]/entries';

	it('starts closed on a writing surface and open elsewhere until the GM chooses', () => {
		expect(isRailOpen(null, ENTRY)).toBe(false);
		expect(isRailOpen(null, NODE)).toBe(false);
		expect(isRailOpen(null, '/w/[universe]/table')).toBe(false);
		expect(isRailOpen(null, LIST)).toBe(true);
		expect(isRailOpen(null, null)).toBe(true);
	});

	it('holds the choice everywhere once made', () => {
		expect(isRailOpen('open', ENTRY)).toBe(true);
		expect(isRailOpen('closed', LIST)).toBe(false);
	});

	it('reads back what it writes and nothing else', () => {
		const value = /canonry_rail=([^;]*)/.exec(railCookie('closed'))?.[1];
		expect(parseRailChoice(value)).toBe('closed');
		expect(parseRailChoice('wide')).toBeNull();
		expect(parseRailChoice(undefined)).toBeNull();
	});

	it('has a chord no other shortcut takes', () => {
		const chord = (id: string) => {
			const shortcut = SHORTCUTS.find((candidate) => candidate.id === id)!;
			return [...shortcut.modifiers, shortcut.key].join('+');
		};
		const others = SHORTCUTS.filter((shortcut) => shortcut.id !== 'rail');
		expect(others.map((shortcut) => chord(shortcut.id))).not.toContain(chord('rail'));
	});
});

describe('the quota warning', () => {
	const quota = {
		includedRemaining: 21,
		includedTotal: 200,
		warmRemaining: 50,
		warmTotal: 50,
		periodEnd: null
	};

	it('stays quiet above a tenth of the ceiling', () => {
		expect(nearlySpent(quota)).toEqual([]);
	});

	it('names each budget at a tenth or less', () => {
		expect(nearlySpent({ ...quota, includedRemaining: 20, warmRemaining: 0 })).toEqual([
			{ id: 'included', remaining: 20, total: 200 },
			{ id: 'warm', remaining: 0, total: 50 }
		]);
	});

	it('says nothing about a budget with no ceiling to spend', () => {
		expect(nearlySpent({ ...quota, warmRemaining: 0, warmTotal: 0 })).toEqual([]);
	});
});
