/** A plan's page is the queue with the plan open (RD8). */
import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params }) => {
	redirect(303, `/w/${params.universe}/proposals?plan=${encodeURIComponent(params.plan)}`);
};
