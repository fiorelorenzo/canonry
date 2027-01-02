/**
 * LocalAudioProvider against the real queue and ledger, with a stand-in for the worker: what is
 * rendered again, what is refused, and that only a sound that was kept is charged.
 */
import { randomUUID } from 'node:crypto';
import { claimSoundJob, closeDb, eq, finishSoundJob, getBalance, type Db } from '@canonry/db';
import { user, userBilling } from '@canonry/db/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openTestDb } from '../test-db.js';
import { interleave16, SAMPLE_RATE, type Pcm } from './chain.js';
import {
	LocalAudioProvider,
	LocalSoundUnavailableError,
	SoundRefusedError
} from './local-provider.js';
import { composeSoundPrompt } from './words.js';

function wav(pcm: Pcm): Buffer {
	const data = interleave16(pcm);
	const header = Buffer.alloc(44);
	header.write('RIFF');
	header.writeUInt32LE(36 + data.length, 4);
	header.write('WAVEfmt ', 8);
	header.writeUInt32LE(16, 16);
	header.writeUInt16LE(1, 20);
	header.writeUInt16LE(pcm.length, 22);
	header.writeUInt32LE(SAMPLE_RATE, 24);
	header.writeUInt32LE(SAMPLE_RATE * pcm.length * 2, 28);
	header.writeUInt16LE(pcm.length * 2, 32);
	header.writeUInt16LE(16, 34);
	header.write('data', 36);
	header.writeUInt32LE(data.length, 40);
	return Buffer.concat([header, data]);
}

/** Two seconds of a tone: a good one-shot. */
const tone = wav([Float32Array.from({ length: 2 * SAMPLE_RATE }, (_, i) => 0.3 * Math.sin(i / 8))]);
const silent = wav([new Float32Array(2 * SAMPLE_RATE)]);

const prompt = composeSoundPrompt(['door', 'creak'], 'none', false);

describe('LocalAudioProvider', () => {
	let db: Db;
	beforeAll(() => {
		db = openTestDb();
	});
	afterAll(async () => {
		await closeDb(db);
	});

	async function account(): Promise<string> {
		const userId = `local-sound-${randomUUID()}`;
		await db.insert(user).values({ id: userId, name: 'GM', email: `${userId}@example.test` });
		await db.insert(userBilling).values({ userId, purchasedCredits: 100 });
		return userId;
	}

	/** Asks for one sound while a stand-in worker answers each job with the next of `renders`. */
	async function ask(renders: Buffer[], heard: boolean[] = []) {
		const userId = await account();
		const before = await getBalance(db, userId);
		const worker = openTestDb();
		const seeds: number[] = [];
		let done = false;
		const working = (async () => {
			while (!done) {
				const job = await claimSoundJob(worker, {
					leaseHolder: 'test',
					leaseMs: 60_000,
					maxAttempts: 2
				});
				if (job) {
					seeds.push(job.seed);
					await finishSoundJob(worker, job.id, 'test', { audio: renders.shift()! });
				} else await new Promise((resolve) => setTimeout(resolve, 10));
			}
		})();
		let kept = 0;
		const provider = new LocalAudioProvider({
			db,
			agent: 'media',
			pollMs: 20,
			encode: async () => new Uint8Array([1]),
			hearsWords: async () => heard.shift() ?? false
		});
		const result = await provider
			.generate({
				prompt,
				loop: false,
				userId,
				universeId: null,
				operation: 'audio.layer',
				keep: async () => {
					kept++;
				}
			})
			.then(
				(audio) => ({ audio, error: null }),
				(error: unknown) => ({ audio: null, error })
			);
		done = true;
		await working;
		await closeDb(worker);
		const after = await getBalance(db, userId);
		const spent =
			before.purchasedCredits +
			before.subscriptionCredits -
			after.purchasedCredits -
			after.subscriptionCredits;
		return { ...result, seeds, kept, spent };
	}

	it('renders a refused sound once more with another seed, and charges the one kept', async () => {
		const made = await ask([silent, tone]);
		expect(made.audio?.mimeType).toBe('audio/mpeg');
		expect(new Set(made.seeds).size).toBe(2);
		expect(made.kept).toBe(1);
		expect(made.spent).toBeGreaterThan(0);
	});

	it('charges nothing for a sound refused twice', async () => {
		const made = await ask([tone, tone], [true, true]);
		expect(made.error).toBeInstanceOf(SoundRefusedError);
		expect(made.kept).toBe(0);
		expect(made.spent).toBe(0);
	});

	it('gives up, charging nothing, when no worker takes the job', async () => {
		const userId = await account();
		const provider = new LocalAudioProvider({
			db,
			agent: 'media',
			pollMs: 10,
			idleTimeoutMs: 30,
			hearsWords: async () => false
		});
		await expect(
			provider.generate({ prompt, loop: false, userId, universeId: null, operation: 'audio.layer' })
		).rejects.toThrow(LocalSoundUnavailableError);
	});

	it('refuses a prompt that was not composed from the list, before any job', async () => {
		const provider = new LocalAudioProvider({ db, agent: 'media', hearsWords: async () => false });
		await expect(
			provider.generate({
				prompt: 'the door of Mirella creaks',
				loop: false,
				userId: 'nobody',
				universeId: null,
				operation: 'audio.layer'
			})
		).rejects.toThrow('word list');
	});
});
