/** An import's review is the queue with the import open (RD8). */
import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params }) => {
	redirect(303, `/w/${params.universe}/proposals?import=${encodeURIComponent(params.job)}`);
};
