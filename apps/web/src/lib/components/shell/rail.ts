/**
 * The rail's two widths (decision RD7). It is open until the GM says otherwise, except on a
 * writing surface, where it starts closed; once the GM opens or closes it anywhere, that
 * choice holds everywhere. The choice lives in a cookie so the server renders the right
 * width and nothing flashes.
 */
export const RAIL_COOKIE = 'canonry_rail';

export type RailChoice = 'open' | 'closed';

/** The routes where writing happens. An entry is read and written on one page (RD9), so its
 * rail starts closed in both states and starting to write never moves the text. */
const WRITING_ROUTES: ReadonlySet<string> = new Set([
	'/w/[universe]/e/[slug]',
	'/w/[universe]/works/[work]/[node]'
]);

export function parseRailChoice(raw: string | null | undefined): RailChoice | null {
	return raw === 'open' || raw === 'closed' ? raw : null;
}

export function isRailOpen(choice: RailChoice | null, routeId: string | null): boolean {
	return choice ? choice === 'open' : !WRITING_ROUTES.has(routeId ?? '');
}

/** The `document.cookie` assignment that keeps a choice for a year. */
export function railCookie(choice: RailChoice): string {
	return `${RAIL_COOKIE}=${choice}; Path=/; Max-Age=31536000; SameSite=Lax`;
}
