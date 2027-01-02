/**
 * LOR-2283: what the GM does at the desk, filed once each. The device gives every action its id
 * and its evening, so one sent again after a lost network or a reload is answered with what was
 * filed the first time, and the actions of an evening replayed give its state (`reduce`).
 */
import { randomUUID } from 'node:crypto';
import { error } from '@sveltejs/kit';
import {
	and,
	asc,
	createEntity,
	endSessionContext,
	eq,
	takeBack,
	isNull,
	ne,
	sessionsForUniverse,
	sql,
	type Db,
	type SessionContextRow
} from '@canonry/db';
import { entity, sessionContext, tableAction } from '@canonry/db/schema';
import { z } from 'zod';
import { MAX_NAME_CHARS, MAX_NOTE_CHARS } from '#lib/bounds.ts';
import { reduce, type Action } from '#lib/desk/evening.ts';
import { indexWorld, peopleAt } from '#lib/desk/world.ts';
import { messages, type Locale } from '#lib/i18n/index.ts';
import { undoReveal } from '#lib/server/reveal.ts';
import { publishTableEvent } from '#lib/server/table-stream.ts';
import { dropNote, fileNote } from './notes.ts';
import { deskWorld } from './world.ts';

const id = z.uuid();
const name = z.string().trim().min(1).max(MAX_NAME_CHARS);
const short = z.string().max(MAX_NAME_CHARS);
const note = z.string().trim().min(1).max(MAX_NOTE_CHARS);
const present = z.array(id).max(200);

const base = { id, evening: id, at: z.iso.datetime() };
const deed = <K extends string, S extends z.ZodRawShape>(kind: K, shape: S) =>
	z.object({ ...base, kind: z.literal(kind), ...shape });

/** What a device may send. A reveal is not among them: the server files it as it reveals. */
export const ActionInput = z.discriminatedUnion('kind', [
	deed('start', {
		sessionId: id.nullable(),
		number: z.number().int().min(1).optional(),
		placeId: id.nullable(),
		present,
		anyway: z.boolean().optional()
	}),
	deed('place', { placeId: id.nullable(), present, anyway: z.boolean().optional() }),
	deed('here', { entityId: id, present: z.boolean() }),
	deed('note', { text: note, aboutId: id.nullable() }),
	deed('mark', { label: short }),
	deed('hide', { entityId: id }),
	deed('made', { name, role: short }),
	deed('gone', { name }),
	deed('name', { name }),
	deed('turns', {
		order: z.array(z.object({ name, score: z.number().int().min(0).max(999).nullable() })).max(60)
	}),
	deed('next', {}),
	deed('turnsEnd', {}),
	deed('roll', {
		label: short,
		total: z.number().int(),
		rolls: z.array(z.number().int()).max(100),
		sides: z.number().int().min(2).max(1000).optional(),
		advantage: z.enum(['advantage', 'disadvantage']).optional(),
		table: z.boolean().optional()
	}),
	deed('time', { words: name }),
	deed('sound', { placeId: id.nullable() }),
	deed('close', {}),
	deed('reopen', {}),
	deed('stopped', { text: z.string().max(MAX_NOTE_CHARS) }),
	deed('nextDate', { date: z.union([z.iso.date(), z.literal('')]) }),
	deed('keepNote', { of: id, keep: z.boolean() }),
	deed('keepMade', { of: id, choice: z.enum(['keep', 'same', 'no']) }),
	deed('end', {}),
	deed('undo', { of: id })
]);

export async function eveningActions(
	conn: Db,
	universeId: string,
	eveningId: string
): Promise<Action[]> {
	const rows = await conn
		.select({ action: tableAction.action })
		.from(tableAction)
		.where(and(eq(tableAction.universeId, universeId), eq(tableAction.eveningId, eveningId)))
		.orderBy(asc(tableAction.seq));
	return rows.map((row) => row.action as unknown as Action);
}

/** Writes one action at the end of its evening; the writer has checked it. */
export async function appendAction(conn: Db, universeId: string, action: Action): Promise<void> {
	await conn
		.insert(tableAction)
		.values({
			id: action.id,
			universeId,
			eveningId: action.evening,
			action: action as unknown as Record<string, unknown>
		})
		.onConflictDoNothing();
}

export interface Filing {
	universeId: string;
	userId: string;
	locale: Locale;
}

async function owned(conn: Db, universeId: string, entityIds: (string | null)[]): Promise<void> {
	const ids = [...new Set(entityIds.filter((one) => one !== null))];
	if (!ids.length) return;
	const found = await conn.query.entity.findMany({
		where: (entity, { and, eq, inArray }) =>
			and(eq(entity.universeId, universeId), inArray(entity.id, ids)),
		columns: { id: true }
	});
	if (found.length !== ids.length) error(404, 'No such entry.');
}

/** Opens the evening the action names, ending another one still running. Where the session it
 * means is already running, pressed twice or on two devices, answers that one's id. */
async function open(
	conn: Db,
	filing: Filing,
	action: Extract<Action, { kind: 'start' }>
): Promise<Action> {
	await owned(conn, filing.universeId, [action.sessionId, action.placeId, ...action.present]);
	const [kept] = await conn
		.select({ sessionId: sessionContext.sessionEntityId })
		.from(sessionContext)
		.where(
			and(eq(sessionContext.id, action.evening), eq(sessionContext.universeId, filing.universeId))
		);
	if (kept) return { ...action, sessionId: kept.sessionId };
	let sessionId = action.sessionId;
	if (!sessionId) {
		const sessions = await sessionsForUniverse(conn, filing.universeId);
		// The number offered may be taken by now: that session is the one meant.
		sessionId = sessions.find((one) => one.ordinal === action.number)?.id ?? null;
		if (!sessionId) {
			const number = Math.max(0, ...sessions.map((one) => one.ordinal)) + 1;
			const created = await createEntity(conn, {
				universeId: filing.universeId,
				type: 'session',
				name: messages(filing.locale).table.server.sessionName(number)
			});
			sessionId = created.id;
		}
	}
	const [running] = await conn
		.select({
			id: sessionContext.id,
			sessionId: sessionContext.sessionEntityId,
			startedAt: sessionContext.startedAt
		})
		.from(sessionContext)
		.where(
			and(
				eq(sessionContext.universeId, filing.universeId),
				isNull(sessionContext.endedAt),
				ne(sessionContext.id, action.evening)
			)
		);
	if (running?.sessionId === sessionId) return { ...action, sessionId, evening: running.id };
	// Sent late: an evening started since is newer than this one, and ends only on a second press.
	const at = new Date(Math.min(Date.parse(action.at), Date.now()));
	if (running && running.startedAt > at && !action.anyway) {
		error(409, messages(filing.locale).table.server.newerEvening);
	}
	await conn
		.update(sessionContext)
		.set({ endedAt: sql`now()` })
		.where(
			and(
				eq(sessionContext.universeId, filing.universeId),
				isNull(sessionContext.endedAt),
				ne(sessionContext.id, action.evening)
			)
		);
	await conn.insert(sessionContext).values({
		id: action.evening,
		universeId: filing.universeId,
		placeEntityId: action.placeId,
		sessionEntityId: sessionId,
		startedAt: at
	});
	return { ...action, sessionId };
}

/** What an action changes outside the log. Answers the action as it is to be filed. */
async function effect(conn: Db, filing: Filing, action: Action): Promise<Action> {
	const { universeId, locale } = filing;
	if (action.kind === 'start') return open(conn, filing, action);

	const [evening] = await conn
		.select()
		.from(sessionContext)
		.where(and(eq(sessionContext.id, action.evening), eq(sessionContext.universeId, universeId)));
	if (!evening) error(409, messages(locale).table.server.eveningGone);

	switch (action.kind) {
		case 'place': {
			await owned(conn, universeId, [action.placeId, ...action.present]);
			const moves = await eveningActions(conn, universeId, evening.id);
			if (!action.anyway && moves.some((one) => one.kind === 'place' && one.at > action.at)) {
				error(409, messages(locale).table.server.movedSince);
			}
			await conn
				.update(sessionContext)
				.set({ placeEntityId: action.placeId })
				.where(eq(sessionContext.id, evening.id));
			break;
		}
		case 'here':
			await owned(conn, universeId, [action.entityId]);
			break;
		case 'note': {
			await owned(conn, universeId, [action.aboutId]);
			// About nobody in particular is about the evening.
			const target = action.aboutId ?? evening.sessionEntityId ?? evening.placeEntityId;
			if (target) {
				await fileNote(conn, {
					universeId,
					targetEntityId: target,
					note: action.text,
					clientId: action.id,
					eveningId: evening.id,
					at: new Date(action.at),
					locale
				});
			}
			break;
		}
		case 'hide':
			await owned(conn, universeId, [action.entityId]);
			await takeBack(conn, {
				universeId,
				entityId: action.entityId,
				thing: { kind: 'page' },
				userId: filing.userId
			});
			break;
		case 'time':
			await conn
				.update(sessionContext)
				.set({ moment: action.words })
				.where(eq(sessionContext.id, evening.id));
			break;
		case 'keepMade': {
			if (action.choice !== 'keep') break;
			const actions = await eveningActions(conn, universeId, evening.id);
			const made = reduce(actions).made.find((one) => one.id === action.of);
			// Made a voice by one press, once.
			if (!made || made.choice === 'keep') break;
			const created = await createEntity(conn, {
				universeId,
				type: 'character',
				name: made.name
			});
			if (made.role) {
				await conn.update(entity).set({ body: made.role }).where(eq(entity.id, created.id));
			}
			break;
		}
		case 'undo': {
			const actions = await eveningActions(conn, universeId, evening.id);
			const undone = actions.find((one) => one.id === action.of);
			if (!undone) error(409, messages(locale).table.server.eveningGone);
			if (undone.kind === 'note') await dropNote(conn, universeId, undone.id);
			if (undone.kind === 'reveal') {
				const taken = await undoReveal(
					conn,
					{ userId: filing.userId, universeId, token: undone.token },
					locale
				);
				if (!taken) error(409, messages(locale).reveal.undoFailed);
			}
			if (undone.kind === 'place' || undone.kind === 'time') {
				const state = reduce([...actions, action]);
				await conn
					.update(sessionContext)
					.set({ placeEntityId: state.placeId, moment: state.time })
					.where(eq(sessionContext.id, evening.id));
			}
			break;
		}
		case 'end': {
			// Notes the GM said not to keep go with the evening.
			const state = reduce(await eveningActions(conn, universeId, evening.id));
			for (const one of state.notes) {
				if (!one.keep) await dropNote(conn, universeId, one.id);
			}
			if (evening.endedAt === null) await endSessionContext(conn, universeId);
			break;
		}
	}
	return action;
}

/** Files one action, once, and answers it as filed. */
export async function fileAction(conn: Db, filing: Filing, action: Action): Promise<Action> {
	const filed = await conn.transaction(async (transaction) => {
		const tx = transaction as unknown as Db;
		// One desk action of a world at a time: two devices, or one sending twice.
		await tx.execute(
			sql`select pg_advisory_xact_lock(hashtextextended(${`canonry:desk:${filing.universeId}`}, 0))`
		);
		const [kept] = await tx
			.select({ action: tableAction.action, universeId: tableAction.universeId })
			.from(tableAction)
			.where(eq(tableAction.id, action.id));
		if (kept) {
			if (kept.universeId !== filing.universeId) error(404, 'No such action.');
			return { action: kept.action as unknown as Action, again: true };
		}
		const done = await effect(tx, filing, action);
		// A start that joined a running evening is not something done in it.
		if (done.evening !== action.evening) return { action: done, again: true };
		await appendAction(tx, filing.universeId, done);
		return { action: done, again: false };
	});
	if (!filed.again) {
		publishTableEvent(filing.universeId, 'deed', { action: filed.action });
	}
	return filed.action;
}

/** Who a statement ties to a place, as the desk puts them in the room. */
async function peopleOf(conn: Db, universeId: string, placeId: string | null, locale: Locale) {
	if (!placeId) return [];
	return peopleAt(
		indexWorld(await deskWorld(conn, universeId, { atSession: null, locale })),
		placeId
	);
}

/** An evening running without a start in its log, begun before the desk kept one, gets it from
 * its context: the desk reads the place and the session from there. */
export async function ensureStart(
	conn: Db,
	filing: Filing,
	context: Pick<SessionContextRow, 'id' | 'sessionEntityId' | 'placeEntityId'> & {
		startedAt: Date | string;
	}
): Promise<void> {
	const actions = await eveningActions(conn, filing.universeId, context.id);
	if (actions.some((one) => one.kind === 'start')) return;
	await appendAction(conn, filing.universeId, {
		id: context.id,
		evening: context.id,
		at: new Date(context.startedAt).toISOString(),
		kind: 'start',
		sessionId: context.sessionEntityId,
		placeId: context.placeEntityId,
		present: await peopleOf(conn, filing.universeId, context.placeEntityId, filing.locale)
	});
}

/** "Bring to the table" during an evening: the evening goes on, and the party is where it says,
 * in the session it names. */
export async function bringToEvening(
	conn: Db,
	filing: Filing,
	context: SessionContextRow,
	placeId: string | null,
	sessionId: string | null
): Promise<void> {
	await ensureStart(conn, filing, context);
	if (sessionId && sessionId !== context.sessionEntityId) {
		await owned(conn, filing.universeId, [sessionId]);
		await conn
			.update(sessionContext)
			.set({ sessionEntityId: sessionId })
			.where(eq(sessionContext.id, context.id));
	}
	if (!placeId || placeId === context.placeEntityId) return;
	await owned(conn, filing.universeId, [placeId]);
	await fileAction(conn, filing, {
		id: randomUUID(),
		evening: context.id,
		at: new Date().toISOString(),
		kind: 'place',
		placeId,
		present: await peopleOf(conn, filing.universeId, placeId, filing.locale),
		anyway: true
	});
}
