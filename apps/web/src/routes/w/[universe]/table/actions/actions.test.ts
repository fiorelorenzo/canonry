/**
 * LOR-1600: a pin's reveal publishes that entry and not the declared place, never a GM-only
 * one or another world's; and with generation off "NPC here" calls no model (guardrail 4).
 */
import { closeDb, createDb, eq, type Db } from '@canonry/db';
import {
	entity,
	revelation,
	sessionContext,
	SHIPPED_ENTITY_KIND_ID,
	universe,
	user
} from '@canonry/db/schema';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { testDatabaseUrl } from '../../../../../test-database-url.js';
import { fireNpcHere } from '../_server/quick-actions.js';
import { POST } from './+server.js';

process.env.DATABASE_URL ??= testDatabaseUrl();

describe('POST .../table/actions', () => {
	let db: Db;
	let userId: string;
	const universeIds: string[] = [];
	let slug: string;
	const ids: Record<string, string> = {};

	async function newUniverse() {
		const [row] = await db
			.insert(universe)
			.values({
				ownerUserId: userId,
				name: 'Table',
				slug: `lor-1600-${randomUUID()}`,
				kind: 'homebrew',
				aiEnabled: false
			})
			.returning();
		universeIds.push(row!.id);
		return row!;
	}

	async function newEntity(
		name: string,
		kind: 'place' | 'character' | 'session',
		universeId = universeIds[0]!,
		visibility: 'gm_only' | 'revealable' = 'revealable'
	) {
		const [row] = await db
			.insert(entity)
			.values({
				universeId,
				kindId: SHIPPED_ENTITY_KIND_ID[kind],
				name,
				slug: randomUUID(),
				visibility
			})
			.returning();
		ids[name] = row!.id;
	}

	beforeAll(async () => {
		db = createDb(testDatabaseUrl(), { max: 3 });
		userId = `lor-1600-${randomUUID()}`;
		await db.insert(user).values({ id: userId, name: 'GM', email: `${userId}@example.test` });
		slug = (await newUniverse()).slug;
		const other = await newUniverse();

		await newEntity('Harbor', 'place');
		await newEntity('Pell', 'character');
		await newEntity('Secret', 'character', universeIds[0]!, 'gm_only');
		await newEntity('Elsewhere', 'character', other.id);
		await newEntity('Night', 'session');

		await db.insert(sessionContext).values({
			universeId: universeIds[0]!,
			placeEntityId: ids.Harbor!,
			sessionEntityId: ids.Night!
		});
	});

	afterAll(async () => {
		for (const id of universeIds) await db.delete(universe).where(eq(universe.id, id));
		await closeDb(db);
	});

	function reveal(entityId?: string) {
		return POST({
			request: new Request('http://localhost/w/x/table/actions', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ kind: 'reveal', entityId })
			}),
			params: { universe: slug },
			locals: { user: { id: userId }, locale: 'en' }
		} as Parameters<typeof POST>[0]);
	}

	async function revealed() {
		const rows = await db
			.select({ entityId: revelation.entityId })
			.from(revelation)
			.where(eq(revelation.universeId, universeIds[0]!));
		return rows.map((row) => row.entityId).sort();
	}

	it('refuses a GM-only entry and one from another world', async () => {
		await expect(reveal(ids.Secret)).rejects.toMatchObject({ status: 400 });
		await expect(reveal(ids.Elsewhere)).rejects.toMatchObject({ status: 404 });
		expect(await revealed()).toEqual([]);
	});

	it('publishes the person asked for, and the place only when none is named', async () => {
		expect((await reveal(ids.Pell)).status).toBe(200);
		expect(await revealed()).toEqual([ids.Pell]);

		expect((await reveal()).status).toBe(200);
		expect(await revealed()).toEqual([ids.Harbor, ids.Pell].sort());
	});

	it('saves an empty NPC without calling a model when generation is off', async () => {
		const modelFactory = vi.fn(() => {
			throw new Error('no model may be built with generation off');
		});
		const resolveModel = vi.fn(async () => {
			throw new Error('no model may be resolved with generation off');
		});

		const result = await fireNpcHere({
			db,
			universeId: universeIds[0]!,
			userId,
			placeEntityId: ids.Harbor!,
			placeName: 'Harbor',
			placeBody: '',
			placeLanguage: 'en',
			sessionEntityId: ids.Night!,
			locale: 'en',
			aiEnabled: false,
			modelFactory,
			gateway: { resolveModel } as never
		});

		expect(result.drafted).toBe('scaffold');
		expect(result.proposal.origin).toBe('gm');
		expect(modelFactory).not.toHaveBeenCalled();
		expect(resolveModel).not.toHaveBeenCalled();
	});
});
