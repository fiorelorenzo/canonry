/**
 * LOR-1232: the GM sets each alias of an entry and the language it is in, from the entry page
 * (`?/setAliases`). A language is a token the editor offers (an interface locale) or none; what
 * the GM could not have picked is refused whole in the GM's language and writes nothing, a viewer
 * is refused, and the entry page's loader carries the list the editor starts from.
 */
import { randomUUID } from 'node:crypto';
import { closeDb, createDb, eq, type Db } from '@canonry/db';
import {
	entity,
	revision,
	SHIPPED_ENTITY_KIND_ID,
	universe,
	universeMember,
	user
} from '@canonry/db/schema';
import { isHttpError } from '@sveltejs/kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { actions, load } from './+page.server.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

const unique = (prefix: string) => `${prefix}-${randomUUID().slice(0, 8)}`;

type Failure = { status: number; data: { aliasesError?: string } };

describe('editing an entry’s aliases from the entry page (LOR-1232)', () => {
	let db: Db;
	let gm: App.Locals;
	let italianGm: App.Locals;
	let viewer: App.Locals;
	let ids: string[];
	let universeId: string;
	let universeSlug: string;
	let inn: { id: string; slug: string };

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 3 });
		const mk = async (label: string, locale: 'en' | 'it') => {
			const id = unique(label);
			await db.insert(user).values({ id, name: label, email: `${id}@example.test` });
			return { id, locals: { user: { id }, locale } as App.Locals };
		};
		const g = await mk('alias-gm', 'en');
		const i = await mk('alias-gm-it', 'it');
		const v = await mk('alias-viewer', 'en');
		ids = [g.id, i.id, v.id];
		gm = g.locals;
		italianGm = i.locals;
		viewer = v.locals;
		universeSlug = unique('alias-edit');
		const [uni] = await db
			.insert(universe)
			.values({ ownerUserId: g.id, name: 'Alias Edit', slug: universeSlug, kind: 'homebrew' })
			.returning();
		universeId = uni!.id;
		await db.insert(universeMember).values([
			{ universeId, userId: g.id, role: 'owner' },
			{ universeId, userId: i.id, role: 'editor' },
			{ universeId, userId: v.id, role: 'viewer' }
		]);
		const [row] = await db
			.insert(entity)
			.values({
				universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.place,
				name: 'The Gilded Rat',
				slug: unique('gilded-rat'),
				aliases: [{ text: 'Gilded Rat Tavern', language: 'en' }],
				body: 'An inn.'
			})
			.returning();
		inn = { id: row!.id, slug: row!.slug };
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
		for (const id of ids) await db.delete(user).where(eq(user.id, id));
		await closeDb(db);
	});

	const post = async (locals: App.Locals, aliases: unknown) => {
		const body = new FormData();
		body.append('aliases', typeof aliases === 'string' ? aliases : JSON.stringify(aliases));
		return await actions.setAliases!({
			request: new Request('http://localhost/x', { method: 'POST', body }),
			params: { universe: universeSlug, slug: inn.slug },
			locals
		} as Parameters<NonNullable<typeof actions.setAliases>>[0]);
	};
	const stored = async () => {
		const [row] = await db.select().from(entity).where(eq(entity.id, inn.id));
		return row!.aliases;
	};

	it('carries the aliases with their languages to the editor, and whether this member may edit them', async () => {
		const data = (await load({
			params: { universe: universeSlug, slug: inn.slug },
			locals: gm
		} as Parameters<typeof load>[0])) as unknown as {
			entity: { aliases: unknown; language: string | null };
			canWriteAliases: boolean;
		};
		expect(data.entity.aliases).toEqual([{ text: 'Gilded Rat Tavern', language: 'en' }]);
		expect(data.canWriteAliases).toBe(true);
		const asViewer = (await load({
			params: { universe: universeSlug, slug: inn.slug },
			locals: viewer
		} as Parameters<typeof load>[0])) as unknown as { canWriteAliases: boolean };
		expect(asViewer.canWriteAliases).toBe(false);
	});

	it('stores the list as the GM set it, an Italian and an English alias, with a revision', async () => {
		const result = await post(gm, [
			{ text: 'Gilded Rat Tavern', language: 'en' },
			{ text: '  Il Ratto Dorato ', language: 'it' },
			{ text: 'the Rat', language: null }
		]);

		expect(result).toEqual({ aliasesSaved: true });
		expect(await stored()).toEqual([
			{ text: 'Gilded Rat Tavern', language: 'en' },
			{ text: 'Il Ratto Dorato', language: 'it' },
			{ text: 'the Rat', language: null }
		]);
		const revisions = await db.select().from(revision).where(eq(revision.entityId, inn.id));
		expect(revisions).toHaveLength(1);
		expect(revisions[0]?.aliases).toEqual(await stored());
	});

	it('removes an alias that is no longer in the list', async () => {
		await post(gm, [{ text: 'Il Ratto Dorato', language: 'it' }]);
		expect(await stored()).toEqual([{ text: 'Il Ratto Dorato', language: 'it' }]);
	});

	it.each([
		['text that is not JSON', 'not json'],
		['an object where a list belongs', { text: 'x', language: null }],
		['an alias with no text', [{ language: 'en' }]],
		['a language that is not a string', [{ text: 'x', language: 3 }]]
	])('refuses %s whole, in the GM’s language, and writes nothing', async (_label, aliases) => {
		const before = await stored();
		const failure = (await post(gm, aliases)) as unknown as Failure;
		expect(failure.status).toBe(400);
		expect(failure.data.aliasesError).toBe('The aliases could not be read');
		const italian = (await post(italianGm, aliases)) as unknown as Failure;
		expect(italian.data.aliasesError).toBe('Non è stato possibile leggere gli alias');
		expect(await stored()).toEqual(before);
	});

	it('keeps a valid subtag the editor does not offer, and refuses what is not a subtag, naming it', async () => {
		const kept = await post(gm, [
			{ text: 'Il Ratto Dorato', language: 'it' },
			{ text: 'Le Rat Doré', language: 'fr' }
		]);
		expect(kept).toEqual({ aliasesSaved: true });
		expect(await stored()).toEqual([
			{ text: 'Il Ratto Dorato', language: 'it' },
			{ text: 'Le Rat Doré', language: 'fr' }
		]);

		const before = await stored();
		const failure = (await post(gm, [
			{ text: 'Il Ratto Dorato', language: 'it' },
			{ text: 'The Rat', language: 'italian' }
		])) as unknown as Failure;
		expect(failure.status).toBe(400);
		expect(failure.data.aliasesError).toBe('Unknown language "italian"');
		expect(await stored()).toEqual(before);
	});

	it('writes no revision for a save that changes nothing', async () => {
		await post(gm, [{ text: 'Il Ratto Dorato', language: 'it' }]);
		const count = async () =>
			(await db.select().from(revision).where(eq(revision.entityId, inn.id))).length;
		const before = await count();
		await post(gm, [{ text: ' Il Ratto Dorato ', language: 'it' }]);
		expect(await count()).toBe(before);
	});

	it('refuses a viewer', async () => {
		const before = await stored();
		await expect(post(viewer, [{ text: 'x', language: null }])).rejects.toSatisfy((err) =>
			isHttpError(err, 403)
		);
		expect(await stored()).toEqual(before);
	});
});
