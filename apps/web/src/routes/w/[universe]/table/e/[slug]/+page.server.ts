/**
 * LOR-1796: an entry opened from the table. Its own address, so a reload or a shared link stays
 * here, and its own load, so none of the entry page's GM data is ever in it.
 */
import { error } from '@sveltejs/kit';
import { messages } from '#lib/i18n/index.ts';
import { db } from '#lib/server/db.ts';
import { tableEntry } from '../../_server/entry-view.js';
import { requireTableAccess } from '../../_server/guard.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const access = await requireTableAccess(event);
	const entry = await tableEntry(db(), {
		universeId: access.universe.id,
		entrySlug: event.params.slug,
		locale: event.locals.locale
	});
	if (!entry) {
		error(
			404,
			messages(event.locals.locale).entry.errors.entryNotFound(
				event.params.slug,
				access.universe.name
			)
		);
	}
	return { entry };
};
