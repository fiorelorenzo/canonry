/**
 * Where an uploaded import sits on disk, and when it goes (LOR-1702). `storeUpload` writes
 * `<id>.upload`, `<id>.name` and `<id>.owner` here, and a preview adds `<id>.read`, what it read
 * of the files; a job points at the first, and nothing else does.
 */
import { readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { importArtefactsInUse, removeAbandonedImportPictures, type Db } from '@canonry/db';
import { mediaStorage } from '#lib/server/media.ts';
import { env } from '#lib/server/runtime-env.ts';

/** A documented env override, a default under the process cwd's .data/ directory, the same
 * convention as packages/media's readMediaRoot. */
export function importRoot(): string {
	return env.IMPORT_ROOT && env.IMPORT_ROOT.length > 0
		? env.IMPORT_ROOT
		: path.join(process.cwd(), '.data', 'imports');
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** How long an upload nobody has started a job from is kept: the preview is still open. */
export const UNCLAIMED_UPLOAD_KEPT_MS = DAY_MS;
export const ENDED_JOB_UPLOAD_KEPT_MS = 7 * DAY_MS;

const STORED_FILE =
	/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(upload|name|owner|read)$/;

/** Deletes the stored uploads no job needs any more, and answers how many files went. */
export async function sweepStoredUploads(db: Db): Promise<number> {
	const root = importRoot();
	const names = await readdir(root).catch((err: NodeJS.ErrnoException) => {
		if (err.code === 'ENOENT') return [];
		throw err;
	});
	const stored = names.flatMap((name) => {
		const id = STORED_FILE.exec(name)?.[1];
		return id ? [{ name, id }] : [];
	});
	if (stored.length === 0) return 0;

	const now = Date.now();
	const inUse = new Set(
		(await importArtefactsInUse(db, new Date(now - ENDED_JOB_UPLOAD_KEPT_MS))).map((artefact) =>
			path.basename(artefact, '.upload')
		)
	);

	let deleted = 0;
	for (const { name, id } of stored) {
		if (inUse.has(id)) continue;
		const file = path.join(root, name);
		// Gone since the listing, to another sweep or a deleted world: nothing to do with it.
		const found = await stat(file).catch((err: NodeJS.ErrnoException) => {
			if (err.code === 'ENOENT') return null;
			throw err;
		});
		if (!found || now - found.mtimeMs < UNCLAIMED_UPLOAD_KEPT_MS) continue;
		await rm(file, { force: true });
		deleted += 1;
	}
	return deleted;
}

/** How long a picture of a card rejected or replaced is kept: as long as an ended upload. */
export const ABANDONED_PICTURE_KEPT_MS = ENDED_JOB_UPLOAD_KEPT_MS;

/** Deletes the imported pictures no card may still attach, and answers how many went. */
export async function sweepImportPictures(db: Db): Promise<number> {
	const files = await removeAbandonedImportPictures(
		db,
		new Date(Date.now() - ABANDONED_PICTURE_KEPT_MS)
	);
	for (const file of files) await mediaStorage().delete(file);
	return files.length;
}
