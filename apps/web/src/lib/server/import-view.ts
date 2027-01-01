/**
 * What an import's page shows of it (LOR-1598, LOR-2259): how far it has got, what it has found,
 * counted, and what of the upload it did not keep. Nothing here is decided: proposals are decided
 * in the queue (RD8).
 */
import { listEntityKindsForUniverse } from '@canonry/db';
import { importJobUploadReport } from '@canonry/import';
import { db } from '#lib/server/db.ts';
import { importRulesReport } from '#lib/server/rules-pages.ts';
import { importLeftReport } from '#lib/server/import-left.ts';
import { interrupted } from '#lib/server/import-queue.ts';
import {
	documentsSettled,
	proposalsForImportJob,
	type ImportJobRow,
	type ProposalRow
} from '#lib/server/onboarding.ts';

export interface ImportTallies {
	/** New entries, by kind, in the world's order of kinds. */
	entries: { kind: string; label: string; count: number }[];
	updates: number;
	links: number;
	tieTypes: number;
}

async function tally(universeId: string, proposals: ProposalRow[]): Promise<ImportTallies> {
	const found: ImportTallies = { entries: [], updates: 0, links: 0, tieTypes: 0 };
	const byKind = new Map<string, number>();
	for (const { kind, patch } of proposals) {
		if (kind === 'create' || kind === 'draft_entity') {
			const type = String((patch as { type?: unknown }).type);
			byKind.set(type, (byKind.get(type) ?? 0) + 1);
		} else if (kind === 'update') found.updates += 1;
		else if (kind === 'relation') found.links += 1;
		else if (kind.startsWith('relation_type_')) found.tieTypes += 1;
	}
	if (byKind.size > 0) {
		for (const { key, label } of await listEntityKindsForUniverse(db(), universeId)) {
			const count = byKind.get(key);
			if (count) found.entries.push({ kind: key, label, count });
		}
	}
	return found;
}

export async function importView(job: ImportJobRow) {
	const proposals = await proposalsForImportJob(db(), job.id);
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
		tallies: await tally(job.universeId, proposals),
		pending: proposals.filter((row) => row.outcome === 'pending').length
	};
}
