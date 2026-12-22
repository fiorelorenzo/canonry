/**
 * LOR-1599: the next session is the first one after the last played (or the running one), the
 * party is where the table was last declared, and a session's diary holds the claims that
 * start or end at its number and what the players discovered in it.
 */
import { closeDb, createDb, createWork, eq, type Db } from '@canonry/db';
import {
	claim,
	entity,
	proposal,
	relationType,
	revelation,
	sessionContext,
	SHIPPED_ENTITY_KIND_ID,
	universe,
	user,
	workNode
} from '@canonry/db/schema';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testDatabaseUrl } from '../../../../../test-database-url.js';
import { sessionDiaries, tableTarget, type DiaryLine } from './campaign.js';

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

	const evening = new Date('2026-03-02T20:00:00Z');

	it('keeps a session the table was only opened on, and remembers where it was', async () => {
		await db.insert(sessionContext).values({
			universeId,
			placeEntityId: ids.Inn!,
			sessionEntityId: ids.One!,
			startedAt: evening,
			endedAt: new Date('2026-03-02T23:00:00Z')
		});
		const target = await tableTarget(db, universeId);
		expect(target.next?.name).toBe('One');
		expect(target.playedOn.size).toBe(0);
		expect(target.lastPlace?.name).toBe('Inn');
	});

	it('moves on once something happened in it, and stays on the one being played', async () => {
		await db.insert(proposal).values({
			universeId,
			trigger: 'table',
			kind: 'draft_entity',
			patch: {},
			createdAt: new Date('2026-03-02T21:00:00Z')
		});
		const after = await tableTarget(db, universeId);
		expect(after.next?.name).toBe('Two');
		expect(after.playedOn.get(ids.One!)).toEqual(evening);

		await db.insert(sessionContext).values({
			universeId,
			placeEntityId: ids.Harbor!,
			sessionEntityId: ids.Three!,
			startedAt: new Date('2026-03-16T20:00:00Z')
		});
		const playing = await tableTarget(db, universeId);
		expect(playing.next?.name).toBe('Three');
		expect(playing.running).toEqual({ placeId: ids.Harbor, sessionId: ids.Three });
		expect(playing.lastPlace?.name).toBe('Harbor');
	});

	it('restarts from the scene of the last evening played, not of one only opened', async () => {
		const work = await createWork(db, { universeId, type: 'campaign', name: 'Debts' });
		const [played, opened] = await Promise.all(
			['A drink', 'The knock'].map((title, position) =>
				db
					.insert(workNode)
					.values({ workId: work.id, kind: 'scene', title, position })
					.returning()
					.then(([row]) => row!.id)
			)
		);
		await db
			.update(sessionContext)
			.set({ workNodeId: played! })
			.where(eq(sessionContext.sessionEntityId, ids.One!));
		await db
			.update(sessionContext)
			.set({ workNodeId: opened! })
			.where(eq(sessionContext.sessionEntityId, ids.Three!));

		expect((await tableTarget(db, universeId)).restartNodeId).toBe(played);
	});

	it('writes what began, ended and was discovered under its session', async () => {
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
});
