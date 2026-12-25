/**
 * LOR-1795: the table screen is in front of the players. Words from a `:::secret` or a
 * `:::gmnote` block never reach it, and a GM-only entry is named, marked, and says nothing.
 * Drives the declare route, the table's own load and the instant search over real Postgres.
 */
import { closeDb, createDb, eq, type Db } from '@canonry/db';
import { entity, universe, user } from '@canonry/db/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PinCard } from '#lib/components/table/types.ts';
import { load } from './+layout.server.js';
import { instantSearch } from './_server/search.js';
import { POST } from './context/+server.js';
import { KEPT, OPEN, screenWorld } from './screen-world.js';
import type { LayoutServerData } from './$types';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

describe('the table screen keeps secrets off', () => {
	let db: Db;
	let userId: string;
	let slug: string;
	let universeId: string;
	let ids: Record<string, string>;
	let sceneId: string;

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 3 });
		({ userId, slug, universeId, ids, sceneId } = await screenWorld(db));
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
		await db.delete(user).where(eq(user.id, userId));
		await closeDb(db);
	});

	const event = (place: string, locale: 'en' | 'it') => ({
		request: new Request('http://localhost/w/x/table/context', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({
				placeEntityId: ids[place],
				sessionEntityId: null,
				workNodeId: sceneId
			})
		}),
		params: { universe: slug },
		locals: { user: { id: userId }, locale }
	});

	const declare = async (place: string, locale: 'en' | 'it' = 'en') => {
		const res = await POST(event(place, locale) as unknown as Parameters<typeof POST>[0]);
		return (await res.json()) as { pinned: PinCard[] };
	};

	const screen = async (place: string, locale: 'en' | 'it' = 'en') => {
		await declare(place, locale);
		const data = await load(event(place, locale) as unknown as Parameters<typeof load>[0]);
		return data as LayoutServerData;
	};

	it.each(['en', 'it'] as const)('sends no kept word to the screen (%s)', async (locale) => {
		const declared = await declare('rat', locale);
		const loaded = await screen('rat', locale);

		for (const shown of [JSON.stringify(declared), JSON.stringify(loaded)]) {
			for (const word of KEPT) expect(shown).not.toContain(word);
		}
		// Who is here: not the one a secret alone ties to the place.
		expect(loaded.pins.map((pin) => pin.name).sort()).toEqual([
			'Aldric',
			'Bram',
			'Cultist',
			'Sennah',
			'The Lantern'
		]);
	});

	it('keeps the open claims of an entry that holds a secret, and drops its brief', async () => {
		const { pins } = await screen('rat');
		const aldric = pins.find((pin) => pin.name === 'Aldric')!;

		expect(aldric.onlyYou).toBe(false);
		expect(aldric.warm).toEqual({ status: 'withheld' });
		expect(aldric.knows).toContainEqual(expect.objectContaining({ kind: 'fact', value: OPEN }));
		expect(aldric.knows.filter((line) => line.kind === 'fact')).toHaveLength(1);
	});

	it('judges an accepted claim by what its proposal quoted', async () => {
		const { pins } = await screen('rat');
		const aldric = pins.find((pin) => pin.name === 'Aldric')!;

		const factions = aldric.knows.flatMap((line) => ('other' in line ? [line.other] : []));
		expect(factions).toEqual(['Gilded Rat', 'The Lantern']);
		expect(pins.map((pin) => pin.name)).toContain('The Lantern');
	});

	it('names a GM-only entry with its mark, and says nothing of it', async () => {
		const { pins } = await screen('rat');
		const cultist = pins.find((pin) => pin.name === 'Cultist')!;

		expect(cultist).toMatchObject({
			onlyYou: true,
			warm: { status: 'withheld' },
			knows: [],
			via: null
		});
		const bram = pins.find((pin) => pin.name === 'Bram')!;
		expect(bram.knows.map((line) => ('other' in line ? line.other : line.value))).toEqual([
			'Gilded Rat'
		]);
		const sennah = pins.find((pin) => pin.name === 'Sennah')!;
		expect(sennah.warm).toMatchObject({ status: 'ready', text: 'Sennah runs the room.' });
		// Nor does another row say what ties it to the GM-only one.
		expect(sennah.knows.map((line) => ('other' in line ? line.other : line.value))).toEqual([
			'Gilded Rat'
		]);
	});

	it('shows a place its own words only when nothing in them is kept', async () => {
		const rat = await screen('rat');
		// A secret ties somebody to it, and its neighbours hold secrets.
		expect(rat.placeBrief).toEqual({ status: 'withheld' });
		expect(rat.placeContext).toEqual({ status: 'withheld' });
		expect(rat.scene?.excerpt).toBe('The room is loud.');
		expect(rat.context?.placeOnlyYou).toBe(false);

		const quay = await screen('quay');
		expect(quay.placeBrief).toMatchObject({ status: 'ready', text: 'Wet and busy.' });

		const vault = await screen('vault');
		expect(vault.placeBrief).toEqual({ status: 'withheld' });
		expect(vault.context?.placeOnlyYou).toBe(true);
		expect(vault.places.find((place) => place.name === 'Vault')?.onlyYou).toBe(true);
		expect(vault.places.find((place) => place.name === 'Gilded Rat')?.onlyYou).toBe(false);
	});

	it('finds a GM-only entry by name, marked, with no sentence and no other name', async () => {
		await db
			.update(entity)
			.set({ aliases: [{ text: 'The Duke killer', language: null }] })
			.where(eq(entity.id, ids.cultist!));
		const [cultist] = await instantSearch(db, universeId, 'The Duke');
		expect(cultist).toMatchObject({
			name: 'Cultist',
			onlyYou: true,
			excerpt: '',
			aliases: [],
			matchedAlias: null
		});

		const [aldric] = await instantSearch(db, universeId, 'Aldric');
		expect(aldric?.onlyYou).toBe(false);
		expect(aldric?.excerpt).toContain(OPEN);
	});
});
