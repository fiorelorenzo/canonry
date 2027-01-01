/**
 * LOR-1257 through the route the editor posts to: a new name becomes an entry only through the
 * click's own draft and its accept.
 */
import { randomUUID } from 'node:crypto';
import {
	closeDb,
	createDb,
	eq,
	rejectProposal,
	rejectedNames,
	lockDerivation,
	type Db
} from '@canonry/db';
import {
	SHIPPED_ENTITY_KIND_ID,
	claim,
	entity,
	proposal,
	relationType,
	universe,
	user
} from '@canonry/db/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { POST as create } from './pause/entry/+server.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

describe('the paragraph the GM paused on', () => {
	let db: Db;
	const userId = `pause-${randomUUID()}`;
	let universeId: string;
	const slug = `pause-${randomUUID().slice(0, 8)}`;
	const paragraph = 'We met Borin where Aldric used to drink.';

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 3 });
		await db.insert(user).values({ id: userId, name: 'GM', email: `${userId}@example.test` });
		const [world] = await db
			.insert(universe)
			.values({ ownerUserId: userId, name: 'Pause', slug, kind: 'homebrew' })
			.returning();
		universeId = world!.id;
		const [aldric] = await db
			.insert(entity)
			.values({
				universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'Aldric',
				slug: 'aldric'
			})
			.returning();
		await db.insert(entity).values({
			universeId,
			kindId: SHIPPED_ENTITY_KIND_ID.session,
			name: 'Session 4',
			slug: 'session-4',
			sessionOrdinal: 4
		});
		await db.insert(entity).values({
			universeId,
			kindId: SHIPPED_ENTITY_KIND_ID.place,
			name: 'Harbour',
			slug: 'harbour'
		});
		const [status] = await db
			.select({ id: relationType.id })
			.from(relationType)
			.where(eq(relationType.key, 'status'));
		await db.transaction(async (tx) => {
			await lockDerivation(tx, universeId);
			await tx.insert(claim).values({
				universeId,
				subjectEntityId: aldric!.id,
				predicateId: status!.id,
				objectLiteral: { value: 'dead' },
				sourceKind: 'gm',
				authorKind: 'human',
				validFrom: 2
			});
		});
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
		await db.delete(user).where(eq(user.id, userId));
		await closeDb(db);
	});

	function event<T>(body: unknown): T {
		return {
			params: { universe: slug, slug: 'harbour' },
			locals: { user: { id: userId }, locale: 'en' },
			request: new Request('http://localhost/pause', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		} as unknown as T;
	}

	it('files a draft for the one name clicked, which its accept makes the entry', async () => {
		const before = await db.select().from(entity).where(eq(entity.universeId, universeId));
		const response = await create(
			event<Parameters<typeof create>[0]>({ name: 'Borin', kind: 'character', sentence: paragraph })
		);
		const { proposalId } = (await response.json()) as { proposalId: string };

		// Filed, not made: the accept is the click's own second step.
		expect(await db.select().from(entity).where(eq(entity.universeId, universeId))).toHaveLength(
			before.length
		);
		const [row] = await db.select().from(proposal).where(eq(proposal.id, proposalId));
		expect(row).toMatchObject({
			outcome: 'pending',
			kind: 'draft_entity',
			patch: { name: 'Borin', type: 'character' }
		});

		await rejectProposal(db, { universeId, proposalId, reason: null, decidedBy: userId });
		expect(await rejectedNames(db, universeId)).toEqual(['borin']);
	});

	it('refuses a name its sentence does not hold', async () => {
		await expect(
			create(
				event<Parameters<typeof create>[0]>({
					name: 'Nobody',
					kind: 'character',
					sentence: paragraph
				})
			)
		).rejects.toMatchObject({ status: 400 });
	});
});
