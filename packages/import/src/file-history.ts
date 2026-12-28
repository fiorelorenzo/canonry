/**
 * What each file of an upload is to an import before it is read: how many pages it counts as
 * (LOR-1323), and what earlier imports of the world hold of it (SPEC.md §6.4), so that an
 * unchanged one is not read again: the run skips it, and the quote does not count it (LOR-2027).
 */
import { createHash } from 'node:crypto';
import {
	filesReadInFull,
	findEntityBySourceRef,
	rulesPagesBySource,
	rulesPageState,
	type Db,
	type ImportDocumentPages
} from '@canonry/db';
import type { JobDocument } from './driver.js';
import { uploadRefusalReason } from './refusal.js';
import { MAX_RULES_PAGE_CHARS, recogniseRulesPage, rulesDraft } from './rules-draft.js';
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
	/** LOR-2091: set when the file is recognised as a rules page. `maybe` when only just. */
	rules?: { title: string; tooLong?: boolean; maybe?: true };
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
	// A PDF with pages that have no text is not recognised: a rules page would keep it without
	// them.
	if (pdf?.scannedPages) {
		const scan = { textChars: pdf.textChars, scanned: pdf.scannedPages };
		const chars = scan.textChars + scan.scanned * SCANNED_PAGE_CHARS;
		return { hash: digest, pages: pagesOf(chars), scan };
	}
	let page = await recogniseRulesPage(sources, path, content);
	const tooLong = page !== null && page.body.length > MAX_RULES_PAGE_CHARS;
	// A maybe is listed only to offer keeping it.
	if (tooLong && page!.tier === 'maybe') page = null;
	return {
		hash: digest,
		pages: pagesOf(pdf?.textChars ?? content.length),
		...(page
			? {
					rules: {
						title: page.title,
						...(tooLong ? { tooLong: true } : {}),
						...(page.tier === 'maybe' ? { maybe: true as const } : {})
					}
				}
			: {})
	};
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
			/** An earlier import of the world read this file as entries. */
			seen: existing !== null || before !== undefined,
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

/** What the GM chooses for a document recognised as a rules page. */
export type RulesChoice = 'keep' | 'read' | 'leave';

/** A document the screen that quotes an import asks about (LOR-2091). Its `read` choice reads
 * it as any page: when no model reads this import, that is not now. */
export interface RecognisedRulesPage {
	id: string;
	title: string;
	path: string;
	choice: RulesChoice;
	/** What it can be: not `keep` when too long; `read` when no model reads the import only for
	 * a page that is read unless the GM says otherwise. */
	choices: RulesChoice[];
	/** It only may be rules, and is read unless the GM keeps it. */
	maybe?: true;
	/** Why it is not simply new: it is a rules page of the world already, the GM edited that
	 * page, an earlier import read the file as entries, its text is over the size a rules page
	 * takes, or its file now has pages with no text. */
	note: 'rules_page' | 'edited' | 'read_before' | 'too_long' | 'scanned' | null;
}

/**
 * What each document of an upload counts as, before any job exists: its pages and, for a world
 * that is there already, whether an earlier import holds it unchanged. `known` is what an earlier
 * count of the same bytes read, which is then not read again.
 *
 * A document recognised as a rules page, or that an earlier import kept as one, is listed with the
 * GM's `choices`: kept or left out, it is no page to read. One the world already read as entries
 * stays read unless the GM says otherwise, and so does one that only may be rules. With
 * `readable` false no model reads this import, so what is not kept or left is `unread`.
 */
export async function countImportDocuments(
	db: Db,
	input: Omit<FileHistoryInput, 'universeId'> & {
		universeId?: string | undefined;
		documents: JobDocument[];
		known?: Record<string, ImportFile> | null;
		choices?: Record<string, RulesChoice> | undefined;
		readable?: boolean;
	}
): Promise<{
	documentPages: Record<string, ImportDocumentPages>;
	files: Record<string, ImportFile>;
	recognised: RecognisedRulesPage[];
}> {
	await input.sources.prepare?.();
	const { universeId, sources, readable = true } = input;
	const lookUp = universeId ? await fileHistory(db, { ...input, universeId }) : null;
	const kept = universeId
		? await rulesPagesBySource(db, universeId, input.sourceSystem)
		: new Map<string, never>();
	const documentPages: Record<string, ImportDocumentPages> = {};
	const files: Record<string, ImportFile> = {};
	const recognised: RecognisedRulesPage[] = [];
	for (const doc of input.documents) {
		let file = input.known?.[doc.id];
		if (!file) {
			try {
				file = await readFileForImport(sources, doc.sourcePath);
			} catch (error) {
				// With no model to read this import, a file that cannot be read is one more that is
				// not: it is refused by name once generation is on.
				if (readable || uploadRefusalReason(error) !== 'damaged') throw error;
				documentPages[doc.id] = { pages: 1, path: doc.sourcePath, unread: true };
				continue;
			}
		}
		files[doc.id] = file;
		const history = lookUp ? await lookUp(doc, file) : null;
		const counted = {
			pages: file.pages,
			path: doc.sourcePath,
			...(file.scan ? { scan: file.scan } : {})
		};
		const asRead = history?.unchanged ? { ...counted, unchanged: true } : counted;
		const page = kept.get(sourceKey(sources, doc.sourcePath)) ?? kept.get(doc.sourcePath);
		// A file whose pages with no text an import has read is read, not asked about again.
		if (page && file.scan && history?.unchanged) {
			documentPages[doc.id] = asRead;
			continue;
		}
		// What an import read as entries and that has not changed is left as it is.
		if (!page && (!file.rules || history?.unchanged)) {
			documentPages[doc.id] = readable || history?.unchanged ? asRead : { ...asRead, unread: true };
			continue;
		}

		const maybe = !page && file.rules!.maybe === true;
		let title = file.rules?.title ?? '';
		let note: RecognisedRulesPage['note'] = null;
		if (page) {
			const draft = await rulesDraft(
				sources,
				doc.sourcePath,
				(await sources.read(doc.sourcePath)).content
			);
			title = draft?.title ?? page.title;
			const state = draft ? rulesPageState(page, draft) : 'unchanged';
			// A rules page would keep the file without the pages that now have no text (B1005).
			if (state === 'unchanged' && !file.scan) {
				documentPages[doc.id] = { ...counted, rules: 'keep', unchanged: true };
				continue;
			}
			note = file.scan
				? 'scanned'
				: draft!.body.length > MAX_RULES_PAGE_CHARS
					? 'too_long'
					: state === 'edited'
						? 'edited'
						: 'rules_page';
		} else if (file.rules!.tooLong) {
			note = 'too_long';
		} else if (history?.seen) {
			note = 'read_before';
		}
		const unkeepable = note === 'too_long' || note === 'scanned';
		// Only a sure page new to the world is kept without being asked. Any other is left as
		// an import without this question would take it.
		const preferred = maybe || unkeepable || note === 'read_before' ? 'read' : 'keep';
		const choices: RulesChoice[] = [
			...(unkeepable ? [] : (['keep'] as const)),
			...(readable || preferred === 'read' ? (['read'] as const) : []),
			'leave'
		];
		const asked = input.choices?.[doc.id];
		const choice = asked && choices.includes(asked) ? asked : preferred;
		documentPages[doc.id] =
			choice !== 'read'
				? { ...counted, rules: choice }
				: readable || history?.unchanged
					? asRead
					: { ...asRead, unread: true };
		recognised.push({
			id: doc.id,
			title,
			path: doc.sourcePath,
			choice,
			choices,
			note,
			...(maybe ? { maybe: true } : {})
		});
	}
	return { documentPages, files, recognised };
}
