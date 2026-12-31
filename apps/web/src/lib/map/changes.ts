/** LOR-1274: what changes on the map between the session the GM was on and the one they are on. */
import { claimHoldsAt } from '@canonry/db/schema';
import type { DatedLink } from '@canonry/map';

export interface MapChanges {
	appeared: DatedLink[];
	disappeared: DatedLink[];
}

const pairOf = (link: DatedLink) => [link.a.slug, link.b.slug].sort().join(' ');

/** A derived link between two entries whose written link changed too says it twice over. */
function said(links: DatedLink[]): DatedLink[] {
	const written = new Set(links.filter((link) => link.style !== 'derived').map(pairOf));
	return links.filter((link) => link.style !== 'derived' || !written.has(pairOf(link)));
}

export function mapChanges(dated: DatedLink[], was: number, now: number): MapChanges {
	const holds = (link: DatedLink, session: number) =>
		claimHoldsAt({ validFrom: link.from, validTo: link.to }, session);
	return {
		appeared: said(dated.filter((link) => holds(link, now) && !holds(link, was))),
		disappeared: said(dated.filter((link) => holds(link, was) && !holds(link, now)))
	};
}
