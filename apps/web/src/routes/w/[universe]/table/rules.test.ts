/**
 * LOR-2092: a rules page at the table, a screen the players may see. A search names it and
 * quotes nothing of it, its view opens on the title alone, and the text comes with a press.
 */
import { randomUUID } from 'node:crypto';
import { closeDb, createDb, createRulesPage, eq, type Db } from '@canonry/db';
import { universe, user } from '@canonry/db/schema';
import { isHttpError } from '@sveltejs/kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { load as view } from './rules/[id]/+page.server.js';
import { GET as text } from './rules/[id]/text/+server.js';
import { GET as search } from './search/+server.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

let db: Db;
const owner = `rules-table-${randomUUID()}`;
let universeId: string;
let slug: string;
let pageId: string;

beforeAll(async () => {
	db = createDb(DATABASE_URL, { max: 2 });
	await db.insert(user).values({ id: owner, name: 'GM', email: `${owner}@canonry.invalid` });
	slug = `rules-table-${randomUUID()}`;
	const [row] = await db
		.insert(universe)
		.values({ ownerUserId: owner, name: 'Rules', slug, kind: 'homebrew' })
		.returning();
	universeId = row!.id;
	({ id: pageId } = await createRulesPage(db, {
		universeId,
		title: 'Poisons',
		body: 'Whoever drinks nightshade rolls against Constitution.',
		origin: 'gm'
	}));
});

afterAll(async () => {
	await db.delete(universe).where(eq(universe.id, universeId));
	await db.delete(user).where(eq(user.id, owner));
	await closeDb(db);
});

function event(path: string, userId: string | null = owner) {
	const url = new URL(`http://canonry.test/w/${slug}/table/${path}`);
	return {
		params: { universe: slug, id: pageId },
		locals: { user: userId ? { id: userId } : null, locale: 'en' },
		url,
		request: new Request(url)
	} as never;
}

describe('a rules page at the table', () => {
	it('is found by its words and quoted nowhere', async () => {
		const response = (await search(event('search?q=nightshade'))) as Response;
		const found = await response.text();
		expect(JSON.parse(found)).toEqual({
			lane: 'instant',
			hits: [],
			rules: [{ id: pageId, title: 'Poisons' }]
		});
		expect(found).not.toContain('Constitution');
	});

	it('is not offered to a search narrowed to places', async () => {
		const response = (await search(event('search?q=nightshade&type=place'))) as Response;
		expect(await response.json()).toMatchObject({ rules: [] });
	});

	it('opens on its title, and gives its text to the press alone', async () => {
		expect(await view(event('rules/x'))).toEqual({
			rulesPage: { id: pageId, title: 'Poisons' }
		});
		const response = (await text(event('rules/x/text'))) as Response;
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(await response.json()).toEqual({
			body: 'Whoever drinks nightshade rolls against Constitution.'
		});
	});

	it('answers nobody signed out', async () => {
		for (const run of [view, text]) {
			await expect(Promise.resolve(run(event('rules/x', null)))).rejects.toSatisfy((err) =>
				isHttpError(err, 404)
			);
		}
	});
});
