/** LOR-1263, LOR-1265, LOR-1322: a recording's life against a real database, with fake sound and
 * models. */
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdtemp, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { closeDb, eq, getBalance, type Db } from '@canonry/db';
import {
	creditHold,
	creditTransaction,
	modelCall,
	proposal,
	recording,
	recordingChunk,
	recordingConsent,
	recordingEvent,
	recordingTranscript,
	universe,
	userBilling
} from '@canonry/db/schema';
import { strToU8, zipSync } from 'fflate';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
	ffmpegTools,
	levelsOf,
	planPieces,
	speechSpans,
	timeInRecording,
	VOICE_SILENCE
} from './audio.js';
import { putChunk } from './ingest.js';
import {
	addMark,
	answerConsent,
	askConsent,
	consentPage,
	createRecording,
	deleteRecording,
	deleteTranscript,
	discardRecording,
	finishUpload,
	interruptRecording,
	nameVoices,
	pauseRecording,
	readTranscript,
	recordConsent,
	recordingStatus,
	removeRefusal,
	resumeRecording,
	settleWithdrawal,
	startRecording,
	stopRecording,
	takeRecording,
	withdrawByReceipt
} from './lifecycle.js';
import {
	chunk,
	EMPTY_READING,
	fakes,
	openDb,
	pcm,
	seedWorld,
	started,
	work,
	type Fakes,
	type TestWorld
} from './test-session.js';
import { parseTranscript, readTranscriptFile } from './transcript-files.js';
import type { Reading } from './reading.js';
import { Voices } from './words.js';
import { claimRecording, runRecording, sweepRecordings } from './worker.js';

let db: Db;

beforeAll(() => {
	db = openDb();
});
beforeEach(async () => {
	await db.delete(recording);
});
afterAll(async () => {
	await closeDb(db);
});

const SOUND = pcm(1, 4, 1);
const parts = (bytes: Buffer, n: number) => {
	const size = Math.ceil(bytes.length / n);
	return Array.from({ length: n }, (_, i) => bytes.subarray(i * size, (i + 1) * size));
};
const expected = (chunks: number) => [{ track: 0, segment: 0, chunks }];
const balance = async (userId: string) => (await getBalance(db, userId)).totalCredits;
const holds = async (userId: string) =>
	db.select().from(creditHold).where(eq(creditHold.userId, userId));
const onDisk = async (f: Fakes, id: string) => (await f.deps.files.list()).includes(id);

type Where = { universeId: string; recordingId: string };

const say = (f: Fakes, where: Where, name: string, agreed: boolean, consentId?: string) =>
	recordConsent(f.deps, {
		...where,
		consentId,
		name,
		agreed,
		how: 'said_aloud',
		wordingVersion: 'test',
		language: 'en'
	});

const attest = (f: Fakes, where: Where) => say(f, where, 'Ada', true);

/** An upload of `source`, agreed to, with nothing sent yet. */
async function uploading(f: Fakes, world: TestWorld, source: 'audio' | 'tracks' = 'audio') {
	const row = await createRecording(f.deps, {
		universeId: world.universeId,
		userId: world.userId,
		source,
		language: 'en',
		sessionEntityId: world.sessionId
	});
	const where = { universeId: world.universeId, recordingId: row.id };
	await attest(f, where);
	return where;
}

const codeOf = async (where: Where) =>
	(await db.select().from(recording).where(eq(recording.id, where.recordingId)))[0]!.consentCode;

/** A player who agrees on their own device, and how they take it back. */
async function player(f: Fakes, where: Where, name: string) {
	const code = await codeOf(where);
	const { receipt } = await answerConsent(f.deps, {
		code,
		name,
		agreed: true,
		language: 'en',
		wordingVersion: 'test'
	});
	return {
		withdraw: () => withdrawByReceipt(f.deps, { code, receipt, request: 'remove_lines' })
	};
}

/** Two voices on one microphone. */
const twoVoices = async () => ({
	words: [
		{ text: 'Hello.', start: 0.1, end: 0.4, speaker: '0' },
		{ text: 'Hi.', start: 0.6, end: 0.9, speaker: '1' }
	],
	costUsd: 0
});

const later = (f: Fakes, minutes: number) => {
	f.clock.now = new Date(f.clock.now.getTime() + minutes * 60_000);
};

/** A stopped live recording with its sound, ready for the worker. */
async function stopped(f: Fakes, world: TestWorld) {
	const where = await started(f.deps, world);
	await chunk(f.deps, where, 0, SOUND);
	await stopRecording(f.deps, { ...where, expected: expected(1) });
	return where;
}

describe('chunks (LOR-1265)', () => {
	it('takes a chunk again, refuses another under its number, and joins them in order', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const where = await started(f.deps, world);
		const [first, second, third] = parts(SOUND, 3) as [Buffer, Buffer, Buffer];

		// Out of order, then again.
		await chunk(f.deps, where, 2, third);
		await chunk(f.deps, where, 0, first);
		await expect(chunk(f.deps, where, 0, first)).resolves.toMatchObject({ duplicate: true });
		await expect(chunk(f.deps, where, 0, third)).rejects.toMatchObject({ code: 'conflict' });
		await expect(
			putChunk(f.deps, {
				...where,
				track: 0,
				segment: 0,
				seq: 1,
				startMs: 0,
				bytes: second,
				sha256: createHash('sha256').update(first).digest('hex')
			})
		).rejects.toMatchObject({ code: 'invalid' });

		// The middle one is lost: the device is told which, and sends it.
		await expect(stopRecording(f.deps, { ...where, expected: expected(3) })).resolves.toBe(
			'finishing'
		);
		const status = await recordingStatus(f.deps, where);
		expect(status.missing).toEqual([{ track: 0, segment: 0, seq: 1 }]);
		await chunk(f.deps, where, 1, second);
		expect((await recordingStatus(f.deps, where)).state).toBe('queued');

		await work(f.deps, where.recordingId);
		expect(f.decoded).toHaveLength(1);
		expect(f.decoded[0]!.equals(SOUND)).toBe(true);
	});

	it('encrypts sound at rest', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const where = await started(f.deps, world);
		await chunk(f.deps, where, 0, SOUND);
		const [row] = await db
			.select()
			.from(recordingChunk)
			.where(eq(recordingChunk.recordingId, where.recordingId));
		const stored = await readFile(
			path.join(f.deps.files.root, where.recordingId, `0-0-0-${row!.sha256}`)
		);
		expect(stored.includes(SOUND.subarray(0, 64))).toBe(false);
	});

	it('keeps nothing captured during a pause', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const where = await started(f.deps, world);
		await pauseRecording(f.deps, { ...where, atMs: 10_000 });
		await expect(
			chunk(f.deps, where, 0, SOUND, { segment: 1, startMs: 15_000 })
		).rejects.toMatchObject({ code: 'paused' });
		await resumeRecording(f.deps, { ...where, atMs: 20_000 });
		await expect(
			chunk(f.deps, where, 0, SOUND, { segment: 1, startMs: 20_000 })
		).resolves.toMatchObject({ duplicate: false });
	});
});

describe('a restart in the middle', () => {
	it('is picked up once its lease runs out, and charged once', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const where = await stopped(f, world);
		// A worker claimed it and died while writing it out.
		const claimed = await claimRecording(f.deps, crypto.randomUUID());
		await db.update(recording).set({ state: 'transcribing' }).where(eq(recording.id, claimed!.id));
		await expect(claimRecording(f.deps, crypto.randomUUID())).resolves.toBeNull();

		f.clock.now = new Date(f.clock.now.getTime() + 10 * 60_000);
		await expect(work(f.deps, where.recordingId)).resolves.toBe('in_review');
		const spent = await db
			.select()
			.from(creditTransaction)
			.where(eq(creditTransaction.userId, world.userId));
		expect(spent.map((row) => [row.operation, row.credits]).sort()).toEqual([
			['session.recap', -15],
			['session.transcribe', -30]
		]);
	});
});

describe('the sound is gone in every end state', () => {
	const DAY = 24 * 3_600_000;

	it.each([
		[
			'written out',
			async (f: Fakes, world: TestWorld) => {
				const where = await stopped(f, world);
				await work(f.deps, where.recordingId);
				return where.recordingId;
			}
		],
		[
			'discarded',
			async (f: Fakes, world: TestWorld) => {
				const where = await started(f.deps, world);
				await chunk(f.deps, where, 0, SOUND);
				await discardRecording(f.deps, where);
				return where.recordingId;
			}
		],
		[
			'deleted',
			async (f: Fakes, world: TestWorld) => {
				const where = await stopped(f, world);
				await deleteRecording(f.deps, { ...where, keepQuotes: false });
				return where.recordingId;
			}
		],
		[
			'failed, after seven days',
			async (f: Fakes, world: TestWorld) => {
				const where = await stopped(f, world);
				await db
					.update(recording)
					.set({ state: 'failed', failedStage: 'transcribing' })
					.where(eq(recording.id, where.recordingId));
				await sweepRecordings(f.deps);
				expect(await onDisk(f, where.recordingId)).toBe(true);
				f.clock.now = new Date(f.clock.now.getTime() + 8 * DAY);
				await sweepRecordings(f.deps);
				return where.recordingId;
			}
		],
		[
			'closed by the server and never sent',
			async (f: Fakes, world: TestWorld) => {
				const where = await started(f.deps, world);
				await chunk(f.deps, where, 1, SOUND);
				await stopRecording(f.deps, { ...where, expected: expected(2) });
				f.clock.now = new Date(f.clock.now.getTime() + 11 * 60_000);
				await sweepRecordings(f.deps);
				expect((await recordingStatus(f.deps, where)).state).toBe('waiting_for_device');
				f.clock.now = new Date(f.clock.now.getTime() + 2 * DAY);
				await sweepRecordings(f.deps);
				await work(f.deps, where.recordingId);
				return where.recordingId;
			}
		],
		[
			'never started',
			async (f: Fakes, world: TestWorld) => {
				const row = await createRecording(f.deps, {
					universeId: world.universeId,
					userId: world.userId,
					source: 'audio',
					language: 'en',
					sessionEntityId: world.sessionId
				});
				const where = { universeId: world.universeId, recordingId: row.id };
				await attest(f, where);
				await chunk(f.deps, where, 0, SOUND);
				f.clock.now = new Date(f.clock.now.getTime() + 2 * DAY);
				await sweepRecordings(f.deps);
				return row.id;
			}
		],
		[
			'its world deleted',
			async (f: Fakes, world: TestWorld) => {
				const where = await stopped(f, world);
				await db.delete(universe).where(eq(universe.id, world.universeId));
				await sweepRecordings(f.deps);
				return where.recordingId;
			}
		]
	])('%s', async (_name, run) => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const id = await run(f, world);
		expect(await onDisk(f, id)).toBe(false);
		const [row] = await db.select().from(recording).where(eq(recording.id, id));
		expect(row?.dataKey ?? null).toBeNull();
	});
});

describe('consent', () => {
	it('records nothing without a yes from everyone who answered', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const row = await createRecording(f.deps, {
			universeId: world.universeId,
			userId: world.userId,
			source: 'live',
			language: 'en',
			newSessionName: 'Tonight'
		});
		const where = { universeId: world.universeId, recordingId: row.id };
		await expect(startRecording(f.deps, where)).rejects.toMatchObject({ code: 'state' });
		const answer = (name: string, agreed: boolean) =>
			answerConsent(f.deps, {
				code: row.consentCode,
				name,
				agreed,
				language: 'en',
				wordingVersion: 'test'
			});
		await answer('Ada', true);
		await answer('Bea', false);
		await expect(startRecording(f.deps, where)).rejects.toMatchObject({ code: 'consent' });
		expect(await holds(world.userId)).toEqual([]);
	});

	it('pauses on a late no and stays paused', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const where = await started(f.deps, world);
		await recordConsent(f.deps, {
			...where,
			name: 'Late',
			agreed: false,
			how: 'said_aloud',
			wordingVersion: 'test',
			language: 'en'
		});
		expect((await recordingStatus(f.deps, where)).state).toBe('paused');
		await expect(resumeRecording(f.deps, where)).rejects.toMatchObject({ code: 'consent' });
	});

	it('writes nothing out while a withdrawal asks to delete the evening', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const where = await started(f.deps, world);
		const [row] = await db.select().from(recording).where(eq(recording.id, where.recordingId));
		const { receipt } = await answerConsent(f.deps, {
			code: row!.consentCode,
			name: 'Cleo',
			agreed: true,
			language: 'en',
			wordingVersion: 'test'
		});
		await resumeRecording(f.deps, where);
		await chunk(f.deps, where, 0, SOUND);
		await withdrawByReceipt(f.deps, { code: row!.consentCode, receipt, request: 'delete_all' });
		expect((await recordingStatus(f.deps, where)).state).toBe('paused');
		await stopRecording(f.deps, { ...where, expected: expected(1) });
		await work(f.deps, where.recordingId);
		expect(f.calls).toEqual([]);
		expect(f.readings).toEqual([]);
	});

	it('drops the track and the lines of a voice that took its consent back', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const row = await createRecording(f.deps, {
			universeId: world.universeId,
			userId: world.userId,
			source: 'tracks',
			language: 'en',
			sessionEntityId: world.sessionId
		});
		const where = { universeId: world.universeId, recordingId: row.id };
		const zip = zipSync({ '1-ada_0001.wav': SOUND, '2-bea_0002.wav': SOUND });
		const { receipt } = await answerConsent(f.deps, {
			code: row.consentCode,
			name: 'Bea',
			agreed: true,
			language: 'en',
			wordingVersion: 'test'
		});
		await chunk(f.deps, where, 0, zip, { name: 'craig.zip' });
		await finishUpload(f.deps, { ...where, expected: expected(1) });
		await withdrawByReceipt(f.deps, { code: row.consentCode, receipt, request: 'remove_lines' });
		await expect(work(f.deps, where.recordingId)).resolves.toBe('in_review');
		expect(f.calls).toHaveLength(1);
		expect(f.calls[0]!.separateVoices).toBe(false);
		expect(f.readings[0]!.lines.map((line) => line.who)).toEqual(['ada']);
	});
});

describe('with the AI off', () => {
	it('starts nothing and calls no model', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const where = await stopped(f, world);
		await db.update(universe).set({ aiEnabled: false }).where(eq(universe.id, world.universeId));
		await expect(
			createRecording(f.deps, {
				universeId: world.universeId,
				userId: world.userId,
				source: 'live',
				language: 'en',
				sessionEntityId: world.sessionId
			})
		).rejects.toMatchObject({ code: 'aiOff' });
		await expect(work(f.deps, where.recordingId)).resolves.toBe('failed');
		expect(f.calls).toEqual([]);
		expect(f.readings).toEqual([]);
		expect(await holds(world.userId)).toEqual([]);
		expect(await balance(world.userId)).toBe(10_000);
	});
});

describe('the price (LOR-1322)', () => {
	it('holds before, charges the started hour for writing out and reading, and lets go', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const where = await started(f.deps, world);
		expect((await holds(world.userId)).map((hold) => hold.credits)).toEqual([4 * 45]);
		expect(await balance(world.userId)).toBe(10_000);
		await chunk(f.deps, where, 0, SOUND);
		await stopRecording(f.deps, { ...where, expected: expected(1) });
		await expect(work(f.deps, where.recordingId)).resolves.toBe('in_review');
		expect(await balance(world.userId)).toBe(10_000 - 45);
		expect(await holds(world.userId)).toEqual([]);
		const calls = await db
			.select()
			.from(modelCall)
			.where(eq(modelCall.universeId, world.universeId));
		expect(calls.map((call) => [call.operation, call.agent]).sort()).toEqual([
			['session.recap', 'session'],
			['session.transcribe', 'session']
		]);
	});

	it('does not start without the credits for an hour', async () => {
		const world = await seedWorld(db, 44);
		const f = await fakes(db);
		await expect(started(f.deps, world)).rejects.toMatchObject({ code: 'credits' });
		expect(await holds(world.userId)).toEqual([]);
	});

	it('charges nothing and keeps nothing held when writing out fails', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db, {
			transcribe: async () => {
				throw new Error('the gateway is down');
			}
		});
		const where = await stopped(f, world);
		for (let attempt = 0; attempt < 3; attempt++) {
			await work(f.deps, where.recordingId);
			f.clock.now = new Date(f.clock.now.getTime() + 3_600_000);
		}
		expect((await recordingStatus(f.deps, where)).state).toBe('failed');
		expect(await balance(world.userId)).toBe(10_000);
		expect(await holds(world.userId)).toEqual([]);
		expect(await onDisk(f, where.recordingId)).toBe(true);
	});

	it('keeps the sound when the balance ran out, so it can be written out after a top-up', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const where = await stopped(f, world);
		await db.delete(creditHold);
		await db
			.update(userBilling)
			.set({ purchasedCredits: 0 })
			.where(eq(userBilling.userId, world.userId));
		await expect(work(f.deps, where.recordingId)).resolves.toBe('failed');
		expect(f.calls).toEqual([]);
		expect(await onDisk(f, where.recordingId)).toBe(true);
	});

	it('charges an uploaded transcript for reading alone', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const row = await createRecording(f.deps, {
			universeId: world.universeId,
			userId: world.userId,
			source: 'transcript',
			language: 'en',
			sessionEntityId: world.sessionId
		});
		const where = { universeId: world.universeId, recordingId: row.id };
		const vtt = 'WEBVTT\n\n00:00:01.000 --> 00:00:04.000\n<v Ada>We found the ledger.';
		await attest(f, where);
		await chunk(f.deps, where, 0, Buffer.from(vtt), { name: 'call.vtt' });
		await finishUpload(f.deps, { ...where, expected: expected(1) });
		await expect(work(f.deps, where.recordingId)).resolves.toBe('in_review');
		expect(f.calls).toEqual([]);
		expect(f.readings[0]!.lines).toEqual([
			{ number: 1, at: '00:01', who: 'Ada', text: 'We found the ledger.' }
		]);
		expect(await balance(world.userId)).toBe(10_000 - 15);
		expect(await onDisk(f, row.id)).toBe(false);
	});
});

describe('one microphone', () => {
	it('waits for the voices to be named, then reads with them', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db, {
			transcribe: async () => ({
				words: [
					{ text: 'Hello.', start: 0.1, end: 0.4, speaker: '0' },
					{ text: 'Hi.', start: 0.6, end: 0.9, speaker: '1' }
				],
				costUsd: 0
			})
		});
		const where = await stopped(f, world);
		await expect(work(f.deps, where.recordingId)).resolves.toBe('naming_speakers');
		expect(f.calls[0]!.separateVoices).toBe(true);
		await nameVoices(f.deps, { ...where, voices: { '1': 'Ada (Tessaly)' } });
		await expect(work(f.deps, where.recordingId)).resolves.toBe('in_review');
		expect(f.readings[0]!.lines.map((line) => line.who)).toEqual(['Ada (Tessaly)', 'Voice 2']);
	});

	it('is read without names once the GM has had time to give them', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db, {
			transcribe: async () => ({
				words: [
					{ text: 'Hello.', start: 0.1, end: 0.4, speaker: '0' },
					{ text: 'Hi.', start: 0.6, end: 0.9, speaker: '1' }
				],
				costUsd: 0
			})
		});
		const where = await stopped(f, world);
		await work(f.deps, where.recordingId);
		await expect(work(f.deps, where.recordingId)).resolves.toBe('naming_speakers');
		f.clock.now = new Date(f.clock.now.getTime() + 11 * 60_000);
		await expect(work(f.deps, where.recordingId)).resolves.toBe('in_review');
	});
});

describe('deleting a recording', () => {
	it.each([true, false])(
		'keeps the quoted words of accepted cards only if asked: %s',
		async (keep) => {
			const world = await seedWorld(db);
			const f = await fakes(db);
			const where = await stopped(f, world);
			await work(f.deps, where.recordingId);
			const [card] = await db
				.select()
				.from(proposal)
				.where(eq(proposal.universeId, world.universeId));
			await db.update(proposal).set({ outcome: 'accepted' }).where(eq(proposal.id, card!.id));
			await deleteRecording(f.deps, { ...where, keepQuotes: keep });
			const [after] = await db.select().from(proposal).where(eq(proposal.id, card!.id));
			expect(JSON.stringify(after!.evidence).includes('We agreed.')).toBe(keep);
			const transcripts = await db
				.select()
				.from(recordingTranscript)
				.where(eq(recordingTranscript.recordingId, where.recordingId));
			expect(transcripts).toEqual([]);
			await expect(recordingStatus(f.deps, where)).rejects.toMatchObject({ code: 'notFound' });
		}
	);
});

describe('the sound as sent', () => {
	it('cuts silence and maps each word back to its time', async () => {
		const dir = await mkdtemp(path.join(tmpdir(), 'canonry-vad-'));
		const file = path.join(dir, 'voice.pcm');
		// 1 s of speech, 20 s of silence, 2 s of speech.
		await writeFile(file, pcm(1, 20, 2));
		const { levels } = await levelsOf(file);
		const spans = speechSpans(levels, VOICE_SILENCE);
		expect(spans).toHaveLength(2);
		const [piece] = planPieces(spans.map((span) => ({ ...span, pcm: file, at: span.from })));
		expect(piece!.seconds).toBeLessThan(6);
		// Half a second into the second part of the piece is half a second into its speech.
		expect(timeInRecording(piece!, piece!.parts[1]!.in + 0.5)).toBeCloseTo(spans[1]!.from + 0.5);
	});

	it('cuts a long evening into overlapping pieces', () => {
		const pieces = planPieces([{ pcm: 'x', from: 0, to: 7000, at: 0 }], 3000, 30);
		expect(pieces).toHaveLength(3);
		expect(pieces.every((piece) => piece.seconds <= 3001)).toBe(true);
		expect(pieces[1]!.overlap!.to - pieces[1]!.overlap!.from).toBeCloseTo(30, 0);
		expect(timeInRecording(pieces[1]!, 0)).toBeCloseTo(pieces[1]!.overlap!.from);
	});

	it('keeps a voice under one label across two pieces of one microphone', () => {
		const word = (text: string, start: number, speaker: string) => ({
			text,
			start,
			end: start + 0.2,
			speaker
		});
		const voices = new Voices();
		voices.add([word('alpha', 1, '0'), word('beta', 99, '1'), word('gamma', 101, '0')], null);
		// The second piece numbers the same two people the other way round.
		voices.add([word('beta', 99, '0'), word('gamma', 101, '1'), word('delta', 130, '0')], {
			from: 98,
			to: 102
		});
		expect(voices.words.map((one) => [one.text, one.voice])).toEqual([
			['alpha', '1'],
			['beta', '2'],
			['gamma', '1'],
			['delta', '2']
		]);
	});

	it('reads the transcripts other tools write', () => {
		expect(parseTranscript('1\n00:00:02,500 --> 00:00:04,000\nMarco: Andiamo.\n', 'a.srt')).toEqual(
			[{ startMs: 2500, endMs: 4000, voice: 'Marco', text: 'Andiamo.' }]
		);
		expect(parseTranscript('Ada   0:03\nWe go.\n[00:10] Bea: Wait.', 'a.txt')).toMatchObject([
			{ startMs: 3000, voice: 'Ada', text: 'We go.' },
			{ startMs: 10_000, voice: 'Bea', text: 'Wait.' }
		]);
	});

	it('reads a Word export, in the upload reader', async () => {
		const xml = (text: string) => `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
		const docx = zipSync({
			'[Content_Types].xml': strToU8(
				'<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'
			),
			'_rels/.rels': strToU8(
				'<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'
			),
			'word/document.xml': strToU8(
				`<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${xml('Ada   0:03')}${xml('We go to the wharf.')}</w:body></w:document>`
			)
		});
		await expect(readTranscriptFile(docx, 'call.docx')).resolves.toMatchObject([
			{ startMs: 3000, voice: 'Ada', text: 'We go to the wharf.' }
		]);
	});

	it('is decoded and encoded by ffmpeg', async () => {
		const dir = await mkdtemp(path.join(tmpdir(), 'canonry-ffmpeg-'));
		const wav = path.join(dir, 'in.wav');
		await promisify(execFile)('ffmpeg', [
			'-loglevel',
			'error',
			'-f',
			'lavfi',
			'-i',
			'sine=frequency=440:duration=2',
			'-ar',
			'48000',
			wav
		]);
		const tools = ffmpegTools();
		const out = path.join(dir, 'out.pcm');
		await tools.decode(wav, out, 60);
		expect((await stat(out)).size).toBe(2 * 32_000);
		await tools.encode(out, path.join(dir, 'out.mp3'));
		expect((await stat(path.join(dir, 'out.mp3'))).size).toBeGreaterThan(1000);
		// A playlist would make ffmpeg open what it names: it is not a container we take.
		const playlist = path.join(dir, 'list.m3u8');
		await writeFile(playlist, `#EXTM3U\n#EXTINF:2,\n${wav}\n`);
		await expect(tools.decode(playlist, path.join(dir, 'no.pcm'), 60)).rejects.toThrow(
			'The sound could not be read.'
		);
	});
});

describe('a no or a withdrawal holds the work', () => {
	it('writes nothing out until the GM has settled a no', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const where = await started(f.deps, world);
		await chunk(f.deps, where, 0, SOUND);
		const { id } = await say(f, where, 'Late', false);
		await stopRecording(f.deps, { ...where, expected: expected(1) });
		await expect(work(f.deps, where.recordingId)).resolves.toBe('queued');
		expect(f.calls).toEqual([]);
		expect((await recordingStatus(f.deps, where)).held).toBe('refused');

		await removeRefusal(f.deps, { ...where, consentId: id });
		await expect(work(f.deps, where.recordingId)).resolves.toBe('in_review');
	});

	it('asks which voice an unmatched name is, and reads nothing until answered', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db, { transcribe: twoVoices });
		const where = await started(f.deps, world);
		const cleo = await player(f, where, 'Cleo');
		await resumeRecording(f.deps, where);
		await chunk(f.deps, where, 0, SOUND);
		await cleo.withdraw();
		await stopRecording(f.deps, { ...where, expected: expected(1) });
		await expect(work(f.deps, where.recordingId)).resolves.toBe('queued');
		expect(f.calls).toEqual([]);

		// One microphone: the voices are known once it is written out, so the GM lets that happen.
		const [ask] = (await recordingStatus(f.deps, where)).asks;
		expect(ask).toMatchObject({ name: 'Cleo' });
		await settleWithdrawal(f.deps, { ...where, consentId: ask!.consentId, voices: null });
		await expect(work(f.deps, where.recordingId)).resolves.toBe('naming_speakers');
		later(f, 60);
		await expect(work(f.deps, where.recordingId)).resolves.toBe('naming_speakers');
		await nameVoices(f.deps, { ...where, voices: { '1': 'Ada' } });
		await expect(work(f.deps, where.recordingId)).resolves.toBe('naming_speakers');
		expect(f.readings).toEqual([]);

		await settleWithdrawal(f.deps, { ...where, consentId: ask!.consentId, voices: ['2'] });
		await expect(work(f.deps, where.recordingId)).resolves.toBe('in_review');
		expect(f.readings[0]!.lines.map((line) => line.text)).toEqual(['Hello.']);
		const transcript = await readTranscript(db, where);
		expect(transcript!.lines.map((line) => line.text)).toEqual(['Hello.']);
	});

	it('takes the voice a name matches without asking', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db, { transcribe: twoVoices });
		const where = await started(f.deps, world);
		const cleo = await player(f, where, 'Cleo');
		await resumeRecording(f.deps, where);
		await chunk(f.deps, where, 0, SOUND);
		await stopRecording(f.deps, { ...where, expected: expected(1) });
		await work(f.deps, where.recordingId);
		await cleo.withdraw();
		const [ask] = (await recordingStatus(f.deps, where)).asks;
		await settleWithdrawal(f.deps, { ...where, consentId: ask!.consentId, voices: null }).catch(
			() => undefined
		);
		await nameVoices(f.deps, { ...where, voices: { '1': 'Cleo (Tessaly)' } });
		await expect(work(f.deps, where.recordingId)).resolves.toBe('in_review');
		expect(f.readings[0]!.lines.map((line) => line.text)).toEqual(['Hi.']);
	});

	it('asks when the withdrawal arrives with the transcript already waiting to be read', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const where = await started(f.deps, world);
		const cleo = await player(f, where, 'Cleo');
		await resumeRecording(f.deps, where);
		await chunk(f.deps, where, 0, SOUND);
		await stopRecording(f.deps, { ...where, expected: expected(1) });
		const claimed = await claimRecording(f.deps, crypto.randomUUID());
		await runRecording(f.deps, claimed!);
		expect((await recordingStatus(f.deps, where)).state).toBe('proposing');

		await cleo.withdraw();
		await expect(work(f.deps, where.recordingId)).resolves.toBe('naming_speakers');
		expect(f.readings).toEqual([]);
	});

	it('files nothing when the withdrawal arrives while it is being read', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const where = await started(f.deps, world);
		const cleo = await player(f, where, 'Cleo');
		await resumeRecording(f.deps, where);
		await chunk(f.deps, where, 0, SOUND);
		await stopRecording(f.deps, { ...where, expected: expected(1) });
		const reader = await f.deps.reader();
		f.deps.reader = async () => ({
			...reader,
			read: async (input) => {
				await cleo.withdraw();
				return reader.read(input);
			}
		});
		await expect(work(f.deps, where.recordingId)).resolves.toBe('naming_speakers');
		const cards = await db.select().from(proposal).where(eq(proposal.universeId, world.universeId));
		expect(cards).toEqual([]);
		expect((await recordingStatus(f.deps, where)).asks).toMatchObject([{ name: 'Cleo' }]);
	});

	it('pauses on a yes from somebody new while recording', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const where = await started(f.deps, world);
		await player(f, where, 'Newcomer');
		expect((await recordingStatus(f.deps, where)).state).toBe('paused');
		await resumeRecording(f.deps, where);
		expect((await recordingStatus(f.deps, where)).state).toBe('recording');
	});
});

describe('two people on one phone', () => {
	const answering = (f: Fakes, code: string) => (name: string, agreed: boolean, kept: string[]) =>
		answerConsent(f.deps, {
			code,
			name,
			agreed,
			language: 'en',
			wordingVersion: 'test',
			receipts: kept
		});

	it('takes another name as another person, and leaves the no standing', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const row = await createRecording(f.deps, {
			universeId: world.universeId,
			userId: world.userId,
			source: 'live',
			language: 'en',
			sessionEntityId: world.sessionId
		});
		const where = { universeId: world.universeId, recordingId: row.id };
		const answer = answering(f, row.consentCode);
		const ada = await answer('Ada', false, []);
		const bea = await answer('Bea', true, [ada.receipt]);
		expect(bea.receipt).not.toBe(ada.receipt);
		const both = async () =>
			(await recordingStatus(f.deps, where)).consent.answers.map((one) => [one.name, one.agreed]);
		expect(await both()).toEqual([
			['Ada', false],
			['Bea', true]
		]);
		await expect(startRecording(f.deps, where)).rejects.toMatchObject({ code: 'consent' });

		// The same name on the same phone is the same person changing their mind.
		await answer('ada', true, [ada.receipt, bea.receipt]);
		expect(await both()).toEqual([
			['ada', true],
			['Bea', true]
		]);
		const page = await consentPage(db, row.consentCode, [ada.receipt, bea.receipt]);
		expect(page.answers.map((one) => one.name)).toEqual(['ada', 'Bea']);
	});

	it('takes a no after the sound was captured as a request to remove their words', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const where = await started(f.deps, world);
		const code = await codeOf(where);
		const answer = answering(f, code);
		const cleo = await answer('Cleo', true, []);
		await resumeRecording(f.deps, where);
		await chunk(f.deps, where, 0, SOUND);
		await answer('Cleo', false, [cleo.receipt]);
		const status = await recordingStatus(f.deps, where);
		expect(status.consent.answers.find((one) => one.name === 'Cleo')).toMatchObject({
			withdrawRequest: 'remove_lines'
		});
		expect(status.asks).toMatchObject([{ name: 'Cleo' }]);
	});
});

describe('models changed since the yes', () => {
	const changed = (recordingId: string) =>
		db
			.update(recordingConsent)
			.set({ recipients: 'somebody/else' })
			.where(eq(recordingConsent.recordingId, recordingId));

	it('sends nothing, says so, and asks again', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const where = await started(f.deps, world);
		await chunk(f.deps, where, 0, SOUND);
		await stopRecording(f.deps, { ...where, expected: expected(1) });
		await changed(where.recordingId);
		await expect(work(f.deps, where.recordingId)).resolves.toBe('queued');
		expect(f.calls).toEqual([]);
		const status = await recordingStatus(f.deps, where);
		expect(status.held).toBe('changed');
		expect(status.consent.answers).toMatchObject([{ name: 'Ada', askAgain: true }]);

		await say(f, where, 'Ada', true, status.consent.answers[0]!.id);
		const after = await recordingStatus(f.deps, where);
		expect(after.held).toBeNull();
		expect(after.consent.answers).toMatchObject([{ name: 'Ada', askAgain: false }]);
		await expect(work(f.deps, where.recordingId)).resolves.toBe('in_review');
	});

	it('lets a player answer again on their own page, after the capture', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const where = await started(f.deps, world);
		const code = await codeOf(where);
		const answer = (kept: string[]) =>
			answerConsent(f.deps, {
				code,
				name: 'Bea',
				agreed: true,
				language: 'en',
				wordingVersion: 'test',
				receipts: kept
			});
		const { receipt } = await answer([]);
		await resumeRecording(f.deps, where);
		await chunk(f.deps, where, 0, SOUND);
		await stopRecording(f.deps, { ...where, expected: expected(1) });
		expect((await consentPage(db, code, [receipt])).open).toBe(false);
		await changed(where.recordingId);
		const page = await consentPage(db, code, [receipt]);
		expect(page).toMatchObject({ open: true, answers: [{ askAgain: true }] });
		await expect(answer([receipt])).resolves.toMatchObject({ receipt });
		expect((await consentPage(db, code, [receipt])).answers).toMatchObject([{ askAgain: false }]);
	});

	it('reads nothing when the models change after the writing out', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const where = await started(f.deps, world);
		await chunk(f.deps, where, 0, SOUND);
		await stopRecording(f.deps, { ...where, expected: expected(1) });
		await runRecording(f.deps, (await claimRecording(f.deps, crypto.randomUUID()))!);
		await changed(where.recordingId);
		await expect(work(f.deps, where.recordingId)).resolves.toBe('proposing');
		expect(f.readings).toEqual([]);
	});
});

describe('remove what I said, after it was written out', () => {
	const reading: Reading = {
		...EMPTY_READING,
		recap: [
			{ sentence: 'Cleo said hello.', lines: [1], entries: [] },
			{ sentence: 'Somebody answered.', lines: [2], entries: [] }
		]
	};
	const inReview = async () => {
		const world = await seedWorld(db);
		const f = await fakes(db, { transcribe: twoVoices, reading });
		const where = await started(f.deps, world);
		const cleo = await player(f, where, 'Cleo');
		await resumeRecording(f.deps, where);
		await chunk(f.deps, where, 0, SOUND);
		await stopRecording(f.deps, { ...where, expected: expected(1) });
		await work(f.deps, where.recordingId);
		const waiting = async () =>
			JSON.stringify(
				await db
					.select({ evidence: proposal.evidence })
					.from(proposal)
					.where(eq(proposal.universeId, world.universeId))
			);
		return { f, where, cleo, waiting };
	};

	it('takes the words out of the transcript and the cards at once', async () => {
		const { f, where, cleo, waiting } = await inReview();
		await nameVoices(f.deps, { ...where, voices: { '1': 'Cleo', '2': 'Bea' } });
		await expect(work(f.deps, where.recordingId)).resolves.toBe('in_review');
		expect(await waiting()).toContain('Hello.');
		await cleo.withdraw();
		const transcript = await readTranscript(db, where);
		expect(transcript!.lines.map((line) => line.text)).toEqual(['Hi.']);
		expect(await waiting()).not.toContain('Hello.');
		expect(await waiting()).toContain('Hi.');
		expect((await recordingStatus(f.deps, where)).asks).toEqual([]);
	});

	it('asks at once which voice it is when no name matches', async () => {
		const { f, where, cleo, waiting } = await inReview();
		await nameVoices(f.deps, { ...where, voices: {} });
		await work(f.deps, where.recordingId);
		await cleo.withdraw();
		const status = await recordingStatus(f.deps, where);
		expect(status).toMatchObject({ held: 'which', asks: [{ name: 'Cleo' }] });
		await settleWithdrawal(f.deps, {
			...where,
			consentId: status.asks[0]!.consentId,
			voices: ['1']
		});
		expect(await waiting()).not.toContain('Hello.');
	});

	it('drops the waiting cards when the transcript that would tell the voices is gone', async () => {
		const { f, where, cleo, waiting } = await inReview();
		await nameVoices(f.deps, { ...where, voices: {} });
		await work(f.deps, where.recordingId);
		await deleteTranscript(f.deps, where);
		await cleo.withdraw();
		expect(await waiting()).toBe('[]');
	});
});

describe('a yes that has to be asked again', () => {
	const recipientsAre = (recordingId: string, recipients: string) =>
		db
			.update(recordingConsent)
			.set({ recipients })
			.where(eq(recordingConsent.recordingId, recordingId));

	it('stops a start and a resume until it is given again', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const row = await createRecording(f.deps, {
			universeId: world.universeId,
			userId: world.userId,
			source: 'live',
			language: 'en',
			sessionEntityId: world.sessionId
		});
		const where = { universeId: world.universeId, recordingId: row.id };
		await askConsent(f.deps, where);
		await attest(f, where);
		await recipientsAre(row.id, 'somebody/else');
		await expect(startRecording(f.deps, where)).rejects.toMatchObject({ code: 'consent' });
		const live = await started(f.deps, world);
		await pauseRecording(f.deps, live);
		await recipientsAre(live.recordingId, 'somebody/else');
		await expect(resumeRecording(f.deps, live)).rejects.toMatchObject({ code: 'consent' });
	});

	it('wakes the work set aside when the models are put back', async () => {
		const world = await seedWorld(db);
		let recordingId = '';
		let first = '';
		let change = true;
		const f = await fakes(db, {
			transcribe: async () => {
				// The models change while the sound is being written out.
				if (change) {
					change = false;
					await recipientsAre(recordingId, 'somebody/else');
				}
				return { words: [{ text: 'Hello.', start: 0.1, end: 0.4, speaker: '0' }], costUsd: 0 };
			}
		});
		const where = await started(f.deps, world);
		recordingId = where.recordingId;
		await chunk(f.deps, where, 0, SOUND);
		await chunk(f.deps, where, 0, SOUND, { track: 1 });
		await stopRecording(f.deps, {
			...where,
			expected: [...expected(1), { track: 1, segment: 0, chunks: 1 }]
		});
		const [consent] = await db
			.select()
			.from(recordingConsent)
			.where(eq(recordingConsent.recordingId, recordingId));
		first = consent!.recipients;
		// Set aside between the first track and the second.
		await expect(work(f.deps, recordingId)).resolves.toBe('queued');
		expect(f.calls).toHaveLength(1);
		await recipientsAre(recordingId, first);
		// One microphone, two tracks: written out, it now asks whose the voices are.
		await expect(work(f.deps, recordingId)).resolves.toBe('naming_speakers');
	});
});

describe('a network that goes away (LOR-2284)', () => {
	const events = (recordingId: string) =>
		db.select().from(recordingEvent).where(eq(recordingEvent.recordingId, recordingId));

	it('takes the sound a device kept through an outage longer than the idle close', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const where = await started(f.deps, world);
		await chunk(f.deps, where, 0, SOUND);
		later(f, 45);
		await sweepRecordings(f.deps);
		expect((await recordingStatus(f.deps, where)).state).toBe('waiting_for_device');
		await expect(chunk(f.deps, where, 1, SOUND)).resolves.toMatchObject({ state: 'recording' });
		await chunk(f.deps, where, 2, SOUND);
		await expect(stopRecording(f.deps, { ...where, expected: expected(3) })).resolves.toBe(
			'queued'
		);
	});

	it('lets the GM write out what arrived from a device that never came back', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const where = await started(f.deps, world);
		await chunk(f.deps, where, 0, SOUND);
		later(f, 45);
		await sweepRecordings(f.deps);
		await expect(stopRecording(f.deps, where)).resolves.toBe('queued');
	});

	it('writes out what arrived when the GM gives up on pieces never sent', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const where = await started(f.deps, world);
		await chunk(f.deps, where, 0, SOUND);
		await stopRecording(f.deps, { ...where, expected: expected(3) });
		later(f, 11);
		await sweepRecordings(f.deps);
		await expect(stopRecording(f.deps, where)).resolves.toBe('queued');
	});

	it('records no gap where the device went on recording', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const where = await started(f.deps, world);
		await chunk(f.deps, where, 0, SOUND);
		later(f, 5);
		await sweepRecordings(f.deps);
		expect(await events(where.recordingId)).toMatchObject([{ kind: 'gap' }]);
		await expect(chunk(f.deps, where, 1, SOUND)).resolves.toMatchObject({ state: 'recording' });
		expect(await events(where.recordingId)).toEqual([]);
	});

	it('ends a gap where the sound starts again, however late it arrives', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const where = await started(f.deps, world);
		await chunk(f.deps, where, 0, SOUND);
		await interruptRecording(f.deps, { ...where, atMs: 10_000 });
		later(f, 5);
		await chunk(f.deps, where, 0, SOUND, { segment: 1, startMs: 25_000 });
		expect(await events(where.recordingId)).toMatchObject([
			{ kind: 'gap', atMs: 10_000, endMs: 25_000 }
		]);
	});

	it('keeps one mark when the device sends it twice', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const where = await started(f.deps, world);
		const mark = { ...where, kind: 'note' as const, text: 'The innkeeper lied.', atMs: 4000 };
		const first = await addMark(f.deps, mark);
		await expect(addMark(f.deps, mark)).resolves.toEqual(first);
		expect(await events(where.recordingId)).toHaveLength(1);
	});
});

describe('sound captured after a no (LOR-2284)', () => {
	/** A chunk of the first run that holds the sound between two moments, in seconds. */
	const heard = (f: Fakes, where: Where, seq: number, from: number, to: number) =>
		chunk(f.deps, where, seq, SOUND, { fromMs: from * 1000, toMs: to * 1000, startMs: 0 });

	it('is refused by its own time, whenever the device sends it', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const where = await started(f.deps, world);
		await heard(f, where, 0, 0, 5);
		later(f, 1);
		await say(f, where, 'Bea', false);
		// Said before the no, and sent after it by a device that was out of reach.
		await expect(heard(f, where, 1, 5, 10)).resolves.toMatchObject({ state: 'paused' });
		await expect(heard(f, where, 2, 58, 63)).rejects.toMatchObject({ code: 'consent' });
		await expect(heard(f, where, 3, 70, 75)).rejects.toMatchObject({ code: 'consent' });

		// Taking the no away does not make what was said meanwhile recordable.
		const bea = (await recordingStatus(f.deps, where)).consent.answers.find((one) => !one.agreed)!;
		await removeRefusal(f.deps, { ...where, consentId: bea.id });
		await expect(heard(f, where, 2, 58, 63)).rejects.toMatchObject({ code: 'consent' });

		// A resume pressed on the device before the no, and delivered now, lifts nothing.
		await resumeRecording(f.deps, { ...where, atMs: 30_000 });
		await expect(heard(f, where, 3, 70, 75)).rejects.toMatchObject({ code: 'consent' });
		await pauseRecording(f.deps, { ...where, atMs: 80_000 });
		await resumeRecording(f.deps, { ...where, atMs: 120_000 });
		await expect(
			chunk(f.deps, where, 0, SOUND, { segment: 1, fromMs: 120_000, toMs: 125_000 })
		).resolves.toMatchObject({ duplicate: false });
		await expect(heard(f, where, 2, 58, 63)).rejects.toMatchObject({ code: 'consent' });
	});

	it('is refused after somebody new answered, until the GM resumes', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const where = await started(f.deps, world);
		later(f, 1);
		await say(f, where, 'Newcomer', true);
		await expect(heard(f, where, 0, 61, 66)).rejects.toMatchObject({ code: 'consent' });
		await expect(heard(f, where, 0, 50, 55)).resolves.toMatchObject({ duplicate: false });
	});

	it('is refused from a device the server had stopped waiting for', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const where = await started(f.deps, world);
		await heard(f, where, 0, 0, 5);
		later(f, 45);
		await sweepRecordings(f.deps);
		expect((await recordingStatus(f.deps, where)).state).toBe('waiting_for_device');
		await say(f, where, 'Bea', false);
		await expect(heard(f, where, 1, 2705, 2710)).rejects.toMatchObject({ code: 'consent' });
		await expect(heard(f, where, 1, 60, 65)).resolves.toMatchObject({ state: 'paused' });
		await expect(heard(f, where, 2, 2800, 2805)).rejects.toMatchObject({ code: 'consent' });
	});

	it('is refused when it was captured inside a pause of the GM', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const where = await started(f.deps, world);
		await heard(f, where, 0, 0, 5);
		await pauseRecording(f.deps, { ...where, atMs: 7000 });
		// The run that was already going: its last piece stays, what follows does not.
		await expect(heard(f, where, 1, 5, 7.2)).resolves.toMatchObject({ duplicate: false });
		await expect(heard(f, where, 2, 10, 15)).rejects.toMatchObject({ code: 'paused' });
	});
});

describe('one device holds the recording (LOR-2284)', () => {
	it('takes nothing more from the device that was taken over, and no segment twice', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const where = await started(f.deps, world, 'laptop');
		const piece = (holder: string, segment: number, seq: number, from: number) =>
			chunk(f.deps, where, seq, SOUND, {
				holder,
				segment,
				fromMs: from * 1000,
				toMs: (from + 5) * 1000
			});
		await piece('laptop', 0, 0, 0);
		later(f, 1);
		const taken = await takeRecording(f.deps, { ...where, holder: 'phone' });
		expect(taken).toMatchObject({ elapsedMs: 60_000, segmentBase: 1000, state: 'recording' });

		// Captured before the take over and sent late: it is this evening's and nobody else has it.
		await expect(piece('laptop', 0, 1, 40)).resolves.toMatchObject({ duplicate: false });
		await expect(piece('laptop', 0, 2, 58)).rejects.toMatchObject({ code: 'taken' });
		await expect(piece('laptop', 1, 0, 90)).rejects.toMatchObject({ code: 'taken' });
		await expect(piece('phone', 1000, 0, 60)).resolves.toMatchObject({ duplicate: false });

		for (const act of [pauseRecording, resumeRecording, discardRecording]) {
			await expect(act(f.deps, { ...where, holder: 'laptop' })).rejects.toMatchObject({
				code: 'taken'
			});
		}
		await expect(
			stopRecording(f.deps, { ...where, holder: 'laptop', expected: expected(1) })
		).rejects.toMatchObject({ code: 'taken' });
		// The GM ends it from elsewhere.
		await expect(stopRecording(f.deps, where)).resolves.toBe('queued');
	});
});

describe('an evening nobody ended (LOR-2284)', () => {
	it('is never written out or charged by the server, and expires with its sound', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const where = await started(f.deps, world);
		await chunk(f.deps, where, 0, SOUND);
		for (const minutes of [45, 9 * 60, 30 * 60]) {
			later(f, minutes);
			await sweepRecordings(f.deps);
			await work(f.deps, where.recordingId);
		}
		expect((await recordingStatus(f.deps, where)).state).toBe('waiting_for_device');
		expect(f.calls).toEqual([]);
		later(f, 7 * 24 * 60);
		await sweepRecordings(f.deps);
		expect((await recordingStatus(f.deps, where)).state).toBe('expired');
		expect(await holds(world.userId)).toEqual([]);
		expect(await balance(world.userId)).toBe(10_000);
	});

	it('takes the discard of a device that was out of reach', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const where = await started(f.deps, world, 'laptop');
		await chunk(f.deps, where, 0, SOUND, { holder: 'laptop' });
		later(f, 45);
		await sweepRecordings(f.deps);
		await discardRecording(f.deps, { ...where, holder: 'laptop' });
		expect(await onDisk(f, where.recordingId)).toBe(false);
		expect(await holds(world.userId)).toEqual([]);
	});

	it('does not start on answers given another evening', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const row = await createRecording(f.deps, {
			universeId: world.universeId,
			userId: world.userId,
			source: 'live',
			language: 'en',
			sessionEntityId: world.sessionId
		});
		const where = { universeId: world.universeId, recordingId: row.id };
		await askConsent(f.deps, where);
		await attest(f, where);
		later(f, 13 * 60);
		await expect(startRecording(f.deps, where)).rejects.toMatchObject({ code: 'consent' });
		expect(await holds(world.userId)).toEqual([]);
	});
});

describe('what the GM typed (LOR-2284)', () => {
	it('is sealed at rest, and read back by the screens and the reading', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const where = await started(f.deps, world);
		await chunk(f.deps, where, 0, SOUND);
		const note = { ...where, kind: 'note' as const, text: 'The innkeeper lied.', atMs: 400 };
		const first = await addMark(f.deps, note);
		await expect(addMark(f.deps, note)).resolves.toEqual(first);
		const kept = await db
			.select()
			.from(recordingEvent)
			.where(eq(recordingEvent.recordingId, where.recordingId));
		expect(kept).toHaveLength(1);
		expect(kept[0]!.text).not.toContain('innkeeper');
		expect((await recordingStatus(f.deps, where)).events).toMatchObject([
			{ kind: 'note', text: 'The innkeeper lied.' }
		]);
		await stopRecording(f.deps, { ...where, expected: expected(1) });
		await work(f.deps, where.recordingId);
		expect(f.readings[0]!.notes).toMatchObject([{ kind: 'note', text: 'The innkeeper lied.' }]);
	});
});

describe('a second recording of one session (LOR-2284)', () => {
	it('writes its recap under a heading of its own', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const headings: string[] = [];
		for (let evening = 0; evening < 2; evening++) {
			const where = await stopped(f, world);
			await expect(work(f.deps, where.recordingId)).resolves.toBe('in_review');
			const [row] = await db.select().from(recording).where(eq(recording.id, where.recordingId));
			const [card] = await db.select().from(proposal).where(eq(proposal.planId, row!.planId!));
			const { after } = card!.patch as { after: string };
			headings.push(/^## .+$/m.exec(after)![0]);
			later(f, 1);
		}
		expect(headings).toEqual(['## Recap', '## Recap 2']);
	});
});

describe('uploaded bytes', () => {
	it('are kept only once consent is attested and the hour can be paid', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const row = await createRecording(f.deps, {
			universeId: world.universeId,
			userId: world.userId,
			source: 'audio',
			language: 'en',
			sessionEntityId: world.sessionId
		});
		const where = { universeId: world.universeId, recordingId: row.id };
		await expect(chunk(f.deps, where, 0, SOUND)).rejects.toMatchObject({ code: 'consent' });
		expect(await onDisk(f, row.id)).toBe(false);

		const poor = await seedWorld(db, 0);
		const theirs = await uploading(f, poor);
		await expect(chunk(f.deps, theirs, 0, SOUND)).rejects.toMatchObject({ code: 'credits' });
		expect(await onDisk(f, theirs.recordingId)).toBe(false);
	});

	it.each(['accountBytes', 'worldBytes', 'recordingBytes'] as const)(
		'stop at the cap of %s, two arriving at once included',
		async (cap) => {
			const world = await seedWorld(db);
			const f = await fakes(db);
			f.deps.caps = { [cap]: SOUND.length + 10 };
			const where = await uploading(f, world);
			const sent = await Promise.allSettled([
				chunk(f.deps, where, 0, SOUND),
				chunk(f.deps, where, 1, SOUND)
			]);
			expect(sent.map((one) => one.status).sort()).toEqual(['fulfilled', 'rejected']);
			const kept = await db
				.select()
				.from(recordingChunk)
				.where(eq(recordingChunk.recordingId, where.recordingId));
			expect(kept).toHaveLength(1);
			const files = await readdir(path.join(f.deps.files.root, where.recordingId));
			expect(files).toHaveLength(1);
		}
	);

	it('are decoded up to a total length and no further', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		f.deps.caps = { decodedSeconds: 8 };
		const where = await uploading(f, world, 'tracks');
		await chunk(f.deps, where, 0, SOUND, { name: 'ada.wav' });
		await chunk(f.deps, where, 0, SOUND, { track: 1, name: 'bea.wav' });
		await finishUpload(f.deps, {
			...where,
			expected: [
				{ track: 0, segment: 0, chunks: 1 },
				{ track: 1, segment: 0, chunks: 1 }
			]
		});
		await expect(work(f.deps, where.recordingId)).resolves.toBe('failed');
		expect(f.calls).toEqual([]);
	});
});

describe('the worker', () => {
	it('counts an attempt whose process died, and gives up', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const where = await stopped(f, world);
		for (let died = 0; died < 3; died++) {
			expect(await claimRecording(f.deps, crypto.randomUUID())).not.toBeNull();
			later(f, 10);
		}
		await expect(work(f.deps, where.recordingId)).resolves.toBe('failed');
		expect(f.calls).toEqual([]);
		expect(await holds(world.userId)).toEqual([]);
	});

	it('charges nothing and holds nothing when nobody spoke', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const where = await started(f.deps, world);
		await chunk(f.deps, where, 0, pcm(0, 5));
		await stopRecording(f.deps, { ...where, expected: expected(1) });
		await expect(work(f.deps, where.recordingId)).resolves.toBe('done');
		expect(await holds(world.userId)).toEqual([]);
		expect(await balance(world.userId)).toBe(10_000);
	});

	it('sweeps with no key', async () => {
		const world = await seedWorld(db);
		const f = await fakes(db);
		const where = await stopped(f, world);
		later(f, 8 * 24 * 60);
		await sweepRecordings({ db, files: f.deps.files, now: f.deps.now });
		expect(await onDisk(f, where.recordingId)).toBe(false);
	});
});

describe('ffmpeg', () => {
	it('runs with limits and without the server’s secrets, and keeps its words to itself', async () => {
		const dir = await mkdtemp(path.join(tmpdir(), 'canonry-fake-ffmpeg-'));
		const binary = path.join(dir, 'ffmpeg');
		const seen = path.join(dir, 'seen');
		await writeFile(
			binary,
			`#!/bin/sh\n{ env; echo "memory=$(ulimit -v)"; echo "cpu=$(ulimit -t)"; } > ${seen}\necho "/secret/path: broken" >&2\nexit 1\n`,
			{ mode: 0o755 }
		);
		process.env.CANONRY_TEST_SECRET = 'do-not-pass';
		try {
			const failure = await ffmpegTools(binary)
				.decode('in', 'out', 10)
				.catch((error: Error) => error.message);
			expect(failure).toBe('The sound could not be read.');
		} finally {
			delete process.env.CANONRY_TEST_SECRET;
		}
		const env = await readFile(seen, 'utf8');
		expect(env).not.toContain('do-not-pass');
		expect(env).toMatch(/^memory=\d+$/m);
		expect(env).toMatch(/^cpu=\d+$/m);
	});
});
