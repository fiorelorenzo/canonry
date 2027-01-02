/** An entry opened from the table stays at the table (LOR-1796): the desk shows it. Old links land here. */
import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params }) => {
	redirect(307, `/w/${params.universe}/table?open=${encodeURIComponent(params.slug)}`);
};
