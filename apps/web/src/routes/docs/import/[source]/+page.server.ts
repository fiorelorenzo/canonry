/**
 * One route serves all seven import guides (#110): the chrome is identical, only
 * the content in `importGuides.ts` differs per source, so this looks the content up
 * by slug, in the reader's language, instead of shipping seven near-identical
 * `+page.svelte` files.
 */
import { error } from '@sveltejs/kit';
import { importGuides } from '#lib/components/docs/guidesFor.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, parent }) => {
	const { locale } = await parent();
	const guide = importGuides(locale).find((candidate) => candidate.slug === params.source);
	if (!guide) error(404, `No import guide for "${params.source}"`);
	return { guide };
};
