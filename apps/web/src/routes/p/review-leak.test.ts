/**
 * LOR-2273, guardrail 6: what a list, a map or an address says is held to what a page shows. A
 * link outside its time lists no name, a link no page shows draws no line, and the address of an
 * entry is made from the name the players were shown, never from its live one.
 */
import { randomUUID } from 'node:crypto';
import { closeDb, createDb, eq, revealClaimLive, revealEntityLive, type Db } from '@canonry/db';
import {
	claim,
	entity,
	relationType,
	SHIPPED_ENTITY_KIND_ID,
	universe,
	user
} from '@canonry/db/schema';
import { isHttpError, isRedirect } from '@sveltejs/kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadPlayersList, loadPlayersSearch } from '#lib/server/players-known.ts';
import { loadPlayerDiary, loadPublicEntryPage } from '#lib/server/players.ts';
import { load as loadEntry } from './[universe]/[slug]/+page.server.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

const suffix = randomUUID().slice(0, 8);

describe('players wiki: lists, map and addresses (LOR-2273)', () => {
	let conn: Db;
	let world: { id: string; slug: string; name: string };
	let ownerId: string;
	const ids: Record<string, string> = {};

	const make = async (
		kind: 'character' | 'place' | 'session',
		name: string,
		body: string,
		extra: { slug?: string; sessionOrdinal?: number } = {}
	) => {
		const [row] = await conn
			.insert(entity)
			.values({
				universeId: world.id,
				kindId: SHIPPED_ENTITY_KIND_ID[kind],
				name,
				slug: extra.slug ?? name.toLowerCase().replaceAll(' ', '-'),
				body,
				sessionOrdinal: extra.sessionOrdinal
			})
			.returning();
		ids[name] = row!.id;
		return row!;
	};

	const link = async (from: string, to: string, validFrom?: number) => {
		const [predicate] = await conn
			.select()
			.from(relationType)
			.where(eq(relationType.key, from === 'Aldric' ? 'located_in' : 'part_of'));
		const [row] = await conn
			.insert(claim)
			.values({
				universeId: world.id,
				subjectEntityId: ids[from]!,
				predicateId: predicate!.id,
				objectEntityId: ids[to]!,
				sourceKind: 'gm',
				authorKind: 'human',
				validFrom
			})
			.returning();
		// With no session, as the reveal page does by default.
		await revealClaimLive(conn, { universeId: world.id, claimId: row!.id });
	};

	const pages = async () => ({
		people: await loadPlayersList(conn, world.id, 'people', 'en'),
		places: await loadPlayersList(conn, world.id, 'places', 'en'),
		search: await loadPlayersSearch(conn, world.id, world.slug, 'en'),
		diary: await loadPlayerDiary(conn, world.id, world.slug, 'en')
	});

	const names = (list: Awaited<ReturnType<typeof loadPlayersList>>) =>
		list.groups.flatMap((group) => group.items.map((item) => item.name));

	/** What the entry route answers: the page, where it sends the reader, or its refusal. */
	const visit = async (slug: string) => {
		try {
			const page = (await loadEntry({
				params: { universe: world.slug, slug },
				parent: async () => ({ universe: world, locale: 'en' })
			} as never)) as NonNullable<Awaited<ReturnType<typeof loadPublicEntryPage>>>;
			return { page, to: undefined, status: 200 };
		} catch (thrown) {
			if (isRedirect(thrown)) return { to: thrown.location, status: thrown.status };
			if (isHttpError(thrown)) return { status: thrown.status };
			throw thrown;
		}
	};

	beforeAll(async () => {
		conn = createDb(DATABASE_URL, { max: 1 });
		const [owner] = await conn
			.insert(user)
			.values({ id: `review-${suffix}`, name: 'GM', email: `review-${suffix}@example.test` })
			.returning();
		ownerId = owner!.id;
		const [uni] = await conn
			.insert(universe)
			.values({ ownerUserId: ownerId, name: 'Review', slug: `review-${suffix}`, kind: 'homebrew' })
			.returning();
		world = uni!;
		await make('session', 'Session 1', '', { sessionOrdinal: 1 });
		// The slug the entry was made with is the name the GM has not told.
		await make('character', 'The Hooded Man', 'A traitor.', { slug: 'morwen-vell' });
		await make('place', 'The Cellar', 'Below.');
		await make('place', 'The Loft', 'Above.');
		await make('place', 'Later Keep', 'Built later.');
		await make(
			'character',
			'Aldric',
			'He meets [[The Hooded Man]] in [[The Cellar]], under [[The Loft]].'
		);
		await revealEntityLive(conn, {
			universeId: world.id,
			entityId: ids['Aldric']!,
			sessionEntityId: ids['Session 1']!
		});
		await revealEntityLive(conn, { universeId: world.id, entityId: ids['Session 1']! });
		await link('Aldric', 'The Cellar');
		await link('Aldric', 'The Loft');
		await link('The Cellar', 'The Loft');
		await link('Aldric', 'Later Keep', 5);
	});

	afterAll(async () => {
		await conn.delete(universe).where(eq(universe.id, world.id));
		await conn.delete(user).where(eq(user.id, ownerId));
		await closeDb(conn);
	});

	it('names nothing through a link whose time has not come', async () => {
		const all = await pages();
		expect(names(all.places)).toEqual(['The Cellar', 'The Loft']);
		expect(all.search.items.map((item) => item.name)).not.toContain('Later Keep');
		expect(JSON.stringify(all)).not.toContain('Later Keep');
	});

	it('draws only the links a page shows', async () => {
		const { places } = await pages();
		const map = places.map!;
		const drawn = map.links.map(({ a, b }) => `${map.entries[a]!.name}>${map.entries[b]!.name}`);
		// The Cellar and the Loft are names only: no page says how they stand to each other.
		expect(drawn.sort()).toEqual(['Aldric>The Cellar', 'Aldric>The Loft']);
	});

	it('addresses entries by what was revealed, never by the live slug', async () => {
		const all = await pages();
		const hooded = all.search.items.find((item) => item.name === 'The Hooded Man')!;
		const id = ids['The Hooded Man']!.replaceAll('-', '').slice(0, 10);
		expect(hooded.slug).toBe(`the-hooded-man-${id}`);
		const aldric = all.search.items.find((item) => item.name === 'Aldric')!;
		const page = await visit(aldric.slug);
		expect(JSON.stringify([all, page])).not.toContain('morwen');

		expect((await visit(hooded.slug)).page?.entity).toEqual({
			status: 'gap',
			name: 'The Hooded Man',
			type: 'character'
		});
		// The old address would say who the Hooded Man is: it answers like an address of nothing.
		expect((await visit('morwen-vell')).status).toBe(404);
		expect((await visit('the-hooded-man')).status).toBe(404);
	});

	it('sends the old address of a discovered entry to its new one', async () => {
		const address = `aldric-${ids['Aldric']!.replaceAll('-', '').slice(0, 10)}`;
		expect(await visit('aldric')).toEqual({
			status: 307,
			to: `/p/${world.slug}/${address}`
		});
		expect((await visit(address)).page?.entity.name).toBe('Aldric');
		// The id finds it, whatever name is written beside it.
		expect((await visit(`x-${address.slice(-10)}`)).to).toBe(`/p/${world.slug}/${address}`);
		// A link with the whole id, as the GM's pages write it, is shortened.
		const whole = `aldric-${ids['Aldric']!.replaceAll('-', '')}`;
		expect((await visit(whole)).to).toBe(`/p/${world.slug}/${address}`);
	});

	it('gives the whole id to two entries whose starts are the same', async () => {
		const start = randomUUID().replaceAll('-', '').slice(0, 10);
		const twin = (end: string) =>
			`${start.slice(0, 8)}-${start.slice(8)}00-4000-8000-${end.padStart(12, '0')}`;
		for (const [id, name] of [
			[twin('1'), 'First Twin'],
			[twin('2'), 'Second Twin']
		] as const) {
			await conn.insert(entity).values({
				id,
				universeId: world.id,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name,
				slug: name.toLowerCase().replace(' ', '-'),
				body: 'A twin.'
			});
			await revealEntityLive(conn, { universeId: world.id, entityId: id });
		}
		const { search } = await pages();
		const first = search.items.find((item) => item.name === 'First Twin')!;
		expect(first.slug).toBe(`first-twin-${twin('1').replaceAll('-', '')}`);
		expect((await visit(first.slug)).page?.entity.name).toBe('First Twin');
	});
});
