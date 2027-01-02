/**
 * LOR-1265 and LOR-1321: the server's own work on a recording, one at a time: join and trim the
 * sound, write it out, delete it, read the transcript into proposals. Every step can be run again
 * after a restart: a claim is a lease, and a stage commits its result, its state and its charge
 * together.
 */
import { appendFile, readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import {
	recordCall,
	toEur,
	computeCost,
	type ResolvedModel,
	type TranscriptionProvider
} from '@canonry/ai';
import {
	and,
	asc,
	eq,
	inArray,
	isNotNull,
	lt,
	ne,
	releaseHold,
	renewHold,
	spendCredits,
	sql,
	type Db
} from '@canonry/db';
import {
	entity,
	recording,
	recordingChunk,
	recordingEvent,
	recordingSegment,
	recordingTrack,
	recordingTranscript,
	type TranscriptLine
} from '@canonry/db/schema';
import {
	levelsOf,
	PCM_BYTES_PER_SECOND,
	planPieces,
	ROOM_SILENCE,
	speechSpans,
	VOICE_SILENCE,
	writePiece,
	type AudioTools,
	type Part
} from './audio.js';
import {
	AUDIO_MAX_AGE_MS,
	CAPS,
	DEVICE_WAIT_MS,
	DRAFT_EXPIRY_MS,
	FINISHING_MS,
	IDLE_CLOSE_MS,
	INTERRUPTED_AFTER_MS,
	LIVE_CAP_MS,
	LIVE_STATES,
	MAX_ATTEMPTS,
	MAX_TRACK_SECONDS,
	MAX_TRANSCRIPT_BYTES,
	NAMING_GRACE_MS,
	SessionError,
	SOUND_GONE_STATES,
	type SessionErrorCode,
	type SessionStore,
	type SweepStore
} from './context.js';
import { extractVoices, voiceOfFile } from './craig.js';
import { open, openNote, unwrapDataKey } from './crypto.js';
import { chunkLabel } from './ingest.js';
import { isRemoved, transcriptVoices, unmatched, workHold, type Voice } from './holds.js';
import {
	closeBreaks,
	consentsOf,
	deleteSound,
	ensureHold,
	hourPrices,
	moveTo,
	persistMatches,
	removeLines,
	requireAi,
	sinceStart,
	type RecordingRow
} from './lifecycle.js';
import { currentRecipients } from './recipients.js';
import { numberedLines, readingEntries, worldOf, writeProposals, timeOf } from './propose.js';
import type { SessionReader } from './reading.js';
import { readTranscriptFile, WORDS_PER_SECOND } from './transcript-files.js';
import { inRecording, linesOf, Voices, type Spoken } from './words.js';

export interface SessionDeps extends SessionStore {
	audio: AudioTools;
	/** The transcriber of the `transcription` row. */
	transcriber(): Promise<TranscriptionProvider>;
	/** The reader and the model of the `premium` row. */
	reader(): Promise<{ read: SessionReader; model: ResolvedModel }>;
}

const LEASE_MS = 5 * 60_000;
const HEARTBEAT_MS = 60_000;

/**
 * The next recording with work due, leased to `holder`, or null. One claim locks its row and
 * counts an attempt, so a job that takes the process down with it is not taken for ever. What a
 * consent question holds is not claimed.
 */
export async function claimRecording(
	s: SessionStore,
	holder: string
): Promise<RecordingRow | null> {
	const recipients = await currentRecipients(s.db);
	const now = s.now().toISOString();
	const grace = new Date(s.now().getTime() - NAMING_GRACE_MS).toISOString();
	const [row] = await s.db
		.update(recording)
		.set({
			leaseHolder: holder,
			leaseExpiresAt: new Date(s.now().getTime() + LEASE_MS),
			attempts: sql`${recording.attempts} + 1`
		})
		.where(
			sql`${recording.id} = (
				select r.id from recording r
				where (
					r.state in ('queued', 'transcribing', 'proposing')
					or (r.state = 'naming_speakers' and r.state_changed_at <= ${grace}
						and not exists (select 1 from recording_consent c
							where c.recording_id = r.id and c.withdraw_request = 'remove_lines'
								and c.removed_voices is null))
				)
				and not exists (select 1 from recording_consent c
					where c.recording_id = r.id and (not c.agreed or c.withdraw_request = 'delete_all'
						or (c.withdrawn_at is null and c.recipients <> ${recipients})))
				and (r.lease_expires_at is null or r.lease_expires_at < ${now})
				and (r.run_after is null or r.run_after <= ${now})
				order by r.state_changed_at
				for update skip locked
				limit 1
			)`
		)
		.returning();
	return row ?? null;
}

/** A consent question found while working: the work waits for the GM's answer. */
class Held extends Error {}

/** Throws unless the words may be used now, as the database has it. */
async function requireNoHold(db: Db, recordingId: string, voices: readonly Voice[]): Promise<void> {
	const recipients = await currentRecipients(db);
	const held = workHold(await consentsOf(db, recordingId), voices, recipients);
	if (held) throw new Held(held);
}

/** Runs a claimed recording's due stage. Never rejects: a failure is recorded on the row. */
export async function runRecording(s: SessionDeps, claimed: RecordingRow): Promise<void> {
	const holder = claimed.leaseHolder!;
	const beat = setInterval(() => void heartbeat(s, claimed.id, holder), HEARTBEAT_MS);
	let stage: 'transcribing' | 'proposing' = 'proposing';
	try {
		let row = claimed;
		if (row.state === 'queued' || row.state === 'transcribing') stage = 'transcribing';
		if (row.attempts > MAX_ATTEMPTS) {
			throw new SessionError('invalid', 'The server could not finish this.');
		}
		await requireAi(s.db, row.universeId);
		if (row.state === 'naming_speakers') {
			if (!(await advance(s, row.id, ['naming_speakers'], 'proposing'))) return;
			row = { ...row, state: 'proposing' };
		}
		if (stage === 'transcribing') await transcribeStage(s, row);
		else await readStage(s, row);
	} catch (error) {
		if (error instanceof Held) await putAside(s, claimed, error.message);
		else await failed(s, claimed, stage, error);
	} finally {
		clearInterval(beat);
		await s.files.clearWork(claimed.id);
		await s.db
			.update(recording)
			.set({ leaseHolder: null, leaseExpiresAt: null })
			.where(and(eq(recording.id, claimed.id), eq(recording.leaseHolder, holder)));
	}
}

/** Sets held work aside until the answers change (`wake`), or the sound's seven days run out. It
 * was no failed attempt. Work held because a model changed waits on nothing but the claim, which
 * skips it while the model differs: putting the old one back takes it up again. */
async function putAside(s: SessionStore, claimed: RecordingRow, held: string): Promise<void> {
	await s.db
		.update(recording)
		.set({
			state: sql`case when ${recording.state} = 'transcribing' then 'queued'::recording_state else ${recording.state} end`,
			attempts: claimed.attempts - 1,
			runAfter: held === 'changed' ? null : new Date(s.now().getTime() + AUDIO_MAX_AGE_MS)
		})
		.where(
			and(
				eq(recording.id, claimed.id),
				inArray(recording.state, ['queued', 'transcribing', 'proposing'])
			)
		);
}

async function heartbeat(s: SessionStore, recordingId: string, holder: string): Promise<void> {
	try {
		const [row] = await s.db
			.update(recording)
			.set({ leaseExpiresAt: new Date(s.now().getTime() + LEASE_MS) })
			.where(and(eq(recording.id, recordingId), eq(recording.leaseHolder, holder)))
			.returning({ holdId: recording.holdId });
		if (row?.holdId) await renewHold(s.db, row.holdId);
	} catch (error) {
		console.error(`recording ${recordingId}: heartbeat failed`, error);
	}
}

/** Moves a recording still in one of `from`, under its lock; false when the GM moved it. */
async function advance(
	s: SweepStore,
	recordingId: string,
	from: readonly RecordingRow['state'][],
	to: RecordingRow['state'],
	then?: (tx: Db, row: RecordingRow) => Promise<void>
): Promise<boolean> {
	return s.db.transaction(async (handle) => {
		const tx = handle as unknown as Db;
		const [row] = await tx
			.select()
			.from(recording)
			.where(eq(recording.id, recordingId))
			.for('update');
		if (!row || !from.includes(row.state)) return false;
		await moveTo(tx, recordingId, to, s.now());
		await then?.(tx, row);
		return true;
	});
}

/** A refusal that trying again will not change. */
const FINAL: Partial<Record<SessionErrorCode, true>> = {
	aiOff: true,
	credits: true,
	invalid: true,
	tooLarge: true,
	consent: true
};

async function failed(
	s: SessionStore,
	claimed: RecordingRow,
	stage: 'transcribing' | 'proposing',
	error: unknown
): Promise<void> {
	const message = error instanceof Error ? error.message : String(error);
	// What a screen shows is the engine's own sentence, never a provider's or a tool's.
	const shown = error instanceof SessionError ? message : 'The server could not finish this.';
	const attempts = claimed.attempts;
	const final =
		(error instanceof SessionError && FINAL[error.code] === true) || attempts >= MAX_ATTEMPTS;
	console.error(
		JSON.stringify({ event: 'recording_failed', recordingId: claimed.id, stage, attempts, final }),
		message.slice(0, 500)
	);
	const [row] = await s.db
		.update(recording)
		.set({
			attempts,
			failedStage: stage,
			failure: shown.slice(0, 300),
			state: final ? 'failed' : stage === 'transcribing' ? 'queued' : 'proposing',
			stateChangedAt: s.now(),
			runAfter: final ? null : new Date(s.now().getTime() + 60_000 * 2 ** attempts)
		})
		.where(
			and(
				eq(recording.id, claimed.id),
				inArray(recording.state, ['queued', 'transcribing', 'naming_speakers', 'proposing'])
			)
		)
		.returning({ holdId: recording.holdId });
	if (row && final) await releaseHold(s.db, row.holdId);
}

// ---------------------------------------------------------------------------
// Writing out
// ---------------------------------------------------------------------------

interface Track {
	/** A voice's own track has its name; one microphone in a room has none. */
	voice: string | null;
	/** Decoded files and where each starts, from the start of the recording. */
	files: { pcm: string; at: number }[];
}

/** One run of a track's chunks, decrypted into one file. */
async function join(
	s: SessionStore,
	row: RecordingRow,
	track: number,
	segment: number,
	into: string
): Promise<number> {
	const key = unwrapDataKey(s.masterKey, row.dataKey!, row.id);
	const chunks = await s.db
		.select()
		.from(recordingChunk)
		.where(
			and(
				eq(recordingChunk.recordingId, row.id),
				eq(recordingChunk.track, track),
				eq(recordingChunk.segment, segment)
			)
		)
		.orderBy(asc(recordingChunk.seq));
	let bytes = 0;
	for (const chunk of chunks) {
		const address = { recordingId: row.id, track, segment, seq: chunk.seq, sha256: chunk.sha256 };
		const plain = open(
			key,
			await s.files.readChunk(address),
			chunkLabel(row.id, track, segment, chunk.seq)
		);
		await appendFile(into, plain, { mode: 0o600 });
		bytes += plain.length;
	}
	return bytes;
}

async function segmentsOf(s: SessionStore, recordingId: string) {
	const [segments, tracks] = await Promise.all([
		s.db
			.select()
			.from(recordingSegment)
			.where(eq(recordingSegment.recordingId, recordingId))
			.orderBy(asc(recordingSegment.track), asc(recordingSegment.startMs)),
		s.db.select().from(recordingTrack).where(eq(recordingTrack.recordingId, recordingId))
	]);
	return { segments, names: new Map(tracks.map((one) => [one.track, one.name])) };
}

/** The recording's sound as decoded tracks in `work`. */
async function decodeTracks(s: SessionDeps, row: RecordingRow, work: string): Promise<Track[]> {
	const { segments, names } = await segmentsOf(s, row.id);
	const tracks = new Map<number, Track>();
	let decoded = 0;
	let left = { ...CAPS, ...s.caps }.decodedSeconds;
	const decode = async (input: string) => {
		const pcm = path.join(work, `${decoded++}.pcm`);
		// One second over what is left tells a file that fits from one that was cut.
		const most = Math.min(left, MAX_TRACK_SECONDS) + 1;
		await s.audio.decode(input, pcm, most);
		await rm(input, { force: true });
		const seconds = (await stat(pcm)).size / PCM_BYTES_PER_SECOND;
		if (seconds > Math.min(left, MAX_TRACK_SECONDS)) {
			throw new SessionError('tooLarge', 'There is more sound than one recording holds.');
		}
		left -= seconds;
		return pcm;
	};
	for (const { track, segment, startMs } of segments) {
		const name = names.get(track) ?? null;
		const raw = path.join(work, `in-${track}-${segment}`);
		if ((await join(s, row, track, segment, raw)) === 0) continue;
		if (row.source === 'tracks' && /\.zip$/i.test(name ?? '')) {
			for (const { voice, file } of await extractVoices(raw, work)) {
				tracks.set(1000 + tracks.size, { voice, files: [{ pcm: await decode(file), at: 0 }] });
			}
			await rm(raw, { force: true });
			continue;
		}
		let found = tracks.get(track);
		if (!found) {
			const voice =
				row.source === 'audio' || name === null
					? null
					: row.source === 'tracks'
						? voiceOfFile(name)
						: name;
			tracks.set(track, (found = { voice, files: [] }));
		}
		found.files.push({ pcm: await decode(raw), at: startMs / 1000 });
	}
	return [...tracks.values()];
}

/** The speech of a track, and how long its sound is. */
async function speechOf(track: Track): Promise<{ parts: Part[]; seconds: number }> {
	const parts: Part[] = [];
	let seconds = 0;
	for (const file of track.files) {
		const measured = await levelsOf(file.pcm);
		seconds += measured.seconds;
		const rule = track.voice === null ? ROOM_SILENCE : VOICE_SILENCE;
		for (const span of speechSpans(measured.levels, rule)) {
			const to = Math.min(span.to, measured.seconds);
			if (to > span.from) {
				parts.push({ pcm: file.pcm, from: span.from, to, at: file.at + span.from });
			}
		}
	}
	return { parts, seconds };
}

/** Every name of the world and of the players, for the transcriber. */
async function vocabulary(s: SessionStore, row: RecordingRow): Promise<string[]> {
	const [world, consents] = await Promise.all([
		worldOf(s.db, row.universeId),
		consentsOf(s.db, row.id)
	]);
	const names = [
		...consents.map((one) => one.name),
		...world.entries.flatMap((one) => [one.name, ...one.aliases.map((alias) => alias.text)])
	];
	return [...new Set(names.map((name) => name.trim()).filter(Boolean))];
}

/** One call to the transcriber, recorded in `model_call` whether it answers or not. */
async function transcribed(
	s: SessionDeps,
	row: RecordingRow,
	provider: TranscriptionProvider,
	voices: readonly Voice[],
	request: Parameters<TranscriptionProvider['transcribe']>[0]
) {
	await requireAi(s.db, row.universeId);
	await requireNoHold(s.db, row.id, voices);
	const started = performance.now();
	let costUsd = 0;
	try {
		const answer = await provider.transcribe(request);
		costUsd = answer.costUsd;
		return answer;
	} finally {
		await recordCall(s.db, {
			userId: row.createdBy,
			universeId: row.universeId,
			agent: 'session',
			operation: 'session.transcribe',
			provider: provider.provider,
			modelId: provider.modelId,
			inputTokens: 0,
			outputTokens: 0,
			embeddingTokens: 0,
			// Charged once per started hour, not per call.
			credits: 0,
			costEur: toEur(costUsd, 'USD'),
			latencyMs: Math.round(performance.now() - started),
			requestId: row.id
		});
	}
}

/** What was sent to the transcriber against what was recorded, in seconds: what cutting the
 * silence saves. */
export interface SoundMeasure {
	recorded: number;
	sent: number;
}

export async function writeOut(
	s: SessionDeps,
	row: RecordingRow,
	work: string
): Promise<{ lines: TranscriptLine[]; seconds: number; measure: SoundMeasure }> {
	const all = await decodeTracks(s, row, work);
	const voices = all.flatMap((track) =>
		track.voice === null ? [] : [{ key: track.voice, name: track.voice }]
	);
	await requireNoHold(s.db, row.id, voices);
	await persistMatches(s.db, await consentsOf(s.db, row.id), voices);
	const consents = await consentsOf(s.db, row.id);
	const lengths = await Promise.all(all.map(speechOf));
	const seconds = Math.ceil(Math.max(0, ...lengths.map((one) => one.seconds)));
	if (seconds === 0) throw new SessionError('invalid', 'There is no sound to write out.');
	const wanted = all.map(
		(track) => track.voice === null || !isRemoved(consents, { key: track.voice, name: track.voice })
	);
	const tracks = all.filter((_, at) => wanted[at]);
	const speech = lengths.filter((_, at) => wanted[at]);

	const prices = await hourPrices(s.db);
	const hours = Math.ceil(seconds / 3600);
	await ensureHold(s.db, row, {
		operation: 'session.transcribe',
		price: prices.transcribe + prices.recap,
		hours,
		atLeast: hours
	});

	const provider = await s.transcriber();
	const names = await vocabulary(s, row);
	const measure: SoundMeasure = { recorded: 0, sent: 0 };
	const lines: TranscriptLine[] = [];
	let rooms = 0;
	for (const [at, track] of tracks.entries()) {
		const room = track.voice === null ? new Voices() : null;
		const own: Spoken[] = [];
		measure.recorded += speech[at]!.seconds;
		for (const piece of planPieces(speech[at]!.parts)) {
			const pcm = path.join(work, 'piece.pcm');
			const sound = path.join(work, 'piece.sent');
			await writePiece(piece, pcm);
			await s.audio.encode(pcm, sound);
			measure.sent += piece.seconds;
			const answer = await transcribed(s, row, provider, voices, {
				audio: await readFile(sound),
				mediaType: s.audio.mediaType,
				vocabulary: names,
				separateVoices: room !== null
			});
			const words = inRecording(answer.words, piece);
			if (room) {
				room.add(words, piece.overlap);
			} else {
				const cut = piece.overlap ? (piece.overlap.from + piece.overlap.to) / 2 : 0;
				while (own.length > 0 && own.at(-1)!.start >= cut && piece.overlap) own.pop();
				for (const word of words) {
					if (word.start >= cut) own.push({ ...word, voice: track.voice! });
				}
			}
		}
		if (room) {
			// A second microphone's voices are its own.
			const prefix = rooms++ > 0 ? `${rooms}.` : '';
			lines.push(
				...linesOf(room.words.map((word) => ({ ...word, voice: `${prefix}${word.voice}` })))
			);
		} else {
			lines.push(...linesOf(own));
		}
	}
	lines.sort((a, b) => a.startMs - b.startMs);
	return { lines, seconds, measure };
}

/** An uploaded transcript's lines, and the length it is priced on: its times', or its words' at a
 * speaking pace when that is longer, so that a file's own times cannot make it cheap. */
async function transcriptUpload(
	s: SessionStore,
	row: RecordingRow,
	work: string
): Promise<{ lines: TranscriptLine[]; seconds: number }> {
	const { segments, names } = await segmentsOf(s, row.id);
	const raw = path.join(work, 'transcript');
	for (const { track, segment } of segments) await join(s, row, track, segment, raw);
	if ((await stat(raw)).size > MAX_TRANSCRIPT_BYTES) {
		throw new SessionError('tooLarge', 'The transcript is longer than a session can be.');
	}
	const lines = await readTranscriptFile(await readFile(raw), names.get(0) ?? 'transcript.txt');
	if (lines.length === 0) throw new SessionError('invalid', 'The file holds no transcript.');
	await requireNoHold(s.db, row.id, transcriptVoices(lines, {}));
	let end = 0;
	let words = 0;
	for (const line of lines) {
		end = Math.max(end, line.endMs);
		words += line.text.split(/\s+/).length;
	}
	return { lines, seconds: Math.ceil(Math.max(end / 1000, words / WORDS_PER_SECOND)) };
}

async function transcribeStage(s: SessionDeps, claimed: RecordingRow): Promise<void> {
	if (!claimed.dataKey) throw new SessionError('invalid', 'The sound is deleted.');
	if (!(await advance(s, claimed.id, ['queued', 'transcribing'], 'transcribing'))) return;
	const [row] = await s.db.select().from(recording).where(eq(recording.id, claimed.id));
	const work = await s.files.workDir(claimed.id);
	const uploaded = row!.source === 'transcript';
	const written = uploaded ? await transcriptUpload(s, row!, work) : await writeOut(s, row!, work);
	const { seconds } = written;
	const consents = await consentsOf(s.db, claimed.id);
	const found = transcriptVoices(written.lines, row!.voices ?? {});
	await persistMatches(s.db, consents, found);
	const lines = written.lines;
	const prices = await hourPrices(s.db);
	// One microphone's voices are numbers until the GM names them.
	const unnamed = new Set(
		lines.map((line) => line.voice).filter((voice) => /^[\d.]+$/.test(voice))
	);
	const asking = unmatched(await consentsOf(s.db, claimed.id), found).length > 0;

	const moved = await advance(
		s,
		claimed.id,
		['transcribing'],
		lines.length === 0 ? 'done' : asking || unnamed.size > 1 ? 'naming_speakers' : 'proposing',
		async (tx, locked) => {
			await tx
				.insert(recordingTranscript)
				.values({ recordingId: locked.id, lines })
				.onConflictDoUpdate({ target: recordingTranscript.recordingId, set: { lines } });
			await removeLines(tx, locked.id);
			await tx
				.update(recording)
				.set({ seconds, attempts: 0, failure: null, failedStage: null, runAfter: null })
				.where(eq(recording.id, locked.id));
			if (lines.length === 0) {
				// Nobody spoke: nothing is charged and nothing stays held.
				await releaseHold(tx, locked.holdId);
			} else if (!uploaded && locked.createdBy && prices.transcribe > 0) {
				await spendCredits(tx, {
					userId: locked.createdBy,
					universeId: locked.universeId,
					operation: 'session.transcribe',
					credits: prices.transcribe * Math.ceil(seconds / 3600),
					idempotencyKey: `session:${locked.id}:transcribe`,
					holdId: locked.holdId
				});
			}
		}
	);
	// The sound has served: it goes as soon as the words are stored.
	if (moved) await deleteSound(s, claimed.id);
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

async function readStage(s: SessionDeps, row: RecordingRow): Promise<void> {
	const [transcript] = await s.db
		.select()
		.from(recordingTranscript)
		.where(eq(recordingTranscript.recordingId, row.id));
	const voices = row.voices ?? {};
	const found = transcriptVoices(transcript?.lines ?? [], voices);
	await persistMatches(s.db, await consentsOf(s.db, row.id), found);
	const consents = await consentsOf(s.db, row.id);
	// Before anything is read: the GM says which voice an unmatched name is.
	if (transcript && unmatched(consents, found).length > 0) {
		await advance(s, row.id, ['proposing'], 'naming_speakers', async (tx) => {
			await tx.update(recording).set({ attempts: 0 }).where(eq(recording.id, row.id));
		});
		return;
	}
	await requireNoHold(s.db, row.id, found);
	await s.db.transaction((tx) => removeLines(tx as unknown as Db, row.id));
	const linesToRead = (now: typeof consents) =>
		(transcript?.lines ?? []).filter(
			(line) => !isRemoved(now, { key: line.voice, name: voices[line.voice] ?? line.voice })
		);
	const kept = linesToRead(consents);
	if (kept.length === 0) {
		await advance(s, row.id, ['proposing'], 'done', async (tx, locked) => {
			await releaseHold(tx, locked.holdId);
		});
		return;
	}

	const prices = await hourPrices(s.db);
	const hours = Math.max(1, Math.ceil((row.seconds ?? kept.at(-1)!.endMs / 1000) / 3600));
	await ensureHold(s.db, row, {
		operation: 'session.recap',
		price: prices.recap,
		hours,
		atLeast: hours
	});

	const [session] = row.sessionEntityId
		? await s.db
				.select({
					id: entity.id,
					name: entity.name,
					body: entity.body,
					ordinal: entity.sessionOrdinal
				})
				.from(entity)
				.where(eq(entity.id, row.sessionEntityId))
		: [];
	const language = row.language as 'it' | 'en';
	const world = await worldOf(s.db, row.universeId);
	const notes = await s.db
		.select()
		.from(recordingEvent)
		.where(
			and(eq(recordingEvent.recordingId, row.id), inArray(recordingEvent.kind, ['mark', 'note']))
		)
		.orderBy(asc(recordingEvent.atMs));
	const numbered = numberedLines(kept, voices, language);

	await requireAi(s.db, row.universeId);
	const { read, model } = await s.reader();
	const started = performance.now();
	let usage = { inputTokens: 0, outputTokens: 0, costUsd: undefined as number | undefined };
	let answer;
	try {
		answer = await read({
			language,
			session: session?.name ?? '',
			kinds: world.kinds,
			entries: readingEntries(world, language, kept),
			players: consents.filter((one) => one.agreed && !one.withdrawnAt).map((one) => one.name),
			notes: notes.map((note) => ({
				at: timeOf(note.atMs),
				kind: note.kind as 'mark' | 'note',
				text: note.kind === 'note' && note.text ? openNote(s.masterKey, row.id, note.text) : ''
			})),
			lines: numbered
		});
		usage = answer;
	} finally {
		await recordCall(s.db, {
			userId: row.createdBy,
			universeId: row.universeId,
			agent: 'session',
			operation: 'session.recap',
			provider: model.provider,
			modelId: model.modelId,
			inputTokens: usage.inputTokens,
			outputTokens: usage.outputTokens,
			embeddingTokens: 0,
			credits: 0,
			costEur:
				usage.costUsd === undefined
					? computeCost(model.params, { ...usage, embeddingTokens: 0, images: 0 }).costEur
					: toEur(usage.costUsd, 'USD'),
			latencyMs: Math.round(performance.now() - started),
			requestId: row.id
		});
	}
	const { reading } = answer;

	await s.db.transaction(async (handle) => {
		const tx = handle as unknown as Db;
		const [locked] = await tx
			.select()
			.from(recording)
			.where(eq(recording.id, row.id))
			.for('update');
		// Deleted while it was read: nothing of it is filed.
		if (!locked || locked.state !== 'proposing') return;
		// A no or a withdrawal that arrived while it was read: what was read is dropped.
		const now = await consentsOf(tx, locked.id);
		if (unmatched(now, found).length > 0) {
			await moveTo(tx, locked.id, 'naming_speakers', s.now(), { attempts: 0 });
			return;
		}
		const held = workHold(now, found, await currentRecipients(tx));
		if (held || linesToRead(now).length !== kept.length) {
			await tx.update(recording).set({ attempts: 0 }).where(eq(recording.id, locked.id));
			return;
		}
		const earlier = locked.sessionEntityId
			? await tx
					.select({ id: recording.id })
					.from(recording)
					.where(
						and(
							eq(recording.sessionEntityId, locked.sessionEntityId),
							lt(recording.createdAt, locked.createdAt),
							isNotNull(recording.planId),
							ne(recording.state, 'deleted')
						)
					)
			: [];
		const { planId, view } = await writeProposals(tx, {
			part: earlier.length + 1,
			universeId: locked.universeId,
			session: session ?? null,
			language,
			world,
			reading,
			lines: numbered,
			transcript: kept,
			provider: model.provider,
			modelId: model.modelId
		});
		if (locked.createdBy && prices.recap > 0) {
			await spendCredits(tx, {
				userId: locked.createdBy,
				universeId: locked.universeId,
				operation: 'session.recap',
				credits: prices.recap * hours,
				idempotencyKey: `session:${locked.id}:recap`,
				holdId: locked.holdId
			});
		}
		await releaseHold(tx, locked.holdId);
		await moveTo(tx, locked.id, planId ? 'in_review' : 'done', s.now(), {
			reading: view,
			planId,
			holdId: null,
			attempts: 0,
			failure: null,
			failedStage: null,
			runAfter: null
		});
	});
}

// ---------------------------------------------------------------------------
// The sweep
// ---------------------------------------------------------------------------

const hasSound = async (s: SweepStore, recordingId: string) =>
	(
		await s.db
			.select({ seq: recordingChunk.seq })
			.from(recordingChunk)
			.where(eq(recordingChunk.recordingId, recordingId))
			.limit(1)
	).length > 0;

/** What time alone does to one recording. */
async function age(s: SweepStore, row: RecordingRow): Promise<void> {
	const now = s.now().getTime();
	const since = (date: Date) => now - date.getTime();
	const end = async (state: 'discarded' | 'expired') => {
		await advance(s, row.id, [row.state], state);
		await releaseHold(s.db, row.holdId);
		await deleteSound(s, row.id);
	};

	if (SOUND_GONE_STATES.includes(row.state)) {
		if (!row.audioDeletedAt) await deleteSound(s, row.id);
		return;
	}
	if (!row.audioDeletedAt && since(row.stoppedAt ?? row.createdAt) > AUDIO_MAX_AGE_MS) {
		return end('expired');
	}
	if (row.state === 'draft' || row.state === 'awaiting_consent') {
		if (since(row.createdAt) > DRAFT_EXPIRY_MS) return end('discarded');
		return;
	}
	if ((LIVE_STATES as readonly string[]).includes(row.state)) {
		const idle = since(row.lastSignAt);
		const over = since(row.startedAt ?? row.createdAt) > LIVE_CAP_MS;
		if (over || (row.state !== 'paused' && idle > IDLE_CLOSE_MS)) {
			// A device still sending past the longest length is a forgotten one: written out. One that
			// is out of reach still holds the sound, or the GM's wish to discard it: waited for, and
			// nothing is written out or charged until the GM ends it.
			if (over && idle <= IDLE_CLOSE_MS) await writeWhatArrived(s, row);
			else await advance(s, row.id, [row.state], 'waiting_for_device');
		} else if (row.state === 'recording' && idle > INTERRUPTED_AFTER_MS) {
			await advance(s, row.id, ['recording'], 'interrupted', async (tx) => {
				await tx.insert(recordingEvent).values({
					recordingId: row.id,
					kind: 'gap',
					atMs: sinceStart(row, row.lastSignAt)
				});
			});
		}
		return;
	}
	if (row.state === 'finishing') {
		if (since(row.stateChangedAt) > FINISHING_MS && since(row.lastSignAt) > FINISHING_MS) {
			await advance(s, row.id, ['finishing'], 'waiting_for_device');
		}
		return;
	}
	if (
		row.state === 'waiting_for_device' &&
		row.stoppedAt &&
		since(row.stateChangedAt) > DEVICE_WAIT_MS
	) {
		if (!(await hasSound(s, row.id))) return end('expired');
		await writeWhatArrived(s, row);
	}
}

/** The server closes a recording with what it has. */
async function writeWhatArrived(s: SweepStore, row: RecordingRow): Promise<void> {
	const stoppedAt = row.stoppedAt ?? row.lastSignAt;
	await advance(s, row.id, [row.state], 'queued', async (tx) => {
		await closeBreaks(tx, row.id, sinceStart(row, stoppedAt), true);
		await tx.update(recording).set({ stoppedAt }).where(eq(recording.id, row.id));
	});
}

/**
 * Ages every recording and proves no sound outlives its use: run on a timer, whether or not
 * recording is turned on.
 */
export async function sweepRecordings(s: SweepStore): Promise<void> {
	const now = s.now();
	const rows = await s.db
		.select()
		.from(recording)
		.where(
			sql`(${recording.audioDeletedAt} is null or ${recording.state} in ('recording', 'paused', 'interrupted'))
				and (${recording.leaseExpiresAt} is null or ${recording.leaseExpiresAt} < ${now.toISOString()})`
		);
	for (const row of rows) {
		try {
			await age(s, row);
		} catch (error) {
			console.error(`recording ${row.id}: sweep failed`, error);
		}
	}
	// Sound on disk with no recording behind it (a deleted world or account), or that should be
	// gone, and decrypted files a dead job left.
	const onDisk = await s.files.list();
	if (onDisk.length === 0) return;
	const known = new Map(
		(
			await s.db
				.select({
					id: recording.id,
					deleted: recording.audioDeletedAt,
					lease: recording.leaseExpiresAt
				})
				.from(recording)
				.where(sql`${recording.id}::text in ${onDisk}`)
		).map((row) => [row.id, row])
	);
	for (const id of onDisk) {
		const row = known.get(id);
		if (!row || row.deleted) await s.files.remove(id);
		else if (!row.lease || row.lease < s.now()) await s.files.clearWork(id);
	}
}
