import { linkMap } from '#lib/server/link-map.ts';
import { db } from '#lib/server/db.ts';
import type { MapViewName } from '#lib/map/live-map.ts';
import type { PageServerLoad } from './$types';

// The universe layout has already refused anybody who is not a member.
export const load: PageServerLoad = async ({ parent, url, locals, untrack }) => {
	const { current } = await parent();
	const asked = url.searchParams.get('entry');
	// Read without depending on it: changing the view loads nothing again.
	const view = untrack(() => url.searchParams.get('view'));
	return {
		asked,
		view: view === 'places' || view === 'links' ? (view as MapViewName) : null,
		map: await linkMap(db(), current.id, { center: asked, whole: false, locale: locals.locale })
	};
};
