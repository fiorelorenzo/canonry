/** The address an import's progress had before it moved into its world (LOR-2259). */
import { redirect } from '@sveltejs/kit';
import { requireJobAccess } from '#lib/server/import-access.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, locals }) => {
	if (!locals.user) redirect(303, '/auth/sign-in');
	const { job, access } = await requireJobAccess(locals.user.id, params.job, locals.locale);
	redirect(308, `/w/${access.universe.slug}/import/${job.id}`);
};
