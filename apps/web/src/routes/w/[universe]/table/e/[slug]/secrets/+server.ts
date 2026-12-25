/** LOR-1796: what one press of "Show secrets" asks for, for this entry only. */
import { error } from '@sveltejs/kit';
import { messages } from '#lib/i18n/index.ts';
import { db } from '#lib/server/db.ts';
import { tableEntrySecrets } from '../../../_server/entry-view.js';
import { requireTableAccess } from '../../../_server/guard.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	const access = await requireTableAccess(event);
	const secrets = await tableEntrySecrets(db(), {
		universeId: access.universe.id,
		entrySlug: event.params.slug,
		locale: event.locals.locale
	});
	if (!secrets) {
		error(
			404,
			messages(event.locals.locale).entry.errors.entryNotFound(
				event.params.slug,
				access.universe.name
			)
		);
	}
	// Never kept by the browser: the next look asks again.
	return Response.json(secrets, { headers: { 'cache-control': 'no-store' } });
};
