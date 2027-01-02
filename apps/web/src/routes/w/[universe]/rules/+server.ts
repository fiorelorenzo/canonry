/** Rules pages are a filter of Voci (LOR-2287); old links lead there, with what they searched. */
import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params, url }) => {
	const query = url.searchParams.get('q');
	const search = query ? `&q=${encodeURIComponent(query)}` : '';
	redirect(308, `/w/${params.universe}/entries?view=rules${search}`);
};
