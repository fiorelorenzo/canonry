import { db } from '#lib/server/db.ts';
import { loadPlayersSearch } from '#lib/server/players-known.ts';
import type { PageServerLoad } from './$types';

/** `?q=` is what the form posts without scripting; with it the page searches as one types. */
export const load: PageServerLoad = async ({ parent, url }) => {
	const { universe, locale } = await parent();
	return {
		...(await loadPlayersSearch(db(), universe.id, universe.slug, locale)),
		query: url.searchParams.get('q') ?? ''
	};
};
