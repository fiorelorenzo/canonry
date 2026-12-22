/**
 * What a name being typed on the new entry page already means in this world (LOR-1597): the
 * entry that goes by it, and the kind a reading already asked about for it. Reads only.
 */
import { error, json } from '@sveltejs/kit';
import { entityByNameOrAlias, pendingReadingDraftNamed, universeAccessBySlug } from '@canonry/db';
import { db } from '#lib/server/db.ts';
import { newEntryName } from '../name.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, locals, url }) => {
	const database = db();
	const access = locals.user
		? await universeAccessBySlug(database, params.universe, locals.user.id)
		: null;
	if (!access) error(404, `no universe called "${params.universe}"`);

	const name = newEntryName(url.searchParams.get('name'));
	if (!name) return json({ existing: null, draft: null });
	const [existing, draft] = await Promise.all([
		entityByNameOrAlias(database, access.universe.id, name),
		pendingReadingDraftNamed(database, access.universe.id, name)
	]);
	return json({ existing, draft });
};
