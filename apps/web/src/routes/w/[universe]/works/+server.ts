/**
 * The list of works moved into the Campaign page (LOR-1599); old links lead there.
 */
import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params }) => {
	redirect(308, `/w/${params.universe}/campaign`);
};
