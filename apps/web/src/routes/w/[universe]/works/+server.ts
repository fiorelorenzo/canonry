/** The list of works is on the Sessions page (LOR-1599, LOR-2287); old links lead there. */
import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params }) => {
	redirect(308, `/w/${params.universe}/sessions`);
};
