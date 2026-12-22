/**
 * LOR-1583: players read the version of an entry they were last revealed, never the live one. A
 * test that compares words cannot say a query never reads a column, so this one takes the right
 * away: every `/p` read runs as a Postgres role that may not select an entry's live text or
 * aliases, or a claim, a revision or a predicate at all. A `/p` query that reaches for any of
 * them fails here with "permission denied".
 */
import { randomUUID } from 'node:crypto';
import {
	closeDb,
	createDb,
	eq,
	publicMediaAssetById,
	revealClaimLive,
	revealEntityLive,
	sql,
	type Db
} from '@canonry/db';
import {
	claim,
	entity,
	mediaAsset,
	relationType,
	SHIPPED_ENTITY_KIND_ID,
	universe,
	user
} from '@canonry/db/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
	let cellar: { slug: string };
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
		aldric = await make('character', 'Aldric', 'He drinks in [[The Cellar]].');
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
		const reveal = { universeId: world.id, sessionEntityId: session.id };
		for (const id of [aldric.id, inn.id, session.id]) {
			await revealEntityLive(admin, { ...reveal, entityId: id });
		}
		await revealClaimLive(admin, { ...reveal, claimId: link!.id });

		for (const statement of [
			`create role "${ROLE}" nologin`,
			`grant usage on schema public to "${ROLE}"`,
			`grant select on all tables in schema public to "${ROLE}"`,
			`revoke select on entity, claim, revision, relation_type, relation_type_label from "${ROLE}"`
		]) {
			await admin.execute(sql.raw(statement));
		}
		// Every column of an entry but the ones a player must only ever read from the copy.
		const columns = await admin.execute<{ name: string }>(
			sql`select column_name as name from information_schema.columns
				where table_schema = 'public' and table_name = 'entity'
				and column_name not in ('body', 'aliases', 'cover_asset_id')`
		);
		await admin.execute(
			sql.raw(
				`grant select (${columns.map((column) => `"${column.name}"`).join(', ')}) on entity to "${ROLE}"`
			)
		);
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

	it('the role really is refused the live text', async () => {
		await expect(
			players.select({ body: entity.body }).from(entity).where(eq(entity.id, aldric.id))
		).rejects.toMatchObject({ cause: { message: expect.stringContaining('permission denied') } });
	});

	it('reads the diary, an entry, a gap and a picture without it', async () => {
		const found = await loadPublicUniverse(players, world.slug);
		expect(found?.id).toBe(world.id);

		const diary = await loadPlayerDiary(players, world.id, world.slug, 'en');
		expect(diary.sessions[0]!.body).toContain('They met the captain.');

		const page = await loadPublicEntryPage(players, world.id, world.slug, aldric.slug, 'en');
		if (page?.entity.status !== 'full') throw new Error('expected a full entry');
		expect(page.entity.body).toContain('He drinks in');
		expect(page.entity.relations).toHaveLength(1);
		expect(page.entity.images).toHaveLength(1);

		const gap = await loadPublicEntryPage(players, world.id, world.slug, cellar.slug, 'en');
		expect(gap?.entity).toMatchObject({ status: 'gap', name: 'The Cellar' });

		expect(await publicMediaAssetById(players, world.id, pictureId)).toBeDefined();
	});
});
