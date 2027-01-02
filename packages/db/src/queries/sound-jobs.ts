/**
 * The local sound worker's queue (schema/sound.ts). Leased like the other durable jobs: a
 * worker that dies leaves its row to be claimed again once the lease passes, and a row that
 * used up its attempts fails instead.
 */
import { and, count, eq, gt, lt, sql } from 'drizzle-orm';
import type { Db } from '../client.js';
import { soundJob } from '../schema/sound.js';

/** Renders waiting or running, past which a new one is refused rather than queued for long. */
export const SOUND_QUEUE_LIMIT = 12;

/** A row nobody came back for: its audio is megabytes and its caller is gone. */
const ABANDONED_MS = 60 * 60 * 1000;

export class SoundQueueFullError extends Error {
	constructor() {
		super('the sound queue is full');
		this.name = 'SoundQueueFullError';
	}
}

export interface ClaimedSoundJob {
	id: string;
	prompt: string;
	seconds: number;
	seed: number;
}

export async function enqueueSoundJob(
	db: Db,
	job: { prompt: string; seconds: number; seed: number }
): Promise<string> {
	await db.delete(soundJob).where(lt(soundJob.createdAt, new Date(Date.now() - ABANDONED_MS)));
	const [waiting] = await db
		.select({ rows: count() })
		.from(soundJob)
		.where(sql`${soundJob.status} in ('pending', 'claimed')`);
	if (waiting!.rows >= SOUND_QUEUE_LIMIT) throw new SoundQueueFullError();
	const [row] = await db.insert(soundJob).values(job).returning({ id: soundJob.id });
	return row!.id;
}

/** The oldest render to do, leased to `leaseHolder`, or null. One statement, so two workers
 * never take the same row. */
export async function claimSoundJob(
	db: Db,
	opts: { leaseHolder: string; leaseMs: number; maxAttempts: number }
): Promise<ClaimedSoundJob | null> {
	const now = new Date();
	const expired = sql`${soundJob.status} = 'claimed' and ${soundJob.leaseExpiresAt} <= ${now.toISOString()}`;
	await db
		.update(soundJob)
		.set({ status: 'failed', error: 'lease expired' })
		.where(and(expired, sql`${soundJob.attemptCount} >= ${opts.maxAttempts}`));
	const claimable = db
		.select({ id: soundJob.id })
		.from(soundJob)
		.where(sql`${soundJob.status} = 'pending' or (${expired})`)
		.orderBy(soundJob.createdAt)
		.limit(1)
		.for('update', { skipLocked: true });
	const [row] = await db
		.update(soundJob)
		.set({
			status: 'claimed',
			leaseHolder: opts.leaseHolder,
			leaseExpiresAt: new Date(now.getTime() + opts.leaseMs),
			attemptCount: sql`${soundJob.attemptCount} + 1`
		})
		.where(eq(soundJob.id, sql`(${claimable})`))
		.returning({
			id: soundJob.id,
			prompt: soundJob.prompt,
			seconds: soundJob.seconds,
			seed: soundJob.seed
		});
	return row ?? null;
}

/** Writes the render on the row, if the lease is still this worker's. */
export async function finishSoundJob(
	db: Db,
	id: string,
	leaseHolder: string,
	result: { audio: Buffer } | { error: string }
): Promise<void> {
	await db
		.update(soundJob)
		.set(
			'audio' in result ? { status: 'done', audio: result.audio } : { status: 'failed', ...result }
		)
		.where(and(eq(soundJob.id, id), eq(soundJob.leaseHolder, leaseHolder)));
}

export interface SoundJobState {
	status: 'pending' | 'claimed' | 'done' | 'failed';
	audio: Buffer | null;
	error: string | null;
	/** Whether some worker holds a live lease: false means none is rendering anything. */
	working: boolean;
}

export async function soundJobState(db: Db, id: string): Promise<SoundJobState | null> {
	const [row] = await db
		.select({ status: soundJob.status, audio: soundJob.audio, error: soundJob.error })
		.from(soundJob)
		.where(eq(soundJob.id, id));
	if (!row) return null;
	const [live] = await db
		.select({ rows: count() })
		.from(soundJob)
		.where(and(eq(soundJob.status, 'claimed'), gt(soundJob.leaseExpiresAt, new Date())));
	return { ...row, working: live!.rows > 0 };
}

export async function deleteSoundJob(db: Db, id: string): Promise<void> {
	await db.delete(soundJob).where(eq(soundJob.id, id));
}
