/**
 * The rail's two widths (decision RD7, revised by B-row LOR-2266). It is open from 80rem and
 * closed below, and closed at the table, until the GM opens or closes it; from then on that
 * choice holds on every page, and no page ever moves it. The choice is kept on the account (LOR-1682) and in a cookie, and
 * before there is one the width is the stylesheet's (`rail-closed:` in `routes/layout.css`),
 * so the server's page is right at every width and nothing flashes.
 */
export const RAIL_COOKIE = 'canonry_rail';

export type RailChoice = 'open' | 'closed';

/** From this width the rail is open until the GM closes it. */
export const RAIL_WIDE = '(min-width: 80rem)';

export function parseRailChoice(raw: string | null | undefined): RailChoice | null {
	return raw === 'open' || raw === 'closed' ? raw : null;
}

/** What the rail does before a choice: the table starts closed (B201), since the players may
 * see that screen; everywhere else the stylesheet decides by width. */
export function railFor(chosen: RailChoice | null, atTable: boolean): RailChoice | null {
	return chosen ?? (atTable ? 'closed' : null);
}

/** Whether the rail stands open, for what only a script reads (the tooltips, `aria-expanded`
 * and the next toggle); what it looks like is CSS. */
export function isRailOpen(choice: RailChoice | null, wide: boolean): boolean {
	return choice ? choice === 'open' : wide;
}

/** The `document.cookie` assignment that keeps a choice for a year. */
export function railCookie(choice: RailChoice): string {
	return `${RAIL_COOKIE}=${choice}; Path=/; Max-Age=31536000; SameSite=Lax`;
}
