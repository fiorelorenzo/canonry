/**
 * LOR-1662: a shipped predicate is worded in the reader's language wherever a relationship is
 * printed, the players' diary and the GM's revelation log included.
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
import { render } from 'svelte/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadPlayerDiary } from '#lib/server/players.ts';
import { testDatabaseUrl } from '../../test-database-url.js';
import { load as loadPlayers } from '../w/[universe]/players/+page.server.js';
import PlayersPage from '../w/[universe]/players/+page.svelte';
import DiaryPage from './[universe]/+page.svelte';

process.env.DATABASE_URL ??= testDatabaseUrl();

/** What the page prints, without its markup. */
const words = (html: string) => html.replace(/<!--[\s\S]*?-->|<[^>]*>/g, ' ').replace(/\s+/g, ' ');

describe('a shipped predicate in the Italian interface (LOR-1662)', () => {
	let db: Db;
	let world: { id: string; name: string; slug: string };
	let ownerId: string;

	beforeAll(async () => {
		db = createDb(testDatabaseUrl(), { max: 2 });
		ownerId = `diary-words-${randomUUID()}`;
		await db.insert(user).values({ id: ownerId, name: 'GM', email: `${ownerId}@example.test` });
		const [row] = await db
			.insert(universe)
			.values({ ownerUserId: ownerId, name: 'Diary Words', slug: ownerId, kind: 'homebrew' })
			.returning();
		world = row!;
		const make = async (kind: 'session' | 'character' | 'place', name: string) =>
			(
				await db
					.insert(entity)
					.values({
						universeId: world.id,
						kindId: SHIPPED_ENTITY_KIND_ID[kind],
						name,
						slug: randomUUID()
					})
					.returning()
			)[0]!;
		const session = await make('session', 'Session 1');
		const aldric = await make('character', 'Aldric');
		const tower = await make('place', 'The Tower');
		const [locatedIn] = await db
			.select()
			.from(relationType)
			.where(eq(relationType.key, 'located_in'));
		const [link] = await db
			.insert(claim)
			.values({
				universeId: world.id,
				subjectEntityId: aldric.id,
				predicateId: locatedIn!.id,
				objectEntityId: tower.id,
				sourceKind: 'gm',
				authorKind: 'human'
			})
			.returning();
		const night = { universeId: world.id, sessionEntityId: session.id };
		await revealEntityLive(db, { ...night, entityId: aldric.id });
		await revealClaimLive(db, { ...night, claimId: link!.id });
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, world.id));
		await db.delete(user).where(eq(user.id, ownerId));
		await closeDb(db);
	});

	it('words it in the players diary', async () => {
		const diary = await loadPlayerDiary(db, world.id, world.slug, 'it');
		const { body } = render(DiaryPage, {
			props: {
				data: { ...diary, universe: world, locale: 'it' } as never,
				params: { universe: world.slug } as never
			}
		});

		expect(words(body)).toMatch(/Aldric .*si trova in .*The Tower/);
		expect(words(body)).not.toContain('located in');
	});

	it('words it in the GM revelation log', async () => {
		const data = (await loadPlayers({
			params: { universe: world.slug },
			locals: { user: { id: ownerId }, locale: 'it' }
		} as Parameters<typeof loadPlayers>[0])) as Record<string, unknown>;
		const { body } = render(PlayersPage, {
			props: {
				data: { ...data, locale: 'it' } as never,
				params: { universe: world.slug } as never,
				form: null
			}
		});

		expect(words(body)).toMatch(/Aldric .*si trova in .*The Tower/);
		expect(words(body)).not.toContain('located in');
	});
});
