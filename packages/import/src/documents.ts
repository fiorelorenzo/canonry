/**
 * Which documents of an export a playbook reads: pure archive introspection, this is what
 * "214 documents" on the estimate card comes from. Here rather than in the app so that the
 * bench's `import` suite enumerates what an upload would.
 */
import type { JobDocument } from './driver.js';
import type { SourceReader } from './sources.js';
import { isUnreadableUploadFormat } from './upload-format.js';

/** Every file of an export, as paths from its root. */
export async function walkAllPaths(reader: SourceReader, prefix = ''): Promise<string[]> {
	const entries = await reader.list(prefix);
	const out: string[] = [];
	for (const entry of entries) {
		if (entry.kind === 'file') out.push(entry.path);
		else out.push(...(await walkAllPaths(reader, entry.path)));
	}
	return out;
}

const TEXT_SNIFF_SAMPLE_CHARS = 8000;
const MAX_REPLACEMENT_CHAR_SHARE = 0.1;

/** Issue #305: how "is this text or is it binary" is decided for a generic upload, and
 * deliberately not by an extension list in either direction. An allowlist of extensions
 * is the bug this issue is about; a denylist of known-binary extensions is the same
 * closed list seen in a mirror, skipping `.mp4` while still handing a `.heic` or a
 * `.sqlite` to a text model. So the decision is made on the bytes, read through the same
 * `SourceReader.read` the playbook's own `source_read` will call, and the heuristic is
 * Git's rather than a new one: a NUL character anywhere in the sampled prefix means
 * binary (no encoding this reader decodes produces one from real text), and so does a
 * prefix that decoded mostly to U+FFFD, which is what a JPEG or a zip looks like after
 * `Buffer.toString('utf8')`. A latin-1 text file trips neither, since a handful of
 * accented bytes is far under the share below.
 *
 * `read` is also what applies packages/import's own size cap (`maxTextReadBytes`), so
 * the sample is bounded by that and this adds no second limit of its own. A `read` that
 * throws is not a document either, which is the point rather than an accident: a
 * truncated `.pdf` raises `ArchiveEntryExtractionError`, and a file the deterministic
 * reader cannot turn into text is exactly what this excludes.
 *
 * Two narrowings worth naming because they are behaviour, not implementation. A UTF-16
 * text file is full of NUL characters once decoded as UTF-8, so it is skipped here
 * rather than enumerated as the mojibake it used to be; issue #311 tracks teaching the
 * reader to honour a byte order mark, after which such a file passes this check on its
 * own. And a PDF with no text layer extracts to nothing, so a scanned PDF sitting in a
 * mixed folder is skipped rather than enumerated as an empty document; uploaded on its
 * own it detects as `pdf`, whose playbook renders each page as an image. The generic
 * import guide says both.
 *
 * Issue #591 adds one more thing that is text and still not a document: a file whose own
 * bytes are a format nobody wrote a reader for. OneNote's Single File Web Page is the
 * measured case - a MIME envelope full of quoted-printable HTML passes every check above,
 * so it used to become exactly one `generic` document and a real job, and a live run
 * against the corpus's 3.3KB page spent 0.3581 credits proposing an entity whose body was
 * the string `MIME-Version: 1.0`. Sniffing the bytes here rather than trusting the name is
 * also what stops the same file slipping in renamed.
 *
 * The sniff is deliberately only on this path and not on the `obsidian`/`onenote`
 * branches below, which filter by extension and read nothing at all: this branch already
 * reads every candidate in full, so one more look at its prefix is proportionate, while
 * adding a read per note to a two thousand note vault's estimate would not be. */
async function readsAsText(reader: SourceReader, path: string): Promise<boolean> {
	let content: string;
	try {
		({ content } = await reader.read(path));
	} catch {
		return false;
	}
	if (isUnreadableUploadFormat((await reader.sniffEntry(path)).format)) return false;
	// An empty or whitespace-only file can produce nothing and would still cost a
	// document's credits, so it is not a document.
	if (content.trim().length === 0) return false;

	const sample =
		content.length > TEXT_SNIFF_SAMPLE_CHARS ? content.slice(0, TEXT_SNIFF_SAMPLE_CHARS) : content;
	let replacements = 0;
	for (let i = 0; i < sample.length; i += 1) {
		const code = sample.charCodeAt(i);
		if (code === 0) return false;
		if (code === 0xfffd) replacements += 1;
	}
	return replacements / sample.length <= MAX_REPLACEMENT_CHAR_SHARE;
}

export async function documentsForPlaybook(
	playbookId: string,
	reader: SourceReader
): Promise<JobDocument[]> {
	const paths = (await walkAllPaths(reader)).filter((p) => !p.startsWith('__MACOSX/'));

	if (playbookId === 'kanka') {
		const jsonPaths = paths.filter((p) => p.toLowerCase().endsWith('.json'));
		const docs: JobDocument[] = [];
		for (const p of jsonPaths) {
			try {
				const { content } = await reader.read(p);
				const parsed: unknown = JSON.parse(content);
				if (
					Array.isArray(parsed) &&
					parsed.some((r) => r && typeof r === 'object' && 'entity_type' in r)
				) {
					docs.push({ id: `doc-${docs.length + 1}`, sourcePath: p });
				}
			} catch {
				// Not a Kanka per-type JSON file (e.g. a stray non-export json) - skip it.
			}
		}
		return docs;
	}

	if (playbookId === 'obsidian') {
		return paths
			.filter((p) => !p.toLowerCase().split('/').includes('.obsidian'))
			.filter((p) => /\.(md|txt)$/i.test(p))
			.map((p, i) => ({ id: `doc-${i + 1}`, sourcePath: p }));
	}

	if (playbookId === 'generic') {
		// Issue #305: what "a document" means for an upload nothing else recognised. Every
		// file in the archive, at any depth, whose bytes this reader can hand back as text.
		// This branch used to share obsidian's `.md`/`.txt` filter, which is why the HTML,
		// RTF and CSV uploads the generic guide names enumerated zero documents and the job
		// finished having proposed nothing, with nothing saying why.
		//
		// Wider than it looks in three ways. A `.pdf` or `.docx` sitting in a mixed folder
		// is a document here, because `ArchiveSourceReader.read` runs the real pdfjs/mammoth
		// extraction for those and they do read as text. A file with no extension at all is
		// a document if its bytes are text. And depth is not bounded, so a nested export
		// enumerates all of it rather than only its top level: the guide promises "a folder
		// of mixed files", and real exports nest.
		//
		// Narrower than it looks in three ways: a hidden file or folder is skipped, a binary
		// file is skipped (`readsAsText` above has the whole account of how that is decided),
		// and an empty file is skipped.
		//
		// No file-count limit of its own, on purpose. `ArchiveSourceReader` (issue #25)
		// already bounds the entry count, each read's size and the total unpacked size, the
		// estimate screen shows the GM the document count and its cost before anything is
		// spent, and `createImportJobWithinQuota` refuses a job over the plan's document quota.
		// A limit here would only be a fourth number to disagree with those three.
		const docs: JobDocument[] = [];
		for (const p of paths) {
			// A dotted path segment is an application's own bookkeeping rather than a document
			// a GM wrote: `.obsidian/`, a `.git/` directory, a `.DS_Store`, a `.gitignore`.
			// Checked on every segment and not only the file name, so a hidden directory is
			// skipped whole instead of walked into.
			if (p.split('/').some((segment) => segment.startsWith('.'))) continue;
			if (!(await readsAsText(reader, p))) continue;
			docs.push({ id: `doc-${docs.length + 1}`, sourcePath: p });
		}
		return docs;
	}

	if (playbookId === 'world-anvil') {
		const jsonPaths = paths.filter(
			(p) => p.toLowerCase().startsWith('json/') && p.toLowerCase().endsWith('.json')
		);
		return jsonPaths.map((p, i) => ({ id: `doc-${i + 1}`, sourcePath: p }));
	}

	if (playbookId === 'onenote') {
		// Each exported page is its own document (onenote.md's Inputs section: "you are
		// bound to exactly one page"). A "<page>_files" folder holds only that page's own
		// embedded attachments, never another page, so filtering to .htm/.html already
		// excludes it - the extra segment check is belt and suspenders, the same
		// distinction onenote.md itself draws for the model.
		return paths
			.filter((p) => /\.html?$/i.test(p))
			.filter((p) => !p.split('/').some((segment) => segment.endsWith('_files')))
			.map((p, i) => ({ id: `doc-${i + 1}`, sourcePath: p }));
	}

	// pdf / docx: one document per matching file. ArchiveSourceReader.read() already runs
	// the real, deterministic text extraction (pdfjs-dist / mammoth) for these - the model
	// only enters the picture for a *scanned* page (SPEC.md §6.6's page_image path), which
	// this issue's fake driver does not attempt.
	const ext = playbookId === 'pdf' ? '.pdf' : '.docx';
	return paths
		.filter((p) => p.toLowerCase().endsWith(ext))
		.map((p, i) => ({ id: `doc-${i + 1}`, sourcePath: p }));
}
