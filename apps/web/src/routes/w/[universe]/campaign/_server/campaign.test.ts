/**
 * LOR-1599: the next session is the first one after the last played (or the running one), the
 * party is where the table was last declared, and a session's diary holds the claims that
 * start or end at its number and what the players discovered in it.
 */
import { closeDb, createDb, eq, type Db } from '@canonry/db';
import {
	claim,
	entity,
	relationType,
	revelation,
	sessionContext,
	SHIPPED_ENTITY_KIND_ID,
	universe,
	user
} from '@canonry/db/schema';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testDatabaseUrl } from '../../../../../test-database-url.js';
import { actions } from '../+page.server.js';
import { sessionDiaries, tableTarget, type DiaryLine } from './campaign.js';

process.env.DATABASE_URL ??= testDatabaseUrl();

describe('the campaign', () => {
	let db: Db;
	let universeId: string;
	const ids: Record<string, string> = {};

	beforeAll(async () => {
		db = createDb(testDatabaseUrl(), { max: 2 });
		const userId = `lor-1599-${randomUUID()}`;
		await db.insert(user).values({ id: userId, name: 'GM', email: `${userId}@example.test` });
		const [row] = await db
			.insert(universe)
			.values({ ownerUserId: userId, name: 'Campaign', slug: userId, kind: 'homebrew' })
			.returning();
		universeId = row!.id;

		for (const [name, kind] of [
			['Harbor', 'place'],
			['Inn', 'place'],
			['Sennah', 'character'],
			['Guild', 'faction'],
			['Circle', 'faction'],
			['One', 'session'],
			['Two', 'session'],
			['Three', 'session']
		] as const) {
			const [made] = await db
				.insert(entity)
				.values({ universeId, kindId: SHIPPED_ENTITY_KIND_ID[kind], name, slug: randomUUID() })
				.returning();
			ids[name] = made!.id;
		}

		const [memberOf] = await db
			.select()
			.from(relationType)
			.where(eq(relationType.key, 'member_of'));
		const membership = {
			universeId,
			subjectEntityId: ids.Sennah!,
			predicateId: memberOf!.id,
			sourceKind: 'gm',
			authorKind: 'human'
		} as const;
		await db.insert(claim).values([
			{ ...membership, objectEntityId: ids.Guild!, validTo: 1 },
			{ ...membership, objectEntityId: ids.Circle!, validFrom: 2 }
		]);
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
		await closeDb(db);
	});

	it('starts at the first session and knows no place before any table', async () => {
		const target = await tableTarget(db, universeId);
		expect(target.next?.name).toBe('One');
		expect(target.lastPlace).toBeNull();
		expect(target.running).toBeNull();
	});

	it('moves on after a session is played, and stays on the one being played', async () => {
		const evening = new Date('2026-03-02T20:00:00Z');
		await db.insert(sessionContext).values({
			universeId,
			placeEntityId: ids.Inn!,
			sessionEntityId: ids.One!,
			startedAt: evening,
			endedAt: new Date('2026-03-02T23:00:00Z')
		});
		const between = await tableTarget(db, universeId);
		expect(between.next?.name).toBe('Two');
		expect(between.lastPlace?.name).toBe('Inn');
		expect(between.playedOn.get(ids.One!)).toEqual(evening);

		await db.insert(sessionContext).values({
			universeId,
			placeEntityId: ids.Harbor!,
			sessionEntityId: ids.Two!,
			startedAt: new Date('2026-03-16T20:00:00Z')
		});
		const playing = await tableTarget(db, universeId);
		expect(playing.next?.name).toBe('Two');
		expect(playing.running).toEqual({ placeId: ids.Harbor, sessionId: ids.Two });
		expect(playing.lastPlace?.name).toBe('Harbor');
	});

	it('writes what began, ended and was discovered under its session', async () => {
		await db.insert(revelation).values({
			universeId,
			kind: 'entity',
			entityId: ids.Sennah!,
			sessionEntityId: ids.One!,
			confirmedAt: new Date()
		});
		// Queued for the session log, not confirmed: the players have not discovered it.
		await db.insert(revelation).values({
			universeId,
			kind: 'entity',
			entityId: ids.Harbor!,
			sessionEntityId: ids.One!
		});

		const target = await tableTarget(db, universeId);
		const diaries = await sessionDiaries(db, universeId, target.sessions, 'en');
		const said = (lines: DiaryLine[]) =>
			lines.map((line) =>
				line.kind === 'link' ? `${line.subject.name} > ${line.object.name}` : line.subject.name
			);

		expect(said(diaries.get(ids.One!)!.ended)).toEqual(['Sennah > Guild']);
		expect(said(diaries.get(ids.One!)!.revealed)).toEqual(['Sennah']);
		expect(said(diaries.get(ids.Two!)!.began)).toEqual(['Sennah > Circle']);
		expect(diaries.has(ids.Three!)).toBe(false);
	});

	it('adds the next numbered session once none is left to play', async () => {
		// The evening at the second session ends, and the third is played.
		await db
			.update(sessionContext)
			.set({ endedAt: new Date('2026-03-16T23:00:00Z') })
			.where(eq(sessionContext.universeId, universeId));
		await db.insert(sessionContext).values({
			universeId,
			sessionEntityId: ids.Three!,
			startedAt: new Date('2026-04-01T20:00:00Z'),
			endedAt: new Date('2026-04-01T23:00:00Z')
		});
		expect((await tableTarget(db, universeId)).next).toBeNull();

		const [owner] = await db
			.select({ id: universe.ownerUserId, slug: universe.slug })
			.from(universe)
			.where(eq(universe.id, universeId));
		await expect(
			actions.newSession!({
				params: { universe: owner!.slug },
				locals: { user: { id: owner!.id }, locale: 'it' }
			} as unknown as Parameters<NonNullable<typeof actions.newSession>>[0])
		).rejects.toMatchObject({ status: 303 });

		expect((await tableTarget(db, universeId)).next).toMatchObject({
			name: 'Sessione 4',
			ordinal: 4
		});
	});
});
