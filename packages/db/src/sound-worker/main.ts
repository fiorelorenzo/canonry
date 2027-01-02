/**
 * The local sound worker (LOR-2292): renders one queued prompt at a time with Stable Audio 3 on
 * our own machine. `node main.js fetch` downloads the weights and exits; `node main.js` checks
 * them and works the queue. With `LOCAL_SOUND` anything but `on`, both exit at once.
 *
 * Nothing here logs a prompt or the runner's output, which repeats it.
 */
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { closeDb, createDb, type Db } from '../client.js';
import { claimSoundJob, finishSoundJob, type ClaimedSoundJob } from '../queries/sound-jobs.js';
import { fetchWeights, wrongWeights } from './weights.js';

/** One render, cut off past this; measured renders of a minute take 12 s on four cores. */
const RENDER_TIMEOUT_MS = 180_000;
const LEASE_MS = RENDER_TIMEOUT_MS + 30_000;
const MAX_ATTEMPTS = 2;
/** A 70 s stereo 16-bit render is 12.3 MB. */
const MAX_AUDIO_BYTES = 13 * 1024 * 1024;
const POLL_MS = 1000;

export type Render = (job: ClaimedSoundJob) => Promise<Buffer>;

/** A failure with a code that is safe to store and log. */
class RenderError extends Error {}

const run = promisify(execFile);

function runnerRender(runnerDir: string, threads: string): Render {
	return async (job) => {
		const dir = await mkdtemp(path.join(tmpdir(), 'sound-'));
		const out = path.join(dir, 'out.wav');
		try {
			await run(
				'python3',
				[
					path.join(runnerDir, 'scripts/sa3_tflite.py'),
					...['--prompt', job.prompt, '--dit', 'sm-sfx', '--decoder', 'same-s'],
					...['--seconds', String(job.seconds), '--seed', String(job.seed)],
					...['--threads', threads, '--out', out]
				],
				{ cwd: runnerDir, timeout: RENDER_TIMEOUT_MS, killSignal: 'SIGKILL', maxBuffer: 1 << 20 }
			).catch((error: { killed?: boolean; code?: unknown; signal?: unknown }) => {
				throw new RenderError(
					error.killed ? 'timeout' : `runner exit ${String(error.code ?? error.signal)}`
				);
			});
			if ((await stat(out)).size > MAX_AUDIO_BYTES) throw new RenderError('too large');
			return await readFile(out);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	};
}

/** Claims one job and renders it. False when there was none. */
export async function renderNext(db: Db, leaseHolder: string, render: Render): Promise<boolean> {
	const job = await claimSoundJob(db, {
		leaseHolder,
		leaseMs: LEASE_MS,
		maxAttempts: MAX_ATTEMPTS
	});
	if (!job) return false;
	const started = performance.now();
	let result: { audio: Buffer } | { error: string };
	try {
		result = { audio: await render(job) };
	} catch (error) {
		result = { error: error instanceof RenderError ? error.message : 'render failed' };
	}
	await finishSoundJob(db, job.id, leaseHolder, result);
	console.log(
		JSON.stringify({
			event: 'sound_job',
			jobId: job.id,
			seconds: job.seconds,
			ms: Math.round(performance.now() - started),
			...('error' in result ? { error: result.error } : { bytes: result.audio.length })
		})
	);
	return true;
}

async function main(): Promise<void> {
	if (process.env.LOCAL_SOUND !== 'on') return;
	const runnerDir = process.env.SOUND_RUNNER_DIR ?? '/sa3';
	const weightsDir = path.join(runnerDir, 'models/tflite');
	if (process.argv[2] === 'fetch') {
		await fetchWeights(weightsDir);
		return;
	}
	if ((await wrongWeights(weightsDir)).length > 0) {
		// The restart policy tries again, by when the fetch has finished.
		await sleep(30_000);
		throw new Error('the weights are not there yet');
	}
	const url = process.env.DATABASE_URL;
	if (!url) throw new Error('DATABASE_URL is not set');
	const db = createDb(url, { max: 2, quiet: true });
	const leaseHolder = randomUUID();
	const render = runnerRender(runnerDir, process.env.SOUND_THREADS ?? '2');
	let stopping = false;
	process.once('SIGTERM', () => {
		stopping = true;
	});
	while (!stopping) {
		try {
			if (await renderNext(db, leaseHolder, render)) continue;
		} catch (error) {
			// The database is away, or not migrated yet.
			console.error(
				JSON.stringify({
					event: 'sound_queue_failed',
					message: error instanceof Error ? error.name : 'unknown'
				})
			);
			await sleep(5000);
		}
		await sleep(POLL_MS);
	}
	await closeDb(db);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
	main().catch((error: unknown) => {
		console.error(error instanceof Error ? error.message : 'sound worker failed');
		process.exitCode = 1;
	});
}
