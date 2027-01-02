/** LOR-2092, LOR-2287: a world's rules pages as Voci lists them, searched by their words. */
import { hasRulesPages, rulesPageList } from '@canonry/db';
import { MAX_SEARCH_CHARS } from '#lib/bounds.ts';
import { rulesPreview } from '#lib/components/rules/preview.ts';
import { provenance, rulesWorld } from '#lib/server/rules-pages.ts';

export interface RulesList {
	query: string;
	/** The world has no page at all, whatever was searched. */
	empty: boolean;
	pages: { id: string; title: string; line: string; from: string }[];
}

export async function rulesList(
	locals: App.Locals,
	universeSlug: string,
	asked: string
): Promise<RulesList> {
	const { conn, world } = await rulesWorld(locals, universeSlug);
	const query = asked.slice(0, MAX_SEARCH_CHARS).trim();
	const rows = await rulesPageList(conn, world.id, query);
	return {
		query,
		empty: rows.length === 0 && !(query && (await hasRulesPages(conn, world.id))),
		pages: rows.map((row) => ({
			id: row.id,
			title: row.title,
			line: rulesPreview(row.opening),
			from: provenance(locals.locale, row)
		}))
	};
}
