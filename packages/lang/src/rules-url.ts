// The url a rules page's points are indexed under, and the only mark a search hit carries of being
// one: what is not the GM's to read is told apart by it (LOR-2090).

export const RULES_PAGE_URL_PREFIX = 'canonry://rules/';

export const rulesPageUrl = (id: string): string => `${RULES_PAGE_URL_PREFIX}${id}`;

/** The page a url names, or null for any other url. */
export const rulesPageIdOfUrl = (url: string): string | null =>
	url.startsWith(RULES_PAGE_URL_PREFIX) ? url.slice(RULES_PAGE_URL_PREFIX.length) : null;
