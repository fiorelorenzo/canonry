/**
 * LOR-2093: what an import's result says of the passages no card carries. They are the file's own
 * words, what it hides from players included, so only a route behind `requireJobAccess` reads it.
 *
 * A left-out page is saved from here in one press, as a rules page or as an entry. Either is the
 * GM's own text put where they say, so nothing is proposed, and either is taken back the same way.
 */
import {
	and,
	deleteRulesPage,
	eq,
	heldRulesPageIds,
	inArray,
	keepRulesPage,
	setImportLeftSaved,
	type Db,
	type ImportJobRow
} from '@canonry/db';
import { entity } from '@canonry/db/schema';
import { importJobLeftPassages, leftPage, type LeftSaved } from '@canonry/import';
import { MAX_NAME_CHARS } from '#lib/bounds.ts';
import type { Locale } from '#lib/i18n/index.ts';
import { deleteEntryAndLeftovers } from '#lib/server/entry-deletion.ts';
import { takeStoredRead } from '#lib/server/large-work.ts';
import { createWrittenEntry } from '#lib/server/new-entry.ts';
import { openArtefact } from '#lib/server/onboarding.ts';

/** The kind a page saved as an entry starts with; the entry's page changes it in one press. */
const SAVED_KIND = 'item';

/** Each document with passages left, with the entries of the world it matched to link to, and
 * what it was saved as while the world still holds that. Nothing while the job runs: the lists
 * are not final until its last document is written, and the page asks every second. */
export async function importLeftReport(
	conn: Db,
	job: Pick<ImportJobRow, 'universeId' | 'status' | 'checkpoint'>
) {
	if (job.status === 'queued' || job.status === 'running') return [];
	const documents = importJobLeftPassages(job.checkpoint);
	const saved = (as: LeftSaved['as']) =>
		documents.flatMap((document) => (document.saved?.as === as ? [document.saved.id] : []));
	const ids = [...new Set([...documents.flatMap((d) => d.entryIds), ...saved('entry')])];
	const [found, pages] = await Promise.all([
		ids.length > 0
			? conn
					.select({ id: entity.id, name: entity.name, slug: entity.slug })
					.from(entity)
					.where(and(eq(entity.universeId, job.universeId), inArray(entity.id, ids)))
			: [],
		heldRulesPageIds(conn, job.universeId, saved('rules'))
	]);
	const byId = new Map(found.map(({ id, name, slug }) => [id, { name, slug }]));
	return documents.map(({ entryIds, saved, ...document }) => ({
		...document,
		entries: entryIds.flatMap((id) => byId.get(id) ?? []),
		/** `at` is the last segment of what opens it. */
		saved: !saved
			? null
			: saved.as === 'rules'
				? pages.has(saved.id)
					? { as: saved.as, at: saved.id }
					: null
				: byId.has(saved.id)
					? { as: saved.as, at: byId.get(saved.id)!.slug }
					: null
	}));
}

export type SaveLeftResult = 'saved' | 'gone' | 'busy' | { exists: string };

export async function saveLeftPage(
	conn: Db,
	input: {
		job: ImportJobRow;
		documentId: string;
		as: LeftSaved['as'];
		userId: string;
		locale: Locale;
	}
): Promise<SaveLeftResult> {
	const { job, documentId, as, userId, locale } = input;
	const document = importJobLeftPassages(job.checkpoint).find((one) => one.id === documentId);
	if (!document) return 'gone';
	// A second press changes nothing: what it saved is there.
	const report = await importLeftReport(conn, job);
	if (report.find((one) => one.id === documentId)?.saved) return 'saved';
	const release = await takeStoredRead(userId, job.artefactPath);
	if (!release) return 'busy';
	let page;
	try {
		const sources = await openArtefact(job.artefactPath, { owner: job.createdBy ?? job.id });
		try {
			page = await leftPage(sources, document.file);
		} finally {
			sources.close();
		}
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 'gone';
		throw error;
	} finally {
		release();
	}
	if (!page) return 'gone';

	let saved: LeftSaved;
	if (as === 'rules') {
		const kept = await keepRulesPage(conn, {
			universeId: job.universeId,
			sourceSystem: job.sourceType,
			externalIds: page.externalIds,
			title: page.title,
			body: page.body
		});
		saved = { as, id: kept.id, made: kept.did === 'kept' };
	} else {
		const made = await createWrittenEntry(conn, {
			universeId: job.universeId,
			type: SAVED_KIND,
			name: page.title.slice(0, MAX_NAME_CHARS),
			body: page.entryBody,
			userId,
			locale,
			// One press that costs nothing.
			check: false
		});
		if ('existing' in made) return { exists: made.existing.name };
		saved = { as, id: made.created.id, slug: made.created.slug, made: true };
	}
	await setImportLeftSaved(conn, job.id, documentId, saved);
	return 'saved';
}

export async function unsaveLeftPage(conn: Db, job: ImportJobRow, documentId: string) {
	const saved = importJobLeftPassages(job.checkpoint).find((one) => one.id === documentId)?.saved;
	if (!saved) return;
	if (saved.made) {
		if (saved.as === 'rules') await deleteRulesPage(conn, job.universeId, saved.id);
		else await deleteEntryAndLeftovers(conn, { universeId: job.universeId, entityId: saved.id });
	}
	await setImportLeftSaved(conn, job.id, documentId, null);
}
