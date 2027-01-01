/**
 * LOR-2253: the drafts beside the room are the ones asked of the Loremaster tonight, for the place
 * the party is at, that still wait. Real queries against Postgres.
 */
import { randomUUID } from 'node:crypto';
import {
	closeDb,
	createDb,
	eq,
	tapOffer,
	runningSessionContext,
	type Db
} from '@canonry/db';
import {
	entity,
	proposal,
	sessionContext,
	SHIPPED_ENTITY_KIND_ID,
	universe,
	user
} from '@canonry/db/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testDatabaseUrl } from '../../../../test-database-url.js';
import { eveningDrafts } from './_server/arrivals.js';
import { fireNpcHere } from './_server/quick-actions.js';

process.env.DATABASE_URL ??= testDatabaseUrl();

describe('the drafts beside the room', () => {
	let db: Db;
	const userId = `drafts-${randomUUID()}`;
	let universeId: string;
	const ids: Record<string, string> = {};

	const move = async (place: string) => {
		await db
			.update(sessionContext)
			.set({ placeEntityId: ids[place]! })
			.where(eq(sessionContext.universeId, universeId));
	};

	/** "NPC here" with generation off: the scaffold, filed without a model. */
	const npc = (place: string) =>
		fireNpcHere({
			db,
			universeId,
			userId,
			placeEntityId: ids[place]!,
			placeName: place,
			locale: 'en',
			placeLanguage: null,
			placeBody: '',
			sessionEntityId: null,
			aiEnabled: false
		} as Parameters<typeof fireNpcHere>[0]);

	const reveal = async (who: string) =>
		fireMarkAsRevealed(
			{ db, universeId, sessionEntityId: ids.session!, locale: 'en' } as Parameters<
				typeof fireMarkAsRevealed
			>[0],
			ids[who]!,
			userId,
			{
				pictures: false,
				marked: false,
				asked: (await tapOffer(db, universeId, ids[who]!))!.asked
			}
		);

	const said = async () => {
		const context = await runningSessionContext(db, universeId);
		return (await eveningDrafts(db, universeId, context!)).map((one) => one.draft.place);
	};

	beforeAll(async () => {
		db = createDb(testDatabaseUrl(), { max: 2 });
		await db.insert(user).values({ id: userId, name: 'GM', email: `${userId}@example.test` });
		const [row] = await db
			.insert(universe)
			.values({ ownerUserId: userId, name: 'Drafts', slug: userId, kind: 'homebrew' })
			.returning();
		universeId = row!.id;
		for (const name of ['rat', 'cairnmouth']) {
			const [added] = await db
				.insert(entity)
				.values({ universeId, kindId: SHIPPED_ENTITY_KIND_ID.place, name, slug: name })
				.returning();
			ids[name] = added!.id;
		}
		await db.insert(sessionContext).values({ universeId, placeEntityId: ids.rat });
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
		await db.delete(user).where(eq(user.id, userId));
		await closeDb(db);
	});

	it('drops a draft with the place it was made for, and once it is decided', async () => {
		await npc('rat');
		expect(await said()).toEqual(['rat']);

		await move('cairnmouth');
		expect(await said()).toEqual([]);

		await npc('cairnmouth');
		await db
			.update(proposal)
			.set({ outcome: 'rejected' })
			.where(eq(proposal.universeId, universeId));
		expect(await said()).toEqual([]);
	});
});
