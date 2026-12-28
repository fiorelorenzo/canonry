/**
 * LOR-2093: what an import's result says of the passages no card carries. They are the file's own
 * words, what it hides from players included, so only a route behind `requireJobAccess` reads it.
 */
import { and, eq, inArray, type Db, type ImportJobRow } from '@canonry/db';
import { entity } from '@canonry/db/schema';
import { importJobLeftPassages } from '@canonry/import';

/** Each document with passages left, with the entries of the world it matched to link to.
 * Nothing while the job runs: the lists are not final until its last document is written, and
 * the page asks every second. */
export async function importLeftReport(
	conn: Db,
	job: Pick<ImportJobRow, 'universeId' | 'status' | 'checkpoint'>
) {
	if (job.status === 'queued' || job.status === 'running') return [];
	const documents = importJobLeftPassages(job.checkpoint);
	const ids = [...new Set(documents.flatMap((document) => document.entryIds))];
	const found =
		ids.length > 0
			? await conn
					.select({ id: entity.id, name: entity.name, slug: entity.slug })
					.from(entity)
					.where(and(eq(entity.universeId, job.universeId), inArray(entity.id, ids)))
			: [];
	const byId = new Map(found.map(({ id, name, slug }) => [id, { name, slug }]));
	return documents.map(({ entryIds, ...document }) => ({
		...document,
		entries: entryIds.flatMap((id) => byId.get(id) ?? [])
	}));
}
