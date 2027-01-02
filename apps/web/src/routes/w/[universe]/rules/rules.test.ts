/**
 * LOR-2092: the screens of a world's rules pages, through their loads and actions: who gets
 * them, a page changed or deleted under an editor, deleting, searching, and what the palette
 * finds. Real Postgres. That a viewer is turned away before any of them is `viewer-gate.test.ts`.
 */
import { randomUUID } from 'node:crypto';
import { closeDb, createDb, createRulesPage, getRulesPage, inArray, type Db } from '@canonry/db';
import { universe, user } from '@canonry/db/schema';
import { MAX_RULES_PAGE_CHARS } from '@canonry/import';
import { isHttpError, isRedirect } from '@sveltejs/kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GET as paletteSearch } from '../palette-search/+server.js';
import { rulesList } from '#lib/server/rules-list.ts';
import { actions as createActions } from './new/+page.server.js';
import { actions as pageActions, load as show } from './[id]/+page.server.js';
import { actions as editActions, load as edit } from './[id]/edit/+page.server.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

let db: Db;
const owner = `rules-gm-${randomUUID()}`;
const stranger = `rules-other-${randomUUID()}`;
const worlds: string[] = [];

beforeAll(async () => {
	db = createDb(DATABASE_URL, { max: 2 });
	await db
		.insert(user)
		.values([owner, stranger].map((id) => ({ id, name: id, email: `${id}@canonry.invalid` })));
});

afterAll(async () => {
	await db.delete(universe).where(inArray(universe.id, worlds));
	await db.delete(user).where(inArray(user.id, [owner, stranger]));
	await closeDb(db);
});

async function world() {
	const slug = `rules-ui-${randomUUID()}`;
	const [row] = await db
		.insert(universe)
		.values({ ownerUserId: owner, name: 'Rules', slug, kind: 'homebrew' })
		.returning();
	worlds.push(row!.id);
	const page = await createRulesPage(db, {
		universeId: row!.id,
		title: 'Harbour prices',
		body: '| Rope | 8 sp |\n|---|---|\n| Lantern | 45 sp |\n',
		origin: 'import',
		sourceSystem: 'obsidian',
		externalId: 'rules/Price list.md'
	});
	return { slug, id: row!.id, page };
}

const locals = (userId: string) => ({ user: { id: userId }, locale: 'en' }) as App.Locals;

function event(
	slug: string,
	{
		id,
		userId = owner,
		form,
		q
	}: {
		id?: string;
		userId?: string;
		form?: Record<string, string>;
		q?: string;
	} = {}
) {
	const url = new URL(`http://canonry.test/w/${slug}/rules`);
	if (q !== undefined) url.searchParams.set('q', q);
	const body = new FormData();
	for (const [name, value] of Object.entries(form ?? {})) body.set(name, value);
	return {
		params: { universe: slug, id: id ?? '' },
		locals: locals(userId),
		url,
		request: new Request(url, form ? { method: 'POST', body } : {})
	} as never;
}

/** What a load or an action answered, a redirect and an error as their status. */
async function answer(run: () => unknown) {
	try {
		return (await run()) as { status?: number; data?: Record<string, unknown> };
	} catch (err) {
		if (isRedirect(err)) return { status: err.status, location: err.location };
		if (isHttpError(err)) return { status: err.status };
		throw err;
	}
}

describe('who gets a world’s rules pages', () => {
	it('gives a stranger the same 404 on every one, and writes nothing', async () => {
		const { slug, id, page } = await world();
		const as = { id: page.id, userId: stranger };
		const form = { title: 'Mine', body: 'x', version: page.updatedAt.toISOString() };
		for (const run of [
			() => rulesList(locals(as.userId), slug, ''),
			() => show(event(slug, as)),
			() => edit(event(slug, as)),
			() => createActions.default!(event(slug, { userId: stranger, form })),
			() => editActions.default!(event(slug, { ...as, form })),
			() => pageActions.delete!(event(slug, { ...as, form })),
			() => paletteSearch(event(slug, { ...as, q: 'rope' }))
		]) {
			expect(await answer(run)).toEqual({ status: 404 });
		}
		expect((await getRulesPage(db, id, page.id))?.title).toBe('Harbour prices');
	});

	it('has no page of another world, and none by a name that is not an id', async () => {
		const here = await world();
		const there = await world();
		for (const id of [there.page.id, 'new-page']) {
			expect(await answer(() => show(event(here.slug, { id })))).toEqual({ status: 404 });
		}
	});
});

describe('the list', () => {
	it('gives each page its line and where it came from, and searches its words', async () => {
		const { slug, id } = await world();
		await createRulesPage(db, {
			universeId: id,
			title: 'Resting',
			body: '## Long rest\n\nOnly in a **safe** place.',
			origin: 'gm'
		});

		const all = await answer(() => rulesList(locals(owner), slug, ''));
		expect(all).toMatchObject({
			empty: false,
			pages: [
				{ title: 'Harbour prices', from: 'From Price list.md', line: 'Rope 8 sp Lantern 45 sp' },
				{ title: 'Resting', from: 'Written by you', line: 'Only in a safe place.' }
			]
		});
		expect(await answer(() => rulesList(locals(owner), slug, 'lantern'))).toMatchObject({
			pages: [{ title: 'Harbour prices' }]
		});
		expect(await answer(() => rulesList(locals(owner), slug, 'dragon'))).toMatchObject({
			empty: false,
			pages: []
		});
	});

	it('is empty only when the world has no page, whatever was searched', async () => {
		const { slug, id, page } = await world();
		await answer(() =>
			pageActions.delete!(
				event(slug, { id: page.id, form: { version: page.updatedAt.toISOString() } })
			)
		);
		expect(await getRulesPage(db, id, page.id)).toBeNull();
		expect(await answer(() => rulesList(locals(owner), slug, 'rope'))).toMatchObject({
			empty: true,
			pages: []
		});
	});

	it('is what the palette finds too', async () => {
		const { slug, page } = await world();
		const response = (await paletteSearch(event(slug, { q: 'rope' }))) as Response;
		expect(await response.json()).toEqual({
			hits: [],
			rules: [{ id: page.id, title: 'Harbour prices' }]
		});
	});
});

describe('writing a page', () => {
	it('keeps what was typed with plain line ends and one line of title', async () => {
		const { slug, id } = await world();
		const made = await answer(() =>
			createActions.default!(
				event(slug, { form: { title: '  House \n rules ', body: 'one\r\ntwo' } })
			)
		);
		expect(made).toMatchObject({ status: 303 });
		const pageId = (made as { location: string }).location.split('/').at(-1)!;
		expect(await getRulesPage(db, id, pageId)).toMatchObject({
			title: 'House rules',
			body: 'one\ntwo',
			origin: 'gm'
		});
	});

	it('refuses a page with no title or past its size', async () => {
		const { slug } = await world();
		for (const form of [
			{ title: ' ', body: 'x' },
			{ title: 'Long', body: 'x'.repeat(MAX_RULES_PAGE_CHARS + 1) }
		]) {
			expect(await answer(() => createActions.default!(event(slug, { form })))).toMatchObject({
				status: 400,
				data: { body: form.body }
			});
		}
	});

	it('writes over a page changed since it was opened only when told to', async () => {
		const { slug, id, page } = await world();
		const opened = page.updatedAt.toISOString();
		const save = (body: string, more: Record<string, string> = {}) =>
			answer(() =>
				editActions.default!(
					event(slug, {
						id: page.id,
						form: { title: page.title, body, version: opened, ...more }
					})
				)
			);

		expect(await save('theirs')).toMatchObject({ status: 303 });
		const refused = await save('mine');
		expect(refused).toMatchObject({
			status: 409,
			data: { body: 'mine', version: opened, conflict: { body: 'theirs' } }
		});
		expect((await getRulesPage(db, id, page.id))?.body).toBe('theirs');

		const { version } = (refused as { data: { conflict: { version: string } } }).data.conflict;
		expect(await save('mine', { over: version })).toMatchObject({ status: 303 });
		expect((await getRulesPage(db, id, page.id))?.body).toBe('mine');
	});

	it('gives the text back when the page was deleted under the editor', async () => {
		const { slug, id, page } = await world();
		const form = { version: page.updatedAt.toISOString() };
		await answer(() => pageActions.delete!(event(slug, { id: page.id, form })));

		expect(
			await answer(() =>
				editActions.default!(
					event(slug, { id: page.id, form: { ...form, title: page.title, body: 'mine' } })
				)
			)
		).toMatchObject({ status: 404, data: { gone: true, body: 'mine' } });
		expect(await getRulesPage(db, id, page.id)).toBeNull();
	});
});

describe('deleting a page', () => {
	it('does not delete one changed since it was opened', async () => {
		const { slug, id, page } = await world();
		const opened = page.updatedAt.toISOString();
		await answer(() =>
			editActions.default!(
				event(slug, {
					id: page.id,
					form: { title: page.title, body: 'theirs', version: opened }
				})
			)
		);

		expect(
			await answer(() =>
				pageActions.delete!(event(slug, { id: page.id, form: { version: opened } }))
			)
		).toMatchObject({ status: 409 });
		const now = (await getRulesPage(db, id, page.id))!;

		const version = now.updatedAt.toISOString();
		expect(
			await answer(() => pageActions.delete!(event(slug, { id: page.id, form: { version } })))
		).toEqual({ status: 303, location: `/w/${slug}/entries?view=rules` });
		expect(await getRulesPage(db, id, page.id)).toBeNull();
	});
});
