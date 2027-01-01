/**
 * #83's detail page: a genuinely separate render from the GM's `/w/[universe]/e/[slug]`,
 * built entirely from `loadPublicEntryPage`'s already-filtered shape. An entity that does not
 * exist, or is `gm_only`, 404s with the same message either way - neither response tells a
 * player which of the two happened (guardrail 6, defense in depth: even the error text
 * carries no signal beyond the slug the requester already typed).
 */
import { error, redirect } from '@sveltejs/kit';
import { db } from '#lib/server/db.ts';
import { loadPublicEntryPage } from '#lib/server/players.ts';
import type { PageServerLoad } from './$types';

// L1 (#198): the locale comes from `parent()` rather than from `locals`, even though both
// hold the same value. `leak.test.ts` calls this `load` with a cast event providing exactly
// `params` and `parent`, deliberately, so that a route which starts reading more of the event
// gets noticed rather than silently permitted, and it caught this. Reading the locale from
// the parent data this loader already awaits keeps that contract, and it is the better answer
// anyway: the wiki's language is decided once for the whole render, in the root layout, not
// re-derived per route.
export const load: PageServerLoad = async ({ params, parent }) => {
	const { universe, locale } = await parent();
	const result = await loadPublicEntryPage(db(), universe.id, universe.slug, params.slug, locale);
	if (!result) error(404, `No entry named "${params.slug}"`);
	// An old address, or another name beside the same id, goes to the one made from what they read.
	if (result.address !== params.slug) redirect(307, `/p/${universe.slug}/${result.address}`);
	return result;
};
