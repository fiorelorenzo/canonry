/**
 * The rail's two widths (decision RD7). It is open until the GM says otherwise, except on a
 * writing surface and at the table, where it starts closed; once the GM opens or closes it anywhere, that
 * choice holds everywhere. The choice is kept on the account (LOR-1682) and in a cookie, and
 * the server renders the right width from either, so nothing flashes.
 */
export const RAIL_COOKIE = 'canonry_rail';

export type RailChoice = 'open' | 'closed';

/** The routes that want the width: writing, and playing on a tablet. An entry is read and written
 * on one page (RD9), so its rail starts closed in both states and starting to write never moves
 * the text. */
const CLOSED_FIRST: ReadonlySet<string> = new Set([
	'/w/[universe]/e/[slug]',
	'/w/[universe]/works/[work]/[node]',
	'/w/[universe]/table'
]);

export function parseRailChoice(raw: string | null | undefined): RailChoice | null {
	return raw === 'open' || raw === 'closed' ? raw : null;
}

export function isRailOpen(choice: RailChoice | null, routeId: string | null): boolean {
	return choice ? choice === 'open' : !CLOSED_FIRST.has(routeId ?? '');
}

/** The `document.cookie` assignment that keeps a choice for a year. */
export function railCookie(choice: RailChoice): string {
	return `${RAIL_COOKIE}=${choice}; Path=/; Max-Age=31536000; SameSite=Lax`;
}
