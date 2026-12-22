/**
 * The old first-run import address. There is one import now (LOR-1598): a world's own page,
 * or the first screen when no world is named.
 */
import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => {
	const universe = url.searchParams.get('universe');
	redirect(308, universe ? `/w/${encodeURIComponent(universe)}/import` : '/onboarding');
};
