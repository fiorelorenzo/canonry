/**
 * LOR-1234 (B22): table mode pins from the claims that hold at the session the GM declared. A
 * neighbour whose only edge ended at session 5 is pinned while the table runs session 5 and not
 * at session 6, on both paths that fill the instant lane: the declare route's own response and
 * the layout's initial load, which is what a reload reads. With no session declared every active
 * claim is walked, as before, because there is nothing to hold an interval against.
 */
import { randomUUID } from 'node:crypto';
import { closeDb, createDb, eq, type Db } from '@canonry/db';
import {
	claim,
	entity,
	relationType,
	SHIPPED_ENTITY_KIND_ID,
	universe,
	universeMember,
	user
} from '@canonry/db/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { load as layoutLoad } from '../+layout.server.js';
import { POST } from './+server.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

const unique = (prefix: string) => `${prefix}-${randomUUID().slice(0, 8)}`;

describe('table mode holds the pins to the declared session (LOR-1234)', () => {
	let db: Db;
	let userId: string;
	let universeId: string;
	let universeSlug: string;
	let placeId: string;
	let leftAtFiveId: string;
	let stayedId: string;
	const sessionIds: string[] = [];

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 3 });
		userId = unique('interval-pins-user');
		await db
			.insert(user)
			.values({ id: userId, name: 'Interval Pins', email: `${userId}@example.test` });
		universeSlug = unique('interval-pins');
		const [uni] = await db
			.insert(universe)
			.values({ ownerUserId: userId, name: 'Interval Pins', slug: universeSlug, kind: 'homebrew' })
			.returning();
		if (!uni) throw new Error('universe insert did not return a row');
		universeId = uni.id;
		await db.insert(universeMember).values({ universeId, userId, role: 'owner' });

		// Six sessions, which the database numbers 1 to 6.
		for (let i = 1; i <= 6; i += 1) {
			const [row] = await db
				.insert(entity)
				.values({
					universeId,
					kindId: SHIPPED_ENTITY_KIND_ID.session,
					name: `Session ${i}`,
					slug: unique(`session-${i}`)
				})
				.returning();
			sessionIds.push(row!.id);
		}
		const [place, leftAtFive, stayed] = await db
			.insert(entity)
			.values([
				{
					universeId,
					kindId: SHIPPED_ENTITY_KIND_ID.place,
					name: 'Cairnmouth',
					slug: unique('cairnmouth')
				},
				{
					universeId,
					kindId: SHIPPED_ENTITY_KIND_ID.character,
					name: 'Left After Five',
					slug: unique('left')
				},
				{
					universeId,
					kindId: SHIPPED_ENTITY_KIND_ID.character,
					name: 'Always There',
					slug: unique('there')
				}
			])
			.returning();
		placeId = place!.id;
		leftAtFiveId = leftAtFive!.id;
		stayedId = stayed!.id;
		const [rel] = await db
			.insert(relationType)
			.values({
				universeId,
				label: 'found in',
				inverseLabel: 'contains',
				cardinality: 'many_to_many',
				allowedFrom: ['character'],
				allowedTo: ['place']
			})
			.returning({ id: relationType.id });
		await db.insert(claim).values([
			{
				universeId,
				predicateId: rel!.id,
				subjectEntityId: leftAtFiveId,
				objectEntityId: placeId,
				sourceKind: 'gm',
				authorKind: 'human',
				validTo: 5
			},
			{
				universeId,
				predicateId: rel!.id,
				subjectEntityId: stayedId,
				objectEntityId: placeId,
				sourceKind: 'gm',
				authorKind: 'human'
			}
		]);
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
		await db.delete(user).where(eq(user.id, userId));
		await closeDb(db);
	});

	async function declare(sessionEntityId: string | null) {
		const res = await POST({
			request: new Request('http://localhost/w/x/table/context', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ placeEntityId: placeId, sessionEntityId })
			}),
			params: { universe: universeSlug },
			locals: { user: { id: userId }, locale: 'en' }
		} as Parameters<typeof POST>[0]);
		const body = (await res.json()) as { pinned: Array<{ entityId: string }> };
		return body.pinned.map((pin) => pin.entityId).sort();
	}

	async function reload() {
		const data = (await layoutLoad({
			request: new Request('http://localhost/w/x/table'),
			params: { universe: universeSlug },
			locals: { user: { id: userId }, locale: 'en' }
		} as Parameters<typeof layoutLoad>[0])) as { pins: Array<{ entityId: string }> };
		return data.pins.map((pin) => pin.entityId).sort();
	}

	it('pins the neighbour at the session its edge ends at, and not at the next', async () => {
		const both = [leftAtFiveId, stayedId].sort();
		// Session 5: the edge ends here, and an end is inclusive.
		expect(await declare(sessionIds[4]!)).toEqual(both);
		expect(await reload()).toEqual(both);
		// Session 6: it is over, on the declare route's response and on a reload alike.
		expect(await declare(sessionIds[5]!)).toEqual([stayedId]);
		expect(await reload()).toEqual([stayedId]);
		// An earlier session pins both again: the world as it stood then.
		expect(await declare(sessionIds[0]!)).toEqual(both);
	});

	it('walks every active claim when the declaration names no session', async () => {
		expect(await declare(null)).toEqual([leftAtFiveId, stayedId].sort());
		expect(await reload()).toEqual([leftAtFiveId, stayedId].sort());
	});
});
