/** `/w/[universe]/rules` (LOR-2092): a world's rules pages, searched by their words. */
import { hasRulesPages, rulesPageList } from '@canonry/db';
import { MAX_SEARCH_CHARS } from '#lib/bounds.ts';
import { rulesPreview } from '#lib/components/rules/preview.ts';
import { provenance, rulesWorld } from '#lib/server/rules-pages.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, url, locals }) => {
	const { conn, world } = await rulesWorld(locals, params.universe);
	const query = (url.searchParams.get('q') ?? '').slice(0, MAX_SEARCH_CHARS).trim();
	const rows = await rulesPageList(conn, world.id, query);
	return {
		query,
		/** The world has no page at all, whatever was searched. */
		empty: rows.length === 0 && !(query && (await hasRulesPages(conn, world.id))),
		pages: rows.map((row) => ({
			id: row.id,
			title: row.title,
			line: rulesPreview(row.opening),
			from: provenance(locals.locale, row)
		}))
	};
};
