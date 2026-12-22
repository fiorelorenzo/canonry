/**
 * LOR-1603: the catalogue lives in the world's settings (RD13). This keeps old bookmarks and
 * links working, query string and all.
 */
import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params, url }) => {
	redirect(308, `/w/${params.universe}/settings/relations${url.search}`);
};
