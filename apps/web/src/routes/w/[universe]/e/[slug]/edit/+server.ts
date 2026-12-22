/** Writing happens on the entry's own page (RD9), so the old editor address leads there in
 * its writing state. */
import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params }) => {
	redirect(303, `${resolve(`w/${params.universe}/e/${params.slug}`)}?write`);
};
