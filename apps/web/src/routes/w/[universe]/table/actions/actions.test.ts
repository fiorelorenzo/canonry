/**
 * LOR-1600: a pin's reveal publishes that entry and not the declared place, never a GM-only
 * one or another world's; an action is refused once the table has moved away from the place
 * the screen showed; only an owner or an editor writes at the table; an NPC draft quotes
 * nothing the model never read; and with generation off "NPC here" calls no model
 * (guardrail 4).
 */
import { closeDb, createDb, eq, type Db } from '@canonry/db';
import {
	entity,
	revealedEntry,
	revelation,
	sessionContext,
	SHIPPED_ENTITY_KIND_ID,
	universe,
	universeMember,
	user
} from '@canonry/db/schema';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { subscribeTableStream } from '#lib/server/table-stream.ts';
import { testDatabaseUrl } from '../../../../../test-database-url.js';
import { revealedAmong } from '../_server/pin-cards.js';
import { fireNpcHere } from '../_server/quick-actions.js';
import { GET, POST } from './+server.js';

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

		await db
			.update(entity)
			.set({ body: 'A harbour with a secret nobody drafting from its name knows.' })
			.where(eq(entity.id, ids.Harbor!));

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

	function event(body: unknown, as = userId) {
		return {
			request: new Request('http://localhost/w/x/table/actions', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(body)
			}),
			params: { universe: slug },
			locals: { user: { id: as }, locale: 'en' }
		} as Parameters<typeof POST>[0];
	}

	/** The question the screen asks before a tap: the counts and what the press must send back. */
	async function question(entityId: string) {
		const response = await GET({
			...event({}),
			url: new URL(`http://localhost/w/x/table/actions?entity=${entityId}`)
		} as unknown as Parameters<typeof GET>[0]);
		return (await response.json()) as { asked: string; sentences: number };
	}

	/** Asks, then presses. */
	async function reveal(entityId?: string, as = userId) {
		const { asked } = await question(entityId ?? ids.Harbor!);
		const body = { kind: 'reveal', placeEntityId: ids.Harbor, entityId, asked };
		return POST(event(body, as));
	}

	async function editor() {
		const id = `lor-1600-editor-${randomUUID()}`;
		await db.insert(user).values({ id, name: 'editor', email: `${id}@example.test` });
		await db
			.insert(universeMember)
			.values({ universeId: universeIds[0]!, userId: id, role: 'editor' });
		return id;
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

	it('refuses an action once the table has moved from the place on screen', async () => {
		for (const kind of ['reveal', 'npc', 'location'] as const) {
			for (const placeEntityId of [ids.Pell, undefined]) {
				await expect(POST(event({ kind, placeEntityId, label: 'Cellar' }))).rejects.toMatchObject({
					status: 409
				});
			}
		}
		expect(await revealed()).toEqual([]);
	});

	it('lets an editor act', async () => {
		expect((await reveal(ids.Pell, await editor())).status).toBe(200);
		await db.delete(revelation).where(eq(revelation.universeId, universeIds[0]!));
	});

	it('quotes nothing from the place in an NPC draft, since only its name was read', async () => {
		const drafted = new Promise<Record<string, unknown>>((resolve) => {
			const { unsubscribe } = subscribeTableStream(universeIds[0]!, null, (streamed) => {
				if (streamed.type !== 'proposal') return;
				unsubscribe();
				resolve((streamed.data as { draft: Record<string, unknown> }).draft);
			});
		});
		await POST(event({ kind: 'npc', placeEntityId: ids.Harbor }));
		const draft = await drafted;
		expect(Object.keys(draft).sort()).toEqual(['body', 'name', 'place']);
		expect(JSON.stringify(draft)).not.toContain('secret');
	});

	it('publishes the person asked for, and the place only when none is named', async () => {
		expect((await reveal(ids.Pell)).status).toBe(200);
		expect(await revealed()).toEqual([ids.Pell]);

		expect((await reveal()).status).toBe(200);
		expect(await revealed()).toEqual([ids.Harbor, ids.Pell].sort());
	});

	it('says nothing was revealed when a tap gives nothing, an older version included', async () => {
		const streamed: string[] = [];
		const { unsubscribe } = subscribeTableStream(universeIds[0]!, null, (message) =>
			streamed.push(message.type)
		);
		await expect(reveal(ids.Pell)).rejects.toMatchObject({ status: 409 });

		await db
			.update(entity)
			.set({ body: 'Pell now owes the harbour.' })
			.where(eq(entity.id, ids.Pell!));
		await expect(reveal(ids.Pell)).rejects.toMatchObject({
			status: 409,
			body: { message: expect.stringContaining('older version') }
		});
		unsubscribe();
		expect(streamed).not.toContain('reveal');
		await db.update(entity).set({ body: '' }).where(eq(entity.id, ids.Pell!));
	});

	it('stops saying the players know an entry once it is for the GM only', async () => {
		expect(await revealedAmong(db, [ids.Pell!])).toEqual(new Set([ids.Pell]));
		await db.update(entity).set({ visibility: 'gm_only' }).where(eq(entity.id, ids.Pell!));
		expect(await revealedAmong(db, [ids.Pell!])).toEqual(new Set());
	});

	it('refuses a press whose question no longer holds, and says what would go now', async () => {
		await newEntity('Nell', 'character');
		const write = (body: string) => db.update(entity).set({ body }).where(eq(entity.id, ids.Nell!));
		await write('Nell rows.');
		const { asked } = await question(ids.Nell!);
		// Written by somebody else while the question stood on the screen.
		await write('Nell rows. Nell lies.');
		const press = (sent?: string) =>
			POST(event({ kind: 'reveal', placeEntityId: ids.Harbor, entityId: ids.Nell, asked: sent }));
		const told = async () =>
			(
				await db
					.select({ body: revealedEntry.body })
					.from(revealedEntry)
					.where(eq(revealedEntry.entityId, ids.Nell!))
			)[0]?.body;

		for (const sent of [asked, undefined]) {
			await expect(press(sent)).rejects.toMatchObject({
				status: 409,
				body: { message: expect.stringContaining('2 sentences') }
			});
		}
		expect(await told()).toBeUndefined();

		expect((await press((await question(ids.Nell!)).asked)).status).toBe(200);
		expect(await told()).toBe('Nell rows. Nell lies.');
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
