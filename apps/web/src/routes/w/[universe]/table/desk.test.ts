/**
 * LOR-2283: the desk's routes against Postgres. What the GM does is filed once however often it
 * is sent, a note stays a proposal players never read, what is taken back is taken back, and the
 * copy of the world says what the players have.
 */
import { randomUUID } from 'node:crypto';
import { closeDb, createDb, eq, isNull, sessionsForUniverse, type Db } from '@canonry/db';
import {
	entity,
	proposal,
	revealedEntry,
	sessionContext,
	SHIPPED_ENTITY_KIND_ID,
	tableAction,
	universe,
	universeMember,
	user
} from '@canonry/db/schema';
import { stripSecretsForPlayers } from '@canonry/lang';
import { isHttpError } from '@sveltejs/kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Action, Deed } from '#lib/desk/evening.ts';
import type { DeskWorld } from '#lib/desk/world.ts';
import { testDatabaseUrl } from '../../../../test-database-url.js';
import { eveningActions } from './_server/deeds.js';
import { GET as offer, POST as actions } from './actions/+server.js';
import { POST as bring } from './context/+server.js';
import { POST as log } from './log/+server.js';
import { GET as world } from './world/+server.js';

process.env.DATABASE_URL ??= testDatabaseUrl();

describe('the desk', () => {
	let db: Db;
	const userId = `desk-${randomUUID()}`;
	const slug = `desk-${randomUUID().slice(0, 8)}`;
	let universeId: string;
	const ids: Record<string, string> = {};
	let evening = randomUUID();

	const event = (url: string, body?: unknown) =>
		({
			params: { universe: slug },
			locals: { user: { id: userId }, locale: 'en' },
			url: new URL(url, 'http://localhost'),
			request: new Request(new URL(url, 'http://localhost'), {
				...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) })
			})
		}) as never;

	const action = (deed: Deed, id = randomUUID()): Action =>
		({ ...deed, id, evening, at: new Date().toISOString() }) as Action;

	const send = async (one: Action) => {
		const response = await log(event('/table/log', one));
		return ((await response.json()) as { actions: Action[] }).actions[0];
	};

	const read = async () => (await (await world(event('/table/world'))).json()) as DeskWorld;

	const proposals = () => db.select().from(proposal).where(eq(proposal.universeId, universeId));

	beforeAll(async () => {
		db = createDb(testDatabaseUrl(), { max: 3 });
		await db.insert(user).values({ id: userId, name: 'GM', email: `${userId}@example.test` });
		const [row] = await db
			.insert(universe)
			.values({ ownerUserId: userId, name: 'Desk', slug, kind: 'homebrew', aiEnabled: false })
			.returning();
		universeId = row!.id;
		await db.insert(universeMember).values({ universeId, userId, role: 'owner' });
		for (const [key, kind, body, visibility] of [
			['rat', 'place', 'An inn.', 'revealable'],
			['aldric', 'character', 'A captain. He tore the page.', 'revealable'],
			['mole', 'character', 'A spy.', 'gm_only'],
			['quay', 'place', 'Ropes.', 'revealable']
		] as const) {
			const [added] = await db
				.insert(entity)
				.values({
					universeId,
					kindId: SHIPPED_ENTITY_KIND_ID[kind],
					name: key,
					slug: key,
					body,
					visibility
				})
				.returning();
			ids[key] = added!.id;
		}
		await send(
			action({ kind: 'start', sessionId: null, placeId: ids.rat!, present: [ids.aldric!] })
		);
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
		await db.delete(user).where(eq(user.id, userId));
		await closeDb(db);
	});

	it('opens the evening with its own id and makes the first session', async () => {
		const [context] = await db.select().from(sessionContext).where(eq(sessionContext.id, evening));
		expect(context).toMatchObject({ placeEntityId: ids.rat, endedAt: null });
		const [session] = await db
			.select({ name: entity.name, ordinal: entity.sessionOrdinal })
			.from(entity)
			.where(eq(entity.id, context!.sessionEntityId!));
		expect(session).toEqual({ name: 'Session 1', ordinal: 1 });
	});

	it('files a note once, as the GM’s proposal players never read, and drops it when undone', async () => {
		const note = action({ kind: 'note', text: 'He lied.', aboutId: ids.aldric! });
		await Promise.all([send(note), send(note)]);
		await send(note);

		const filed = await proposals();
		expect(filed).toHaveLength(1);
		expect(filed[0].origin).toBe('gm');
		const { after } = filed[0].patch as { after: string };
		expect(after).toContain('He lied.');
		expect(stripSecretsForPlayers(after)).not.toContain('He lied.');

		await send(action({ kind: 'undo', of: note.id }));
		expect(await proposals()).toEqual([]);
	});

	it('refuses an entry of another world', async () => {
		const refused = await send(
			action({ kind: 'here', entityId: randomUUID(), present: true })
		).catch((error: unknown) => error);
		expect(isHttpError(refused) && refused.status).toBe(404);
	});

	it('reveals with the words it offered, logs it and takes it back', async () => {
		const asked = await offer(event(`/table/actions?entity=${ids.aldric}`));
		expect(await asked.json()).toMatchObject({ sentences: 2 });

		const press = randomUUID();
		const one = await offer(
			event(`/table/actions?entity=${ids.aldric}&sentence=He%20tore%20the%20page.`)
		);
		const { asked: held } = (await one.json()) as { asked: string };
		await actions(
			event('/table/actions', {
				kind: 'reveal',
				asked: held,
				entityId: ids.aldric,
				sentence: 'He tore the page.',
				placeEntityId: ids.rat,
				actionId: press,
				evening
			})
		);
		const told = (await read()).entries.find((one) => one.id === ids.aldric)!;
		expect(told).toMatchObject({ players: 'part', playersText: 'He tore the page.' });

		await send(action({ kind: 'undo', of: press }));
		expect(
			await db.select().from(revealedEntry).where(eq(revealedEntry.entityId, ids.aldric!))
		).toEqual([]);
	});

	it('says nothing of players for an entry that is the GM’s alone', async () => {
		const mole = (await read()).entries.find((one) => one.id === ids.mole)!;
		expect(mole).toMatchObject({ onlyYou: true, players: 'none', playersText: null });
	});

	it('answers nobody who is not a GM of the world', async () => {
		const stranger = {
			...(event('/table/world') as object),
			locals: { user: { id: 'nobody' }, locale: 'en' }
		} as never;
		const refused = await Promise.resolve(world(stranger)).catch((error: unknown) => error);
		expect(isHttpError(refused) && refused.status).toBe(404);
	});

	it('makes a person a voice once, drops the notes not kept and closes', async () => {
		const made = action({ kind: 'made', name: 'Bram Ostler', role: 'innkeeper' });
		const kept = action({ kind: 'note', text: 'Keep me.', aboutId: ids.aldric! });
		const dropped = action({ kind: 'note', text: 'Drop me.', aboutId: ids.aldric! });
		for (const one of [made, kept, dropped]) await send(one);
		await send(action({ kind: 'keepMade', of: made.id, choice: 'keep' }));
		await send(action({ kind: 'keepMade', of: made.id, choice: 'keep' }));
		await send(action({ kind: 'keepNote', of: dropped.id, keep: false }));
		await send(action({ kind: 'end' }));

		const bram = (await read()).entries.filter((one) => one.name === 'Bram Ostler');
		expect(bram.map((one) => [one.kind, one.body])).toEqual([['character', 'innkeeper']]);
		expect((await proposals()).map((row) => (row.evidence as { note: string }).note)).toEqual([
			'Keep me.'
		]);
		const [context] = await db.select().from(sessionContext).where(eq(sessionContext.id, evening));
		expect(context!.endedAt).not.toBeNull();
	});

	/** A new evening at the inn. */
	const open = async () => {
		evening = randomUUID();
		await send(action({ kind: 'start', sessionId: null, placeId: ids.rat!, present: [] }));
	};

	it('publishes nothing once the words differ from those on the card', async () => {
		const card = await offer(event(`/table/actions?entity=${ids.aldric}`));
		const { asked } = (await card.json()) as { asked: string };
		await open();
		await db
			.update(entity)
			.set({ body: 'A captain. He tore the page. He sold the town.' })
			.where(eq(entity.id, ids.aldric!));

		const refused = await Promise.resolve(
			actions(
				event('/table/actions', {
					kind: 'reveal',
					entityId: ids.aldric,
					placeEntityId: ids.rat,
					asked
				})
			)
		).catch((error: unknown) => error);
		expect(isHttpError(refused) && refused.status).toBe(409);
		expect(
			await db.select().from(revealedEntry).where(eq(revealedEntry.entityId, ids.aldric!))
		).toEqual([]);
	});

	it('keeps the evening when the campaign brings a place to the table', async () => {
		await open();
		await send(action({ kind: 'mark', label: 'before' }));
		await bring(event('/table/context', { placeEntityId: ids.quay, sessionEntityId: null }));

		const running = await db.select().from(sessionContext).where(isNull(sessionContext.endedAt));
		const mine = running.filter((one) => one.universeId === universeId);
		expect(mine.map((one) => [one.id, one.placeEntityId])).toEqual([[evening, ids.quay]]);
		const filed = await eveningActions(db, universeId, evening);
		expect(filed.map((one) => one.kind)).toContain('mark');
		expect(filed.at(-1)).toMatchObject({ kind: 'place', placeId: ids.quay });
	});

	it('gives an evening begun before the log its start', async () => {
		await open();
		await db.delete(tableAction).where(eq(tableAction.eveningId, evening));
		await bring(event('/table/context', { placeEntityId: ids.quay }));
		const [first] = await eveningActions(db, universeId, evening);
		expect(first).toMatchObject({ kind: 'start', placeId: ids.rat, evening });
	});

	it('does not let what arrives late override what is newer', async () => {
		await open();
		const old = new Date(Date.now() - 3_600_000).toISOString();
		await send(action({ kind: 'place', placeId: ids.rat!, present: [] }));
		const move = { ...action({ kind: 'place', placeId: ids.quay!, present: [] }), at: old };
		const refused = await send(move).catch((error: unknown) => error);
		expect(isHttpError(refused) && refused.status).toBe(409);

		const start = {
			...action({ kind: 'start', sessionId: null, placeId: ids.quay!, present: [] }),
			evening: randomUUID(),
			at: old
		} as Action;
		const late = await send(start).catch((error: unknown) => error);
		expect(isHttpError(late) && late.status).toBe(409);
		// Pressed again, it is what the GM wants.
		await send({ ...start, anyway: true } as Action);
		const running = await db.select().from(sessionContext).where(isNull(sessionContext.endedAt));
		expect(running.filter((one) => one.universeId === universeId).map((one) => one.id)).toEqual([
			start.evening
		]);
	});

	it('makes one session of a start pressed on two devices at once', async () => {
		await db
			.update(sessionContext)
			.set({ endedAt: new Date() })
			.where(eq(sessionContext.universeId, universeId));
		const sessions = () => sessionsForUniverse(db, universeId);
		const before = await sessions();
		const number = before.at(-1)!.ordinal + 1;
		const press = async () => {
			const start = {
				...action({ kind: 'start', sessionId: null, number, placeId: ids.rat!, present: [] }),
				evening: randomUUID()
			};
			const answer = (await (await log(event('/table/log', start))).json()) as {
				joined?: string;
			};
			return { evening: start.evening, joined: answer.joined };
		};
		const both = await Promise.all([press(), press()]);

		const first = both.find((one) => !one.joined)!;
		expect(both.find((one) => one.joined)?.joined).toBe(first.evening);
		expect((await sessions()).map((one) => one.ordinal)).toEqual([
			...before.map((one) => one.ordinal),
			number
		]);
		const running = await db
			.select({ id: sessionContext.id, universeId: sessionContext.universeId })
			.from(sessionContext)
			.where(isNull(sessionContext.endedAt));
		expect(running.filter((one) => one.universeId === universeId).map((one) => one.id)).toEqual([
			first.evening
		]);
	});
});
