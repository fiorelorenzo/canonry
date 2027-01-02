import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { closeDb, createDb, type Db } from '../src/client.js';
import {
	claimSoundJob,
	enqueueSoundJob,
	finishSoundJob,
	soundJobState,
	SOUND_QUEUE_LIMIT,
	SoundQueueFullError
} from '../src/queries/sound-jobs.js';
import { soundJob } from '../src/schema/sound.js';
import { renderNext } from '../src/sound-worker/main.js';
import { fetchWeights, wrongWeights } from '../src/sound-worker/weights.js';
import { TEST_DATABASE_URL } from './env.js';

const job = { prompt: 'Ambient sound of rain', seconds: 65, seed: 1 };
const claim = (db: Db, holder: string, leaseMs = 60_000) =>
	claimSoundJob(db, { leaseHolder: holder, leaseMs, maxAttempts: 2 });

describe('the sound queue', () => {
	let db: Db;

	beforeAll(() => {
		db = createDb(TEST_DATABASE_URL, { max: 2 });
	});
	beforeEach(async () => {
		await db.delete(soundJob);
	});
	afterAll(async () => {
		await closeDb(db);
	});

	it('gives each job to one worker, oldest first', async () => {
		const first = await enqueueSoundJob(db, job);
		const second = await enqueueSoundJob(db, { ...job, seed: 2 });
		const claimed = await Promise.all([claim(db, 'a'), claim(db, 'b')]);
		expect(claimed.map((row) => row?.id).toSorted()).toEqual([first, second].toSorted());
		expect(await claim(db, 'c')).toBeNull();
	});

	it('hands a job whose lease passed to the next worker, and fails it after two', async () => {
		const id = await enqueueSoundJob(db, job);
		expect((await claim(db, 'a', 0))?.id).toBe(id);
		expect((await claim(db, 'b', 0))?.id).toBe(id);
		// The first worker comes back late: its result is not written.
		await finishSoundJob(db, id, 'a', { audio: Buffer.from('late') });
		expect(await claim(db, 'c')).toBeNull();
		expect(await soundJobState(db, id)).toMatchObject({ status: 'failed', audio: null });
	});

	it('refuses a job past the queue limit', async () => {
		for (let i = 0; i < SOUND_QUEUE_LIMIT; i++) await enqueueSoundJob(db, job);
		await expect(enqueueSoundJob(db, job)).rejects.toThrow(SoundQueueFullError);
	});

	it('keeps the render on the row, or the failure as a code', async () => {
		const good = await enqueueSoundJob(db, job);
		await renderNext(db, 'w', async () => Buffer.from('RIFF'));
		expect(await soundJobState(db, good)).toMatchObject({
			status: 'done',
			audio: Buffer.from('RIFF')
		});
		const bad = await enqueueSoundJob(db, job);
		await renderNext(db, 'w', async () => {
			throw new Error(`failed on ${job.prompt}`);
		});
		expect(await soundJobState(db, bad)).toMatchObject({
			status: 'failed',
			error: 'render failed'
		});
		expect(await renderNext(db, 'w', async () => Buffer.alloc(0))).toBe(false);
	});
});

describe('the weights', () => {
	const bytes = 'weights';
	const files = [
		{ path: 'a/model.tflite', sha256: createHash('sha256').update(bytes).digest('hex') }
	];

	it('are downloaded when missing or changed, and refused when they do not match', async () => {
		const dir = await mkdtemp(path.join(tmpdir(), 'weights-'));
		try {
			expect(await wrongWeights(dir, files)).toEqual(files);
			const wrong = (async () => new Response('other')) as typeof fetch;
			await expect(fetchWeights(dir, files, wrong)).rejects.toThrow('pinned hash');
			expect(await wrongWeights(dir, files)).toEqual(files);
			await fetchWeights(dir, files, (async () => new Response(bytes)) as typeof fetch);
			expect(await wrongWeights(dir, files)).toEqual([]);
			await writeFile(path.join(dir, 'a/model.tflite'), 'tampered');
			expect(await wrongWeights(dir, files)).toEqual(files);
			await fetchWeights(dir, files, (async () => new Response(bytes)) as typeof fetch);
			expect(await readFile(path.join(dir, 'a/model.tflite'), 'utf8')).toBe(bytes);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});
