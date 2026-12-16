import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	assistantsConnectedToUniverse,
	closeDb,
	liveMcpGrants,
	McpGrantError,
	replaceMcpGrants,
	revokeMcpGrants,
	universesGrantableToAssistants,
	type Db
} from '../src/index.js';
import { mcpGrant, oauthClient, oauthConsent, oauthRefreshToken } from '../src/schema/oauth.js';
import { universe, universeMember } from '../src/schema/universe.js';
import { and, eq } from 'drizzle-orm';
import { insertHomebrewUniverse, insertUser, testDb } from './helpers.js';

async function insertClient(db: Db): Promise<string> {
	const clientId = `https://client-${randomUUID()}.test/client.json`;
	await db.insert(oauthClient).values({
		id: randomUUID(),
		clientId,
		name: 'A test assistant',
		redirectUris: ['http://127.0.0.1:9/callback'],
		clientDiscoveryId: 'cimd'
	});
	return clientId;
}

describe('MCP grants (LOR-1246)', () => {
	let db: Db;

	beforeAll(() => {
		db = testDb();
	});

	afterAll(async () => {
		await closeDb(db);
	});

	it('offers a universe to its owner only, however it records the ownership', async () => {
		const owner = await insertUser(db);
		const recorded = await insertHomebrewUniverse(db, { ownerUserId: owner.id });
		const other = await insertUser(db);
		const viaMember = await insertHomebrewUniverse(db, { ownerUserId: other.id });
		const asEditor = await insertHomebrewUniverse(db, { ownerUserId: other.id });
		await db.insert(universeMember).values([
			{ universeId: viaMember.id, userId: owner.id, role: 'owner' },
			{ universeId: asEditor.id, userId: owner.id, role: 'editor' }
		]);

		const offered = await universesGrantableToAssistants(db, owner.id);
		expect(offered.map((row) => row.id).sort()).toEqual([recorded.id, viaMember.id].sort());
	});

	it('replaces the earlier grants of a client instead of adding to them', async () => {
		const owner = await insertUser(db);
		const first = await insertHomebrewUniverse(db, { ownerUserId: owner.id, name: 'A' });
		const second = await insertHomebrewUniverse(db, { ownerUserId: owner.id, name: 'B' });
		const clientId = await insertClient(db);

		await replaceMcpGrants(db, {
			userId: owner.id,
			clientId,
			universeIds: [first.id, second.id],
			scopes: ['canon:read', 'canon:propose']
		});
		await replaceMcpGrants(db, {
			userId: owner.id,
			clientId,
			universeIds: [second.id],
			scopes: ['canon:read']
		});

		const live = await liveMcpGrants(db, { userId: owner.id, clientId });
		expect(live.map((grant) => [grant.universeId, grant.scopes])).toEqual([
			[second.id, ['canon:read']]
		]);
	});

	it('writes nothing for a universe that is not the user’s, an empty choice or an unknown scope', async () => {
		const owner = await insertUser(db);
		const mine = await insertHomebrewUniverse(db, { ownerUserId: owner.id });
		const theirs = await insertHomebrewUniverse(db);
		const clientId = await insertClient(db);
		await replaceMcpGrants(db, {
			userId: owner.id,
			clientId,
			universeIds: [mine.id],
			scopes: ['canon:read']
		});

		await expect(
			replaceMcpGrants(db, {
				userId: owner.id,
				clientId,
				universeIds: [mine.id, theirs.id],
				scopes: ['canon:read', 'canon:propose']
			})
		).rejects.toBeInstanceOf(McpGrantError);
		await expect(
			replaceMcpGrants(db, { userId: owner.id, clientId, universeIds: [], scopes: ['canon:read'] })
		).rejects.toBeInstanceOf(McpGrantError);
		await expect(
			replaceMcpGrants(db, {
				userId: owner.id,
				clientId,
				universeIds: [mine.id],
				scopes: ['canon:delete']
			})
		).rejects.toBeInstanceOf(McpGrantError);

		// The refusals left the earlier choice exactly as it was.
		const live = await liveMcpGrants(db, { userId: owner.id, clientId });
		expect(live.map((grant) => [grant.universeId, grant.scopes])).toEqual([
			[mine.id, ['canon:read']]
		]);
	});

	it('stops reaching a universe the user no longer owns, without a cleanup step', async () => {
		const owner = await insertUser(db);
		const successor = await insertUser(db);
		const world = await insertHomebrewUniverse(db, { ownerUserId: owner.id });
		const clientId = await insertClient(db);
		await replaceMcpGrants(db, {
			userId: owner.id,
			clientId,
			universeIds: [world.id],
			scopes: ['canon:read']
		});
		expect(await liveMcpGrants(db, { userId: owner.id, clientId })).toHaveLength(1);

		await db.update(universe).set({ ownerUserId: successor.id }).where(eq(universe.id, world.id));
		expect(await liveMcpGrants(db, { userId: owner.id, clientId })).toEqual([]);
	});

	it('revokes one universe and leaves the client connected to the rest', async () => {
		const owner = await insertUser(db);
		const kept = await insertHomebrewUniverse(db, { ownerUserId: owner.id, name: 'Kept' });
		const dropped = await insertHomebrewUniverse(db, { ownerUserId: owner.id, name: 'Dropped' });
		const clientId = await insertClient(db);
		await replaceMcpGrants(db, {
			userId: owner.id,
			clientId,
			universeIds: [kept.id, dropped.id],
			scopes: ['canon:read']
		});
		await db.insert(oauthConsent).values({
			id: randomUUID(),
			clientId,
			userId: owner.id,
			scopes: ['canon:read'],
			createdAt: new Date(),
			updatedAt: new Date()
		});

		expect(await revokeMcpGrants(db, { userId: owner.id, clientId, universeId: dropped.id })).toBe(
			1
		);

		const live = await liveMcpGrants(db, { userId: owner.id, clientId });
		expect(live.map((grant) => grant.universeId)).toEqual([kept.id]);
		// Still connected: the stored consent survives, so nothing about the client changed.
		const consents = await db
			.select()
			.from(oauthConsent)
			.where(eq(oauthConsent.clientId, clientId));
		expect(consents).toHaveLength(1);
		expect(await assistantsConnectedToUniverse(db, dropped.id)).toEqual([]);
		expect((await assistantsConnectedToUniverse(db, kept.id)).map((a) => a.clientName)).toEqual([
			'A test assistant'
		]);
	});

	it('revoking the last universe also ends the consent and the refresh tokens', async () => {
		const owner = await insertUser(db);
		const bystander = await insertUser(db);
		const world = await insertHomebrewUniverse(db, { ownerUserId: owner.id });
		const clientId = await insertClient(db);
		await replaceMcpGrants(db, {
			userId: owner.id,
			clientId,
			universeIds: [world.id],
			scopes: ['canon:read']
		});
		const now = new Date();
		const later = new Date(now.getTime() + 60_000);
		for (const userId of [owner.id, bystander.id]) {
			await db.insert(oauthConsent).values({
				id: randomUUID(),
				clientId,
				userId,
				scopes: ['canon:read'],
				createdAt: now,
				updatedAt: now
			});
			await db.insert(oauthRefreshToken).values({
				id: randomUUID(),
				token: randomUUID(),
				clientId,
				userId,
				scopes: ['canon:read', 'offline_access'],
				createdAt: now,
				expiresAt: later
			});
		}

		await revokeMcpGrants(db, { userId: owner.id, clientId });

		const consents = await db
			.select()
			.from(oauthConsent)
			.where(eq(oauthConsent.clientId, clientId));
		expect(consents.map((row) => row.userId)).toEqual([bystander.id]);
		const refresh = await db
			.select({ userId: oauthRefreshToken.userId, revoked: oauthRefreshToken.revoked })
			.from(oauthRefreshToken)
			.where(eq(oauthRefreshToken.clientId, clientId));
		expect(refresh.find((row) => row.userId === owner.id)?.revoked).toBeInstanceOf(Date);
		expect(refresh.find((row) => row.userId === bystander.id)?.revoked).toBeNull();
	});

	it('drops a universe’s grants when the universe is deleted', async () => {
		const owner = await insertUser(db);
		const world = await insertHomebrewUniverse(db, { ownerUserId: owner.id });
		const clientId = await insertClient(db);
		await replaceMcpGrants(db, {
			userId: owner.id,
			clientId,
			universeIds: [world.id],
			scopes: ['canon:read']
		});

		await db.delete(universe).where(eq(universe.id, world.id));

		const rows = await db
			.select()
			.from(mcpGrant)
			.where(and(eq(mcpGrant.userId, owner.id), eq(mcpGrant.clientId, clientId)));
		expect(rows).toEqual([]);
	});
});
