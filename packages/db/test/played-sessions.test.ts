/**
 * LOR-1599 (B184 amended): a session is played when something happened in it, a reveal, a
 * note or another table action, or a claim somebody dated at it. Opening the table for it and
 * closing it again leaves it as the next one.
 */
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	closeDb,
	declareSessionContext,
	endSessionContext,
	firstActiveEvenings,
	nextSessionAfterPlayed,
	playedSessionIds,
	revealEntityLive,
	type Db
} from '../src/index.js';
import { claim } from '../src/schema/claim.js';
import { entity } from '../src/schema/entity.js';
import { SHIPPED_ENTITY_KIND_ID } from '../src/schema/entity-kind.js';
import { proposal } from '../src/schema/proposal.js';
import { relationType } from '../src/schema/relation.js';
import { revision } from '../src/schema/revision.js';
import { sessionContext } from '../src/schema/table.js';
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
});
