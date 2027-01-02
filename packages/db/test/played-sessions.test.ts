/**
 * LOR-1599 (B184 amended): a session is played when something happened in it, a reveal, a
 * note or another table action, or a claim somebody dated at it. Opening the table for it and
 * closing it again leaves it as the next one.
 */
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	closeDb,
	declareSessionContext,
	endSessionContext,
	firstActiveEvenings,
	markSessionUnplayed,
	nextSessionAfterPlayed,
	playedSessionIds,
	revealEntityLive,
	unmarkSessionUnplayed,
	type Db
} from '../src/index.js';
import { claim } from '../src/schema/claim.js';
import { entity } from '../src/schema/entity.js';
import { SHIPPED_ENTITY_KIND_ID } from '../src/schema/entity-kind.js';
import { proposal } from '../src/schema/proposal.js';
import { recording } from '../src/schema/recording.js';
import { relationType } from '../src/schema/relation.js';
import { revision } from '../src/schema/revision.js';
import { sessionContext, tableAction } from '../src/schema/table.js';
import { insertHomebrewUniverse, testDb, unique } from './helpers.js';

describe('which sessions have been played', () => {
	let db: Db;
	let universeId: string;
	let ownerId: string;
	const ids: Record<string, string> = {};

	beforeAll(async () => {
		db = testDb();
		const world = await insertHomebrewUniverse(db);
		universeId = world.id;
		ownerId = world.ownerUserId!;
		for (const [name, kind] of [
			['Harbor', 'place'],
			['Inn', 'place'],
			['Sennah', 'character'],
			['Guild', 'faction'],
			['One', 'session'],
			['Two', 'session'],
			['Three', 'session'],
			['Four', 'session'],
			['Five', 'session']
		] as const) {
			const [row] = await db
				.insert(entity)
				.values({ universeId, kindId: SHIPPED_ENTITY_KIND_ID[kind], name, slug: unique(name) })
				.returning();
			ids[name] = row!.id;
		}
	});

	afterAll(async () => {
		await closeDb(db);
	});

	const played = async () => {
		const set = await playedSessionIds(db, universeId);
		return Object.keys(ids).filter((name) => set.has(ids[name]!));
	};
	const open = (session: string, place: string) =>
		declareSessionContext(db, {
			universeId,
			sessionEntityId: ids[session]!,
			placeEntityId: ids[place]!
		});
	const tableProposal = () =>
		db.insert(proposal).values({ universeId, trigger: 'table', kind: 'draft_entity', patch: {} });

	it('leaves a session the table was only opened on, moved around or not', async () => {
		await open('One', 'Harbor');
		await open('One', 'Inn');
		await endSessionContext(db, universeId);
		expect(await played()).toEqual([]);
		expect(await nextSessionAfterPlayed(db, universeId)).toBeNull();
	});

	it('counts a note or a table action made while the table ran for it, and only then', async () => {
		// Filed between two evenings: nobody was at the table.
		await tableProposal();
		expect(await played()).toEqual([]);

		await open('One', 'Harbor');
		await tableProposal();
		await endSessionContext(db, universeId);
		expect(await played()).toEqual(['One']);
		expect((await nextSessionAfterPlayed(db, universeId))?.name).toBe('Two');
	});

	it('counts a claim the GM ended at it, not one that starts there or was read', async () => {
		const [memberOf] = await db
			.select()
			.from(relationType)
			.where(eq(relationType.key, 'member_of'));
		const membership = {
			universeId,
			subjectEntityId: ids.Sennah!,
			predicateId: memberOf!.id,
			objectEntityId: ids.Guild!
		};
		// Prep written in a session's entry is read as holding from that session.
		const [prep] = await db
			.insert(revision)
			.values({
				universeId,
				entityId: ids.Four!,
				authorKind: 'human',
				name: 'Four',
				body: 'Sennah will join the Guild.'
			})
			.returning();
		await db.insert(claim).values({
			...membership,
			sourceKind: 'reading',
			authorKind: 'human',
			sourceRevisionId: prep!.id,
			spanStart: 0,
			spanEnd: 10,
			validTo: 4
		});
		expect(await played()).toEqual(['One']);

		// "From session 2" is written ahead of it as often as after it, so it says nothing.
		await db
			.insert(claim)
			.values({ ...membership, sourceKind: 'gm', authorKind: 'human', validFrom: 2, validTo: 3 });
		expect(await played()).toEqual(['One', 'Three']);
	});

	it('dates a session by its first evening with something done, not its first opening', async () => {
		// The evening at One in the test above was its second declaration: the first, with two
		// places and nothing done, is not the date.
		const dates = await firstActiveEvenings(db, universeId);
		const openings = await db
			.select({ startedAt: sessionContext.startedAt })
			.from(sessionContext)
			.where(eq(sessionContext.sessionEntityId, ids.One!))
			.orderBy(sessionContext.startedAt);
		expect(openings).toHaveLength(3);
		expect(dates.get(ids.One!)).toEqual(openings[2]!.startedAt);
	});

	it('counts a confirmed reveal in it', async () => {
		await revealEntityLive(db, {
			universeId,
			entityId: ids.Sennah!,
			sessionEntityId: ids.Four!,
			confirmedBy: ownerId
		});
		expect(await played()).toEqual(['One', 'Three', 'Four']);
		expect((await nextSessionAfterPlayed(db, universeId))?.name).toBe('Five');
	});

	/** An evening of `session` with these done at the desk, closed. */
	const evening = async (session: string, ...deeds: Record<string, unknown>[]) => {
		const context = await open(session, 'Harbor');
		const ids = [];
		for (const deed of [{ kind: 'start' }, ...deeds, { kind: 'end' }]) {
			const id = randomUUID();
			ids.push(id);
			await db
				.insert(tableAction)
				.values({ id, universeId, eveningId: context.id, action: { id, ...deed } });
		}
		await endSessionContext(db, universeId);
		return { context: context.id, ids };
	};

	it('leaves a session closed at the desk with nothing done, or with it all taken back', async () => {
		await evening('Five', { kind: 'close' }, { kind: 'stopped', text: '' }, { kind: 'sound' });
		const taken = randomUUID();
		const { context } = await evening('Five');
		await db.insert(tableAction).values([
			{ id: taken, universeId, eveningId: context, action: { id: taken, kind: 'note' } },
			{
				id: randomUUID(),
				universeId,
				eveningId: context,
				action: { kind: 'undo', of: taken }
			}
		]);
		expect(await played()).not.toContain('Five');
		expect((await firstActiveEvenings(db, universeId)).has(ids.Five!)).toBe(false);
	});

	it.each([
		{ kind: 'note', text: 'x' },
		{ kind: 'here', present: true },
		{ kind: 'place' },
		{ kind: 'next' },
		{ kind: 'stopped', text: 'At the gate.' }
	])('counts a session with a $kind done in it', async (deed) => {
		const name = `Done ${deed.kind}`;
		const [row] = await db
			.insert(entity)
			.values({ universeId, kindId: SHIPPED_ENTITY_KIND_ID.session, name, slug: unique('done') })
			.returning();
		ids[name] = row!.id;
		await evening(name, deed);
		expect(await played()).toContain(name);
		expect((await firstActiveEvenings(db, universeId)).has(row!.id)).toBe(true);
	});

	it('counts and dates a recorded session, and not a recording thrown away', async () => {
		const [row] = await db
			.insert(entity)
			.values({
				universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.session,
				name: 'Taped',
				slug: unique('taped')
			})
			.returning();
		ids.Taped = row!.id;
		const startedAt = new Date('2026-03-01T20:00:00Z');
		const [taped] = await db
			.insert(recording)
			.values({
				universeId,
				sessionEntityId: row!.id,
				source: 'live',
				language: 'en',
				consentCode: unique('code'),
				state: 'discarded',
				startedAt
			})
			.returning();
		expect(await played()).not.toContain('Taped');
		await db.update(recording).set({ state: 'done' }).where(eq(recording.id, taped!.id));
		expect(await played()).toContain('Taped');
		expect((await firstActiveEvenings(db, universeId)).get(row!.id)).toEqual(startedAt);
	});

	it('leaves a session marked not played until it is taken back or played again', async () => {
		const name = 'Done note';
		await markSessionUnplayed(db, { universeId, entityId: ids[name]! });
		expect(await played()).not.toContain(name);
		expect((await firstActiveEvenings(db, universeId)).has(ids[name]!)).toBe(false);

		await unmarkSessionUnplayed(db, { universeId, entityId: ids[name]! });
		expect(await played()).toContain(name);

		await markSessionUnplayed(db, { universeId, entityId: ids[name]! });
		// Opened and closed with nothing done: still not played.
		await evening(name);
		expect(await played()).not.toContain(name);
		await evening(name, { kind: 'note', text: 'Again.' });
		expect(await played()).toContain(name);
		expect((await firstActiveEvenings(db, universeId)).has(ids[name]!)).toBe(true);
	});
});
