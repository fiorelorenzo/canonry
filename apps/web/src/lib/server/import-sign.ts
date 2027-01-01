/**
 * The sign of an import on every page of its world (LOR-2259): how far a running one has got,
 * and once, after it ends, what waits for the GM.
 */
import { and, desc, eq, inArray, sql, type Db } from '@canonry/db';
import { importJob, proposal, proposalPlan } from '@canonry/db/schema';
import type { ImportSign } from '#lib/components/import/sign.ts';

/** The id of the ended import this browser has seen: its sign is not shown again. */
export const IMPORT_SEEN_COOKIE = 'canonry_import_seen';

/** How long after it ended an import not yet seen is still said. */
const SAID_FOR_MS = 7 * 24 * 60 * 60_000;

export async function importSign(
	db: Db,
	universeId: string,
	seen: string | undefined
): Promise<ImportSign | null> {
	// The running one, else the queued one, else the newest.
	const [job] = await db
		.select({
			id: importJob.id,
			status: importJob.status,
			documentCount: importJob.documentCount,
			// As `documentsSettled` counts them, and in the database: a checkpoint is large, and
			// this is asked on every page of the world.
			read: sql<number>`case when ${importJob.status} = 'running' then (
				select count(*)::int from jsonb_each(coalesce(${importJob.checkpoint} -> 'documents', '{}'))
				where value ->> 'status' in ('finished', 'skipped_unchanged')) else 0 end`,
			finishedAt: importJob.finishedAt
		})
		.from(importJob)
		.where(eq(importJob.universeId, universeId))
		.orderBy(
			sql`case ${importJob.status} when 'running' then 0 when 'queued' then 1 else 2 end`,
			desc(importJob.createdAt)
		)
		.limit(1);
	if (!job) return null;
	if (job.status === 'queued') return { jobId: job.id, state: 'queued' };
	if (job.status === 'running') {
		return {
			jobId: job.id,
			state: 'running',
			read: job.read,
			total: job.documentCount
		};
	}
	// A cancel is the GM's own press: there is nothing to tell them.
	if (job.id === seen || job.status === 'cancelled') return null;
	if (!job.finishedAt || Date.now() - job.finishedAt.getTime() > SAID_FOR_MS) return null;
	if (job.status !== 'finished') return { jobId: job.id, state: 'stopped' };
	const [waiting] = await db
		.select({ count: sql<number>`count(*)::int` })
		.from(proposal)
		.innerJoin(proposalPlan, eq(proposal.planId, proposalPlan.id))
		.where(and(eq(proposalPlan.importJobId, job.id), inArray(proposal.outcome, ['pending'])));
	const pending = waiting?.count ?? 0;
	return pending > 0 ? { jobId: job.id, state: 'finished', pending } : null;
}
