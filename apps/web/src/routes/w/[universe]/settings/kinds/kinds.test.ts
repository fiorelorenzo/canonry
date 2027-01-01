/**
 * LOR-1230's acceptance, through the real route actions and a real Postgres: a GM adds a
 * kind under an existing one, and the entries of that kind are created, listed and filtered
 * the way a shipped kind's are. The db layer's own tests (`packages/db/test/entity-kinds
 * .test.ts`) pin the catalogue; what is pinned here is the three seams a GM actually
 * touches: the kinds page's action, the new entry page's action, and the entries
 * browser's filter chips and counts.
 */
import { randomUUID } from 'node:crypto';
import {
	closeDb,
	createDb,
	createProposalPlan,
	eq,
	listEntityKindsForUniverse,
	recordProposalDiff,
	type Db
} from '@canonry/db';
import { entity, universe, user } from '@canonry/db/schema';
import { isActionFailure, isRedirect } from '@sveltejs/kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { load as entriesLoad } from '../../entries/+page.server.js';
import { actions as newEntryActions } from '../../entries/new/+page.server.js';
import { KindCatalogue, toKindViews } from '#lib/kinds.ts';
import { actions as kindActions, load as kindsLoad } from './+page.server.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

function unique(prefix: string): string {
	return `${prefix}-${randomUUID().slice(0, 8)}`;
}

describe('/w/[universe]/kinds: a GM adds a kind under an existing one', () => {
	let db: Db;
	let ownerId: string;
	let universeId: string;
	let universeSlug: string;

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 3 });
		const ownerKey = unique('kinds-owner');
		const [owner] = await db
			.insert(user)
			.values({ id: ownerKey, name: 'Kinds Owner', email: `${ownerKey}@example.test` })
			.returning({ id: user.id });
		if (!owner) throw new Error('user insert did not return a row');
		ownerId = owner.id;
		const [uni] = await db
			.insert(universe)
			.values({
				ownerUserId: ownerId,
				name: 'Kinds Universe',
				slug: unique('kinds-universe'),
				kind: 'homebrew'
			})
			.returning({ id: universe.id, slug: universe.slug });
		if (!uni) throw new Error('universe insert did not return a row');
		universeId = uni.id;
		universeSlug = uni.slug;
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
		await db.delete(user).where(eq(user.id, ownerId));
		await closeDb(db);
	});

	function post(path: string, fields: Array<[string, string]>) {
		const formData = new FormData();
		for (const [key, value] of fields) formData.append(key, value);
		return {
			request: new Request(`http://localhost/w/${universeSlug}/${path}`, {
				method: 'POST',
				body: formData
			}),
			params: { universe: universeSlug },
			locals: { user: { id: ownerId }, locale: 'en' }
		};
	}

	it('adds the kind, lets an entry be created as it, and filters and counts it like a shipped kind', async () => {
		const added = await kindActions.createEntityKind!(
			post('kinds', [
				['label', 'Tavern'],
				['parentKey', 'place'],
				['label_it', 'Taverna']
			]) as never
		);
		expect(added).toMatchObject({ action: 'add', createdLabel: 'Tavern' });

		const page = (await kindsLoad({
			params: { universe: universeSlug },
			locals: { user: { id: ownerId }, locale: 'en' }
		} as never)) as unknown as {
			catalogue: {
				key: string;
				parentKey: string | null;
				rootKey: string;
				shipped: boolean;
				labels: Record<string, string> | null;
			}[];
		};
		const tavern = page.catalogue.find((row) => row.key === 'tavern');
		expect(tavern).toMatchObject({
			parentKey: 'place',
			rootKey: 'place',
			shipped: false,
			labels: { it: 'Taverna' }
		});

		// The new entry page's action accepts the new kind, and refuses a key nobody has.
		const bad = await newEntryActions.default!(
			post('entries/new', [
				['name', 'Nowhere'],
				['type', 'dragon']
			]) as never
		);
		expect(isActionFailure(bad)).toBe(true);
		let redirected: unknown;
		try {
			await newEntryActions.default!(
				post('entries/new', [
					['name', 'The Gilded Rat'],
					['type', 'tavern']
				]) as never
			);
		} catch (err) {
			redirected = err;
		}
		expect(isRedirect(redirected)).toBe(true);
		// Creating an entry redirects to its editor, which is how the action reports success.
		await Promise.resolve(
			newEntryActions.default!(
				post('entries/new', [
					['name', 'Valdoria'],
					['type', 'place']
				]) as never
			)
		).catch(() => undefined);

		// The browser: the layout hands the page its kinds, and the page filters by them.
		const views = toKindViews(await listEntityKindsForUniverse(db, universeId));
		const catalogue = new KindCatalogue(views, 'en');
		expect(catalogue.browsable().map((view) => view.key)).toEqual([
			'character',
			'place',
			'tavern',
			'faction',
			'event',
			'item'
		]);

		const run = (search: string) =>
			entriesLoad({
				parent: async () => ({ current: { id: universeId, slug: universeSlug }, kinds: views }),
				url: new URL(`http://localhost/w/${universeSlug}/entries${search}`),
				locals: { user: { id: ownerId }, locale: 'en' }
			} as never) as Promise<{
				rows: { name: string; type: string }[];
				counts: Record<string, number>;
				filterCounts: { total: number };
			}>;

		const all = await run('');
		expect(all.filterCounts.total).toBe(2);
		// The shipped kind's chip counts the kind below it; the kind's own chip counts only itself.
		expect(all.counts).toMatchObject({ place: 2, tavern: 1, character: 0 });

		const taverns = await run('?type=tavern');
		expect(taverns.rows.map((row) => [row.name, row.type])).toEqual([['The Gilded Rat', 'tavern']]);
		const places = await run('?type=place');
		expect(places.rows.map((row) => row.name).sort()).toEqual(['The Gilded Rat', 'Valdoria']);

		const rows = await db
			.select({ id: entity.id })
			.from(entity)
			.where(eq(entity.universeId, universeId));
		expect(rows).toHaveLength(2);
	});

	it('refuses a name that takes a shipped key and a second kind with the same name', async () => {
		const shipped = await kindActions.createEntityKind!(
			post('kinds', [
				['label', 'Place'],
				['parentKey', 'item']
			]) as never
		);
		expect(isActionFailure(shipped)).toBe(true);
		const twice = await kindActions.createEntityKind!(
			post('kinds', [
				['label', 'Tavern'],
				['parentKey', 'place']
			]) as never
		);
		expect(isActionFailure(twice)).toBe(true);
	});

	it('refuses to delete a kind while a pending proposal names it, and says so', async () => {
		await kindActions.createEntityKind!(
			post('kinds', [
				['label', 'Alehouse'],
				['parentKey', 'place']
			]) as never
		);
		const row = (await listEntityKindsForUniverse(db, universeId)).find(
			(kind) => kind.key === 'alehouse'
		);
		if (!row) throw new Error('fixture setup failed');
		const { proposals } = await createProposalPlan(db, {
			universeId,
			trigger: 'import',
			summary: 'x',
			candidateCap: 10,
			estimatedCredits: 0,
			candidates: [{ kind: 'create', targetEntityId: null, rationale: 'r', evidence: [], rank: 0 }]
		});
		await recordProposalDiff(db, {
			proposalId: proposals[0]!.id,
			patch: { type: 'alehouse', name: 'The Ale Cup', slug: unique('ale'), aliases: [], body: '' },
			provider: 'test',
			modelId: 'test',
			credits: 0
		});

		const refused = await kindActions.deleteEntityKind!(
			post('kinds', [['kindId', row.id]]) as never
		);
		expect(isActionFailure(refused)).toBe(true);
		expect(JSON.stringify(refused)).toContain('1 pending proposals');
	});

	it('refuses a name a kind already goes by in any language, shipped ones included', async () => {
		await kindActions.createEntityKind!(
			post('kinds', [
				['label', 'Inn'],
				['parentKey', 'place'],
				['label_it', 'Locanda']
			]) as never
		);
		for (const name of ['locanda', 'Personaggio']) {
			const refused = await kindActions.createEntityKind!(
				post('kinds', [
					['label', name],
					['parentKey', 'character']
				]) as never
			);
			expect(isActionFailure(refused) && refused.status).toBe(409);
		}
	});
});
