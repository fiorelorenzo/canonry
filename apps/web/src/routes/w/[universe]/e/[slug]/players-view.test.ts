/**
 * LOR-1581: the entry's "Players view" is what `/p` renders for that entry. The GM page's load
 * and the players' page's load are compared on an entry with a pending proposal and a secret
 * block, which is where the two once differed.
 */
import { randomUUID } from 'node:crypto';
import { closeDb, createDb, eq, revealEntityLive, type Db } from '@canonry/db';
import { playerAddress } from '@canonry/lang';
import {
	entity,
	proposal,
	SHIPPED_ENTITY_KIND_ID,
	universe,
	universeMember,
	user
} from '@canonry/db/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { load as loadPlayersPage } from '../../../../p/[universe]/[slug]/+page.server.js';
import { testDatabaseUrl } from '../../../../../test-database-url.js';
import { load as loadEntry } from './+page.server.js';

process.env.DATABASE_URL ??= testDatabaseUrl();

describe('the entry page players view (LOR-1581)', () => {
	let db: Db;
	let world: { id: string; name: string; slug: string };
	let ownerId: string;
	let slug: string;
	let address: string;

	beforeAll(async () => {
		db = createDb(testDatabaseUrl(), { max: 2 });
		ownerId = `players-view-${randomUUID()}`;
		await db.insert(user).values({ id: ownerId, name: 'GM', email: `${ownerId}@example.test` });
		const [row] = await db
			.insert(universe)
			.values({ ownerUserId: ownerId, name: 'Players View', slug: ownerId, kind: 'homebrew' })
			.returning();
		world = row!;
		await db
			.insert(universeMember)
			.values({ universeId: world.id, userId: ownerId, role: 'owner' });
		const make = async (kindId: string, name: string, body: string) =>
			(
				await db
					.insert(entity)
					.values({ universeId: world.id, kindId, name, slug: randomUUID(), body })
					.returning()
			)[0]!;
		const session = await make(SHIPPED_ENTITY_KIND_ID.session, 'Session 1', '');
		const aldric = await make(
			SHIPPED_ENTITY_KIND_ID.character,
			'Aldric',
			'Aldric keeps the watch.\n\n:::secret\nAldric sold the gate key.\n:::'
		);
		slug = aldric.slug;
		address = playerAddress('Aldric', aldric.id);
		await revealEntityLive(db, {
			universeId: world.id,
			entityId: aldric.id,
			sessionEntityId: session.id
		});
		await db.insert(proposal).values({
			universeId: world.id,
			trigger: 'ask',
			kind: 'update',
			targetEntityId: aldric.id,
			patch: {
				summary: 'Adds the betrayal.',
				before: aldric.body,
				after: `${aldric.body}\nAldric betrayed the watch.`
			},
			rationale: 'Asked.',
			evidence: {},
			outcome: 'pending'
		});
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, world.id));
		await closeDb(db);
	});

	it('is exactly what /p renders: no proposal, no secret, no GM field', async () => {
		const gm = (await loadEntry({
			params: { universe: world.slug, slug },
			locals: { user: { id: ownerId }, locale: 'en' }
		} as Parameters<typeof loadEntry>[0])) as {
			playersView: unknown;
			review: { drafted: unknown[] };
		};
		const players = await loadPlayersPage({
			params: { universe: world.slug, slug: address },
			parent: async () => ({ universe: world, locale: 'en' })
		} as unknown as Parameters<typeof loadPlayersPage>[0]);

		expect(gm.playersView).toEqual(players);
		// The fixture is one the GM view does mark, or the comparison would prove nothing.
		expect(gm.review.drafted.length).toBeGreaterThan(0);
		const shown = JSON.stringify(gm.playersView);
		expect(shown).toContain('Aldric keeps the watch.');
		expect(shown).not.toContain('betrayed');
		expect(shown).not.toContain('gate key');
	});
});
