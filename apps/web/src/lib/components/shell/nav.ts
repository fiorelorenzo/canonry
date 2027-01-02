/**
 * The places of the app (LOR-2287, over RD7): the world's pages in one list with no headings, what
 * waits on the GM above it while anything does, and the world's settings in the account menu. The
 * rail, the phone and the palette all read this; the visible name of each is `universe.nav[id]` in
 * the catalogue.
 *
 * Deciding is `/proposals`. `/table` is the desk a session is played at, a page of the sessions.
 */
export type NavId =
	'decide' | 'home' | 'entries' | 'map' | 'sessions' | 'players' | 'settings' | 'import';

export interface NavItem {
	id: NavId;
	href: (universeSlug: string) => `w/${string}`;
}

export const DECIDE_ITEM: NavItem = { id: 'decide', href: (slug) => `w/${slug}/proposals` };

export const NAV_PLACES: readonly NavItem[] = [
	{ id: 'home', href: (slug) => `w/${slug}` },
	{ id: 'entries', href: (slug) => `w/${slug}/entries` },
	{ id: 'map', href: (slug) => `w/${slug}/map` },
	{ id: 'sessions', href: (slug) => `w/${slug}/sessions` },
	{ id: 'players', href: (slug) => `w/${slug}/players` }
];

export const SETTINGS_ITEM: NavItem = { id: 'settings', href: (slug) => `w/${slug}/settings` };

/** Not a place of its own: bringing notes in starts from "Nuovo", Voci and the world's settings. */
export const IMPORT_ITEM: NavItem = { id: 'import', href: (slug) => `w/${slug}/import` };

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
const COUNTED_BY_PAGE: Record<string, true> = {
	'/w/[universe]': true,
	'/w/[universe]/proposals': true
};

/** What the rail and the phone's bar put beside `decide`: one count per screen, so nothing
 * where the page already says it. A page that was loaded with nothing waiting says nothing, so
 * what arrived since is counted here; the queue counts for itself as it goes. */
export function navPending(routeId: string | null, pending: number, loaded: number): number {
	if (!routeId || !COUNTED_BY_PAGE[routeId]) return pending;
	return routeId === '/w/[universe]/proposals' || loaded > 0 ? 0 : pending;
}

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

/** The sections of a world by the first segment of their routes. An entry, an import and the
 * rules pages are pages of the entries; the desk, a recap and a campaign's scenes are pages of the
 * sessions. */
const WORLD_SECTIONS: Record<string, NavId> = {
	proposals: 'decide',
	entries: 'entries',
	e: 'entries',
	import: 'entries',
	rules: 'entries',
	map: 'map',
	sessions: 'sessions',
	works: 'sessions',
	table: 'sessions',
	recap: 'sessions',
	players: 'players',
	settings: 'settings'
};

/** The place a route belongs to, which the rail and the phone's bar paint on the place itself
 * and on every page inside it. An entry that is a session (`session`) is a page of the sessions.
 * `null` where no place holds the page. */
export function currentPlace(
	routeId: string | null,
	session = false
): NavId | AccountNavItem['id'] | null {
	if (!routeId) return null;
	const [, root, , section] = routeId.split('/');
	if (session && section === 'e') return 'sessions';
	if (root === 'w') return section === undefined ? 'home' : (WORLD_SECTIONS[section] ?? null);
	if (root === '' || root === 'onboarding') return 'universes';
	if (root === 'settings') return 'account';
	return root === 'docs' ? 'docs' : null;
}
