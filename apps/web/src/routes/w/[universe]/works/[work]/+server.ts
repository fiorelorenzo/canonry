/** A work's own page is the Sessions page, which shows its tree (LOR-1599, LOR-2287). */
import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params }) => {
	redirect(308, `/w/${params.universe}/sessions?work=${encodeURIComponent(params.work)}`);
};
