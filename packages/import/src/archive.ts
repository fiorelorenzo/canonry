/**
 * The real `SourceReader` (issue #25, SPEC.md §6.1, §6.5): "unpack the export, walk it...
 * deterministic code, because it is file handling, and file handling has a right answer."
 * §6.5 spells out the failure mode this file exists to close: "file handling is
 * deterministic code, so a malicious archive meets a zip reader with limits, not a model
 * with imagination - zip bombs, path traversal and absurd file counts are rejected before
 * any model sees them."
 *
 * `ArchiveSourceReader.open` parses and fully validates a zip archive in one synchronous
 * pass before returning anything - there is no path from "an archive that failed a limit"
 * to a reader a document loop can call `source_read` against. Three defenses, all applied
 * from the zip's *central directory* before a single byte is inflated:
 *
 * - entry count, checked against a running counter as the central directory is walked;
 * - a path-traversal check on every entry name (absolute paths, `..` segments, drive
 *   letters, NUL bytes, backslash-separated Windows paths);
 * - a per-entry cap on declared uncompressed size, and a *cumulative* cap tracked across
 *   every entry accepted so far - fflate's synchronous `unzipSync` inflates everything
 *   that is not filtered out in one call, so a thousand one-megabyte entries that each
 *   pass the per-entry cap would still exhaust memory if only the per-entry cap existed.
 *
 * `fflate`'s `unzipSync` reads declared sizes from the central directory (not the
 * possibly-mismatched local file header) and, critically, allocates exactly that many
 * bytes as the inflate destination (`out: new u8(su)` in fflate's own source) - so an
 * entry that lies about its size cannot decompress into more memory than its own
 * declared (and limit-checked) size permits, and an entry that fails any cap is rejected
 * via a thrown error from inside `unzipSync`'s filter callback, before that entry (or any
 * entry after it) is ever inflated.
 *
 * PDF/DOCX handling (issue #39) is wired in here at the two points a document loop
 * actually reaches it: `source_read` on a `.pdf`/`.docx` entry runs `extractPdfText`/
 * `extractDocxText` instead of raw-decoding the bytes as UTF-8, and `renderPage` runs
 * `renderPdfPage` instead of throwing a "not implemented" stub. Getting inside a PDF's
 * own parser is exactly the kind of thing that deserves the same "somebody else's
 * content" suspicion the zip-bomb guards above apply to the archive itself - a PDF that
 * unpacked fine under `maxEntryUncompressedBytes` can still declare a page size or an
 * embedded image that tries to rasterise into gigabytes, so `renderPage` checks the
 * *rendered* page's pixel count and byte size against the same caps `media-store.ts`
 * (issue #40) already enforces on a stored image, rather than trusting `pdf.ts`'s own
 * render-resolution constants to be the only thing standing in the way. And an entry
 * that claims to be a PDF/DOCX by its name and is not one, or is truncated, fails with a
 * named `ArchiveEntryExtractionError` naming the entry - caught by `tools.ts`'s
 * `source_read`/`page_image` handlers into an `{ ok: false }` tool result, not an
 * uncaught exception, so one bad file in a large export costs that one document, never
 * the run.
 */
import { unzipSync, type UnzipFileInfo } from 'fflate';
import { createHash } from 'node:crypto';
import type {
	BinaryAsset,
	RenderedPage,
	SourceEntry,
	SourceReader,
	SourceReadResult
} from './sources.js';
import { SourceNotFoundError, type SourceId } from './sources.js';
import {
	extractPdfText,
	printedNotebookCoversManySections,
	renderPdfPage,
	type PdfTextExtraction
} from './pdf.js';
import { docxMarkup, DocxTooLargeError, extractDocxText, type DocxTextExtraction } from './docx.js';
import { elementSpans, replaceClosed, replaceElements } from './markup.js';
import { UploadBudget, yieldToOthers } from './budget.js';
import { KankaExport } from './kanka.js';
import { sniffUpload, type UploadSniff } from './upload-format.js';
import { expandOneNoteMhtml, type ExpandedEntry } from './mhtml.js';
import { expandOneStore, OneStoreParseError } from './onestore.js';
import {
	DEFAULT_MEDIA_STORE_LIMITS,
	ImageDimensionsTooLargeError,
	ImageTooLargeError
} from './images.js';

export class ArchiveTooLargeError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'ArchiveTooLargeError';
	}
}

export class TooManyEntriesError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'TooManyEntriesError';
	}
}

export class PathTraversalError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'PathTraversalError';
	}
}

export class ZipBombError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'ZipBombError';
	}
}

export class UnsupportedCompressionError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'UnsupportedCompressionError';
	}
}

export class ArchiveParseError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'ArchiveParseError';
	}
}

export class ArchiveEntryExtractionError extends Error {
	constructor(path: string, kind: 'PDF' | 'DOCX', cause: unknown) {
		super(
			`entry "${path}" claims to be a ${kind} but could not be read: ` +
				`${cause instanceof Error ? cause.message : String(cause)}`
		);
		this.name = 'ArchiveEntryExtractionError';
	}
}

export class KankaTooLargeError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'KankaTooLargeError';
	}
}

export interface ArchiveLimits {
	/** Raw zip file size, checked before any parsing starts. */
	maxArchiveBytes: number;
	/** Total entry count (files and directories), checked as the central directory is
	 * walked, before the offending entry (or anything after it) is inflated. */
	maxEntries: number;
	/** Declared (central directory) uncompressed size of any one entry. This is also the
	 * hard ceiling on how much any single entry can ever actually inflate to, because
	 * fflate allocates the inflate destination at exactly this declared size. */
	maxEntryUncompressedBytes: number;
	/** Sum of declared uncompressed sizes across every entry accepted so far - fflate's
	 * synchronous API inflates everything the filter accepts in one call, so this is
	 * what actually bounds total memory use, not the per-entry cap alone. */
	maxTotalUncompressedBytes: number;
	/** `source_read`'s own cap (SPEC.md §6.5's "truncated" contract already declared on
	 * `SourceReadResult`), independent of the archive-level caps above. Applies both to a
	 * raw entry's bytes and to text produced by extracting a `.pdf`/`.docx` entry, since
	 * the produced text is not bounded by any of the caps above either. */
	maxTextReadBytes: number;
	/** `renderPage`'s own cap on a rendered PDF page's pixel count - the render-path
	 * equivalent of `media-store.ts`'s `MediaStoreLimits.maxDecodedPixels`. `pdf.ts`'s own
	 * render-resolution constants already keep a normal page well under this, but the
	 * check belongs at this boundary regardless of what the renderer promises: a page
	 * that declares an absurd size is somebody else's content, same as the archive itself. */
	maxRenderedPixels: number;
	/** `renderPage`'s own cap on a rendered page's JPEG byte size - the render-path
	 * equivalent of `media-store.ts`'s `MediaStoreLimits.maxBytes`. */
	maxRenderedBytes: number;
}

/** Conservative production defaults. A 20000-file archive (double `maxEntries`) and a
 * multi-hundred-megabyte declared-size bomb are both rejected well under these. The
 * render-path caps reuse `media-store.ts`'s own stored-image limits exactly - a page
 * rendered out of a PDF and an image stored from an export are the same failure mode. */
export const DEFAULT_ARCHIVE_LIMITS: ArchiveLimits = {
	maxArchiveBytes: 100 * 1024 * 1024,
	maxEntries: 10_000,
	maxEntryUncompressedBytes: 200 * 1024 * 1024,
	maxTotalUncompressedBytes: 500 * 1024 * 1024,
	maxTextReadBytes: 2 * 1024 * 1024,
	maxRenderedPixels: DEFAULT_MEDIA_STORE_LIMITS.maxDecodedPixels,
	maxRenderedBytes: DEFAULT_MEDIA_STORE_LIMITS.maxBytes
};

/** An export's HTML is read this far before its presentation is stripped: several times what
 * is kept of it afterwards, and a fraction of what an entry may hold. */
const HTML_READ_FACTOR = 8;
/** A byte of Word XML costs several times a byte of HTML to read. */
const DOCX_MARKUP_WEIGHT = 4;
/** One Kanka record is a single entry's JSON, and all of them are held at once: at the whole
 * allowance, some 600 MB parsed. */
const MAX_KANKA_RECORD_BYTES = 8 * 1024 * 1024;
const MAX_KANKA_BYTES = 128 * 1024 * 1024;
/** The folders Kanka writes one entry per file into (`kanka.ts`). */
const KANKA_RECORD_PATH =
	/(^|\/)(characters|families|locations|organisations|items|notes|events|calendars|races|quests|journals|tags|abilities|creatures|maps|timelines)\/[^/]*$/;
const MAX_PATH_CHARS = 1024;
const MAX_PATH_SEGMENTS = 64;

interface StoredEntry {
	path: string;
	content: Uint8Array;
}

/** Rejects absolute paths, `..` segments, drive letters and NUL bytes, and returns the
 * normalized (forward-slash, no leading slash) path otherwise. Never attempts to
 * "resolve" a `..` down to something safe - any traversal segment is a hard rejection,
 * not a path to sanitize. */
function normalizeEntryPath(rawName: string): string {
	if (rawName.length === 0) {
		throw new PathTraversalError('zip entry has an empty name');
	}
	if (rawName.includes('\0')) {
		throw new PathTraversalError(`zip entry name contains a NUL byte: ${JSON.stringify(rawName)}`);
	}
	if (rawName.length > MAX_PATH_CHARS) {
		throw new PathTraversalError(`zip entry name is over ${MAX_PATH_CHARS} characters`);
	}
	const slashed = rawName.replace(/\\/g, '/');
	if (slashed.startsWith('/')) {
		throw new PathTraversalError(`zip entry has an absolute path: "${rawName}"`);
	}
	if (/^[a-zA-Z]:/.test(slashed)) {
		throw new PathTraversalError(`zip entry names a drive: "${rawName}"`);
	}
	const segments = slashed.split('/').filter((segment) => segment.length > 0 && segment !== '.');
	if (segments.some((segment) => segment === '..')) {
		throw new PathTraversalError(`zip entry path escapes the archive root: "${rawName}"`);
	}
	if (segments.length === 0) {
		throw new PathTraversalError(`zip entry resolves to the archive root: "${rawName}"`);
	}
	// Every folder of a path is one more to list, so a path of thousands is nobody's export.
	if (segments.length > MAX_PATH_SEGMENTS) {
		throw new PathTraversalError(`zip entry is nested over ${MAX_PATH_SEGMENTS} folders deep`);
	}
	return segments.join('/');
}

const MAX_PICTURES_INSIDE = 1000;

const EXTENSION_MIME_TYPES: Record<string, string> = {
	png: 'image/png',
	jpg: 'image/jpeg',
	jpeg: 'image/jpeg',
	gif: 'image/gif',
	webp: 'image/webp',
	svg: 'image/svg+xml',
	bmp: 'image/bmp'
};

function guessMimeType(path: string): string {
	const dot = path.lastIndexOf('.');
	if (dot === -1) return 'application/octet-stream';
	const ext = path.slice(dot + 1).toLowerCase();
	return EXTENSION_MIME_TYPES[ext] ?? 'application/octet-stream';
}

/** Applies `maxTextReadBytes` to a produced string (PDF/DOCX extracted text) the same
 * way `read` already applies it to a raw entry's bytes below: truncate at the byte
 * boundary, not the character boundary, and report `truncated` honestly. Extracted text
 * is not bounded by any of the archive-level caps - a small PDF can still extract to a
 * lot of text - so this cap is the only thing standing between it and an unbounded
 * `source_read` result. */
function truncateExtractedText(text: string, maxBytes: number): SourceReadResult {
	const buffer = Buffer.from(text, 'utf8');
	if (buffer.byteLength <= maxBytes) return { content: text, truncated: false };
	return { content: buffer.subarray(0, maxBytes).toString('utf8'), truncated: true };
}

/** Byte order marks this reader honours. UTF-8's is checked first since its first byte
 * (0xEF) never collides with either UTF-16 mark's first byte (0xFF/0xFE), so the order
 * below cannot misdetect one for another. UTF-32's marks are not handled - nothing in
 * this codebase's supported exports produces UTF-32, and issue #311 only asks for these
 * three. */
function detectBom(
	bytes: Uint8Array
): { encoding: 'utf8' | 'utf16le' | 'utf16be'; length: number } | null {
	if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
		return { encoding: 'utf8', length: 3 };
	}
	if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
		return { encoding: 'utf16le', length: 2 };
	}
	if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
		return { encoding: 'utf16be', length: 2 };
	}
	return null;
}

/** Node has no native 'utf16be' encoding, so this swaps to LE and decodes that. Drops a
 * dangling trailing byte first - `Buffer.prototype.swap16` throws on an odd-length
 * buffer, and there is no partner byte left to swap it with anyway. See
 * `decodeEntryText` below for why dropping it, rather than doing anything else with it,
 * is the right call. */
function decodeUtf16be(bytes: Uint8Array): string {
	const evenLength = bytes.byteLength - (bytes.byteLength % 2);
	const swapped = Buffer.from(bytes.subarray(0, evenLength));
	swapped.swap16();
	return swapped.toString('utf16le');
}

/** Decodes a raw entry's bytes as text, honouring a UTF-8, UTF-16LE or UTF-16BE byte
 * order mark and falling back to UTF-8 with no BOM exactly as `read` did before this
 * function existed (issue #311). The BOM itself is never part of the returned content
 * in any of the three cases - a UTF-8 BOM used to survive as a leading U+FEFF
 * character, which was never a deliberate choice, just an unlooked-at one.
 *
 * `maxBytes`, when given, caps the *raw* byte length read, applied before decoding -
 * the same thing the plain-text branch of `read` already did for UTF-8 before this
 * function existed, not a cap on decoded characters. That is why a UTF-16 entry
 * truncates at roughly half the character count a UTF-8 entry of the same byte size
 * would: the cap is honest about what it bounds, bytes read rather than characters
 * produced. The `.htm`/`.html` branch of `read` below calls this with no cap at all -
 * it truncates the *stripped* string afterwards through `truncateExtractedText`, same
 * as it always has, so no byte cap applies inside this function for that path.
 *
 * The one case that needs care: a UTF-16 code unit is two bytes, so a byte cap that
 * lands on an odd offset within the post-BOM body leaves one dangling byte with no
 * partner to decode. That byte is dropped rather than decoded, never turned into a
 * replacement character - `readsAsText` (apps/web/src/lib/server/onboarding.ts, issue
 * #305) would otherwise read a spurious U+FFFD off the truncation boundary itself and
 * call an unlucky cut binary. For LE, `Buffer`'s own `toString('utf16le')` already
 * does this silently (verified directly against Node: it decodes `floor(length / 2)`
 * code units and never emits U+FFFD for a trailing odd byte). For BE, `decodeUtf16be`
 * above drops it explicitly before the byte swap. Either way `truncated` reflects only
 * whether the byte cap actually cut the entry, not whether the last code unit made it
 * through whole - honest about the former, silent (by one code unit, at most) about
 * the latter. */
function decodeEntryText(rawContent: Uint8Array, maxBytes?: number): SourceReadResult {
	const bom = detectBom(rawContent);
	const truncated = maxBytes !== undefined && rawContent.byteLength > maxBytes;
	const capped = truncated ? rawContent.subarray(0, maxBytes) : rawContent;
	const body = bom ? capped.subarray(Math.min(bom.length, capped.byteLength)) : capped;

	if (bom?.encoding === 'utf16le') {
		return { content: Buffer.from(body).toString('utf16le'), truncated };
	}
	if (bom?.encoding === 'utf16be') {
		return { content: decodeUtf16be(body), truncated };
	}
	return { content: Buffer.from(body).toString('utf8'), truncated };
}

/** Strips presentation noise a raw HTML export carries that no playbook rule reads:
 * a `<style>` block (CSS rules by class, never referenced by any extraction logic) and
 * the `style`, `class` and `lang` attributes repeated on nearly every run of text -
 * Microsoft Office's own HTML export (OneNote's `Publish`, exactly what `onenote.md`'s
 * own doc comment names as the source of this tree) writes `style='font-family:
 * "Calibri",sans-serif;font-size:11.0pt'` on every `<span>`, `<p class=MsoNormal>` on
 * every paragraph. SPEC.md §6.1 puts "unpack the export, walk it" on the deterministic
 * side of the envelope table, and this is the same kind of work: a rule, not a
 * decision, so it belongs here rather than asking the model to read past it on every
 * one of a notebook's pages. Every `<a href>`, `<img src>`, `<title>` and the tag
 * structure survive untouched - only presentation attributes and the `<style>` block
 * are removed, nothing that `onenote.md`'s parent/subpage/link/attachment rules read.
 * Scoped to `.htm`/`.html` entries only in `read()` below: no other playbook's
 * `source_read` path runs through this function, so it cannot corrupt a different
 * source's input.
 *
 * Measured on the 14-page Valdris demo corpus this issue's own script builds: 512,817
 * raw characters to 340,797 after this transformation, a 33.5% cut. That is real, and
 * lower than issue #261's own reported 512,817 to 309,478 (40%) - worth recording
 * rather than silently matching, since the difference is presentation noise this
 * function deliberately leaves in place (each element's other attributes, and the
 * blank line the removed `<style>` block leaves behind), not a bug in the
 * transformation described above.
 *
 * Worth one honest sentence for the next person tempted to re-derive this: a second
 * real job (a 3-page corpus, few links) showed cost per document is set by the import
 * loop's own step budget and full-transcript resend, not by how many bytes a document
 * reads (a 3-page and a 14-page corpus cost within 6% of each other per document) - so
 * this cut is real and worth keeping on its own merits, it just does not move the
 * credit estimate the way a bytes-in-context model would have predicted -
 * `onboarding.ts`'s `COLD_START_ESTIMATE.onenote` comment has the full account.
 *
 * The third transformation is `dropEmptyTableCells` (issue #616), which is about the one
 * kind of markup an exporter writes to hold a shape rather than to say anything. Its own
 * comment carries the rule and the measurement; what belongs here is why it is safe to
 * put on the shared path: it removes no text, no `<a href>` and no `<img src>`, and it
 * declines to touch a table whose geometry it cannot index. */
export function stripHtmlPresentationNoise(
	html: string,
	budget: SlotBudget = { slots: MAX_TABLE_SLOTS }
): string {
	const stripped = replaceElements(html, 'style', () => '').replace(
		/\s(?:style|class|lang)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi,
		''
	);
	return dropEmptyTableCells(stripped, budget);
}

/** A cell whose content a rule or a reader could mean something by. `<img src>` and
 * `<a href>` are the two `onenote.md` and `world-anvil.md` actually read, so a cell
 * holding one is content even with no text at all; every other tag is dropped before the
 * text test, and the whitespace entities OneNote writes are decoded, because
 * `<p>&nbsp;</p>` is the shape 852 of the corpus's 1,032 cells have. */
function tableCellIsEmpty(inner: string): boolean {
	if (/<(?:img|a|input|iframe|object|embed|svg|video|audio)\b/i.test(inner)) return false;
	const uncommented = replaceClosed(inner, /<!--[\s\S]*?-->/g, '', '-->');
	return (
		replaceClosed(uncommented, /<[^>]*>/g, '')
			.replace(/&nbsp;|&#160;|&#xa0;/gi, ' ')
			.trim() === ''
	);
}

interface TableCell {
	/** Offset of the whole `<td>...</td>` within its row, so a rewrite can splice rather
	 * than `String.replace` on text that may repeat verbatim elsewhere in the table. */
	start: number;
	end: number;
	rows: number;
	columns: number;
	empty: boolean;
}

/** One row of the grid: the cells that begin in it, and what occupies each of its columns
 * once every earlier row's `rowspan` has been accounted for. `origin` is the cell that
 * begins at that column, `covered` the one that reaches into it from above. */
interface TableGridRow {
	start: number;
	text: string;
	cells: TableCell[];
	origin: Map<number, TableCell>;
	covered: Map<number, TableCell>;
}

function spanAttribute(attributes: string, name: 'rowspan' | 'colspan'): number {
	const raw = new RegExp(`\\b${name}\\s*=\\s*"?'?(\\d+)`, 'i').exec(attributes)?.[1];
	const value = raw === undefined ? 1 : Number.parseInt(raw, 10);
	return Number.isFinite(value) && value >= 1 ? Math.min(value, 1000) : 1;
}

/** The cells of one row, innermost only: what
 * `/<(t[dh])\b([^>]*)>((?:(?!<t[dh]\b|<\/t[dh]\s*>)[\s\S])*?)<\/\1\s*>/gi` matches, so a cell
 * holding a nested table is never matched and never judged. Read off the cell tags in one
 * pass, because the pattern scans to a tag's `>` again for every `<td` before it. */
function tableCells(row: string): TableCell[] {
	const tags = [...row.matchAll(/<t[dh]\b|<\/t[dh]\s*>/gi)];
	const cells: TableCell[] = [];
	let consumed = 0;
	let bracket = -1;
	let after = 0;
	for (const open of tags) {
		if (open[0][1] === '/' || open.index < consumed) continue;
		if (bracket < open.index + 3) bracket = row.indexOf('>', open.index + 3);
		if (bracket === -1) break;
		while (after < tags.length && tags[after]!.index <= bracket) after += 1;
		const close = tags[after];
		const name = open[0].slice(1).toLowerCase();
		if (!close || close[0].slice(0, 4).toLowerCase() !== `</${name}`) continue;
		const attributes = row.slice(open.index + 3, bracket);
		consumed = close.index + close[0].length;
		cells.push({
			start: open.index,
			end: consumed,
			rows: spanAttribute(attributes, 'rowspan'),
			columns: spanAttribute(attributes, 'colspan'),
			// A `<th>` is never empty for this purpose: a blank header still names its
			// column, so a column carrying one is never a column nothing depends on.
			empty: name === 'td' && tableCellIsEmpty(row.slice(bracket + 1, close.index))
		});
	}
	return cells;
}

/** The slots the tables of one page may lay out, all together. A cell of 1000 by 1000 is a few
 * bytes and a million slots. The corpus lays out some thousands. */
const MAX_TABLE_SLOTS = 500_000;

interface SlotBudget {
	slots: number;
}

/** One pass of the collapse below. Returns the table unchanged when it finds nothing to
 * drop, which is what lets the caller iterate to a fixed point. */
function collapseEmptyTableSlots(table: string, budget: SlotBudget): string {
	const grid: TableGridRow[] = Array.from(elementSpans(table, 'tr'), ({ start, end }) => {
		const text = table.slice(start, end);
		return { start, text, cells: tableCells(text), origin: new Map(), covered: new Map() };
	});
	if (grid.length === 0) return table;
	let slots = 0;

	// The HTML table model, honestly: walk the rows placing each cell at the first column
	// its row has not already been given by an earlier row's `rowspan`.
	const occupiedAt = (row: TableGridRow, column: number): boolean =>
		row.origin.has(column) || row.covered.has(column);
	let width = 0;
	for (const [rowIndex, row] of grid.entries()) {
		let column = 0;
		for (const cell of row.cells) {
			while (occupiedAt(row, column)) column += 1;
			const taken = Math.min(grid.length - rowIndex, cell.rows) * cell.columns;
			// What was laid out before giving up is spent all the same.
			if (slots + taken > budget.slots) {
				budget.slots -= slots;
				return table;
			}
			slots += taken;
			for (let r = rowIndex; r < Math.min(grid.length, rowIndex + cell.rows); r++) {
				const target = grid[r];
				if (target === undefined) continue;
				for (let c = column; c < column + cell.columns; c++) {
					if (r === rowIndex) target.origin.set(c, cell);
					else target.covered.set(c, cell);
				}
			}
			column += cell.columns;
			width = Math.max(width, column);
		}
	}

	// What the passes below walk, which one wide row over many short ones makes larger than
	// the cells laid out.
	const area = Math.max(slots, width * grid.length);
	if (area > budget.slots) {
		budget.slots -= slots;
		return table;
	}
	budget.slots -= area;

	/** A column no slot in which carries anything: the OneNote canvas table's `width:1px`
	 * spacer, and never a blank cell in a column that says something in another row. */
	const columnIsEmpty = Array.from({ length: width }, (_, column) =>
		grid.every((row) => {
			const cell = row.origin.get(column) ?? row.covered.get(column);
			return cell === undefined || cell.empty;
		})
	);

	let out = '';
	let cursor = 0;
	for (const row of grid) {
		// A row every slot of which is an empty cell that begins in this row and ends in
		// it: removing it moves nothing, because nothing above spans into it and nothing in
		// it spans below. A row an earlier `rowspan` reaches into stays until the pass that
		// removed that cell has run.
		const rowIsEmpty =
			row.cells.length > 0 &&
			row.covered.size === 0 &&
			row.cells.every((cell) => cell.empty && cell.rows === 1);
		if (rowIsEmpty) {
			out += table.slice(cursor, row.start);
			cursor = row.start + row.text.length;
			continue;
		}

		let kept = '';
		let innerCursor = 0;
		let column = 0;
		for (const cell of row.cells) {
			while (row.origin.get(column) !== cell) column += 1;
			const droppable = Array.from(
				{ length: cell.columns },
				(_, offset) => columnIsEmpty[column + offset] === true
			).every(Boolean);
			if (cell.empty && droppable) {
				kept += row.text.slice(innerCursor, cell.start);
				innerCursor = cell.end;
			}
			column += cell.columns;
		}
		if (innerCursor === 0) continue;
		out += table.slice(cursor, row.start) + kept + row.text.slice(innerCursor);
		cursor = row.start + row.text.length;
	}
	return cursor === 0 ? table : out + table.slice(cursor);
}

/** Drops the cells an HTML exporter writes to hold a table's shape and nothing else, and
 * the rows left holding only those. Two rules, and the narrowness is the point:
 *
 * - an empty cell goes only when **every** slot in its column is empty across the whole
 *   table. That is the OneNote canvas table's `width:1px` spacer column (issue #614
 *   measured one per row, 90 tables over the corpus), and it is never a blank cell in a
 *   column that says something in another row.
 * - a row goes only when every slot in it is an empty cell that both begins and ends
 *   there, so nothing above spans into it and nothing in it spans below.
 *
 * Both rules are computed over the real HTML table grid rather than over each row's cell
 * count, because the corpus made that necessary: all 90 of its canvas tables carry a
 * `rowspan`, so the cell at index 2 of one row and index 2 of the next are routinely
 * different columns. Getting that wrong is how the first version of this measured a 0%
 * saving. Removing a spacer column can turn the row below it into one nothing spans into,
 * so the caller runs this to a fixed point.
 *
 * The column rule is what keeps the function safe on a data table. Dropping every empty
 * cell instead saves marginally more and buys it by shifting the cells after it one
 * column left, so a World Anvil stat block with one blank value would read its
 * neighbour's value. A table that is mostly empty by design keeps every column that
 * carries text anywhere and loses the ones that carry text nowhere: the geometry changes,
 * the reading does not, and no playbook rule reads table geometry (`docx.md`'s flattened
 * rows are the DOCX path, which never comes through here).
 *
 * A table holding a nested `<table>` is left entirely alone, because the cell regex above
 * deliberately declines to match a cell that contains another one and a half-read grid is
 * worse than none. */
function dropEmptyTableCells(html: string, budget: SlotBudget): string {
	if (!/<t[dh]\b/i.test(html)) return html;
	return replaceElements(html, 'table', (table) => {
		if (/<table\b/i.test(table.slice(table.indexOf('>') + 1))) return table;
		let current = table;
		// Three passes is one more than the deepest cascade the corpus produces (a spacer
		// column, then the row its `rowspan` was holding open), and a bound rather than a
		// `while` keeps a pathological table from costing unbounded work.
		for (let pass = 0; pass < 3; pass++) {
			const next = collapseEmptyTableSlots(current, budget);
			if (next === current) break;
			current = next;
		}
		return current;
	});
}

/** What a zip says it holds once unpacked, read off its central directory without inflating
 * anything. Zero for bytes that are no zip. */
export function declaredUnpackedBytes(data: Uint8Array): number {
	let total = 0;
	let entries = 0;
	try {
		unzipSync(data, {
			filter(file: UnzipFileInfo): boolean {
				// More entries than an import takes is a large piece of work, whatever they declare.
				if (++entries > DEFAULT_ARCHIVE_LIMITS.maxEntries) {
					total = Number.MAX_SAFE_INTEGER;
					throw new TooManyEntriesError('too many entries to count');
				}
				total += file.originalSize;
				return false;
			}
		});
	} catch {
		// Not a zip, or a broken one: whatever reads it refuses it in its own words.
	}
	return total;
}

/**
 * The real `SourceReader` implementation (issue #25). Fully in-memory by construction:
 * there is no real filesystem write anywhere in this class, so a path-traversal check
 * that somehow had a bug still cannot escape "a directory" because there is no directory
 * to escape - `read`/`list`/`readBinary` only ever resolve into this instance's own
 * `entries` map, built once at `open()` time from a validated entry list.
 */
export class ArchiveSourceReader implements SourceReader {
	/** SHA-256 of the raw archive bytes, for `import_job.artefact_sha256`. */
	readonly artefactSha256: string;
	/** `SourceReader.oneNoteEnvelopes`: how many of this upload's files were OneNote
	 * Single File Web Page envelopes that `expandOneNoteMhtml` turned into a page tree.
	 * Counted here because this is the only place that knows: by the time anything walks
	 * the entries, an expanded envelope and a real exported page tree look alike. */
	oneNoteEnvelopes = 0;
	/** `SourceReader.oneStoreNotebooks`: how many were OneNote's own binary `.one` or
	 * `.onepkg` files that `expandOneStore` turned into a page tree (issue #603). Separate
	 * from the count above rather than folded into it, because the two say opposite things
	 * about scope: an expanded `.mht` may be a whole notebook missing pages, and a `.onepkg`
	 * is a whole notebook that is missing none. This is the provenance field, and the only
	 * thing downstream that can tell the two readers' trees apart. */
	oneStoreNotebooks = 0;
	private readonly entries = new Map<string, StoredEntry>();
	private readonly limits: ArchiveLimits;

	/** What all the files of this upload may still cost to read. */
	private readonly budget: UploadBudget;
	/** The table slots each page was given when first read, so that it reads the same again. */
	private readonly slotsByPath = new Map<string, number>();
	/** Set by `open`: the archive may hold OneNote files whose pages are still to be made. */
	private packed = false;
	private unpacking: Promise<void> | undefined;

	private constructor(limits: ArchiveLimits, artefactSha256: string) {
		this.budget = new UploadBudget(limits.maxTotalUncompressedBytes);
		this.limits = limits;
		this.artefactSha256 = artefactSha256;
	}

	/**
	 * What the upload action actually calls (issue #591). An export is not always an
	 * archive: OneNote hands a GM one file, the PDF guide says "any PDF file, uploaded
	 * directly", and the upload form's own `accept` offers `.pdf`, `.docx`, `.md` and
	 * `.txt`. Before this existed the only path was `open`, so a single non-zip file was
	 * refused with "archive failed to parse: invalid zip data" and a single file that
	 * happened to be OPC (a `.docx`, an `.xps`) was unpacked into its own plumbing and
	 * routed to `generic`: a one-page DOCX reached the estimate screen as eleven
	 * documents of `word/styles.xml` and friends, with a Start button under it.
	 *
	 * So the decision is made on the bytes, not the extension: `sniffUpload` says whether
	 * this is an archive to walk or one document to hand a playbook, and an OPC package
	 * counts as a document rather than an archive even though it parses as a zip. A
	 * single document becomes a one-entry reader keyed by the upload's own file name,
	 * which is what makes every downstream caller work unchanged - `detectSource` sees
	 * one `.pdf` and routes to `pdf`, exactly as it does for a zip containing one.
	 *
	 * `fileName` is somebody else's string, so it goes through the same
	 * `normalizeEntryPath` a zip entry does, and its directory part is dropped: a browser
	 * only ever sends a leaf name, and honouring one would put an upload's own name in
	 * charge of where it lands in the reader's namespace. A name that survives none of
	 * that falls back to `upload`, because refusing an upload over its file name would be
	 * a worse failure than reading it under a dull one.
	 *
	 * **OneNote's Single File Web Page is the third case** (issue #592). It is one file and
	 * many documents: an envelope of quoted-printable HTML holding one to seventy pages, so
	 * treating it as one document would hand a playbook a whole notebook at once and break
	 * SPEC.md §6.1's "the unit of work is one document, never the whole world". So it is
	 * expanded here, into exactly the `<notebook>/<page>.htm` plus `<page>_files/` tree
	 * `onenote.md` already describes, and every caller downstream sees a folder tree it
	 * already knows how to walk. `mhtml.ts` has the whole account, including why that tree
	 * is flat. The MHTML caps come from this reader's own limits rather than a fourth set of
	 * numbers: a part count is an entry count, a part's decoded size is an entry's
	 * uncompressed size, and the total is the total.
	 */
	static openUpload(
		data: Uint8Array,
		fileName: string,
		limits: ArchiveLimits = DEFAULT_ARCHIVE_LIMITS
	): ArchiveSourceReader {
		if (data.byteLength > limits.maxArchiveBytes) {
			throw new ArchiveTooLargeError(
				`upload is ${data.byteLength} bytes, over the ${limits.maxArchiveBytes} byte limit`
			);
		}
		const { format } = sniffUpload(data, { unzip: unzipSync });
		if (format === 'zip') return ArchiveSourceReader.open(data, limits);

		const reader = new ArchiveSourceReader(limits, createHash('sha256').update(data).digest('hex'));
		const leaf = fileName.replace(/\\/g, '/').split('/').pop() ?? '';

		// **OneNote's own binary formats are the fourth case** (issue #603), and they behave
		// exactly like the third: one file, many documents, expanded here into the same
		// `onenote.md` tree so every caller downstream sees a folder tree it already knows.
		// The difference is that this tree has real parents in it, because [MS-ONESTORE]
		// records a `PageLevel` per page and the `.mht` envelope records nothing.
		if (format === 'onenote-mhtml' || format === 'onestore' || format === 'onepkg') {
			const nameless =
				format === 'onenote-mhtml'
					? 'notebook'
					: `notebook.${format === 'onepkg' ? 'onepkg' : 'one'}`;
			for (const entry of reader.expand(data, format, leaf === '' ? nameless : leaf)) {
				const path = normalizeEntryPath(entry.path);
				reader.entries.set(path, { path, content: entry.bytes });
			}
			reader.boundMarkup(reader.entries.values());
			return reader;
		}

		let path: string;
		try {
			path = normalizeEntryPath(leaf);
		} catch {
			path = 'upload';
		}
		reader.entries.set(path, { path, content: data });
		reader.boundMarkup(reader.entries.values());
		return reader;
	}

	static open(
		data: Uint8Array,
		limits: ArchiveLimits = DEFAULT_ARCHIVE_LIMITS
	): ArchiveSourceReader {
		if (data.byteLength > limits.maxArchiveBytes) {
			throw new ArchiveTooLargeError(
				`archive is ${data.byteLength} bytes, over the ${limits.maxArchiveBytes} byte limit`
			);
		}

		const artefactSha256 = createHash('sha256').update(data).digest('hex');
		const reader = new ArchiveSourceReader(limits, artefactSha256);

		let entryCount = 0;
		let cumulativePacked = 0;
		let unzipped: Record<string, Uint8Array>;
		try {
			unzipped = unzipSync(data, {
				filter(file: UnzipFileInfo): boolean {
					entryCount += 1;
					if (entryCount > limits.maxEntries) {
						throw new TooManyEntriesError(`archive has more than ${limits.maxEntries} entries`);
					}
					const isDirectory = file.name.endsWith('/');
					normalizeEntryPath(file.name);
					if (file.compression !== 0 && file.compression !== 8) {
						throw new UnsupportedCompressionError(
							`entry "${file.name}" uses unsupported compression method ${file.compression}`
						);
					}
					if (!isDirectory) {
						// Entries that share their bytes are each unpacked from them, so a small
						// archive could be read ten thousand times over.
						cumulativePacked += file.size;
						if (cumulativePacked > data.byteLength) {
							throw new ZipBombError('archive entries overlap');
						}
						// A stored entry is copied at the size it takes in the archive, whatever it declares.
						const unpacked = file.compression === 0 ? file.size : file.originalSize;
						if (unpacked > limits.maxEntryUncompressedBytes) {
							throw new ZipBombError(
								`entry "${file.name}" declares ${unpacked} uncompressed bytes, over ` +
									`the ${limits.maxEntryUncompressedBytes} byte per-entry limit`
							);
						}
						// Cumulative check: unzipSync inflates everything it does not filter out in one
						// synchronous call, so many entries that each pass the per-entry cap can still
						// exhaust memory - this is what actually bounds total decompressed size.
						if (!reader.budget.take('unpackedBytes', unpacked)) {
							throw new ZipBombError(
								`archive declares more than ${limits.maxTotalUncompressedBytes} total ` +
									'uncompressed bytes across its entries'
							);
						}
					}
					return !isDirectory;
				}
			});
		} catch (cause) {
			if (
				cause instanceof TooManyEntriesError ||
				cause instanceof PathTraversalError ||
				cause instanceof ZipBombError ||
				cause instanceof UnsupportedCompressionError
			) {
				throw cause;
			}
			throw new ArchiveParseError(
				`archive failed to parse: ${cause instanceof Error ? cause.message : String(cause)}`
			);
		}

		for (const [rawName, content] of Object.entries(unzipped)) {
			const path = normalizeEntryPath(rawName);
			reader.entries.set(path, { path, content });
		}
		reader.boundMarkup(reader.entries.values());
		reader.packed = true;
		return reader;
	}

	/** Makes the pages of the OneNote files an archive holds, once. Everything that looks at the
	 * entries waits for it: a parse takes long enough that other requests are let in between. */
	private unpack(): Promise<void> {
		this.unpacking ??= this.packed ? this.expandOneNoteEnvelopes() : Promise.resolve();
		return this.unpacking;
	}

	/**
	 * Replaces every entry that is one of OneNote's own single-file exports with the page
	 * tree it holds: a Single File Web Page (issue #592), or a `.one` section or `.onepkg`
	 * notebook (issue #603). `openUpload` does this for one uploaded on its own; this does
	 * it for one inside a zip, which is the shape the OneNote import guide actually tells a
	 * GM to produce ("on its own or zipped"), and without it that instruction would be a lie
	 * for these formats: the envelope is text, so a `generic` run would accept it as one
	 * document and spend credits reading a MIME header, and the binary ones would be refused
	 * outright.
	 *
	 * The expansion lands under the entry's own directory and a folder named after it, so
	 * `sections/Mondo.mht` becomes `sections/Mondo/<page>.htm` and two sections exported
	 * separately into one zip stay apart. Every copy counts against the same caps, since
	 * they are derived from this reader's own limits.
	 *
	 * A file that cannot be parsed is **left where it is** rather than dropped. For a `.mht`
	 * that never happens, because the sniff already proved it is one; for a binary section
	 * it can, since the sniff only reads a file GUID and the revision store behind it may
	 * still be truncated or a version this parser does not know. Leaving it means the upload
	 * still describes what the GM sent, and `documentsForPlaybook` skips it as an entry no
	 * playbook claims, rather than the whole upload failing over one bad section.
	 */
	private async expandOneNoteEnvelopes(): Promise<void> {
		const pages: StoredEntry[] = [];
		for (const entry of [...this.entries.values()]) {
			const { format } = sniffUpload(entry.content, { unzip: unzipSync });
			if (format !== 'onenote-mhtml' && format !== 'onestore' && format !== 'onepkg') continue;
			const slash = entry.path.lastIndexOf('/');
			const directory = slash === -1 ? '' : `${entry.path.slice(0, slash)}/`;
			const leaf = entry.path.slice(slash + 1);

			await yieldToOthers();
			let expanded: ExpandedEntry[];
			try {
				expanded = this.expand(entry.content, format, leaf);
			} catch (cause) {
				if (cause instanceof OneStoreParseError) continue;
				throw cause;
			}

			this.entries.delete(entry.path);
			for (const page of expanded) {
				const path = normalizeEntryPath(`${directory}${page.path}`);
				const made = { path, content: page.bytes };
				this.entries.set(path, made);
				pages.push(made);
				if (page.source) this.pageIds.set(path, page.source);
			}
		}
		this.boundMarkup(pages);
	}

	/** One of OneNote's own exports into its pages, spending from the upload's allowance. */
	private expand(
		content: Uint8Array,
		format: 'onenote-mhtml' | 'onestore' | 'onepkg',
		leaf: string
	): ExpandedEntry[] {
		if (!this.budget.take('oneNoteFiles', 1)) {
			throw new TooManyEntriesError('upload holds more OneNote files than can be read');
		}
		const maxTotalBytes = this.budget.left('unpackedBytes');
		let expanded: ExpandedEntry[];
		if (format === 'onenote-mhtml') {
			expanded = expandOneNoteMhtml(content, {
				notebookName: leaf,
				limits: {
					maxParts: this.limits.maxEntries,
					maxPartBytes: this.limits.maxEntryUncompressedBytes,
					maxTotalBytes
				},
				budget: this.budget
			});
			this.oneNoteEnvelopes += 1;
		} else {
			expanded = expandOneStore(content, {
				fileName: leaf,
				kind: format,
				limits: { maxTotalBytes, maxAttachmentBytes: this.limits.maxEntryUncompressedBytes },
				budget: this.budget
			});
			this.oneStoreNotebooks += 1;
		}
		const produced = expanded.reduce((sum, page) => sum + page.bytes.byteLength, 0);
		if (!this.budget.take('unpackedBytes', produced)) {
			throw new ZipBombError(
				`upload unpacks to more than ${this.limits.maxTotalUncompressedBytes} bytes`
			);
		}
		return expanded;
	}

	/** Refuses an upload holding more HTML and Word XML than can be read, a file at a time. */
	private boundMarkup(entries: Iterable<StoredEntry>): void {
		for (const entry of entries) {
			const path = entry.path.toLowerCase();
			if (path.endsWith('.htm') || path.endsWith('.html')) {
				const read = Math.min(
					entry.content.byteLength,
					this.limits.maxTextReadBytes * HTML_READ_FACTOR
				);
				if (!this.budget.take('markupBytes', read)) {
					throw new ZipBombError('upload holds more HTML than can be read');
				}
			} else if (path.endsWith('.docx')) {
				let markup: { bytes: number; tags: number };
				try {
					markup = docxMarkup(entry.content);
				} catch (cause) {
					if (cause instanceof DocxTooLargeError) throw cause;
					// Not a zip at all: reading it says so for that one document.
					continue;
				}
				if (
					!this.budget.take('markupBytes', markup.bytes * DOCX_MARKUP_WEIGHT) ||
					!this.budget.take('docxTags', markup.tags)
				) {
					throw new DocxTooLargeError('the documents unpack to more than can be read together');
				}
			}
		}
	}

	/** Every folder's own listing, built on first use: a walk asks once per folder, and reading
	 * every entry each time is quadratic in an archive of many folders. */
	private folders: Map<string, SourceEntry[]> | undefined;

	private index(): Map<string, SourceEntry[]> {
		const folders = new Map<string, Map<string, SourceEntry>>();
		for (const entry of this.entries.values()) {
			let parent = '';
			let folder = folders.get(parent) ?? new Map<string, SourceEntry>();
			folders.set(parent, folder);
			for (
				let slash = entry.path.indexOf('/');
				slash !== -1;
				slash = entry.path.indexOf('/', slash + 1)
			) {
				parent = entry.path.slice(0, slash);
				folder.set(parent, { path: parent, kind: 'directory' });
				folder = folders.get(parent) ?? new Map<string, SourceEntry>();
				folders.set(parent, folder);
			}
			folder.set(entry.path, {
				path: entry.path,
				kind: 'file',
				sizeBytes: entry.content.byteLength
			});
		}
		return new Map(
			Array.from(folders, ([path, listed]) => [
				path,
				[...listed.values()].sort((a, b) => a.path.localeCompare(b.path))
			])
		);
	}

	async list(path: string): Promise<SourceEntry[]> {
		await this.unpack();
		this.folders ??= this.index();
		return this.folders.get(path.replace(/\/+$/, '')) ?? [];
	}

	/** OneNote's page ids, by the path each page was expanded to. */
	private readonly pageIds = new Map<string, SourceId>();
	private idsRead: Map<string, SourceId> | undefined;

	/** An id two files claim is marked `shared`: both are then known by their paths. */
	sourceIds(): ReadonlyMap<string, SourceId> {
		if (this.idsRead) return this.idsRead;
		const found = [...this.pageIds];
		for (const entry of this.entries.values()) {
			// A World Anvil export keeps each article in `json/`, under its own id.
			if (!/^json\/[^/]+\.json$/i.test(entry.path)) continue;
			if (entry.content.byteLength > this.limits.maxTextReadBytes) continue;
			let article: unknown;
			try {
				article = JSON.parse(decodeEntryText(entry.content).content);
			} catch {
				continue;
			}
			if (typeof article !== 'object' || article === null) continue;
			if (!('id' in article) || !('title' in article)) continue;
			if (typeof article.id !== 'string' || typeof article.title !== 'string') continue;
			found.push([entry.path, { id: `article:${article.id}`, name: article.title }]);
		}
		const claims = new Map<string, number>();
		for (const [, { id }] of found) claims.set(id, (claims.get(id) ?? 0) + 1);
		this.idsRead = new Map(
			found.map(([path, source]) => [
				path,
				claims.get(source.id) === 1 ? source : { ...source, shared: true }
			])
		);
		return this.idsRead;
	}

	private kankaRead: KankaExport | null | undefined;

	/** Reads the records of a Kanka export, one a step. */
	private *readKanka(): Generator<void, KankaExport | null> {
		let total = 0;
		let oversize: string | undefined;
		const found = yield* KankaExport.reading(this.entries.keys(), (path) => {
			// Whole or not at all: a record cut short is not JSON.
			const { content } = this.entries.get(path)!;
			if (
				content.byteLength > MAX_KANKA_RECORD_BYTES ||
				total + content.byteLength > MAX_KANKA_BYTES
			) {
				if (KANKA_RECORD_PATH.test(path)) oversize = path;
				return null;
			}
			total += content.byteLength;
			return decodeEntryText(content).content;
		});
		// An export that would lose an entry without a word is refused instead.
		if (found && oversize !== undefined) {
			throw new KankaTooLargeError(`"${oversize}" is past what the entries may hold`);
		}
		return found;
	}

	kanka(): KankaExport | null {
		if (this.kankaRead === undefined) {
			const steps = this.readKanka();
			let step = steps.next();
			while (!step.done) step = steps.next();
			this.kankaRead = step.value;
		}
		return this.kankaRead;
	}

	private preparing: Promise<void> | undefined;

	prepare(): Promise<void> {
		this.preparing ??= this.unpack().then(() => this.prepareKanka());
		return this.preparing;
	}

	private async prepareKanka(): Promise<void> {
		if (this.kankaRead !== undefined) return;
		const steps = this.readKanka();
		let step = steps.next();
		while (!step.done) {
			await yieldToOthers();
			step = steps.next();
		}
		this.kankaRead = step.value;
		for (const _ of step.value?.rendering() ?? []) await yieldToOthers();
	}

	async read(path: string): Promise<SourceReadResult> {
		await this.unpack();
		await yieldToOthers();
		const entry = this.entries.get(path);
		if (!entry) throw new SourceNotFoundError(path);

		if (path.toLowerCase().endsWith('.json')) {
			await this.prepare();
			const rendered = this.kanka()?.document(path);
			if (rendered) return truncateExtractedText(rendered.text, this.limits.maxTextReadBytes);
		}

		if (path.toLowerCase().endsWith('.pdf')) {
			let extraction: PdfTextExtraction;
			try {
				extraction = await extractPdfText(entry.content);
			} catch (cause) {
				throw new ArchiveEntryExtractionError(path, 'PDF', cause);
			}
			const read = truncateExtractedText(extraction.text, this.limits.maxTextReadBytes);
			let readable = 0;
			let scanned = 0;
			for (const page of extraction.pageTexts) {
				if (page.trim()) readable += page.length;
				else scanned += 1;
			}
			return {
				...read,
				pdf: { textChars: Math.min(readable, read.content.length), scannedPages: scanned }
			};
		}

		if (path.toLowerCase().endsWith('.docx')) {
			let extraction: DocxTextExtraction;
			try {
				extraction = await extractDocxText(entry.content);
			} catch (cause) {
				throw new ArchiveEntryExtractionError(path, 'DOCX', cause);
			}
			return truncateExtractedText(extraction.text, this.limits.maxTextReadBytes);
		}

		if (path.toLowerCase().endsWith('.htm') || path.toLowerCase().endsWith('.html')) {
			const source = decodeEntryText(
				entry.content,
				this.limits.maxTextReadBytes * HTML_READ_FACTOR
			);
			const stripped = this.stripPage(path, source.content);
			const read = truncateExtractedText(stripped, this.limits.maxTextReadBytes);
			return { content: read.content, truncated: read.truncated || source.truncated };
		}

		return decodeEntryText(entry.content, this.limits.maxTextReadBytes);
	}

	/** A page's presentation stripped, its tables laid out within the upload's allowance. */
	private stripPage(path: string, html: string): string {
		const spent = this.slotsByPath.get(path);
		const allowed = spent ?? Math.min(MAX_TABLE_SLOTS, this.budget.left('tableSlots'));
		const budget = { slots: allowed };
		const stripped = stripHtmlPresentationNoise(html, budget);
		if (spent === undefined) {
			this.budget.take('tableSlots', allowed - budget.slots);
			this.slotsByPath.set(path, allowed - budget.slots);
		}
		return stripped;
	}

	async readBinary(path: string): Promise<BinaryAsset> {
		await this.unpack();
		const content = this.entries.get(path)?.content ?? this.insideDocument(path);
		if (!content) throw new SourceNotFoundError(path);
		return { mimeType: guessMimeType(path), base64: Buffer.from(content).toString('base64') };
	}

	/** The pictures inflated already, which are not charged to the allowance again. */
	private readonly inflated = new Set<string>();

	/** A picture a Word document holds, by the path `picturesInside` gave it; inflated alone,
	 * only when no larger than an image may be, and out of the upload's allowance (LOR-1971). */
	private insideDocument(path: string): Uint8Array | undefined {
		const at = path.toLowerCase().indexOf('.docx/word/media/');
		if (at === -1) return undefined;
		const document = this.entries.get(path.slice(0, at + '.docx'.length));
		if (!document) return undefined;
		const member = path.slice(at + '.docx/'.length);
		const max = this.limits.maxRenderedBytes;
		const { budget, inflated } = this;
		return unzipSync(document.content, {
			filter(file: UnzipFileInfo): boolean {
				if (file.name !== member) return false;
				if (file.originalSize > max) {
					throw new ImageTooLargeError(path, file.originalSize, max);
				}
				if (!inflated.has(path)) {
					if (!budget.take('unpackedBytes', file.originalSize)) {
						throw new ImageTooLargeError(path, file.originalSize, budget.left('unpackedBytes'));
					}
					inflated.add(path);
				}
				return true;
			}
		})[member];
	}

	/** Lists a Word document's pictures off its directory, inflating none, and says whether a
	 * PDF holds any: an image is a stream of its own, so its dictionary is never compressed. */
	async picturesInside(path: string): Promise<{ files: string[]; unkept: boolean }> {
		await this.unpack();
		await yieldToOthers();
		const entry = this.entries.get(path);
		if (!entry) throw new SourceNotFoundError(path);
		const files: string[] = [];
		if (path.toLowerCase().endsWith('.docx')) {
			try {
				unzipSync(entry.content, {
					filter(file: UnzipFileInfo): boolean {
						if (files.length < MAX_PICTURES_INSIDE && /^word\/media\/[^/]+$/.test(file.name)) {
							files.push(`${path}/${file.name}`);
						}
						return false;
					}
				});
			} catch {
				// Not a zip at all: reading the document says so.
			}
			return { files, unkept: false };
		}
		if (!path.toLowerCase().endsWith('.pdf')) return { files, unkept: false };
		const bytes = Buffer.from(
			entry.content.buffer,
			entry.content.byteOffset,
			entry.content.byteLength
		);
		return {
			files,
			unkept: bytes.includes('/Subtype/Image') || bytes.includes('/Subtype /Image')
		};
	}

	async printedOverManySections(path: string): Promise<boolean> {
		await this.unpack();
		const entry = this.entries.get(path);
		if (!entry) throw new SourceNotFoundError(path);
		return printedNotebookCoversManySections(entry.content);
	}

	/** `SourceReader.sniffEntry` against this entry's own stored bytes, with the zip
	 * discrimination wired in so an OPC package inside an upload is named (`docx`, `xps`)
	 * rather than reported as a nested archive. Reads no more than `sniffUpload` does. */
	async sniffEntry(path: string): Promise<UploadSniff> {
		await this.unpack();
		await yieldToOthers();
		const entry = this.entries.get(path);
		if (!entry) throw new SourceNotFoundError(path);
		return sniffUpload(entry.content, { unzip: unzipSync });
	}

	/** Renders one page of a `.pdf` entry through `renderPdfPage` (issue #39), then checks
	 * the *rendered* page's pixel count and byte size against `maxRenderedPixels`/
	 * `maxRenderedBytes` before handing it back - `pdf.ts`'s own render-resolution
	 * constants already keep a normal page well inside these, but this boundary checks the
	 * actual output rather than trusting that. `pdf.ts`'s `openDocument` copies `bytes`
	 * before handing it to `pdfjs-dist` (which detaches whatever `Uint8Array` it is given),
	 * so passing `entry.content` here never invalidates it for a later `read`/`renderPage`
	 * call on the same entry. */
	async renderPage(path: string, page: number): Promise<RenderedPage> {
		await this.unpack();
		const entry = this.entries.get(path);
		if (!entry) throw new SourceNotFoundError(path);
		if (!path.toLowerCase().endsWith('.pdf')) {
			throw new ArchiveEntryExtractionError(
				path,
				'PDF',
				new Error('page rendering is only supported for .pdf entries')
			);
		}

		let rendered: RenderedPage;
		try {
			rendered = await renderPdfPage(entry.content, page);
		} catch (cause) {
			throw new ArchiveEntryExtractionError(path, 'PDF', cause);
		}

		const pixelCount = rendered.width * rendered.height;
		if (pixelCount > this.limits.maxRenderedPixels) {
			throw new ImageDimensionsTooLargeError(
				path,
				rendered.width,
				rendered.height,
				this.limits.maxRenderedPixels
			);
		}
		const byteLength = Buffer.from(rendered.base64, 'base64').byteLength;
		if (byteLength > this.limits.maxRenderedBytes) {
			throw new ImageTooLargeError(path, byteLength, this.limits.maxRenderedBytes);
		}
		return rendered;
	}

	/** SHA-256 of one entry's raw bytes - the per-document content hash SPEC.md §6.4 uses
	 * to decide a re-import is a no-op (`entity_source_ref.content_hash`). Distinct from
	 * `artefactSha256`, which hashes the whole archive. */
	contentHashOf(path: string): string {
		const entry = this.entries.get(path);
		if (!entry) throw new SourceNotFoundError(path);
		return createHash('sha256').update(entry.content).digest('hex');
	}
}
