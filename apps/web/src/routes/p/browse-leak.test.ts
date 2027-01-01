/**
 * LOR-2273, guardrail 6: the players' lists and search tell nothing of what they were never shown.
 * The strong form of it: whatever the GM adds and does not reveal, what the pages are sent is the
 * same to the byte, so no name, no picture, no count and no message can depend on it.
 */
import { randomUUID } from 'node:crypto';
import { closeDb, createDb, eq, revealEntityLive, type Db } from '@canonry/db';
import {
	entity,
	mediaAsset,
	revelation,
	SHIPPED_ENTITY_KIND_ID,
	universe,
	user
} from '@canonry/db/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { searchOver } from '#lib/players/search.ts';
import type { loadPlayersList, loadPlayersSearch } from '#lib/server/players-known.ts';
import type { loadPlayerNights, PlayerDiaryData } from '#lib/server/players.ts';
import { load as loadDiary } from './[universe]/+page.server.js';
import { load as loadList } from './[universe]/browse/[section]/+page.server.js';
import { load as loadSearch } from './[universe]/browse/search/+page.server.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

const suffix = randomUUID().slice(0, 8);

describe('players wiki lists and search (LOR-2273)', () => {
	let conn: Db;
	let world: { id: string; slug: string; name: string };
	let ownerId: string;
	let aldricId: string;
	let sessionId: string;

	const parent = async () => ({ universe: world, locale: 'en' as const });
	const list = async (section: string) =>
		(await loadList({ params: { universe: world.slug, section }, parent } as never)) as Awaited<
			ReturnType<typeof loadPlayersList>
		>;
	const everything = async () => ({
		people: await list('people'),
		places: await list('places'),
		other: await list('other'),
		diary: (await loadDiary({ parent } as never)) as PlayerDiaryData &
			Awaited<ReturnType<typeof loadPlayerNights>>,
		search: (await loadSearch({
			parent,
			url: new URL(`http://x.test/p/${world.slug}/browse/search`)
		} as never)) as Awaited<ReturnType<typeof loadPlayersSearch>>
	});

	const make = async (
		kind: 'character' | 'place' | 'faction' | 'item' | 'session',
		name: string,
		body: string,
		visibility: 'revealable' | 'gm_only' = 'revealable'
	) => {
		const [row] = await conn
			.insert(entity)
			.values({
				universeId: world.id,
				kindId: SHIPPED_ENTITY_KIND_ID[kind],
				name,
				slug: `${name.toLowerCase().replaceAll(' ', '-')}-${suffix}`,
				body,
				visibility
			})
			.returning();
		return row!;
	};

	const picture = async (entityId: string, gmOnly: boolean) => {
		const [asset] = await conn
			.insert(mediaAsset)
			.values({
				universeId: world.id,
				entityId,
				kind: 'image',
				path: `/media/${randomUUID()}.png`,
				mimeType: 'image/png',
				generated: true,
				gmOnly
			})
			.returning();
		return asset!.id;
	};

	beforeAll(async () => {
		conn = createDb(DATABASE_URL, { max: 1 });
		const [owner] = await conn
			.insert(user)
			.values({ id: `browse-${suffix}`, name: 'GM', email: `browse-${suffix}@example.test` })
			.returning();
		ownerId = owner!.id;
		const [uni] = await conn
			.insert(universe)
			.values({ ownerUserId: ownerId, name: 'Browse', slug: `browse-${suffix}`, kind: 'homebrew' })
			.returning();
		world = uni!;
		const session = await make('session', 'Session 1', 'They met the captain.');
		sessionId = session.id;
		const aldric = await make(
			'character',
			'Aldric Vàne',
			'A sworn captain who drinks in [[The Cellar]].'
		);
		aldricId = aldric.id;
		await make('place', 'The Cellar', 'Where the ledger is kept.');
		await revealEntityLive(conn, {
			universeId: world.id,
			entityId: aldric.id,
			sessionEntityId: sessionId
		});
	});

	afterAll(async () => {
		await conn.delete(universe).where(eq(universe.id, world.id));
		await conn.delete(user).where(eq(user.id, ownerId));
		await closeDb(conn);
	});

	it('lists what they know, and a name only heard as a name', async () => {
		const { people, places } = await everything();
		expect(people.groups.map((group) => group.items.map((item) => item.name))).toEqual([
			['Aldric Vàne']
		]);
		expect(places.groups.flatMap((group) => group.items)).toEqual([
			expect.objectContaining({ name: 'The Cellar', status: 'gap', line: '', coverId: null })
		]);
		expect(JSON.stringify(await everything())).not.toContain('ledger');
	});

	it('answers the same whatever the GM keeps to himself', async () => {
		const before = await everything();

		await make('character', 'Zarquon Unrevealed', 'Never told. See [[Aldric Vàne]].');
		const kept = await make('item', 'Morwen Kept', 'The GM alone.', 'gm_only');
		// A revelation row on a GM-only entry must not matter.
		await conn.insert(revelation).values({
			universeId: world.id,
			kind: 'entity',
			entityId: kept.id,
			confirmedAt: new Date()
		});
		// A picture added since the reveal, and one that is the GM's alone.
		const later = await picture(aldricId, false);
		const secret = await picture(aldricId, true);

		const after = await everything();
		expect(after).toEqual(before);
		const sent = JSON.stringify(after);
		for (const hidden of ['Zarquon', 'Morwen', 'Never told', later, secret]) {
			expect(sent).not.toContain(hidden);
		}
		const search = searchOver(after.search.items);
		expect(search('Zarquon')).toEqual([]);
		expect(search('Morwen')).toEqual([]);
	});

	it('drops a name they heard once the GM keeps that entry to himself', async () => {
		await make('faction', 'The Ash Registry', 'A ledger house.', 'gm_only');
		const witness = await make('character', 'Sennah', 'She owes [[The Ash Registry]] money.');
		await revealEntityLive(conn, { universeId: world.id, entityId: witness.id });

		const { people } = await everything();
		expect(people.groups.flatMap((group) => group.items.map((item) => item.name))).toEqual([
			'Aldric Vàne',
			'Sennah'
		]);
	});

	it('puts what was revealed in no session on the front page, once', async () => {
		const { diary } = await everything();
		// Sennah was revealed with no session; Aldric in Session 1.
		expect(diary.outside.map((entry) => entry.name)).toEqual(['Sennah']);
		expect(diary.cast[sessionId]!.map((entry) => entry.name)).toEqual(['Aldric Vàne']);
	});

	it('finds a name past its accents and a slip, names before what only speaks of them', async () => {
		const { search } = await everything();
		const over = searchOver(search.items);
		expect(over('aldric vane')[0]?.name).toBe('Aldric Vàne');
		expect(over('Aldirc')[0]?.name).toBe('Aldric Vàne');
		expect(over('celar')[0]?.name).toBe('The Cellar');
		// "cellar" is the name of one and only written in the other's text.
		expect(over('cellar').map((item) => item.name)).toEqual(['The Cellar', 'Aldric Vàne']);
		expect(over('  ')).toEqual([]);
	});
});
