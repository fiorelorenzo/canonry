/**
 * Which import runs when (LOR-1714). A job waits as `queued` until this process has a place and
 * its account has nothing running, oldest first; whoever runs it holds its lease and renews it.
 * Nothing here has a timer of its own: a run that ends starts the next, and the canon-save
 * worker's once-a-minute sweep does the rest (`tendImportQueue`), which is also what finds the
 * jobs a restart left `running`.
 */
import { randomUUID } from 'node:crypto';
import {
	claimNextImportJob,
	eq,
	availableCredits,
	getBalance,
	recoverImportJobs,
	renewImportLeases,
	requeueImportJob,
	type Db,
	type ImportJobRow
} from '@canonry/db';
import { importPagesToPay, quoteImport } from '@canonry/import';
import { chargeFor } from '@canonry/ai';
import { universe } from '@canonry/db/schema';
import {
	reserveImportRun,
	runningImports,
	settleInterrupted,
	settleStopped,
	startImportRun,
	uploadStored
} from './onboarding.ts';

/** This process, on the leases it holds. */
const HOLDER = randomUUID();
/** Three of the sweep's ticks: a restarted job waits no longer than this and one more. */
export const IMPORT_LEASE_MS = 3 * 60_000;
/** A job a restart found running this many times may be what brings the process down. */
export const MAX_IMPORT_RESTARTS = 3;
/** Longer than the gap between two of the sweep's ticks, with room for a slow one. */
const HEARTBEAT_OVERDUE_MS = 80_000;

/** What becomes of a `running` job that looks left behind, not run here and its lease not
 * renewed for longer than a live process takes, or null for one that does not. The page says
 * so while the lease runs out. */
export function interrupted(job: ImportJobRow): 'resumes' | 'stops' | null {
	const left =
		job.status === 'running' &&
		job.leaseExpiresAt !== null &&
		job.leaseExpiresAt.getTime() - Date.now() < IMPORT_LEASE_MS - HEARTBEAT_OVERDUE_MS &&
		!runningImports().jobIds.includes(job.id);
	if (!left) return null;
	return job.restarts < MAX_IMPORT_RESTARTS ? 'resumes' : 'stops';
}

/** Whether a queued job can be started now. One that can no longer be paid for and read ends
 * here, in words; one whose credits are only held for other work goes on waiting. */
async function mayStart(database: Db, job: ImportJobRow): Promise<'start' | 'ended' | 'waits'> {
	// Whose run it was is gone, and nobody else is charged for it. Or it is a job from before
	// the queue, which nobody is waiting for any more.
	if (!job.runBy || !job.reading) {
		await settleInterrupted(database, job);
		return 'ended';
	}
	if (job.reading === 'rules') return 'start';
	const [world] = await database
		.select({ aiEnabled: universe.aiEnabled })
		.from(universe)
		.where(eq(universe.id, job.universeId))
		.limit(1);
	// Generation switched off, or the upload gone: the run finds out and says so.
	if (!world?.aiEnabled || !(await uploadStored(job))) return 'start';
	// Its own hold, left by a run that died, is this run's to take over.
	const { credits: needed } = await quoteImport(database, {
		userId: job.runBy,
		pages: await importPagesToPay(database, job),
		job
	});
	if (needed === 0 || (await availableCredits(database, job.runBy, job.id)) >= needed) {
		return 'start';
	}
	// A hold lasts as long as the work it is for, or expires: the balance decides then.
	if ((await getBalance(database, job.runBy)).totalCredits >= needed) return 'waits';
	// LOR-2077: one asked for in part reads what of that part still fits.
	const { credits: page } = await chargeFor(database, 'import.document');
	if (
		Object.values(job.documentPages).some((counted) => counted.waits || counted.passed) &&
		(await availableCredits(database, job.runBy, job.id)) >= page
	) {
		return 'start';
	}
	await settleStopped(database, job, 'stopped_at_ceiling', { v: 1, kind: 'no_credits' });
	return 'ended';
}

/**
 * Starts queued imports while there is a place for one. Never rejects: a job it could not get
 * to is still queued, or its lease expires, and the sweep comes back for it.
 */
export async function startQueuedImports(
	database: Db,
	start: (database: Db, job: ImportJobRow) => Promise<void> = startImportRun
): Promise<void> {
	/** Accounts left waiting on a hold, for the sweep to come back to. */
	const waiting: string[] = [];
	try {
		for (;;) {
			const release = reserveImportRun();
			if (!release) return;
			try {
				const job = await claimNextImportJob(database, {
					holder: HOLDER,
					leaseMs: IMPORT_LEASE_MS,
					busyAccounts: [...runningImports().accounts, ...waiting]
				});
				if (!job) return;
				const may = await mayStart(database, job);
				if (may === 'start') {
					void start(database, job).then(() => startQueuedImports(database, start));
				} else if (may === 'waits') {
					await requeueImportJob(database, job.id, HOLDER);
					waiting.push(job.runBy!);
				}
			} finally {
				release();
			}
		}
	} catch (err) {
		console.error('starting queued imports failed:', err);
	}
}

/** The sweep's tick: the heartbeat of what runs here, the jobs nobody runs any more, and
 * whatever can start. */
export async function tendImportQueue(
	database: Db,
	start?: (database: Db, job: ImportJobRow) => Promise<void>
): Promise<void> {
	const { jobIds } = runningImports();
	await renewImportLeases(database, { holder: HOLDER, leaseMs: IMPORT_LEASE_MS, jobIds });
	const { requeued, stopped } = await recoverImportJobs(database, {
		heldHere: jobIds,
		leaseMs: IMPORT_LEASE_MS,
		maxRestarts: MAX_IMPORT_RESTARTS,
		stoppedNote: JSON.stringify({ v: 1, kind: 'interrupted' })
	});
	if (requeued.length || stopped.length) {
		console.warn(JSON.stringify({ event: 'imports_recovered', requeued, stopped }));
	}
	await startQueuedImports(database, start);
}
