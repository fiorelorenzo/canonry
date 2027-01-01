/**
 * LOR-1265: sound as it comes in. A chunk is named by its track, segment and number, so sending it
 * again is safe, order does not matter, and what is missing can be asked for again.
 */
import { createHash } from 'node:crypto';
import { and, eq, gte, isNull, renewHold, sql, type Db, type SQL } from '@canonry/db';
import {
	recording,
	recordingChunk,
	recordingEvent,
	recordingSegment,
	recordingTrack,
	type ExpectedChunks,
	type RecordingState
} from '@canonry/db/schema';
import {
	CAPS,
	CLOCK_SKEW_MS,
	LIVE_CAP_MS,
	MAX_CHUNK_BYTES,
	MAX_TRACKS,
	SessionError,
	type SessionStore
} from './context.js';
import { seal, unwrapDataKey } from './crypto.js';
import {
	closeBreaks,
	CONSENT_CUT,
	consentsOf,
	ensureHold,
	findRecording,
	givenUp,
	hourPrices,
	moveTo,
	requireAi,
	requireConsent,
	type RecordingRow
} from './lifecycle.js';

export interface MissingChunk {
	track: number;
	segment: number;
	seq: number;
}

const MAX_LISTED_MISSING = 1000;

/** The chunks that should be here and are not: up to what the device says it captured, and any
 * hole below the highest number received. */
export async function missingChunks(
	db: Db,
	recordingId: string,
	expected: readonly ExpectedChunks[] | null | undefined
): Promise<MissingChunk[]> {
	const rows = await db
		.select({
			track: recordingChunk.track,
			segment: recordingChunk.segment,
			seq: recordingChunk.seq
		})
		.from(recordingChunk)
		.where(eq(recordingChunk.recordingId, recordingId));
	const segments = new Map<string, { seen: Set<number>; chunks: number }>();
	const segmentOf = (track: number, segment: number) => {
		const key = `${track}/${segment}`;
		let found = segments.get(key);
		if (!found) segments.set(key, (found = { seen: new Set(), chunks: 0 }));
		return found;
	};
	for (const row of rows) {
		const segment = segmentOf(row.track, row.segment);
		segment.seen.add(row.seq);
		segment.chunks = Math.max(segment.chunks, row.seq + 1);
	}
	for (const one of expected ?? []) {
		const segment = segmentOf(one.track, one.segment);
		segment.chunks = Math.max(segment.chunks, one.chunks);
	}
	const missing: MissingChunk[] = [];
	for (const [key, { seen, chunks }] of segments) {
		const [track, segment] = key.split('/').map(Number) as [number, number];
		for (let seq = 0; seq < chunks && missing.length < MAX_LISTED_MISSING; seq++) {
			if (!seen.has(seq)) missing.push({ track, segment, seq });
		}
	}
	return missing;
}

export interface ChunkInput {
	universeId: string;
	recordingId: string;
	track: number;
	segment: number;
	seq: number;
	/** Where the segment starts, from the start of the recording. */
	startMs: number;
	/** The moments of the recording the chunk's own sound lies between: a live one says both. */
	fromMs?: number | undefined;
	toMs?: number | undefined;
	/** The device that captured it. */
	holder?: string | undefined;
	/** The voice of a track of its own, or an uploaded file's name. */
	name?: string | undefined;
	bytes: Uint8Array;
	/** The device's SHA-256 of the bytes, to catch a damaged send. */
	sha256?: string | undefined;
}

const within = (value: number, max: number) =>
	Number.isInteger(value) && value >= 0 && value <= max;

/** The label a chunk's file is sealed under, so one cannot stand in for another. */
export const chunkLabel = (recordingId: string, track: number, segment: number, seq: number) =>
	`${recordingId}/${track}/${segment}/${seq}`;

/** Whether the recording still takes sound. */
function takesSound(row: RecordingRow): boolean {
	const states: readonly string[] =
		row.source === 'live'
			? ['recording', 'paused', 'interrupted', 'finishing', 'waiting_for_device']
			: ['draft', 'awaiting_consent'];
	return row.dataKey !== null && states.includes(row.state);
}

const closed = (row: RecordingRow) =>
	new SessionError('state', `The recording is ${row.state} and takes no more sound.`);

/** An upload keeps no byte before somebody has attested to consent and an hour is set aside for
 * it. A live recording did both when it started. */
async function admitUpload(s: SessionStore, row: RecordingRow): Promise<void> {
	requireConsent(await consentsOf(s.db, row.id));
	const prices = await hourPrices(s.db);
	const reading = row.source === 'transcript';
	await ensureHold(s.db, row, {
		operation: reading ? 'session.recap' : 'session.transcribe',
		price: reading ? prices.recap : prices.transcribe + prices.recap,
		hours: 1,
		atLeast: 1
	});
}

/** Refuses a chunk that would take the recording, its account or its world over the sound it may
 * keep. Under locks, so that chunks arriving together are counted one after the other. */
async function requireRoom(
	s: SessionStore,
	tx: Db,
	row: RecordingRow,
	bytes: number
): Promise<void> {
	const caps = { ...CAPS, ...s.caps };
	const kept = async (where: SQL) => {
		const [total] = await tx
			.select({ bytes: sql<number>`coalesce(sum(${recordingChunk.bytes}), 0)::float8` })
			.from(recordingChunk)
			.innerJoin(recording, eq(recording.id, recordingChunk.recordingId))
			.where(where);
		return total!.bytes;
	};
	const limits: [cap: number, where: SQL][] = [[caps.recordingBytes, eq(recording.id, row.id)]];
	if (row.createdBy) limits.push([caps.accountBytes, eq(recording.createdBy, row.createdBy)]);
	limits.push([caps.worldBytes, eq(recording.universeId, row.universeId)]);
	// Account before world, everywhere, so two recordings cannot wait on each other.
	for (const key of [row.createdBy, row.universeId]) {
		if (key)
			await tx.execute(sql`select pg_advisory_xact_lock(hashtext('sound'), hashtext(${key}))`);
	}
	for (const [cap, where] of limits) {
		if ((await kept(where)) + bytes > cap) {
			throw new SessionError(
				'tooLarge',
				'There is no room for more sound until recordings already kept are written out.'
			);
		}
	}
}

/**
 * Whether a live recording may keep a chunk, judged by when its sound was captured and never by
 * when it arrives: a device that was out of reach sends what it heard after a no, a pause or a
 * take over, and none of it stays.
 */
async function requireKeepable(tx: Db, row: RecordingRow, input: ChunkInput): Promise<void> {
	const { fromMs, toMs, holder } = input;
	if (fromMs === undefined || toMs === undefined || toMs < fromMs) {
		throw new SessionError('invalid', 'A chunk says when its sound was captured.');
	}
	const holders = row.holders;
	if (
		holders &&
		!holders.some(
			(one, at) => one.id === holder && toMs <= (holders[at + 1]?.fromMs ?? Infinity)
		)
	) {
		throw new SessionError('taken', 'Another device is recording it now.');
	}
	const pauses = await tx
		.select({
			atMs: recordingEvent.atMs,
			endMs: recordingEvent.endMs,
			text: recordingEvent.text
		})
		.from(recordingEvent)
		.where(and(eq(recordingEvent.recordingId, row.id), eq(recordingEvent.kind, 'pause')));
	for (const { atMs, endMs, text } of pauses) {
		const end = endMs ?? Infinity;
		// A piece that straddles an answer holds words said after it: none of it is kept.
		if (text === CONSENT_CUT && toMs > atMs - CLOCK_SKEW_MS && fromMs < end) {
			throw new SessionError('consent', 'That sound was captured after an answer stopped it.');
		}
		// The GM's own pause: the piece that was being recorded when it was pressed stays.
		if (text !== CONSENT_CUT && fromMs > atMs && fromMs < end) {
			throw new SessionError('paused', 'That sound was captured during a pause.');
		}
	}
}

/** `state` is the recording's once the chunk is in: a device learns from it that an answer to
 * the consent question paused the recording. */
export async function putChunk(
	s: SessionStore,
	input: ChunkInput
): Promise<{ duplicate: boolean; state: RecordingState }> {
	const { recordingId, track, segment, seq, startMs, fromMs, toMs, bytes } = input;
	const moment = (value: number | undefined) =>
		value === undefined || within(value, 24 * 3_600_000);
	if (
		!within(track, MAX_TRACKS - 1) ||
		!within(segment, 99_999) ||
		!within(seq, 100_000) ||
		!within(startMs, 24 * 3_600_000) ||
		!moment(fromMs) ||
		!moment(toMs)
	) {
		throw new SessionError('invalid', 'No such track, segment or chunk number.');
	}
	if (bytes.length === 0) throw new SessionError('invalid', 'The chunk is empty.');
	if (bytes.length > MAX_CHUNK_BYTES) throw new SessionError('tooLarge', 'The chunk is too big.');
	const sha256 = createHash('sha256').update(bytes).digest('hex');
	if (input.sha256 && input.sha256.toLowerCase() !== sha256) {
		throw new SessionError('invalid', 'The chunk arrived damaged: send it again.');
	}

	await requireAi(s.db, input.universeId);
	const row = await findRecording(s.db, input.universeId, recordingId);
	if (!takesSound(row)) throw closed(row);
	if (row.source !== 'live') await admitUpload(s, row);

	const key = unwrapDataKey(s.masterKey, row.dataKey!, recordingId);
	const at = { recordingId, track, segment, seq, sha256 };
	await s.files.writeChunk(at, seal(key, bytes, chunkLabel(recordingId, track, segment, seq)));

	const here = and(
		eq(recordingChunk.recordingId, recordingId),
		eq(recordingChunk.track, track),
		eq(recordingChunk.segment, segment),
		eq(recordingChunk.seq, seq)
	);
	let kept: { duplicate: boolean; state: RecordingState };
	try {
		kept = await s.db.transaction(async (handle) => {
			const tx = handle as unknown as Db;
			const [locked] = await tx
				.select()
				.from(recording)
				.where(eq(recording.id, recordingId))
				.for('update');
			// Deleted or discarded while the file was written: nothing of it stays.
			if (!locked || !takesSound(locked)) throw closed(locked ?? row);
			const [existing] = await tx.select().from(recordingChunk).where(here);
			if (existing) {
				if (existing.sha256 !== sha256) {
					throw new SessionError(
						'conflict',
						'A different chunk was already received under that number.'
					);
				}
				return { duplicate: true, state: locked.state };
			}
			let state = locked.state;
			const [segmentRow] = await tx
				.select()
				.from(recordingSegment)
				.where(
					and(
						eq(recordingSegment.recordingId, recordingId),
						eq(recordingSegment.track, track),
						eq(recordingSegment.segment, segment)
					)
				);
			if (locked.source === 'live') {
				if (startMs > LIVE_CAP_MS) {
					throw new SessionError('tooLarge', 'The recording is over its longest length.');
				}
				await requireKeepable(tx, locked, input);
			}
			await requireRoom(s, tx, locked, bytes.length);
			await tx
				.insert(recordingTrack)
				.values({ recordingId, track, name: input.name?.slice(0, 200) ?? null })
				.onConflictDoNothing();
			await tx
				.insert(recordingSegment)
				.values({ recordingId, track, segment, startMs })
				.onConflictDoNothing();
			await tx
				.insert(recordingChunk)
				.values({ recordingId, track, segment, seq, sha256, bytes: bytes.length });
			await tx.update(recording).set({ lastSignAt: s.now() }).where(eq(recording.id, recordingId));
			if (locked.state === 'interrupted' || givenUp(locked)) {
				// Where this chunk's sound starts. A run that began before a gap went through it: only
				// the link was down, and the gap the server guessed is none.
				const from = segmentRow?.startMs ?? startMs;
				if (segmentRow) {
					await tx
						.delete(recordingEvent)
						.where(
							and(
								eq(recordingEvent.recordingId, recordingId),
								eq(recordingEvent.kind, 'gap'),
								isNull(recordingEvent.endMs),
								gte(recordingEvent.atMs, from)
							)
						);
				}
				await closeBreaks(tx, recordingId, from);
				await moveTo(tx, recordingId, (state = 'recording'), s.now());
			} else if (locked.state === 'finishing' || locked.state === 'waiting_for_device') {
				const missing = await missingChunks(tx, recordingId, locked.expected);
				if (missing.length === 0) await moveTo(tx, recordingId, (state = 'queued'), s.now());
			}
			return { duplicate: false, state };
		});
	} catch (refusal) {
		// The file is this request's alone unless a chunk with the same bytes was kept.
		const [other] = await s.db.select().from(recordingChunk).where(here);
		if (other?.sha256 !== sha256) await s.files.removeChunk(at);
		throw refusal;
	}
	if (row.holdId) await renewHold(s.db, row.holdId);
	return kept;
}
