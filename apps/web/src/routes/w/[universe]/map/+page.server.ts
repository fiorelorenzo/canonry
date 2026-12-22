import { linkMap } from '#lib/server/link-map.ts';
import { db } from '#lib/server/db.ts';
import type { PageServerLoad } from './$types';

// The universe layout has already refused anybody who is not a member.
export const load: PageServerLoad = async ({ parent, url, locals }) => {
	const { current } = await parent();
	const asked = url.searchParams.get('entry');
	return {
		asked,
		map: await linkMap(db(), current.id, { center: asked, whole: false, locale: locals.locale })
	};
};
