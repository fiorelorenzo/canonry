/**
 * Issue #149 (A3 = C): the palette's entity lookup, "the same lookup the entry browser
 * uses" (`w/[universe]/+page.server.ts`'s own `?q=` handling) reached over a plain GET
 * so the palette can search as the GM types without a full page navigation. Name and
 * alias matching only - `searchEntitiesByNameOrAlias`'s instant lane, never the fast
 * (vector) lane `table/search/+server.ts` falls back to. Semantic search is explicitly
 * out of scope for this issue; reaching for that endpoint instead would pull it back in.
 *
 * A raw GET skips the layout's own `load`, so membership is re-checked here exactly like
 * every other endpoint under this universe (`ask/+server.ts`'s own comment on the
 * pattern) - the palette must never let a GM search a universe they cannot see.
 */
import { error } from '@sveltejs/kit';
import {
	findInText,
	findRulesPages,
	searchEntitiesByNameOrAlias,
	universeAccessBySlug
} from '@canonry/db';
import { MAX_SEARCH_CHARS } from '#lib/bounds.ts';
import { saysFromAStart, sentenceSaying } from '#lib/command/sentence.ts';
import { db } from '#lib/server/db.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, url, locals }) => {
	if (!locals.user) error(404, `no world called "${params.universe}"`);
	const conn = db();
	const access = await universeAccessBySlug(conn, params.universe, locals.user.id);
	if (!access) error(404, `no world called "${params.universe}"`);

	const q = url.searchParams.get('q')?.trim() ?? '';
	// `?text`: the one field, which has the names itself, asks for what the text says.
	if (url.searchParams.has('text')) {
		const words = q.slice(0, MAX_SEARCH_CHARS);
		const { entries, pages } = await findInText(conn, access.universe.id, words);
		const said = (text: string, body: string) => ({
			sentence: sentenceSaying(body, words),
			starts: saysFromAStart(text, words)
		});
		return Response.json({
			found: [
				...entries.map(({ body, ...entry }) => ({ ...entry, ...said(body, body) })),
				...pages.map(({ body, ...page }) => ({ ...page, ...said(`${page.title} ${body}`, body) }))
			]
		});
	}

	// LOR-2092: the world's rules pages too, by their words.
	const [hits, rules] = q
		? await Promise.all([
				searchEntitiesByNameOrAlias(conn, access.universe.id, q),
				findRulesPages(conn, access.universe.id, q.slice(0, MAX_SEARCH_CHARS))
			])
		: [[], []];

	return Response.json({ hits, rules });
};
