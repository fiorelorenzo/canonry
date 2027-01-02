/**
 * LOR-1263: a recording's life, as the GM and the players drive it: create, ask, consent, start,
 * pause, mark, note, stop, name the voices, delete. The sound is `ingest.ts`, the server's own work
 * is `worker.ts`.
 */
import { createHash, randomBytes } from 'node:crypto';
import {
	and,
	asc,
	createEntity,
	desc,
	eq,
	holdUnits,
	inArray,
	isNull,
	lte,
	ne,
	or,
	priceOf,
	releaseHold,
	sessionsForUniverse,
	sql,
	type Db
} from '@canonry/db';
import {
	proposal,
	proposalPlan,
	recording,
	recordingChunk,
	recordingConsent,
	recordingEvent,
	recordingSegment,
	recordingTrack,
	recordingTranscript,
	universe,
	type ExpectedChunks,
	type RecordingConsentHow,
	type RecordingSource,
	type RecordingState,
	type RecordingWithdraw,
	type TranscriptLine
} from '@canonry/db/schema';
import {
	CLOCK_SKEW_MS,
	EVENING_MS,
	HOLD_HOURS_AT_START,
	LIVE_STATES,
	SessionError,
	SOUND_GONE_STATES,
	type SessionStore,
	type SweepStore
} from './context.js';
import { voiceOfFile } from './craig.js';
import { newDataKey, openNote, sealNote } from './crypto.js';
import {
	askAgain,
	isRemoved,
	matched,
	transcriptVoices,
	unmatched,
	workHold,
	type ConsentRow,
	type Voice
} from './holds.js';
import { missingChunks } from './ingest.js';
import { currentRecipients } from './recipients.js';

export type RecordingRow = typeof recording.$inferSelect;
type Tx = Db;

const MAX_ANSWERS = 100;
const MAX_NAME = 80;
const MAX_NOTE = 2000;

export async function requireAi(db: Db, universeId: string): Promise<void> {
	const [row] = await db
		.select({ aiEnabled: universe.aiEnabled })
		.from(universe)
		.where(eq(universe.id, universeId));
	if (!row?.aiEnabled) {
		throw new SessionError('aiOff', 'The AI is switched off for this world: nothing is recorded.');
	}
}

export async function findRecording(
	db: Db,
	universeId: string,
	recordingId: string
): Promise<RecordingRow> {
	const [row] = await db
		.select()
		.from(recording)
		.where(and(eq(recording.id, recordingId), eq(recording.universeId, universeId)));
	if (!row || row.state === 'deleted') throw new SessionError('notFound', 'No such recording.');
	return row;
}

/** Runs `change` with the recording's row locked, so two requests cannot move it at once. */
export async function withRecording<T>(
	db: Db,
	where: { universeId: string; recordingId: string },
	change: (tx: Tx, row: RecordingRow) => Promise<T>
): Promise<T> {
	return db.transaction(async (handle) => {
		const tx = handle as unknown as Tx;
		const [row] = await tx
			.select()
			.from(recording)
			.where(and(eq(recording.id, where.recordingId), eq(recording.universeId, where.universeId)))
			.for('update');
		if (!row || row.state === 'deleted') throw new SessionError('notFound', 'No such recording.');
		return change(tx, row);
	});
}

export async function moveTo(
	tx: Tx,
	recordingId: string,
	state: RecordingState,
	at: Date,
	set: Partial<typeof recording.$inferInsert> = {}
): Promise<void> {
	await tx
		.update(recording)
		.set({ ...set, state, stateChangedAt: at })
		.where(eq(recording.id, recordingId));
}

function requireState(row: RecordingRow, states: readonly RecordingState[]): void {
	if (!states.includes(row.state)) {
		throw new SessionError('state', `The recording is ${row.state}.`);
	}
}

/** Milliseconds from the start of the recording to `at`. */
export function sinceStart(row: RecordingRow, at: Date): number {
	return row.startedAt ? Math.max(0, at.getTime() - row.startedAt.getTime()) : 0;
}

/** A time the device gives, or the server's when it gives none. */
function deviceTime(row: RecordingRow, at: Date, atMs: number | undefined): number {
	if (atMs === undefined) return sinceStart(row, at);
	if (!Number.isInteger(atMs) || atMs < 0 || atMs > 24 * 3_600_000) {
		throw new SessionError('invalid', 'A time is milliseconds from the start of the recording.');
	}
	return atMs;
}

export interface CreateRecordingInput {
	universeId: string;
	userId: string;
	source: RecordingSource;
	language: 'it' | 'en';
	/** The session entry it belongs to, or the name of the one to create for it. */
	sessionEntityId?: string | null;
	newSessionName?: string | null;
}

export async function createRecording(
	s: SessionStore,
	input: CreateRecordingInput
): Promise<RecordingRow> {
	await requireAi(s.db, input.universeId);
	let sessionEntityId = input.sessionEntityId ?? null;
	if (sessionEntityId) {
		const sessions = await sessionsForUniverse(s.db, input.universeId);
		if (!sessions.some((session) => session.id === sessionEntityId)) {
			throw new SessionError('invalid', 'That entry is not a session of this world.');
		}
	} else {
		const name = input.newSessionName?.trim();
		if (!name || name.length > 200) {
			throw new SessionError('invalid', 'Name the session this recording belongs to.');
		}
		const created = await createEntity(s.db, {
			universeId: input.universeId,
			type: 'session',
			name
		});
		sessionEntityId = created.id;
	}
	const id = crypto.randomUUID();
	const [row] = await s.db
		.insert(recording)
		.values({
			id,
			universeId: input.universeId,
			sessionEntityId,
			createdBy: input.userId,
			source: input.source,
			language: input.language,
			consentCode: randomBytes(16).toString('base64url'),
			dataKey: newDataKey(s.masterKey, id),
			createdAt: s.now(),
			lastSignAt: s.now(),
			stateChangedAt: s.now()
		})
		.returning();
	return row!;
}

// ---------------------------------------------------------------------------
// Consent
// ---------------------------------------------------------------------------

export type ConsentBlock = 'noAnswer' | 'refused' | 'withdrawn' | null;

/** Why nothing may be recorded now: nobody has agreed, somebody said no, or somebody took it
 * back. */
export function consentBlock(rows: readonly ConsentRow[]): ConsentBlock {
	if (rows.some((row) => row.withdrawnAt)) return 'withdrawn';
	if (rows.some((row) => !row.agreed)) return 'refused';
	return rows.some((row) => row.agreed) ? null : 'noAnswer';
}

/** By name: an answer given again keeps its place in the list. */
export function consentsOf(db: Db, recordingId: string): Promise<ConsentRow[]> {
	return db
		.select()
		.from(recordingConsent)
		.where(eq(recordingConsent.recordingId, recordingId))
		.orderBy(sql`lower(${recordingConsent.name})`, recordingConsent.id);
}

export function requireConsent(rows: readonly ConsentRow[]): void {
	const block = consentBlock(rows);
	if (block === null) return;
	throw new SessionError(
		'consent',
		block === 'noAnswer'
			? 'Nobody has agreed yet.'
			: block === 'refused'
				? 'Somebody said no: the session is not recorded.'
				: 'Somebody took their consent back: delete the recording, or remove what they said.'
	);
}

/** A yes given when the sound or the words went somewhere else is asked again before anything
 * more is captured. */
async function requireStillTold(db: Db, rows: readonly ConsentRow[]): Promise<void> {
	const recipients = await currentRecipients(db);
	if (!rows.some((row) => askAgain(row, recipients))) return;
	throw new SessionError('consent', 'The models changed since somebody agreed: ask them again.');
}

/** The server gave up waiting for a silent device: nobody has stopped the recording, and the
 * device takes it up again if it comes back. */
export const givenUp = (row: Pick<RecordingRow, 'state' | 'stoppedAt'>): boolean =>
	row.state === 'waiting_for_device' && !row.stoppedAt;

/** The states in which a player may still answer. */
const ANSWERABLE: readonly RecordingState[] = ['draft', 'awaiting_consent', ...LIVE_STATES];

const hashReceipt = (receipt: string) => createHash('sha256').update(receipt).digest('hex');

function cleanName(name: string): string {
	const clean = name
		.replace(/\p{Cc}+/gu, ' ')
		.replace(/\s+/g, ' ')
		.trim();
	if (!clean || clean.length > MAX_NAME) {
		throw new SessionError('invalid', 'Write the name you go by at the table.');
	}
	return clean;
}

/** Work set aside for a consent question is due again once the answers change. */
async function wake(tx: Tx, recordingId: string): Promise<void> {
	await tx.update(recording).set({ runAfter: null }).where(eq(recording.id, recordingId));
}

/** The pause an answer opens. Nothing captured inside it is ever kept. */
export const CONSENT_CUT = 'consent';

/**
 * Stops the capture when somebody answers while the evening is on. The cut is written whatever the
 * server believes the device is doing: one out of reach may be recording on, and is judged by it
 * when it sends.
 */
async function pauseForConsent(tx: Tx, row: RecordingRow, at: Date): Promise<void> {
	if (!(LIVE_STATES as readonly string[]).includes(row.state) && !givenUp(row)) return;
	await openBreak(tx, row.id, 'pause', sinceStart(row, at), CONSENT_CUT);
	if (row.state !== 'paused') await moveTo(tx, row.id, 'paused', at);
}

export interface ConsentAnswer {
	name: string;
	agreed: boolean;
	how: RecordingConsentHow;
	wordingVersion: string;
	language: 'it' | 'en';
	/** `recipientsKey` of what the words named when they were shown; today's when not given. */
	recipients?: string | undefined;
	/** What the same device was given for earlier answers. */
	receipts?: readonly string[] | undefined;
	/** The answer the GM asks again, after the models changed. */
	consentId?: string | undefined;
}

const sameName = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();

/** The answers a device's receipts stand for, each with its receipt. */
function answersOf(rows: readonly ConsentRow[], receipts: readonly string[]) {
	const kept = new Map(receipts.map((receipt) => [hashReceipt(receipt), receipt]));
	return rows.flatMap((row) => {
		const receipt = row.receipt ? kept.get(row.receipt) : undefined;
		return receipt ? [{ row, receipt }] : [];
	});
}

/**
 * One answer. It replaces an earlier one of the same person: the same name from the same device,
 * or the one the GM asks again. Another name is another person, so a no is never written over.
 */
async function writeAnswer(
	s: SessionStore,
	tx: Tx,
	row: RecordingRow,
	answer: ConsentAnswer
): Promise<{ id: string; receipt: string }> {
	const name = cleanName(answer.name);
	const recipients = await currentRecipients(tx);
	const rows = await consentsOf(tx, row.id);
	const mine = answersOf(rows, answer.receipts ?? []).find(
		(one) => !one.row.withdrawnAt && sameName(one.row.name, name)
	);
	const own = answer.consentId
		? rows.find((one) => one.id === answer.consentId && !one.withdrawnAt)
		: mine?.row;
	if (answer.consentId && !own) throw new SessionError('notFound', 'No such answer.');
	// Somebody whose yes was to other recipients is asked again whenever that is.
	if ((!own || !askAgain(own, recipients)) && !givenUp(row)) requireState(row, ANSWERABLE);
	if (!own && rows.length >= MAX_ANSWERS) {
		throw new SessionError('tooLarge', 'Too many answers on this recording.');
	}
	const receipt = mine?.receipt ?? randomBytes(16).toString('base64url');
	// A no from somebody already captured on a yes: their words are what has to go.
	if (own?.agreed && !answer.agreed && !['draft', 'awaiting_consent'].includes(row.state)) {
		await withdraw(s, tx, row, own.id, 'remove_lines');
		return { id: own.id, receipt };
	}
	const values = {
		recordingId: row.id,
		name,
		how: answer.how,
		agreed: answer.agreed,
		wordingVersion: answer.wordingVersion,
		language: answer.language,
		recipients: answer.recipients ?? recipients,
		receipt: own?.receipt ?? hashReceipt(receipt),
		answeredAt: s.now()
	};
	const [written] = own
		? await tx
				.update(recordingConsent)
				.set(values)
				.where(eq(recordingConsent.id, own.id))
				.returning({ id: recordingConsent.id })
		: await tx.insert(recordingConsent).values(values).returning({ id: recordingConsent.id });
	// A no stops the capture; so does anybody new, until the GM resumes with them at the table.
	if (!answer.agreed || !own) await pauseForConsent(tx, row, s.now());
	await wake(tx, row.id);
	if (row.state === 'draft') await moveTo(tx, row.id, 'awaiting_consent', s.now());
	return { id: written!.id, receipt };
}

async function byCode(db: Db, code: string): Promise<RecordingRow> {
	const [row] = await db.select().from(recording).where(eq(recording.consentCode, code));
	if (!row || row.state === 'deleted') throw new SessionError('notFound', 'No such page.');
	return row;
}

/** What the page a player opens from the code says: nothing of the world but its name. */
export interface ConsentPage {
	recordingId: string;
	universeId: string;
	createdBy: string | null;
	open: boolean;
	recording: boolean;
	/** The answers this device's receipts stand for. */
	answers: {
		receipt: string;
		name: string;
		agreed: boolean;
		withdrawn: RecordingWithdraw | null;
		/** The models changed since their yes. */
		askAgain: boolean;
	}[];
}

export async function consentPage(
	db: Db,
	code: string,
	receipts: readonly string[] = []
): Promise<ConsentPage> {
	const row = await byCode(db, code);
	const recipients = await currentRecipients(db);
	const answers = answersOf(await consentsOf(db, row.id), receipts).map(
		({ row: one, receipt }) => ({
			receipt,
			name: one.name,
			agreed: one.agreed,
			withdrawn: one.withdrawnAt ? one.withdrawRequest : null,
			askAgain: askAgain(one, recipients)
		})
	);
	return {
		recordingId: row.id,
		universeId: row.universeId,
		createdBy: row.createdBy,
		open: ANSWERABLE.includes(row.state) || givenUp(row) || answers.some((one) => one.askAgain),
		recording: row.state === 'recording',
		answers
	};
}

/** A player's answer from their own device. */
export async function answerConsent(
	s: SessionStore,
	input: Omit<ConsentAnswer, 'how' | 'consentId'> & { code: string }
): Promise<{ id: string; receipt: string }> {
	const found = await byCode(s.db, input.code);
	return withRecording(s.db, { universeId: found.universeId, recordingId: found.id }, (tx, row) =>
		writeAnswer(s, tx, row, { ...input, how: 'own_device' })
	);
}

/** An answer the GM enters: said aloud at the table, or for a file recorded elsewhere. */
export async function recordConsent(
	s: SessionStore,
	input: Omit<ConsentAnswer, 'receipts'> & { universeId: string; recordingId: string }
): Promise<{ id: string }> {
	return withRecording(s.db, input, async (tx, row) => {
		const { id } = await writeAnswer(s, tx, row, input);
		return { id };
	});
}

/** The GM removes a "no": that person has left the table, or was never recorded. Open in every
 * state, since a no holds the work until it is settled. */
export async function removeRefusal(
	s: SessionStore,
	input: { universeId: string; recordingId: string; consentId: string }
): Promise<void> {
	await withRecording(s.db, input, async (tx, row) => {
		await wake(tx, row.id);
		await tx
			.delete(recordingConsent)
			.where(
				and(
					eq(recordingConsent.id, input.consentId),
					eq(recordingConsent.recordingId, row.id),
					eq(recordingConsent.agreed, false),
					isNull(recordingConsent.withdrawnAt)
				)
			);
	});
}

async function withdraw(
	s: SessionStore,
	tx: Tx,
	row: RecordingRow,
	consentId: string,
	request: RecordingWithdraw
): Promise<void> {
	const updated = await tx
		.update(recordingConsent)
		.set({ withdrawnAt: s.now(), withdrawRequest: request })
		.where(and(eq(recordingConsent.id, consentId), eq(recordingConsent.recordingId, row.id)))
		.returning({ id: recordingConsent.id });
	if (updated.length === 0) throw new SessionError('notFound', 'No such answer.');
	await wake(tx, row.id);
	await pauseForConsent(tx, row, s.now());
	if (request === 'remove_lines') await removeWritten(tx, row);
}

/**
 * Takes a voice that asked for it out of what is already written. A name that matches a voice
 * does it now; any other is asked (`recordingStatus().asks`). With the transcript deleted nobody
 * can tell whose the quoted words are, so every card still waiting on them goes (guardrail 3).
 */
async function removeWritten(tx: Tx, row: RecordingRow): Promise<void> {
	const [transcript] = await tx
		.select({ recordingId: recordingTranscript.recordingId })
		.from(recordingTranscript)
		.where(eq(recordingTranscript.recordingId, row.id));
	if (transcript) {
		await persistMatches(tx, await consentsOf(tx, row.id), await voicesOf(tx, row));
		await removeLines(tx, row.id);
	} else if (row.planId) {
		await tx
			.delete(proposal)
			.where(and(eq(proposal.planId, row.planId), eq(proposal.outcome, 'pending')));
	}
}

/** A player takes their consent back, with what their device was given. Open at any time while the
 * recording exists: before the sound is written out it holds the work, after it the GM is told. */
export async function withdrawByReceipt(
	s: SessionStore,
	input: { code: string; receipt: string; request: RecordingWithdraw }
): Promise<void> {
	const found = await byCode(s.db, input.code);
	await withRecording(
		s.db,
		{ universeId: found.universeId, recordingId: found.id },
		async (tx, row) => {
			const own = (await consentsOf(tx, row.id)).find(
				(one) => one.receipt === hashReceipt(input.receipt)
			);
			if (!own) throw new SessionError('notFound', 'No answer from this device.');
			await withdraw(s, tx, row, own.id, input.request);
		}
	);
}

/** The GM records that somebody took their consent back. */
export async function withdrawConsent(
	s: SessionStore,
	input: {
		universeId: string;
		recordingId: string;
		consentId: string;
		request: RecordingWithdraw;
	}
): Promise<void> {
	await withRecording(s.db, input, (tx, row) =>
		withdraw(s, tx, row, input.consentId, input.request)
	);
}

// ---------------------------------------------------------------------------
// The recording itself
// ---------------------------------------------------------------------------

export async function askConsent(
	s: SessionStore,
	where: { universeId: string; recordingId: string }
): Promise<void> {
	await requireAi(s.db, where.universeId);
	await withRecording(s.db, where, async (tx, row) => {
		requireState(row, ['draft', 'awaiting_consent']);
		await moveTo(tx, row.id, 'awaiting_consent', s.now());
	});
}

/** The price of one started hour: writing it out and reading it. */
export async function hourPrices(db: Db): Promise<{ transcribe: number; recap: number }> {
	const [transcribe, recap] = await Promise.all([
		priceOf(db, 'session.transcribe'),
		priceOf(db, 'session.recap')
	]);
	return { transcribe: transcribe.credits, recap: recap.credits };
}

/**
 * Sets the price of `hours` aside for a recording, replacing its earlier hold: fewer hours when
 * the balance covers fewer, and a refusal when it does not cover `atLeast`.
 */
export async function ensureHold(
	db: Db,
	row: Pick<RecordingRow, 'id' | 'createdBy' | 'holdId'>,
	input: { operation: string; price: number; hours: number; atLeast: number }
): Promise<void> {
	if (input.price <= 0) return;
	if (!row.createdBy) throw new SessionError('credits', 'The account that started it is gone.');
	// The recording's own id, so that two requests at once take one hold and not two.
	const id = row.holdId ?? row.id;
	const hold = await holdUnits(db, {
		id,
		userId: row.createdBy,
		operation: input.operation,
		credits: input.price,
		units: input.hours
	});
	if (!hold || hold.units < input.atLeast) {
		if (hold) await releaseHold(db, hold.id);
		throw new SessionError('credits', 'Not enough credits for this recording.');
	}
	if (row.holdId !== id) {
		await db.update(recording).set({ holdId: id }).where(eq(recording.id, row.id));
	}
}

export async function startRecording(
	s: SessionStore,
	where: { universeId: string; recordingId: string; holder?: string | undefined }
): Promise<void> {
	await requireAi(s.db, where.universeId);
	const row = await findRecording(s.db, where.universeId, where.recordingId);
	requireState(row, ['awaiting_consent']);
	if (row.source !== 'live') throw new SessionError('state', 'An uploaded file is not started.');
	const consents = await consentsOf(s.db, row.id);
	requireConsent(consents);
	if (consents.some((one) => s.now().getTime() - one.answeredAt.getTime() > EVENING_MS)) {
		throw new SessionError('consent', 'These answers were given for another session: ask again.');
	}
	await requireStillTold(s.db, consents);
	const prices = await hourPrices(s.db);
	await ensureHold(s.db, row, {
		operation: 'session.transcribe',
		price: prices.transcribe + prices.recap,
		hours: HOLD_HOURS_AT_START,
		atLeast: 1
	});
	try {
		await withRecording(s.db, where, async (tx, locked) => {
			requireState(locked, ['awaiting_consent']);
			// Asked again under the lock: a no may have arrived while the credits were held.
			requireConsent(await consentsOf(tx, locked.id));
			await moveTo(tx, locked.id, 'recording', s.now(), {
				startedAt: s.now(),
				lastSignAt: s.now(),
				holders: where.holder ? [{ id: where.holder, fromMs: 0 }] : null
			});
		});
	} catch (refusal) {
		const held = await findRecording(s.db, where.universeId, where.recordingId);
		if (held.state === 'awaiting_consent') await releaseHold(s.db, held.holdId);
		throw refusal;
	}
}

async function openBreak(
	tx: Tx,
	recordingId: string,
	kind: 'pause' | 'gap',
	atMs: number,
	text: string | null = null
): Promise<void> {
	await tx.insert(recordingEvent).values({ recordingId, kind, atMs, text });
}

/** Ends what is open at `atMs`. A consent cut is ended only by the GM, and only by a press that
 * came after it (`lifts`): sound arriving, or a resume pressed before the answer, leaves it. */
export async function closeBreaks(
	tx: Tx,
	recordingId: string,
	atMs: number,
	lifts = false
): Promise<void> {
	const kept = or(isNull(recordingEvent.text), ne(recordingEvent.text, CONSENT_CUT))!;
	await tx
		.update(recordingEvent)
		.set({ endMs: sql`greatest(${recordingEvent.atMs}, ${atMs})` })
		.where(
			and(
				eq(recordingEvent.recordingId, recordingId),
				inArray(recordingEvent.kind, ['pause', 'gap']),
				isNull(recordingEvent.endMs),
				lifts ? or(kept, lte(recordingEvent.atMs, atMs + CLOCK_SKEW_MS)) : kept
			)
		);
}

/** One device records at a time: a press from one that was taken over changes nothing. */
function requireHolder(row: RecordingRow, holder: string | undefined): void {
	if (holder && row.holders && row.holders.at(-1)!.id !== holder) {
		throw new SessionError('taken', 'Another device is recording it now.');
	}
}

const MAX_HOLDERS = 90;

/**
 * Another device takes the recording over. The one before keeps what it captured up to now, and
 * the new one numbers its segments where no other has.
 */
export async function takeRecording(
	s: SessionStore,
	input: { universeId: string; recordingId: string; holder: string }
): Promise<{
	state: RecordingState;
	elapsedMs: number;
	lastSignMs: number;
	segmentBase: number;
}> {
	return withRecording(s.db, input, async (tx, row) => {
		if (!givenUp(row)) requireState(row, LIVE_STATES);
		const elapsedMs = sinceStart(row, s.now());
		const before = row.holders ?? [{ id: '', fromMs: 0 }];
		const holders =
			before.at(-1)!.id === input.holder
				? before
				: [...before, { id: input.holder, fromMs: elapsedMs }];
		if (holders.length > MAX_HOLDERS) {
			throw new SessionError('tooLarge', 'The recording was taken over too many times.');
		}
		await tx.update(recording).set({ holders }).where(eq(recording.id, row.id));
		return {
			state: row.state,
			elapsedMs,
			lastSignMs: sinceStart(row, row.lastSignAt),
			segmentBase: (holders.length - 1) * 1000
		};
	});
}

export interface Moment {
	universeId: string;
	recordingId: string;
	/** The device that presses, refused once another took over; left out from anywhere else. */
	holder?: string | undefined;
	/** Milliseconds from the start, on the device's clock; the server's when left out. */
	atMs?: number | undefined;
}

export async function pauseRecording(s: SessionStore, input: Moment): Promise<void> {
	await withRecording(s.db, input, async (tx, row) => {
		requireHolder(row, input.holder);
		if (row.state === 'paused') return;
		if (!givenUp(row)) requireState(row, ['recording', 'interrupted']);
		const at = deviceTime(row, s.now(), input.atMs);
		await closeBreaks(tx, row.id, at);
		await openBreak(tx, row.id, 'pause', at);
		await moveTo(tx, row.id, 'paused', s.now(), { lastSignAt: s.now() });
	});
}

export async function resumeRecording(s: SessionStore, input: Moment): Promise<void> {
	await requireAi(s.db, input.universeId);
	await withRecording(s.db, input, async (tx, row) => {
		requireHolder(row, input.holder);
		if (row.state === 'recording') return;
		if (!givenUp(row)) requireState(row, ['paused', 'interrupted']);
		const consents = await consentsOf(tx, row.id);
		requireConsent(consents);
		await requireStillTold(tx, consents);
		await closeBreaks(tx, row.id, deviceTime(row, s.now(), input.atMs), true);
		await moveTo(tx, row.id, 'recording', s.now(), { lastSignAt: s.now() });
	});
}

/** The device says it stopped hearing: a phone call, a locked screen. */
export async function interruptRecording(s: SessionStore, input: Moment): Promise<void> {
	await withRecording(s.db, input, async (tx, row) => {
		requireHolder(row, input.holder);
		if (row.state !== 'recording') return;
		await openBreak(tx, row.id, 'gap', deviceTime(row, s.now(), input.atMs));
		await moveTo(tx, row.id, 'interrupted', s.now());
	});
}

/** A mark ("something happened here") or a note the GM typed, at a moment. */
export async function addMark(
	s: SessionStore,
	input: Moment & { kind: 'mark' | 'note'; text?: string | undefined }
): Promise<{ id: string }> {
	const text = input.text?.trim() || null;
	if (input.kind === 'note' && !text) throw new SessionError('invalid', 'The note is empty.');
	if (text && text.length > MAX_NOTE) throw new SessionError('tooLarge', 'The note is too long.');
	return withRecording(s.db, input, async (tx, row) => {
		requireState(row, [...LIVE_STATES, 'finishing', 'waiting_for_device']);
		const atMs = deviceTime(row, s.now(), input.atMs);
		// A device that lost the answer sends the same one again.
		const there = await tx
			.select({ id: recordingEvent.id, text: recordingEvent.text })
			.from(recordingEvent)
			.where(
				and(
					eq(recordingEvent.recordingId, row.id),
					eq(recordingEvent.kind, input.kind),
					eq(recordingEvent.atMs, atMs)
				)
			);
		const sent = there.find(
			(one) => (one.text && openNote(s.masterKey, row.id, one.text)) === text
		);
		if (sent) return { id: sent.id };
		const [written] = await tx
			.insert(recordingEvent)
			.values({
				recordingId: row.id,
				kind: input.kind,
				atMs,
				text: text && sealNote(s.masterKey, row.id, text)
			})
			.returning({ id: recordingEvent.id });
		return { id: written!.id };
	});
}

function checkExpected(expected: readonly ExpectedChunks[]): ExpectedChunks[] {
	const ok = (n: number) => Number.isInteger(n) && n >= 0 && n <= 100_000;
	if (
		expected.length > 1000 ||
		expected.some((one) => !ok(one.track) || !ok(one.segment) || !ok(one.chunks))
	) {
		throw new SessionError('invalid', 'The list of chunks is not one the device can have.');
	}
	return expected.map(({ track, segment, chunks }) => ({ track, segment, chunks }));
}

/**
 * The GM closes the recording, with what the device says it captured: queued when it all arrived,
 * `finishing` while the device still sends. With no list, from the GM and not the device, a
 * recording the server is still waiting on is written out from what arrived.
 */
export async function stopRecording(
	s: SessionStore,
	input: Moment & { expected?: readonly ExpectedChunks[] | undefined }
): Promise<RecordingState> {
	const expected = input.expected ? checkExpected(input.expected) : null;
	return withRecording(s.db, input, async (tx, row) => {
		requireHolder(row, input.holder);
		// Without the device's list: the GM writes out what arrived from a device not coming back.
		const gone = !expected && row.state === 'waiting_for_device';
		if (!gone && !givenUp(row)) {
			if (['finishing', 'waiting_for_device', 'queued'].includes(row.state)) return row.state;
			requireState(row, LIVE_STATES);
		}
		const stoppedAt = row.stoppedAt ?? (gone ? row.lastSignAt : s.now());
		const end = gone && input.atMs === undefined ? sinceStart(row, stoppedAt) : input.atMs;
		await closeBreaks(tx, row.id, deviceTime(row, s.now(), end), true);
		const missing = gone ? [] : await missingChunks(tx, row.id, expected);
		const state = missing.length > 0 ? 'finishing' : 'queued';
		await moveTo(tx, row.id, state, s.now(), { expected, stoppedAt });
		return state;
	});
}

/** An uploaded file, sent whole: queued once every piece of it is here. */
export async function finishUpload(
	s: SessionStore,
	input: {
		universeId: string;
		recordingId: string;
		expected: readonly ExpectedChunks[];
	}
): Promise<void> {
	await requireAi(s.db, input.universeId);
	const expected = checkExpected(input.expected);
	const row = await findRecording(s.db, input.universeId, input.recordingId);
	requireState(row, ['draft', 'awaiting_consent']);
	if (row.source === 'live') throw new SessionError('state', 'A live recording is stopped.');
	if (expected.length === 0 || expected.some((one) => one.chunks === 0)) {
		throw new SessionError('invalid', 'Nothing was sent.');
	}
	requireConsent(await consentsOf(s.db, row.id));
	const prices = await hourPrices(s.db);
	await ensureHold(s.db, row, {
		operation: row.source === 'transcript' ? 'session.recap' : 'session.transcribe',
		price: row.source === 'transcript' ? prices.recap : prices.transcribe + prices.recap,
		hours: 1,
		atLeast: 1
	});
	await withRecording(s.db, input, async (tx, locked) => {
		requireState(locked, ['draft', 'awaiting_consent']);
		const missing = await missingChunks(tx, locked.id, expected);
		if (missing.length > 0) {
			throw new SessionError('conflict', `${missing.length} pieces of the file are missing.`);
		}
		await moveTo(tx, locked.id, 'queued', s.now(), { expected, stoppedAt: s.now() });
	});
}

/** After a failure, or after topping up. */
export async function retryRecording(
	s: SessionStore,
	where: { universeId: string; recordingId: string }
): Promise<void> {
	await requireAi(s.db, where.universeId);
	await withRecording(s.db, where, async (tx, row) => {
		requireState(row, ['failed']);
		const state = row.failedStage === 'proposing' ? 'proposing' : 'queued';
		if (state === 'queued' && row.audioDeletedAt) {
			throw new SessionError('state', 'The sound is deleted: there is nothing left to write out.');
		}
		await moveTo(tx, row.id, state, s.now(), {
			attempts: 0,
			runAfter: null,
			failure: null,
			failedStage: null
		});
	});
}

// ---------------------------------------------------------------------------
// Voices, transcript, deletion
// ---------------------------------------------------------------------------

/** The voices a recording has, as far as anybody knows: the transcript's, or before it is
 * written out, its tracks'. */
export async function voicesOf(db: Db, row: RecordingRow): Promise<Voice[]> {
	const [transcript] = await db
		.select()
		.from(recordingTranscript)
		.where(eq(recordingTranscript.recordingId, row.id));
	if (transcript) return transcriptVoices(transcript.lines, row.voices ?? {});
	const tracks = await db
		.select({ name: recordingTrack.name })
		.from(recordingTrack)
		.where(eq(recordingTrack.recordingId, row.id));
	return tracks.flatMap(({ name }) => {
		// A zip's voices are known once it is opened; one microphone or one file has none yet.
		if (name === null || row.source === 'audio' || row.source === 'transcript') return [];
		if (/\.zip$/i.test(name)) return [];
		const voice = row.source === 'tracks' ? voiceOfFile(name) : name;
		return [{ key: voice, name: voice }];
	});
}

/** Keeps which voices a name matched. */
export async function persistMatches(
	db: Db,
	consents: readonly ConsentRow[],
	voices: readonly Voice[]
): Promise<void> {
	for (const match of matched(consents, voices)) {
		await db
			.update(recordingConsent)
			.set({ removedVoices: match.voices })
			.where(eq(recordingConsent.id, match.id));
	}
}

/** Strips the quoted words from what the screens hold about a recording: all of them, or those
 * `gone` says. */
function withoutQuotes(reading: unknown, gone: (text: string) => boolean = () => true): unknown {
	return JSON.parse(
		JSON.stringify(reading ?? null, (key, value) =>
			key === 'quotes' ? (value as { text: string }[]).filter((quote) => !gone(quote.text)) : value
		)
	);
}

/** Takes the lines of the voices that asked for it out of the transcript, and their words off
 * what waits to be decided: a card left with no quote goes (guardrail 3). */
export async function removeLines(tx: Db, recordingId: string): Promise<void> {
	const [row] = await tx.select().from(recording).where(eq(recording.id, recordingId));
	const [transcript] = await tx
		.select()
		.from(recordingTranscript)
		.where(eq(recordingTranscript.recordingId, recordingId));
	if (!row || !transcript) return;
	const consents = await consentsOf(tx, recordingId);
	const names = row.voices ?? {};
	const gone = transcript.lines.filter((line) =>
		isRemoved(consents, { key: line.voice, name: names[line.voice] ?? line.voice })
	);
	if (gone.length === 0) return;
	await tx
		.update(recordingTranscript)
		.set({ lines: transcript.lines.filter((line) => !gone.includes(line)) })
		.where(eq(recordingTranscript.recordingId, recordingId));
	const texts = new Set(gone.map((line) => line.text));
	await tx
		.update(recording)
		.set({ reading: withoutQuotes(row.reading, (text) => texts.has(text)) })
		.where(eq(recording.id, recordingId));
	if (!row.planId) return;
	const waiting = await tx
		.select({ id: proposal.id, evidence: proposal.evidence })
		.from(proposal)
		.where(and(eq(proposal.planId, row.planId), eq(proposal.outcome, 'pending')));
	for (const card of waiting) {
		const asked = card.evidence as { items?: { quote?: string }[] };
		const items = asked.items ?? (card.evidence as { quote?: string }[]);
		const kept = items.filter((item) => !texts.has(item.quote ?? ''));
		if (kept.length === items.length) continue;
		if (kept.length === 0) await tx.delete(proposal).where(eq(proposal.id, card.id));
		else {
			await tx
				.update(proposal)
				.set({ evidence: asked.items ? { ...asked, items: kept } : kept })
				.where(eq(proposal.id, card.id));
		}
	}
}

const asks = (consents: readonly ConsentRow[], voices: readonly Voice[]) =>
	unmatched(consents, voices).map((row) => ({ consentId: row.id, name: row.name }));

/**
 * The GM names the voices of one microphone (or skips, with none). The recap is read once every
 * request to remove somebody's words has its voice; until then the GM is asked which it is.
 */
export async function nameVoices(
	s: SessionStore,
	input: {
		universeId: string;
		recordingId: string;
		voices: Record<string, string>;
	}
): Promise<{ state: RecordingState; asks: { consentId: string; name: string }[] }> {
	const voices: Record<string, string> = {};
	for (const [voice, name] of Object.entries(input.voices).slice(0, 50)) {
		if (name.trim()) voices[voice] = cleanName(name);
	}
	return withRecording(s.db, input, async (tx, row) => {
		requireState(row, ['naming_speakers']);
		await tx.update(recording).set({ voices }).where(eq(recording.id, row.id));
		const found = await voicesOf(tx, { ...row, voices });
		await persistMatches(tx, await consentsOf(tx, row.id), found);
		await removeLines(tx, row.id);
		const asking = asks(await consentsOf(tx, row.id), found);
		const state = asking.length > 0 ? 'naming_speakers' : 'proposing';
		await moveTo(tx, row.id, state, s.now(), { runAfter: null });
		return { state, asks: asking };
	});
}

/**
 * The GM settles a request to remove somebody's words: which voices are theirs (none when they
 * said nothing), or, before a single microphone is written out, null: write it out and ask. A
 * request to delete the evening is settled by deleting the recording.
 */
export async function settleWithdrawal(
	s: SessionStore,
	input: {
		universeId: string;
		recordingId: string;
		consentId: string;
		voices: readonly string[] | null;
	}
): Promise<void> {
	await withRecording(s.db, input, async (tx, row) => {
		const consents = await consentsOf(tx, row.id);
		const asked = consents.find((one) => one.id === input.consentId && one.withdrawnAt);
		if (!asked) throw new SessionError('notFound', 'No such withdrawal.');
		if (asked.withdrawRequest === 'delete_all') {
			throw new SessionError('consent', 'They asked to delete the session: delete the recording.');
		}
		const [transcript] = await tx
			.select()
			.from(recordingTranscript)
			.where(eq(recordingTranscript.recordingId, row.id));
		const chosen = input.voices ? [...new Set(input.voices)].slice(0, 50) : null;
		if (transcript) {
			const known = new Set(transcript.lines.map((line) => line.voice));
			if (!chosen || chosen.some((voice) => !known.has(voice))) {
				throw new SessionError('invalid', 'Say which of the voices is theirs, or none.');
			}
		}
		await tx
			.update(recordingConsent)
			.set({
				settledAt: s.now(),
				removedVoices: chosen ? [...(asked.removedVoices ?? []), ...chosen] : asked.removedVoices
			})
			.where(eq(recordingConsent.id, asked.id));
		await removeLines(tx, row.id);
		await wake(tx, row.id);
		// Names already given: nothing else is waited for.
		if (row.state === 'naming_speakers' && row.voices) {
			const now = await consentsOf(tx, row.id);
			if (unmatched(now, await voicesOf(tx, row)).length === 0) {
				await moveTo(tx, row.id, 'proposing', s.now());
			}
		}
	});
}

export async function readTranscript(
	db: Db,
	where: { universeId: string; recordingId: string }
): Promise<{ lines: TranscriptLine[]; voices: Record<string, string> } | null> {
	const row = await findRecording(db, where.universeId, where.recordingId);
	const [transcript] = await db
		.select()
		.from(recordingTranscript)
		.where(eq(recordingTranscript.recordingId, row.id));
	return transcript ? { lines: transcript.lines, voices: row.voices ?? {} } : null;
}

/** The GM deletes the transcript. Quoted sentences already on proposals stay, as the players'
 * page says. */
export async function deleteTranscript(
	s: SessionStore,
	where: { universeId: string; recordingId: string }
): Promise<void> {
	await withRecording(s.db, where, async (tx, row) => {
		requireState(row, ['naming_speakers', 'in_review', 'done', 'failed']);
		await tx.delete(recordingTranscript).where(eq(recordingTranscript.recordingId, row.id));
		await tx
			.update(recording)
			.set({ reading: withoutQuotes(row.reading) })
			.where(eq(recording.id, row.id));
		// With no transcript there is nothing left to read.
		if (row.state === 'naming_speakers' || (row.state === 'failed' && row.audioDeletedAt)) {
			await moveTo(tx, row.id, 'done', s.now());
			await releaseHold(tx, row.holdId);
		}
	});
}

/** Drops every byte of a recording's sound and its key. Safe to repeat. */
export async function deleteSound(s: SweepStore, recordingId: string): Promise<void> {
	await s.files.remove(recordingId);
	await s.db
		.update(recording)
		.set({ dataKey: null, audioDeletedAt: s.now() })
		.where(and(eq(recording.id, recordingId), isNull(recording.audioDeletedAt)));
	await s.db.delete(recordingChunk).where(eq(recordingChunk.recordingId, recordingId));
}

/** Before it was stopped: nothing is kept but who answered. */
export async function discardRecording(
	s: SessionStore,
	where: { universeId: string; recordingId: string; holder?: string | undefined }
): Promise<void> {
	const holdId = await withRecording(s.db, where, async (tx, row) => {
		requireHolder(row, where.holder);
		if (!givenUp(row)) requireState(row, ['draft', 'awaiting_consent', ...LIVE_STATES]);
		await moveTo(tx, row.id, 'discarded', s.now());
		return row.holdId;
	});
	await releaseHold(s.db, holdId);
	await deleteSound(s, where.recordingId);
}

/**
 * Deletes a recording: its sound, its transcript, its marks and what it left waiting. What the GM
 * accepted stays, with the quoted sentences only when the GM keeps them.
 */
export async function deleteRecording(
	s: SessionStore,
	input: { universeId: string; recordingId: string; keepQuotes: boolean }
): Promise<void> {
	const holdId = await withRecording(s.db, input, async (tx, row) => {
		if (row.planId) {
			await tx
				.delete(proposal)
				.where(and(eq(proposal.planId, row.planId), eq(proposal.outcome, 'pending')));
			if (!input.keepQuotes) {
				await tx.update(proposal).set({ evidence: [] }).where(eq(proposal.planId, row.planId));
				await tx.update(proposalPlan).set({ summary: '' }).where(eq(proposalPlan.id, row.planId));
			}
		}
		for (const table of [recordingTranscript, recordingEvent, recordingSegment, recordingTrack]) {
			await tx.delete(table).where(eq(table.recordingId, row.id));
		}
		// Kept quotes are somebody's words: who agreed to them stays with them.
		if (!input.keepQuotes) {
			await tx.delete(recordingConsent).where(eq(recordingConsent.recordingId, row.id));
		}
		await moveTo(tx, row.id, 'deleted', s.now(), {
			reading: null,
			voices: null,
			expected: null,
			failure: null,
			holdId: null,
			quotesKept: input.keepQuotes
		});
		return row.holdId;
	});
	await releaseHold(s.db, holdId);
	await deleteSound(s, input.recordingId);
}

// ---------------------------------------------------------------------------
// What the screens read
// ---------------------------------------------------------------------------

export async function recordingStatus(
	s: SessionStore,
	where: { universeId: string; recordingId: string }
) {
	const row = await findRecording(s.db, where.universeId, where.recordingId);
	const [consents, events, received, tracks, pending] = await Promise.all([
		consentsOf(s.db, row.id),
		s.db
			.select()
			.from(recordingEvent)
			.where(eq(recordingEvent.recordingId, row.id))
			.orderBy(asc(recordingEvent.atMs)),
		s.db
			.select({
				track: recordingChunk.track,
				segment: recordingChunk.segment,
				chunks: sql<number>`count(*)::int`,
				bytes: sql<number>`sum(${recordingChunk.bytes})::float8`
			})
			.from(recordingChunk)
			.where(eq(recordingChunk.recordingId, row.id))
			.groupBy(recordingChunk.track, recordingChunk.segment),
		s.db.select().from(recordingTrack).where(eq(recordingTrack.recordingId, row.id)),
		row.planId
			? s.db
					.select({ id: proposal.id })
					.from(proposal)
					.where(and(eq(proposal.planId, row.planId), eq(proposal.outcome, 'pending')))
			: Promise.resolve([])
	]);
	let state = row.state;
	if (state === 'in_review' && pending.length === 0) {
		state = 'done';
		await moveTo(s.db, row.id, state, s.now());
	}
	const missing =
		row.audioDeletedAt || SOUND_GONE_STATES.includes(state)
			? []
			: await missingChunks(s.db, row.id, row.expected);
	const voices = await voicesOf(s.db, row);
	const recipients = await currentRecipients(s.db);
	return {
		id: row.id,
		sessionEntityId: row.sessionEntityId,
		planId: row.planId,
		source: row.source,
		state,
		language: row.language,
		consentCode: row.consentCode,
		startedAt: row.startedAt,
		stoppedAt: row.stoppedAt,
		seconds: row.seconds,
		audioDeleted: row.audioDeletedAt !== null,
		// Why nothing is written out or read now, and which voice the GM is asked to point out.
		held: workHold(consents, voices, recipients),
		asks: asks(consents, voices),
		consent: {
			block: consentBlock(consents),
			answers: consents.map((one) => ({
				id: one.id,
				name: one.name,
				how: one.how,
				agreed: one.agreed,
				wordingVersion: one.wordingVersion,
				language: one.language,
				answeredAt: one.answeredAt,
				withdrawnAt: one.withdrawnAt,
				withdrawRequest: one.withdrawRequest,
				removedVoices: one.removedVoices,
				askAgain: askAgain(one, recipients)
			}))
		},
		events: events.map(({ id, kind, atMs, endMs, text }) => ({
			id,
			kind,
			atMs,
			endMs,
			text: kind === 'note' && text ? openNote(s.masterKey, row.id, text) : text
		})),
		tracks: tracks.map(({ track, name }) => ({ track, name })),
		received,
		missing,
		voices: row.voices ?? {},
		failure: row.failure ? { stage: row.failedStage, reason: row.failure } : null,
		reading: row.reading,
		pendingProposals: pending.length
	};
}

/** A world's recordings, newest first. */
export function listRecordings(db: Db, universeId: string) {
	return db
		.select({
			id: recording.id,
			sessionEntityId: recording.sessionEntityId,
			source: recording.source,
			state: recording.state,
			language: recording.language,
			seconds: recording.seconds,
			createdAt: recording.createdAt
		})
		.from(recording)
		.where(and(eq(recording.universeId, universeId), ne(recording.state, 'deleted')))
		.orderBy(desc(recording.createdAt))
		.limit(100);
}
