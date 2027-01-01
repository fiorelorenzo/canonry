/**
 * The places of the app (decision RD7): one to decide, one to write, one to play, with the
 * world's settings at the foot beside the account. The rail, the phone and the palette all
 * read this; the visible name of each is `universe.nav[id]` in the catalogue.
 *
 * Deciding is `/proposals`, the campaign is `/campaign`, play is `/table`.
 */
export type NavId =
	| 'decide'
	| 'home'
	| 'entries'
	| 'map'
	| 'rules'
	| 'campaign'
	| 'table'
	| 'players'
	| 'settings'
	| 'import';

export interface NavItem {
	id: NavId;
	href: (universeSlug: string) => `w/${string}`;
}

export interface NavGroup {
	id: 'decide' | 'world' | 'play';
	items: readonly NavItem[];
}

const DECIDE: NavItem = { id: 'decide', href: (slug) => `w/${slug}/proposals` };
const HOME: NavItem = { id: 'home', href: (slug) => `w/${slug}` };
const ENTRIES: NavItem = { id: 'entries', href: (slug) => `w/${slug}/entries` };
const MAP: NavItem = { id: 'map', href: (slug) => `w/${slug}/map` };
const RULES: NavItem = { id: 'rules', href: (slug) => `w/${slug}/rules` };
const CAMPAIGN: NavItem = { id: 'campaign', href: (slug) => `w/${slug}/campaign` };
const TABLE: NavItem = { id: 'table', href: (slug) => `w/${slug}/table` };
const PLAYERS: NavItem = { id: 'players', href: (slug) => `w/${slug}/players` };

export const NAV_GROUPS: readonly NavGroup[] = [
	{ id: 'decide', items: [DECIDE] },
	{ id: 'world', items: [HOME, ENTRIES, MAP, RULES] },
	{ id: 'play', items: [CAMPAIGN, TABLE, PLAYERS] }
];

/**
 * Where a place leads from the page the GM is on. The map opens centred on the entry they came
 * from (RD14).
 */
export function placeHref(
	item: NavItem,
	universeSlug: string,
	page: { route: { id: string | null }; params: Record<string, string> }
): `w/${string}` {
	const href = item.href(universeSlug);
	const entry = page.route.id?.startsWith('/w/[universe]/e/[slug]') ? page.params.slug : undefined;
	return item.id === 'map' && entry ? `${href}?entry=${encodeURIComponent(entry)}` : href;
}

/** The pages that say how many things wait, each in its own words. */
const COUNTED_BY_PAGE = new Set([
	'/w/[universe]',
	'/w/[universe]/proposals',
	'/w/[universe]/campaign'
]);

/** What the rail and the phone's bar put beside `decide`: one count per screen, so nothing
 * where the page already says it. A page that was loaded with nothing waiting says nothing, so
 * what arrived since is counted here; the queue counts for itself as it goes. */
export function navPending(routeId: string | null, pending: number, loaded: number): number {
	if (!routeId || !COUNTED_BY_PAGE.has(routeId)) return pending;
	return routeId === '/w/[universe]/proposals' || loaded > 0 ? 0 : pending;
}

export const SETTINGS_ITEM: NavItem = { id: 'settings', href: (slug) => `w/${slug}/settings` };

/** Not a place of its own: bringing notes in starts from Voci and the world's settings. */
export const IMPORT_ITEM: NavItem = { id: 'import', href: (slug) => `w/${slug}/import` };

/**
 * Issue #141, I3 = B: the places when no universe is selected. No counts, since none of them
 * are per-universe totals. The person's pages are `Account` (RD13); `Settings` is a world's.
 */
export interface AccountNavItem {
	id: 'universes' | 'account' | 'docs';
	href: '/' | '/settings/account' | '/docs';
}

export const ACCOUNT_NAV_ITEMS: readonly AccountNavItem[] = [
	{ id: 'universes', href: '/' },
	{ id: 'account', href: '/settings/account' },
	{ id: 'docs', href: '/docs' }
];

/** The sections of a world by the first segment of their routes. An entry and an import are
 * pages of the entries; a work is a page of the campaign. */
const WORLD_SECTIONS: Record<string, NavId> = {
	proposals: 'decide',
	entries: 'entries',
	e: 'entries',
	import: 'entries',
	map: 'map',
	rules: 'rules',
	campaign: 'campaign',
	works: 'campaign',
	table: 'table',
	players: 'players',
	settings: 'settings'
};

/** The place a route belongs to, which the rail and the phone's bar paint on the place itself
 * and on every page inside it. `null` where no place holds the page. */
export function currentPlace(routeId: string | null): NavId | AccountNavItem['id'] | null {
	if (!routeId) return null;
	const [, root, , section] = routeId.split('/');
	if (root === 'w') return section === undefined ? 'home' : (WORLD_SECTIONS[section] ?? null);
	if (root === '' || root === 'onboarding') return 'universes';
	if (root === 'settings') return 'account';
	return root === 'docs' ? 'docs' : null;
}
