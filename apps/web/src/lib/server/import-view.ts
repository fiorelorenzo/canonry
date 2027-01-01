/**
 * What an import's page shows of it (LOR-1598, LOR-2259): how far it has got, what it has found,
 * listed, and what of the upload it did not keep. Nothing here is decided: proposals are decided
 * in the queue (RD8).
 */
import { importJobUploadReport } from '@canonry/import';
import { listedRows } from '#lib/components/proposals/queue.js';
import { db } from '#lib/server/db.ts';
import { decisionQueue } from '#lib/server/decision-queue.ts';
import { importRulesReport } from '#lib/server/rules-pages.ts';
import { importLeftReport } from '#lib/server/import-left.ts';
import { interrupted } from '#lib/server/import-queue.ts';
import { importReceipt } from '#lib/server/import-receipt.ts';
import {
	documentsSettled,
	proposalsForImportJob,
	type ImportJobRow
} from '#lib/server/onboarding.ts';

export async function importView(job: ImportJobRow) {
	const [proposals, queue] = await Promise.all([
		proposalsForImportJob(db(), job.id),
		decisionQueue(db(), job.universeId)
	]);
	return {
		job: {
			id: job.id,
			status: job.status,
			documentCount: job.documentCount,
			processed: documentsSettled(job.checkpoint),
			rulesPages: await importRulesReport(db(), job),
			left: await importLeftReport(db(), job),
			upload: importJobUploadReport(job.checkpoint),
			outcomeNote: job.outcomeNote,
			interrupted: interrupted(job)
		},
		receipt: await importReceipt(job.universeId, proposals, job.checkpoint),
		// What the queue lists of it: a link held on a new entry's card is decided there.
		pending: listedRows(queue.items).filter((item) => item.importJobId === job.id).length
	};
}
