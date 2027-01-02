/**
 * The Campaign page is the Sessions page (LOR-2287); old links lead there, with the campaign
 * they named.
 */
import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params, url }) => {
	redirect(308, `/w/${params.universe}/sessions${url.search}`);
};
