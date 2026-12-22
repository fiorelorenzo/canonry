/**
 * LOR-1250: the connected assistants settings, called the way SvelteKit calls them, on the test
 * database. Only an owner gets in, the switch writes the world it was asked about, and a revoke
 * reaches this world's grants and no other's.
 */
import { randomUUID } from 'node:crypto';
import {
	closeDb,
	createDb,
	eq,
	inArray,
	liveMcpGrants,
	replaceMcpGrants,
	type Db
} from '@canonry/db';
import { oauthClient, universe, universeMember, user } from '@canonry/db/schema';
import { isActionFailure, isHttpError } from '@sveltejs/kit';
import { env } from '#lib/server/runtime-env.ts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { actions, load } from './+page.server.js';
import { load as generalLoad } from '../+page.server.js';

const CLIENT_ID = `https://settings-${randomUUID()}.test/client.json`;

describe('/w/[universe]/settings/assistants', () => {
	let db: Db;
	const users: string[] = [];

	beforeAll(async () => {
		db = createDb(env.DATABASE_URL ?? '', { max: 2 });
		await db.insert(oauthClient).values({
			id: randomUUID(),
			clientId: CLIENT_ID,
			name: 'Settings Assistant',
			redirectUris: ['http://127.0.0.1:8125/callback'],
			clientDiscoveryId: 'cimd'
		});
	});

	afterAll(async () => {
		await db.delete(universe).where(inArray(universe.ownerUserId, users));
		await db.delete(user).where(inArray(user.id, users));
		await db.delete(oauthClient).where(eq(oauthClient.clientId, CLIENT_ID));
		await closeDb(db);
	});

	async function person() {
		const id = randomUUID();
		users.push(id);
		await db
			.insert(user)
			.values({ id, name: 'A Person', email: `assistants-${id}@canonry.invalid` });
		return id;
	}

	async function world(ownerUserId: string, assistantsAllowed: boolean) {
		const [row] = await db
			.insert(universe)
			.values({
				ownerUserId,
				name: 'Settings World',
				slug: `assistants-${randomUUID()}`,
				kind: 'homebrew',
				assistantsAllowed
			})
			.returning();
		return row!;
	}

	function event<T>(slug: string, userId: string, fields: Record<string, string> = {}): T {
		const formData = new FormData();
		for (const [key, value] of Object.entries(fields)) formData.set(key, value);
		return {
			params: { universe: slug },
			locals: { user: { id: userId }, locale: 'en' },
			request: new Request('http://localhost/settings', { method: 'POST', body: formData })
		} as unknown as T;
	}

	type Load = Parameters<typeof load>[0];
	type SetAllowed = Parameters<typeof actions.setAllowed>[0];
	type Revoke = Parameters<typeof actions.revoke>[0];

	const allowedNow = async (id: string) =>
		(
			await db
				.select({ allowed: universe.assistantsAllowed })
				.from(universe)
				.where(eq(universe.id, id))
		)[0]!.allowed;

	it('keeps an editor out of the page and of both actions', async () => {
		const owner = await person();
		const editor = await person();
		const mine = await world(owner, true);
		await db.insert(universeMember).values({ universeId: mine.id, userId: editor, role: 'editor' });
		await replaceMcpGrants(db, {
			userId: owner,
			clientId: CLIENT_ID,
			universeIds: [mine.id],
			scopes: ['canon:read']
		});

		const refused: unknown = await Promise.resolve(load(event<Load>(mine.slug, editor))).catch(
			(err: unknown) => err
		);
		expect(isHttpError(refused) && refused.status).toBe(403);
		const off = await actions.setAllowed(
			event<SetAllowed>(mine.slug, editor, { allowed: 'false' })
		);
		expect(isActionFailure(off) && off.status).toBe(403);
		const revoked = await actions.revoke(
			event<Revoke>(mine.slug, editor, { userId: owner, clientId: CLIENT_ID })
		);
		expect(isActionFailure(revoked) && revoked.status).toBe(403);
		expect(await allowedNow(mine.id)).toBe(true);
		expect(await liveMcpGrants(db, { userId: owner, clientId: CLIENT_ID })).toHaveLength(1);
	});

	it('turns the switch on for this world alone', async () => {
		const owner = await person();
		const mine = await world(owner, false);
		const other = await world(owner, false);

		await actions.setAllowed(event<SetAllowed>(mine.slug, owner, { allowed: 'true' }));

		expect(await allowedNow(mine.id)).toBe(true);
		expect(await allowedNow(other.id)).toBe(false);
	});

	it('revokes a client from this world and leaves it the others', async () => {
		const owner = await person();
		const mine = await world(owner, true);
		const other = await world(owner, true);
		await replaceMcpGrants(db, {
			userId: owner,
			clientId: CLIENT_ID,
			universeIds: [mine.id, other.id],
			scopes: ['canon:read']
		});

		const before = (await load(event<Load>(mine.slug, owner))) as {
			assistants: { name: string; host: string; connectedBy: string | null }[];
		};
		expect(before.assistants).toMatchObject([
			{ name: 'Settings Assistant', host: new URL(CLIENT_ID).host, connectedBy: null }
		]);

		await actions.revoke(event<Revoke>(mine.slug, owner, { userId: owner, clientId: CLIENT_ID }));

		const live = await liveMcpGrants(db, { userId: owner, clientId: CLIENT_ID });
		expect(live.map((grant) => grant.universeId)).toEqual([other.id]);
	});

	it('tells the owner on General when connected assistants are switched off', async () => {
		const owner = await person();
		const editor = await person();
		const connected = await world(owner, true);
		const empty = await world(owner, false);
		await db
			.insert(universeMember)
			.values({ universeId: connected.id, userId: editor, role: 'editor' });
		await replaceMcpGrants(db, {
			userId: owner,
			clientId: CLIENT_ID,
			universeIds: [connected.id],
			scopes: ['canon:read']
		});
		await db
			.update(universe)
			.set({ assistantsAllowed: false })
			.where(eq(universe.id, connected.id));
		const stopped = async (slug: string, userId: string) =>
			(
				(await generalLoad(event<Parameters<typeof generalLoad>[0]>(slug, userId))) as {
					assistantsStopped: boolean;
				}
			).assistantsStopped;

		expect(await stopped(connected.slug, owner)).toBe(true);
		expect(await stopped(empty.slug, owner)).toBe(false);
		// Only an owner can turn them on, so nobody else is told.
		expect(await stopped(connected.slug, editor)).toBe(false);
		await db.update(universe).set({ assistantsAllowed: true }).where(eq(universe.id, connected.id));
		expect(await stopped(connected.slug, owner)).toBe(false);
	});

	it('says whether writing is stopped, which takes suggestions away', async () => {
		const owner = await person();
		const mine = await world(owner, true);
		await db.update(universe).set({ aiEnabled: false }).where(eq(universe.id, mine.id));

		expect(await load(event<Load>(mine.slug, owner))).toMatchObject({ writingStopped: true });
	});
});
