/**
 * LOR-1600: a pin's reveal publishes that entry and not the declared place, never a GM-only
 * one or another world's; an action is refused once the table has moved away from the place
 * the screen showed; only an owner or an editor writes at the table; an NPC draft quotes
 * nothing the model never read; and with generation off "NPC here" calls no model
 * (guardrail 4).
 */
import { closeDb, createDb, entriesRevealedInPart, eq, revealChosen, type Db } from '@canonry/db';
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
import { POST as END } from '../end/+server.js';
import { revealedAmong } from '../_server/pin-cards.js';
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

	function reveal(entityId?: string, placeEntityId: string | undefined = ids.Harbor) {
		return POST(event({ kind: 'reveal', placeEntityId, entityId }));
	}

	async function member(role: 'editor' | 'viewer') {
		const id = `lor-1600-${role}-${randomUUID()}`;
		await db.insert(user).values({ id, name: role, email: `${id}@example.test` });
		await db.insert(universeMember).values({ universeId: universeIds[0]!, userId: id, role });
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

	it('lets an editor act and refuses a viewer every write', async () => {
		const viewer = await member('viewer');
		const action = { kind: 'reveal', placeEntityId: ids.Harbor, entityId: ids.Pell };
		await expect(POST(event(action, viewer))).rejects.toMatchObject({ status: 403 });
		await expect(END(event({}, viewer) as never)).rejects.toMatchObject({ status: 403 });
		expect(await revealed()).toEqual([]);
		const [running] = await db
			.select({ endedAt: sessionContext.endedAt })
			.from(sessionContext)
			.where(eq(sessionContext.universeId, universeIds[0]!));
		expect(running!.endedAt).toBeNull();

		expect((await POST(event(action, await member('editor')))).status).toBe(200);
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

	it('says when players know an entry in an older version, which a tap does not change', async () => {
		const told = () =>
			new Promise<{ older: boolean }>((resolve) => {
				const { unsubscribe } = subscribeTableStream(universeIds[0]!, null, (streamed) => {
					if (streamed.type !== 'reveal') return;
					unsubscribe();
					resolve(streamed.data as { older: boolean });
				});
			});
		let streamed = told();
		await reveal(ids.Pell);
		expect((await streamed).older).toBe(false);

		await db
			.update(entity)
			.set({ body: 'Pell now owes the harbour.' })
			.where(eq(entity.id, ids.Pell!));
		streamed = told();
		await reveal(ids.Pell);
		expect((await streamed).older).toBe(true);
		await db.update(entity).set({ body: '' }).where(eq(entity.id, ids.Pell!));
	});

	it('stops saying the players know an entry once it is for the GM only', async () => {
		expect(await revealedAmong(db, [ids.Pell!])).toEqual(new Set([ids.Pell]));
		await db.update(entity).set({ visibility: 'gm_only' }).where(eq(entity.id, ids.Pell!));
		expect(await revealedAmong(db, [ids.Pell!])).toEqual(new Set());
	});

	it('asks before a tap gives the rest of an entry the players know in part (LOR-1601)', async () => {
		await newEntity('Nell', 'character');
		await db.update(entity).set({ body: 'Nell rows. Nell lies.' }).where(eq(entity.id, ids.Nell!));
		await revealChosen(db, {
			universeId: universeIds[0]!,
			entityId: ids.Nell!,
			sessionEntityId: ids.Night!,
			sentences: ['nell rows.'],
			headings: [],
			claimIds: []
		});
		const read = async () =>
			(
				await db
					.select({ body: revealedEntry.body })
					.from(revealedEntry)
					.where(eq(revealedEntry.entityId, ids.Nell!))
			)[0]!.body;

		await expect(reveal(ids.Nell)).rejects.toMatchObject({ status: 409 });
		expect(await entriesRevealedInPart(db, [ids.Nell!])).toEqual(new Set([ids.Nell]));
		expect(await read()).toBe('Nell rows.');

		const agreed = {
			kind: 'reveal',
			placeEntityId: ids.Harbor,
			entityId: ids.Nell,
			confirmed: true
		};
		expect((await POST(event(agreed))).status).toBe(200);
		expect(await read()).toBe('Nell rows. Nell lies.');
		expect(await entriesRevealedInPart(db, [ids.Nell!])).toEqual(new Set());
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
