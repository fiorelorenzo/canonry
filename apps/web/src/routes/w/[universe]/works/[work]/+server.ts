/**
 * A work's own page moved into the Campaign page, which shows its tree (LOR-1599).
 */
import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params }) => {
	redirect(308, `/w/${params.universe}/campaign?work=${encodeURIComponent(params.work)}`);
};
