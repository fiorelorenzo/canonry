/**
 * What each file of an upload is to an import before it is read: how many pages it counts as
 * (LOR-1323), and what earlier imports of the world hold of it (SPEC.md §6.4), so that an
 * unchanged one is not read again: the run skips it, and the quote does not count it (LOR-2027).
 */
import { createHash } from 'node:crypto';
import {
	filesReadInFull,
	findEntityBySourceRef,
	type Db,
	type ImportDocumentPages
} from '@canonry/db';
import type { JobDocument } from './driver.js';
import { SCANNED_PAGE_CHARS, sourceKey, type SourceReader } from './sources.js';

/** What a parser read is remembered as read by rules (B199): a parser re-import skips it, and a
 * model re-import, which can read more from the same file, does not. */
export const PARSED_HASH_PREFIX = 'parsed:';

export interface FileHistoryInput {
	universeId: string;
	sourceSystem: string;
	playbook: string;
	/** The job asking, when it is one already. */
	jobId?: string;
	sources: SourceReader;
	reading: 'model' | 'rules';
}

/** The characters of a document's readable text that count as one page. */
export const IMPORT_PAGE_CHARS = 10_000;

/** What reading a file says of it: its hash, and the pages it counts as, on the text a model is
 * given of it and on the images it looks at where a PDF page has no text. The same bytes always
 * say the same, so it can be kept beside an upload and not read twice. */
export interface ImportFile {
	hash: string;
	pages: number;
	/** For a PDF with pages that have no text: the text of the others and how many have none. */
	scan?: { textChars: number; scanned: number };
}

/** The pages `chars` of a document count as, at least one. */
export const pagesOf = (chars: number) => Math.max(1, Math.ceil(chars / IMPORT_PAGE_CHARS));

export async function readFileForImport(sources: SourceReader, path: string): Promise<ImportFile> {
	const { content, pdf } = await sources.read(path);
	const hash = createHash('sha256').update(content);
	// What the reader does not show is still part of the entry: a change to it is a change.
	const file = sources.kanka?.()?.document(path);
	if (file) hash.update(`\0${file.gmText}\0${file.isPrivate}`);
	const digest = hash.digest('hex');
	if (!pdf?.scannedPages) return { hash: digest, pages: pagesOf(pdf?.textChars ?? content.length) };
	const scan = { textChars: pdf.textChars, scanned: pdf.scannedPages };
	return { hash: digest, pages: pagesOf(scan.textChars + scan.scanned * SCANNED_PAGE_CHARS), scan };
}

/** Looks each document up in what the world's earlier imports read. */
export async function fileHistory(db: Db, input: FileHistoryInput) {
	const read = await filesReadInFull(db, input);
	return async (doc: JobDocument, file?: ImportFile) => {
		const {
			hash: fileHash,
			pages,
			scan
		} = file ?? (await readFileForImport(input.sources, doc.sourcePath));
		const contentHash = input.reading === 'rules' ? `${PARSED_HASH_PREFIX}${fileHash}` : fileHash;
		const key = sourceKey(input.sources, doc.sourcePath);
		const recordOf = (externalId: string) =>
			findEntityBySourceRef(db, input.universeId, input.sourceSystem, externalId);
		// A record made by path has not moved to the source's id yet.
		const existing =
			(await recordOf(key)) ?? (key === doc.sourcePath ? null : await recordOf(doc.sourcePath));
		const same = (hash: string | undefined) => hash === contentHash || hash === fileHash;
		const before = read.get(key) ?? read.get(doc.sourcePath);
		return {
			pages,
			scan,
			fileHash,
			contentHash,
			key,
			existing,
			// An unchanged file proposes nothing. One that an accepted card made an entry from, and
			// that has no record any more, lost that entry: it is read again.
			unchanged:
				same(existing?.contentHash) ||
				(same(before?.hash) && (existing !== null || !before?.accepted)),
			/** What an earlier job read of this same file and never asked about (LOR-2011). */
			owed: same(before?.hash) ? before?.unasked : undefined
		};
	};
}

/** What each document of an upload counts as, before any job exists: its pages and, for a
 * world that is there already, whether an earlier import holds it unchanged. `known` is what an
 * earlier count of the same bytes read, which is then not read again. */
export async function countImportDocuments(
	db: Db,
	input: Omit<FileHistoryInput, 'universeId'> & {
		universeId?: string | undefined;
		documents: JobDocument[];
		known?: Record<string, ImportFile> | null;
	}
): Promise<{
	documentPages: Record<string, ImportDocumentPages>;
	files: Record<string, ImportFile>;
}> {
	await input.sources.prepare?.();
	const { universeId } = input;
	const lookUp = universeId ? await fileHistory(db, { ...input, universeId }) : null;
	const documentPages: Record<string, ImportDocumentPages> = {};
	const files: Record<string, ImportFile> = {};
	for (const doc of input.documents) {
		const file = input.known?.[doc.id] ?? (await readFileForImport(input.sources, doc.sourcePath));
		files[doc.id] = file;
		const unchanged = lookUp ? (await lookUp(doc, file)).unchanged : false;
		const counted = {
			pages: file.pages,
			path: doc.sourcePath,
			...(file.scan ? { scan: file.scan } : {})
		};
		documentPages[doc.id] = unchanged ? { ...counted, unchanged } : counted;
	}
	return { documentPages, files };
}
