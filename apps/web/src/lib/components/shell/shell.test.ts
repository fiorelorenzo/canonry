import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { appCommands } from '#lib/command/world-commands.ts';
import { messages } from '#lib/i18n/index.ts';
import { SHORTCUTS } from '#lib/keys.ts';
import {
	ACCOUNT_NAV_ITEMS,
	DECIDE_ITEM,
	IMPORT_ITEM,
	NAV_PLACES,
	SETTINGS_ITEM,
	currentPlace,
	placeHref
} from './nav.ts';
import { nearlySpent } from './quota.ts';
import { isRailOpen, parseRailChoice, railCookie, railFor } from './rail.ts';

const ROUTES = fileURLToPath(new URL('../../../routes/', import.meta.url));

describe('the places of the app (RD7, LOR-2287)', () => {
	const places = [DECIDE_ITEM, ...NAV_PLACES, SETTINGS_ITEM, IMPORT_ITEM];

	it('names no place twice, and the palette reaches none twice', () => {
		expect(new Set(places.map((item) => item.href('x'))).size).toBe(places.length);
		const hrefs = appCommands('x', 'it').flatMap((command) => command.href ?? []);
		expect(hrefs.filter((href, at) => hrefs.indexOf(href) !== at)).toEqual([]);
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

describe('the places without a world', () => {
	it('calls the person’s pages Account and opens them, once', () => {
		for (const locale of ['en', 'it'] as const) {
			const actions = appCommands(null, locale);
			const hrefs = actions.flatMap((action) => action.href ?? []);
			expect(new Set(hrefs).size).toBe(hrefs.length);
		}
		const account = ACCOUNT_NAV_ITEMS.find((item) => item.href === '/settings/account')!;
		expect(messages('en').shell.sidebar.accountNav[account.id]).toBe('Account');
		expect(messages('it').shell.sidebar.accountNav[account.id]).toBe('Account');
	});
});

describe('the place a page belongs to', () => {
	it('is the rail’s place on every page inside it', () => {
		const world = (path: string) => currentPlace(`/w/[universe]${path}`);
		expect(world('')).toBe('home');
		expect(world('/entries/new')).toBe('entries');
		expect(world('/e/[slug]/history')).toBe('entries');
		expect(world('/rules/[id]/edit')).toBe('entries');
		expect(world('/works/[work]/[node]')).toBe('sessions');
		expect(world('/table')).toBe('sessions');
		expect(world('/recap/[id]')).toBe('sessions');
		expect(currentPlace('/w/[universe]/e/[slug]/edit', true)).toBe('sessions');
		expect(world('/players/reveal/[slug]')).toBe('players');
		expect(world('/settings/kinds')).toBe('settings');
		expect(world('/ask')).toBeNull();
	});

	it('is the account’s place without a world', () => {
		expect(currentPlace('/')).toBe('universes');
		expect(currentPlace('/onboarding/import/[job]')).toBe('universes');
		expect(currentPlace('/settings/billing')).toBe('account');
		expect(currentPlace('/docs/import/[source]')).toBe('docs');
		expect(currentPlace('/privacy')).toBeNull();
		expect(currentPlace(null)).toBeNull();
	});
});

describe('the rail', () => {
	it('is open on a wide screen and closed on a narrower one until the GM chooses', () => {
		expect(isRailOpen(null, true)).toBe(true);
		expect(isRailOpen(null, false)).toBe(false);
	});

	it('holds the choice at every width once made', () => {
		expect(isRailOpen('open', false)).toBe(true);
		expect(isRailOpen('closed', true)).toBe(false);
	});

	it('starts closed at the table, where the players may look, unless the GM chose', () => {
		expect(railFor(null, true)).toBe('closed');
		expect(railFor('open', true)).toBe('open');
		expect(railFor(null, false)).toBeNull();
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
		remaining: 21,
		bought: 0,
		includedRemaining: 21,
		includedTotal: 200,
		warmRemaining: 50,
		warmTotal: 50,
		renewal: null,
		held: 0,
		heldImport: false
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
