/** Test helpers of the session engine: a world, fake sound (raw PCM), fake models. */
import { randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { TranscriptionProvider, TranscriptionRequest } from '@canonry/ai';
import { createDb, createEntity, ensureBilling, eq, type Db } from '@canonry/db';
import { recording, universe, user, userBilling } from '@canonry/db/schema';
import { TEST_DATABASE_URL } from '../test-db.js';
import type { AudioTools } from './audio.js';
import { RecordingFiles } from './files.js';
import { putChunk } from './ingest.js';
import { askConsent, createRecording, recordConsent, startRecording } from './lifecycle.js';
import type { Reading, ReadingInput } from './reading.js';
import { claimRecording, runRecording, type SessionDeps } from './worker.js';

export const openDb = () => createDb(TEST_DATABASE_URL, { max: 4 });

export interface TestWorld {
	universeId: string;
	userId: string;
	sessionId: string;
}

export async function seedWorld(db: Db, credits = 10_000): Promise<TestWorld> {
	const userId = randomUUID();
	await db.insert(user).values({ id: userId, name: 'GM', email: `${userId}@canonry.invalid` });
	const [world] = await db
		.insert(universe)
		.values({ ownerUserId: userId, name: 'Table', slug: `table-${userId}`, kind: 'homebrew' })
		.returning();
	const session = await createEntity(db, {
		universeId: world!.id,
		type: 'session',
		name: 'Session 1'
	});
	await ensureBilling(db, userId);
	await db
		.update(userBilling)
		.set({ subscriptionCredits: 0, purchasedCredits: credits })
		.where(eq(userBilling.userId, userId));
	return { universeId: world!.id, userId, sessionId: session.id };
}

/** 16 kHz mono PCM: a tone for speech, zeros for silence, alternating from speech. */
export function pcm(...seconds: number[]): Buffer {
	return Buffer.concat(
		seconds.map((length, at) => {
			const buffer = Buffer.alloc(Math.round(length * 16_000) * 2);
			if (at % 2 === 0) {
				for (let i = 0; i < buffer.length; i += 2) {
					buffer.writeInt16LE(Math.round(Math.sin(i / 7) * 12_000), i);
				}
			}
			return buffer;
		})
	);
}

export interface Fakes {
	deps: SessionDeps;
	/** What was handed to the decoder, in order. */
	decoded: Buffer[];
	calls: TranscriptionRequest[];
	readings: ReadingInput[];
	clock: { now: Date };
}

export const EMPTY_READING: Reading = {
	recap: [{ sentence: 'The party met.', lines: [1], entries: [] }],
	new_entries: [],
	changes: [],
	players_learned: [],
	gm_only: []
};

export async function fakes(
	db: Db,
	options: { reading?: Reading; transcribe?: TranscriptionProvider['transcribe'] } = {}
): Promise<Fakes> {
	const root = await mkdtemp(path.join(tmpdir(), 'canonry-session-'));
	const decoded: Buffer[] = [];
	const calls: TranscriptionRequest[] = [];
	const readings: ReadingInput[] = [];
	const clock = { now: new Date() };
	const audio: AudioTools = {
		mediaType: 'audio/pcm',
		decode: async (input, output) => {
			decoded.push(await readFile(input));
			await copyFile(input, output);
		},
		encode: (input, output) => copyFile(input, output)
	};
	const deps: SessionDeps = {
		db,
		files: new RecordingFiles(root),
		masterKey: Buffer.alloc(32, 1),
		now: () => clock.now,
		audio,
		transcriber: async () => ({
			provider: 'microsoft',
			modelId: 'fake-transcriber',
			transcribe: async (request) => {
				calls.push(request);
				if (options.transcribe) return options.transcribe(request);
				return {
					words: [
						{ text: 'We', start: 0.1, end: 0.3, speaker: '0' },
						{ text: 'agreed.', start: 0.4, end: 0.8, speaker: '0' }
					],
					costUsd: 0.001
				};
			}
		}),
		reader: async () => ({
			model: { purpose: 'premium', provider: 'openai', modelId: 'fake-reader', params: {} },
			read: async (input) => {
				readings.push(input);
				return {
					reading: options.reading ?? EMPTY_READING,
					inputTokens: 100,
					outputTokens: 50,
					costUsd: 0.002
				};
			}
		})
	};
	return { deps, decoded, calls, readings, clock };
}

/** A live recording, agreed to and started. */
export async function started(deps: SessionDeps, world: TestWorld, holder?: string) {
	const row = await createRecording(deps, {
		universeId: world.universeId,
		userId: world.userId,
		source: 'live',
		language: 'en',
		sessionEntityId: world.sessionId
	});
	const where = { universeId: world.universeId, recordingId: row.id };
	await askConsent(deps, where);
	await recordConsent(deps, {
		...where,
		name: 'Ada',
		agreed: true,
		how: 'said_aloud',
		wordingVersion: 'test',
		language: 'en'
	});
	await startRecording(deps, { ...where, holder });
	return where;
}

export const chunk = (
	deps: SessionDeps,
	where: { universeId: string; recordingId: string },
	seq: number,
	bytes: Uint8Array,
	at: {
		track?: number;
		segment?: number;
		startMs?: number;
		fromMs?: number;
		toMs?: number;
		holder?: string;
		name?: string;
	} = {}
) => {
	const fromMs = at.fromMs ?? at.startMs ?? 0;
	return putChunk(deps, {
		...where,
		seq,
		bytes,
		track: 0,
		segment: 0,
		startMs: fromMs,
		fromMs,
		toMs: at.toMs ?? fromMs,
		...at
	});
};

/** Runs the worker until this recording has nothing due. */
export async function work(deps: SessionDeps, recordingId: string): Promise<string> {
	for (;;) {
		const claimed = await claimRecording(deps, randomUUID());
		// Another test file's recording is not this one's to run, and vitest runs none beside it.
		if (!claimed || claimed.id !== recordingId) break;
		await runRecording(deps, claimed);
	}
	const [row] = await deps.db.select().from(recording).where(eq(recording.id, recordingId));
	return row!.state;
}
