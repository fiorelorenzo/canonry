/**
 * LOR-1583: players read the version of an entry they were last revealed, never the live one. A
 * test that compares words cannot say a query never reads a column, so this one takes the right
 * away: every `/p` read runs as a Postgres role that may not select an entry's live name, text,
 * aliases or kind, or the kind catalogue, a claim, a revision or a predicate at all. A `/p` query
 * that reaches for any of them fails here with "permission denied". The one exception is the gap
 * page of an entry nothing they read names, which is its own name by design (E7) and is not
 * visited here.
 */
import { randomUUID } from 'node:crypto';
import {
	closeDb,
	createDb,
	and,
	createEntityKind,
	eq,
	publicMediaAssetById,
	revealClaimLive,
	revealEntityLive,
	sql,
	type Db
} from '@canonry/db';
import { playerAddress } from '@canonry/lang';
import {
	claim,
	entity,
	mediaAsset,
	relationType,
	revision,
	SHIPPED_ENTITY_KIND_ID,
	universe,
	user
} from '@canonry/db/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadPlayersList, loadPlayersSearch } from '#lib/server/players-known.ts';
import { loadPlayerDiary, loadPublicEntryPage, loadPublicUniverse } from '#lib/server/players.ts';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';

const suffix = randomUUID().slice(0, 8);
const ROLE = `canonry_players_reader_${suffix}`;

describe('players wiki: no read of the live entry (LOR-1583)', () => {
	let admin: Db;
	let players: Db;
	let world: { id: string; slug: string };
	let ownerId: string;
	let aldric: { id: string; slug: string };
	let cellar: { id: string };
	let pictureId: string;

	beforeAll(async () => {
		admin = createDb(DATABASE_URL, { max: 1 });
		const [owner] = await admin
			.insert(user)
			.values({ id: `reads-${suffix}`, name: 'GM', email: `reads-${suffix}@example.test` })
			.returning();
		ownerId = owner!.id;
		const [uni] = await admin
			.insert(universe)
			.values({ ownerUserId: ownerId, name: 'Reads', slug: `reads-${suffix}`, kind: 'homebrew' })
			.returning();
		world = uni!;
		const make = async (kind: 'character' | 'place' | 'session', name: string, body: string) => {
			const [row] = await admin
				.insert(entity)
				.values({
					universeId: world.id,
					kindId: SHIPPED_ENTITY_KIND_ID[kind],
					name,
					slug: `${name.toLowerCase().replaceAll(' ', '-')}-${suffix}`,
					body
				})
				.returning();
			return row!;
		};
		const session = await make('session', 'Session 1', 'They met the captain.');
		aldric = await make('character', 'Aldric', 'He drinks in [[The Cellar]]. He is a sworn man.');
		const oath = await createEntityKind(admin, world.id, {
			label: 'Oathsworn',
			parentKey: 'character'
		});
		await admin.update(entity).set({ kindId: oath.id }).where(eq(entity.id, aldric.id));
		cellar = await make('place', 'The Cellar', 'Below.');
		const inn = await make('place', 'The Gilded Rat', 'An inn.');
		const [picture] = await admin
			.insert(mediaAsset)
			.values({
				universeId: world.id,
				entityId: aldric.id,
				kind: 'image',
				path: '/media/p.png',
				mimeType: 'image/png',
				generated: true
			})
			.returning();
		pictureId = picture!.id;
		const [locatedIn] = await admin
			.select()
			.from(relationType)
			.where(eq(relationType.key, 'located_in'));
		const [link] = await admin
			.insert(claim)
			.values({
				universeId: world.id,
				subjectEntityId: aldric.id,
				predicateId: locatedIn!.id,
				objectEntityId: inn.id,
				sourceKind: 'gm',
				authorKind: 'human'
			})
			.returning();
		const [rev] = await admin
			.insert(revision)
			.values({
				universeId: world.id,
				entityId: aldric.id,
				authorKind: 'human',
				name: 'Aldric',
				body: 'He drinks in [[The Cellar]]. He is a sworn man.'
			})
			.returning();
		const [statement] = await admin
			.select()
			.from(relationType)
			.where(eq(relationType.key, 'statement'));
		const [fact] = await admin
			.insert(claim)
			.values({
				universeId: world.id,
				subjectEntityId: aldric.id,
				predicateId: statement!.id,
				objectLiteral: { value: 'sworn' },
				sourceKind: 'reading',
				sourceRevisionId: rev!.id,
				spanStart: 29,
				spanEnd: 47,
				authorKind: 'human'
			})
			.returning();
		const reveal = { universeId: world.id, sessionEntityId: session.id };
		for (const id of [aldric.id, inn.id, session.id]) {
			await revealEntityLive(admin, { ...reveal, entityId: id, pictures: true });
		}
		for (const id of [link!.id, fact!.id]) {
			await revealClaimLive(admin, { ...reveal, claimId: id });
		}

		for (const statement of [
			`create role "${ROLE}" nologin`,
			`grant usage on schema public to "${ROLE}"`,
			`grant select on all tables in schema public to "${ROLE}"`,
			`revoke select on entity, entity_kind, entity_kind_label, claim, revision, relation_type, relation_type_label, revealed_entry, revealed_claim from "${ROLE}"`
		]) {
			await admin.execute(sql.raw(statement));
		}
		// Every column but the ones a player must only ever read from the copy, and what a copy
		// withholds of the entry (LOR-2291).
		const hidden = {
			entity: ['name', 'body', 'aliases', 'cover_asset_id', 'kind_id', 'language'],
			revealed_entry: ['withheld'],
			revealed_claim: ['withheld']
		};
		for (const [table, withheld] of Object.entries(hidden)) {
			const columns = await admin.execute<{ name: string }>(
				sql`select column_name as name from information_schema.columns
					where table_schema = 'public' and table_name = ${table}`
			);
			const readable = columns.filter((column) => !withheld.includes(column.name));
			await admin.execute(
				sql.raw(
					`grant select (${readable.map((column) => `"${column.name}"`).join(', ')}) on "${table}" to "${ROLE}"`
				)
			);
		}
		// One connection, so the role set here is the role every read below runs as.
		players = createDb(DATABASE_URL, { max: 1 });
		await players.execute(sql.raw(`set role "${ROLE}"`));
	});

	afterAll(async () => {
		await closeDb(players);
		await admin.execute(sql.raw(`drop owned by "${ROLE}"`));
		await admin.execute(sql.raw(`drop role "${ROLE}"`));
		await admin.delete(universe).where(eq(universe.id, world.id));
		await admin.delete(user).where(eq(user.id, ownerId));
		await closeDb(admin);
	});

	it('the role really is refused the live entry', async () => {
		for (const column of [entity.body, entity.name, entity.kindId]) {
			await expect(
				players.select({ column }).from(entity).where(eq(entity.id, aldric.id))
			).rejects.toMatchObject({ cause: { message: expect.stringContaining('permission denied') } });
		}
	});

	it('reads the diary, an entry, a gap and a picture without it', async () => {
		const found = await loadPublicUniverse(players, world.slug);
		expect(found?.id).toBe(world.id);

		const diary = await loadPlayerDiary(players, world.id, world.slug, 'en');
		expect(diary.sessions[0]!.body).toContain('They met the captain.');
		// Every kind of thing learned that night, so every query behind the diary has run.
		expect(new Set(diary.sessions[0]!.revelations.map((r) => r.kind))).toEqual(
			new Set(['entity', 'fact', 'relation'])
		);

		const page = await loadPublicEntryPage(
			players,
			world.id,
			world.slug,
			playerAddress('Aldric', aldric.id),
			'en'
		);
		if (page?.entity.status !== 'full') throw new Error('expected a full entry');
		expect(page.entity.body).toContain('He drinks in');
		expect(page.entity.relations).toHaveLength(1);
		expect(page.entity.facts).toHaveLength(1);
		expect(page.entity.images).toHaveLength(1);
		expect(page.kind).toEqual({ typeLabel: 'Oathsworn', coverKind: 'character' });

		const gap = await loadPublicEntryPage(
			players,
			world.id,
			world.slug,
			playerAddress('The Cellar', cellar.id),
			'en'
		);
		expect(gap?.entity).toMatchObject({ status: 'gap', name: 'The Cellar' });

		expect(await publicMediaAssetById(players, world.id, pictureId)).toBeDefined();
	});

	it('lists and searches what they know without it (LOR-2273)', async () => {
		const people = await loadPlayersList(players, world.id, 'people', 'en');
		expect(people.groups[0]!.items[0]).toMatchObject({
			name: 'Aldric',
			kindLabel: 'Oathsworn',
			coverId: null
		});
		const places = await loadPlayersList(players, world.id, 'places', 'en');
		expect(places.groups[0]!.items.map((item) => [item.name, item.status])).toEqual([
			['The Cellar', 'gap'],
			['The Gilded Rat', 'full']
		]);
		const search = await loadPlayersSearch(players, world.id, world.slug, 'en');
		expect(search.items.map((item) => item.name)).toEqual([
			'Aldric',
			'The Cellar',
			'The Gilded Rat'
		]);
		expect(search.sessions.map((session) => session.name)).toEqual(['Session 1']);
	});

	it('keeps to the time and the addresses they were shown, without it (LOR-2273)', async () => {
		await admin
			.update(entity)
			.set({ sessionOrdinal: 1 })
			.where(and(eq(entity.universeId, world.id), eq(entity.name, 'Session 1')));
		const [keep] = await admin
			.insert(entity)
			.values({
				universeId: world.id,
				kindId: SHIPPED_ENTITY_KIND_ID.place,
				name: 'Later Keep',
				slug: `later-keep-${suffix}`
			})
			.returning();
		const [locatedIn] = await admin
			.select()
			.from(relationType)
			.where(eq(relationType.key, 'located_in'));
		const [later] = await admin
			.insert(claim)
			.values({
				universeId: world.id,
				subjectEntityId: aldric.id,
				predicateId: locatedIn!.id,
				objectEntityId: keep!.id,
				sourceKind: 'gm',
				authorKind: 'human',
				validFrom: 5
			})
			.returning();
		await revealClaimLive(admin, { universeId: world.id, claimId: later!.id });

		const search = await loadPlayersSearch(players, world.id, world.slug, 'en');
		expect(search.items.map((item) => item.name)).not.toContain('Later Keep');
		const address = playerAddress('Aldric', aldric.id);
		expect(search.items[0]!.slug).toBe(address);
		const page = await loadPublicEntryPage(players, world.id, world.slug, address, 'en');
		expect(page?.entity.name).toBe('Aldric');
		// A live slug made from the name they were shown still finds a discovered entry.
		await admin.update(entity).set({ slug: 'aldric' }).where(eq(entity.id, aldric.id));
		const old = await loadPublicEntryPage(players, world.id, world.slug, 'aldric', 'en');
		expect(old?.address).toBe(address);
	});
});
