/**
 * `/w/[universe]/entries`: the entry browser, decision O1 = C (#283), rebuilt as LOR-1597.
 *
 * Everything that narrows or orders the list is in the address (`parseBrowseParams`), and the
 * page is a real window over a counted total, so a world of thousands of entries costs one
 * page of rows. The preview beside the list is drawn from the same load: the rows of the page
 * carry their opening and their links, so moving the selection asks the server for nothing.
 *
 * `?view=rules` lists the world's rules pages instead (LOR-2287): they are no entries, and no
 * entry is listed with them.
 */
import { error } from '@sveltejs/kit';
import {
	countRulesPages,
	entityBrowserCounts,
	entityBrowserPage,
	entityCountsByType,
	entityNeighbours
} from '@canonry/db';
import { splitSecretBlocks } from '@canonry/lang';
import { db } from '#lib/server/db.ts';
import { KindCatalogue } from '#lib/kinds.ts';
import { PAGE_SIZE, pageWindow, parseBrowseParams } from '#lib/components/entries/browse-params.ts';
import { plainPreview } from '#lib/components/entries/plain-preview.ts';
import { rulesList } from '#lib/server/rules-list.ts';
import type { PageServerLoad } from './$types';

/** How many linked entries the preview names before it says how many more there are. */
const PREVIEW_LINKS = 6;

/** Which kinds of block the players never see the body holds. */
function hidden(body: string): { secret: boolean; gmnote: boolean } {
	const kinds = new Set(splitSecretBlocks(body).map((segment) => segment.kind));
	return { secret: kinds.has('secret'), gmnote: kinds.has('gmnote') };
}

export const load: PageServerLoad = async ({ parent, url, locals }) => {
	const { current, kinds: kindViews } = await parent();
	if (!locals.user) error(404, `no world called "${current.slug}"`);
	const database = db();

	// The layout already loaded the universe's kinds; the page reads them back out of its
	// own parent data rather than asking the database a second time.
	const kinds = new KindCatalogue(kindViews, locals.locale);
	const params = parseBrowseParams(url.searchParams, kinds);

	const query = {
		type: params.type ?? undefined,
		query: params.query,
		revealed: params.revealed === null ? undefined : params.revealed === 'yes',
		waiting: params.waiting,
		unlinked: params.unlinked,
		sort: params.sort,
		locale: locals.locale,
		direction: params.direction,
		limit: PAGE_SIZE
	};
	const rules =
		url.searchParams.get('view') === 'rules'
			? await rulesList(locals, current.slug, url.searchParams.get('q') ?? '')
			: null;
	const [exactCounts, filterCounts, rulesCount, first] = await Promise.all([
		entityCountsByType(database, current.id),
		entityBrowserCounts(database, current.id),
		countRulesPages(database, current.id),
		rules
			? { rows: [], total: 0 }
			: entityBrowserPage(database, current.id, {
					...query,
					offset: (params.page - 1) * PAGE_SIZE
				})
	]);
	// Read the page as asked, then clamp: `pageWindow` needs the total to clamp against, and
	// the total arrives with the rows. The second read only happens for a page that did not
	// exist (a `?page=99` typed by hand, or a filter that shrank the result under the page).
	let result = first;
	let window = pageWindow(result.total, params.page);
	if (window.page !== params.page) {
		result = await entityBrowserPage(database, current.id, { ...query, offset: window.offset });
		window = pageWindow(result.total, window.page);
	}
	const neighbours = await entityNeighbours(
		database,
		result.rows.map((row) => row.id),
		PREVIEW_LINKS
	);

	return {
		rules,
		rulesCount,
		rows: result.rows.map((row) => ({
			id: row.id,
			name: row.name,
			type: row.type,
			slug: row.slug,
			preview: plainPreview(row.body),
			holds: hidden(row.body),
			updatedAt: row.updatedAt,
			relationCount: row.relationCount,
			factCount: row.factCount,
			revealed: row.revealed,
			waitingCount: row.waitingCount,
			linked: neighbours.get(row.id)?.entries ?? [],
			linkedTotal: neighbours.get(row.id)?.total ?? 0
		})),
		// Each kind with the kinds below it rolled in, because the chip for a kind filters by it
		// and everything under it (LOR-1230).
		counts: kinds.rollUp(exactCounts),
		filterCounts,
		matchedCount: result.total,
		params,
		window
	};
};
