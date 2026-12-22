/**
 * Issue #108: onboarding that ends in a first accepted proposal. Decision D7 = A
 * (docs/design/DECISIONS.md): import first, with a real pre-indexed-universe fallback for a
 * GM with nothing to import. This file is the server-side plumbing shared by
 * apps/web/src/routes/onboarding/**:
 *
 * - universe creation (there was no creation UI anywhere before this issue);
 * - D1 (decision "C, detect then confirm"): sniffing an uploaded export's shape;
 * - D2 (decision "B, live feed of proposals"): an estimate before spending, then a real
 *   import job whose proposals stream in while it still runs;
 * - the driver seam packages/import documents in driver.ts: "nothing outside this
 *   package knows which driver runs behind startJob/cancel". Production wiring uses the
 *   real GatewayDriver, exactly like packages/copilot, packages/indexing and
 *   packages/warm now can (@canonry/ai's createLanguageModel, the composition root that
 *   was missing until this wave). This box has no AI_GATEWAY_* credentials, so
 *   DeterministicExtractionDriver below stands in for a live model, and every place that
 *   matters says so.
 *
 * SPEC.md §14's second metric, "time from import to first accepted proposal", needs no
 * new columns: import_job.created_at/started_at and proposal.decided_at (set by
 * @canonry/db's acceptProposal) are already the rows that answer it, and
 * packages/db/src/queries/metrics.ts's importsToFirstAcceptedProposal already reads them.
 */
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { env } from '#lib/server/runtime-env.ts';
import { readParsedNote } from '#lib/server/parsed-note.ts';
import { importRoot } from '#lib/server/stored-uploads.ts';

import {
	admitAndCreateImportJob,
	ArchiveSourceReader,
	bandedSimilarity,
	DbModelSelector,
	DEFAULT_ARCHIVE_LIMITS,
	EMBEDDING_MATCH_THRESHOLDS,
	estimateImportJob,
	GatewayDriver,
	ImportJobRunner,
	ImportQuotaExceededError,
	InMemoryImageStore,
	isOneNoteHtml,
	isUnreadableUploadFormat,
	loadBuiltinPlaybook,
	MATCH_THRESHOLDS,
	printedNotebookCoversManySections,
	type BandedSimilarity,
	type EntityProposalPayload,
	type GatewayWrapper,
	type ImportDriver,
	type ImportJob as DriverImportJob,
	type ImportModelPurpose,
	type JobDocument,
	type JobEvent,
	type ModelSelector,
	type RelationProposalPayload,
	type RunImportJobParams,
	type SourceReader,
	type UnreadableUploadFormat,
	budgetCreditsForEstimate,
	deriveJobBudget,
	estimateAveragesForPlaybook as estimateAveragesFor
} from '@canonry/import';
import { createGatewayEmbedder, embeddingDimensionsFor, type Embedder } from '@canonry/indexing';
import {
	createEmbeddingModel,
	createLanguageModel,
	readGatewayCredentials,
	resolveModel,
	type ResolvedModel
} from '@canonry/ai';
import { detectLanguage, stripMentionSyntax, type Locale } from '@canonry/lang';
import type { DetectedDetail, DetectedNotice } from '#lib/i18n/index.ts';
import type { OutcomeNotePayload } from '@canonry/import/outcome-note';
import { eq, ImportLeaseLostError, settleImportJob, type Db } from '@canonry/db';
import { importJob, proposal, proposalPlan, universe } from '@canonry/db/schema';
import type { ShippedEntityKind } from '@canonry/db/schema';

export {
	loadBuiltinPlaybook,
	estimateImportJob,
	admitAndCreateImportJob,
	ImportQuotaExceededError
};

// ---------------------------------------------------------------------------------------
// Universe creation (issue #108's other half: there is no creation UI anywhere yet).
// ---------------------------------------------------------------------------------------

export class UniverseNameRequiredError extends Error {
	constructor() {
		super('a universe needs a name');
		this.name = 'UniverseNameRequiredError';
	}
}

function slugifyUniverseName(name: string): string {
	const base = name
		.normalize('NFKD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
	return base.length > 0 ? base : 'universe';
}

/** drizzle-orm wraps postgres.js's own error as `.cause` on the DrizzleQueryError it
 * throws (packages/db's warm.ts and supersede.ts check the same shape) - the SQLSTATE
 * lives on `err.cause.code`, not `err.code` itself, which this previously checked and
 * which is never present on the wrapper, so a real collision fell straight through to a
 * 500 rather than ever retrying. Fixed as part of #153 verification: 23505 is
 * unique_violation. `universe_slug_key` is now a global unique index on slug alone
 * (decision J1, issue #153), so this races two different accounts picking the same name
 * at once as well as the same account twice - cheap to retry either way rather than
 * worth a transaction-level lock. */
function isUniqueSlugViolation(err: unknown): boolean {
	if (typeof err !== 'object' || err === null || !('cause' in err)) return false;
	const cause = err.cause;
	if (typeof cause !== 'object' || cause === null || !('code' in cause)) return false;
	return cause.code === '23505';
}

export interface CreateUniverseInput {
	userId: string;
	name: string;
	kind: 'homebrew' | 'derived';
	baseUniverseId?: string | null;
}

export type UniverseRow = typeof universe.$inferSelect;

/** Inserts a new universe row, retrying with a numeric suffix on a slug collision.
 * `universe.slug` is globally unique (decision J1, issue #153: a world's URL carries no
 * owner), so the collision this retries against may be a different account's universe,
 * not just this one's own past creations - the mechanism does not change, only how wide
 * the index it races against is. `kind: 'derived'` requires `baseUniverseId` - the
 * schema's own check constraint (`universe_derived_has_base`) enforces that regardless,
 * this just fails with the same UniverseNameRequiredError-adjacent honesty rather than a
 * raw constraint error. */
export async function createOnboardingUniverse(
	database: Db,
	input: CreateUniverseInput
): Promise<UniverseRow> {
	const trimmedName = input.name.trim();
	if (trimmedName.length === 0) throw new UniverseNameRequiredError();
	const base = slugifyUniverseName(trimmedName);

	for (let attempt = 0; attempt < 25; attempt++) {
		const slug = attempt === 0 ? base : `${base}-${attempt + 1}`;
		try {
			const [row] = await database
				.insert(universe)
				.values({
					ownerUserId: input.userId,
					name: trimmedName,
					slug,
					kind: input.kind,
					baseUniverseId: input.kind === 'derived' ? (input.baseUniverseId ?? null) : null
				})
				.returning();

			if (!row) throw new Error('createOnboardingUniverse: insert returned no row');
			return row;
		} catch (err) {
			if (isUniqueSlugViolation(err)) continue;
			throw err;
		}
	}
	throw new Error(`createOnboardingUniverse: could not find a free slug for "${trimmedName}"`);
}

/** D7 option B, "the pre-indexed universe path as a real fallback": the real indexed
 * catalogue SPEC.md §7 describes (issues #57-#59) does not exist yet in this codebase -
 * seed-fixture.ts's own comment on the "forgotten-realms" row says it "stands in for the
 * official pre-indexed universe... until then a derived universe still needs a base to
 * point at". There is no schema flag marking a universe as a valid base (that catalogue
 * is out of this issue's scope), so this resolves one fixed, documented slug rather than
 * guessing at a query over other accounts' private universes. Returns null rather than
 * throwing when it is absent (a fresh, unseeded database), so the fallback option simply
 * does not render instead of crashing the choice screen. */
const PRE_INDEXED_BASE_SLUG = env.PRE_INDEXED_BASE_UNIVERSE_SLUG || 'forgotten-realms';

export async function findPreIndexedBaseUniverse(database: Db): Promise<UniverseRow | null> {
	const [row] = await database
		.select()
		.from(universe)
		.where(eq(universe.slug, PRE_INDEXED_BASE_SLUG))
		.limit(1);
	return row ?? null;
}

// ---------------------------------------------------------------------------------------
// Uploaded artefact storage, under `importRoot()` (`stored-uploads.ts`, which also deletes it).
// ---------------------------------------------------------------------------------------

export interface StoredUpload {
	tempId: string;
	bytes: number;
}

/** Where an uploaded artefact lives on disk, keyed by the id storeUpload returned - the
 * name stays "temp" in the sense that nothing renames it once a real import_job claims
 * it, `import_job.artefact_path` just points straight at it. Exported: storeUpload and
 * every route that re-opens an upload for detection or for the real run need the same
 * path for the same id. */
export function tempUploadPath(tempId: string): string {
	return path.join(importRoot(), `${tempId}.upload`);
}

/** The upload's own file name, stored beside its bytes (issue #591). A single-file upload
 * is opened as a one-entry reader keyed by that name, so the name decides which playbook
 * `detectSource` picks and which documents `documentsForPlaybook` enumerates - which means
 * it has to be the same name on the confirm and start steps as it was on the detect step.
 * It travels through the form too, for the summary line the confirm screen shows, but that
 * copy is a display string a client can edit; this one is what re-opening reads, so the
 * three steps cannot disagree about what was uploaded. */
function tempUploadNamePath(tempId: string): string {
	return path.join(importRoot(), `${tempId}.name`);
}

/** The account an upload belongs to, stored beside its bytes like its name (LOR-1685): the
 * id comes back through a form field, so knowing it must not be enough to read the file. */
function tempUploadOwnerPath(tempId: string): string {
	return path.join(importRoot(), `${tempId}.owner`);
}

/** Removes an upload and the files kept beside it. A path outside the upload folder is not one
 * of ours, and is left alone. */
export async function removeUpload(artefactPath: string): Promise<void> {
	if (path.dirname(artefactPath) !== importRoot() || !artefactPath.endsWith('.upload')) return;
	const base = artefactPath.slice(0, -'.upload'.length);
	await Promise.all(
		['.upload', '.name', '.owner'].map((suffix) => rm(`${base}${suffix}`, { force: true }))
	);
}

/** An upload id is one of `storeUpload`'s own, so it has to look like one before it names a
 * file. */
const UPLOAD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Stores an uploaded file's raw bytes under a temp name before an import_job row (and
 * therefore a real id) exists - D1's confirm step needs to re-open the same archive after
 * the detect step without asking the GM to upload twice. */
export async function storeUpload(
	bytes: Uint8Array,
	fileName: string,
	ownerId: string
): Promise<StoredUpload> {
	const root = importRoot();
	await mkdir(root, { recursive: true });
	const tempId = randomUUID();
	await writeFile(tempUploadOwnerPath(tempId), ownerId, 'utf8');
	await writeFile(tempUploadPath(tempId), bytes);
	await writeFile(tempUploadNamePath(tempId), fileName, 'utf8');
	return { tempId, bytes: bytes.byteLength };
}

/** A file's bytes as the readers want them, a `Uint8Array` over the buffer it was read into:
 * copying it would double what a large upload holds. */
const bytesOf = (file: Buffer) => new Uint8Array(file.buffer, file.byteOffset, file.byteLength);

/** Re-opens a stored upload for the account that made it, the same way the upload action
 * opened it, name included. Null for an id that is not one, an upload that is gone or swept
 * (LOR-1702), and somebody else's alike: the answer says nothing about which.
 * A stored upload with no name file beside it opens under a dull name rather than failing,
 * which for an archive changes nothing, since the name is only used for a single document. */
export async function openStoredUpload(
	tempId: string,
	ownerId: string
): Promise<{ bytes: Uint8Array; reader: ArchiveSourceReader } | null> {
	if (!UPLOAD_ID.test(tempId)) return null;
	const owner = await readFile(tempUploadOwnerPath(tempId), 'utf8').catch(() => null);
	if (owner !== ownerId) return null;
	const stored = await readFile(tempUploadPath(tempId)).catch((err: NodeJS.ErrnoException) => {
		if (err.code === 'ENOENT') return null;
		throw err;
	});
	if (!stored) return null;
	const bytes = bytesOf(stored);
	const fileName = await readFile(tempUploadNamePath(tempId), 'utf8').catch(() => 'upload');
	return { bytes, reader: ArchiveSourceReader.openUpload(bytes, fileName, DEFAULT_ARCHIVE_LIMITS) };
}

// ---------------------------------------------------------------------------------------
// D1 = C, "detect then confirm": sniffs an uploaded archive's shape. Pure archive
// introspection, no model involved - the same "unpack, walk it" side of SPEC.md §6.1's
// envelope table the real ArchiveSourceReader already lives on.
// ---------------------------------------------------------------------------------------

export const KNOWN_PLAYBOOK_IDS = [
	'obsidian',
	'kanka',
	'world-anvil',
	'onenote',
	'pdf',
	'docx',
	'generic'
] as const;
export type KnownPlaybookId = (typeof KNOWN_PLAYBOOK_IDS)[number];

export const PLAYBOOK_LABELS: Record<KnownPlaybookId, string> = {
	obsidian: 'Obsidian',
	kanka: 'Kanka',
	'world-anvil': 'World Anvil',
	onenote: 'OneNote',
	pdf: 'PDF',
	docx: 'DOCX',
	generic: 'Something else'
};

/** Which playbooks DeterministicExtractionDriver can run without a model - see that class's
 * own doc comment. These go on when a world's generation is off; the others say so, and on a
 * deployment with no model they say that, rather than running to zero proposals. */
export const FAKE_DRIVER_SUPPORTED_PLAYBOOKS: ReadonlySet<KnownPlaybookId> = new Set([
	'obsidian',
	'kanka',
	'generic'
]);

export interface DetectedSource {
	playbookId: KnownPlaybookId;
	confident: boolean;
	detail: DetectedDetail;
	/** What the upload is readable as, but not as the thing the GM thinks they exported.
	 * Empty for most uploads, and a list rather than one value because a printed notebook
	 * can be two things at once: one long document instead of a hierarchy, and a scope that
	 * left pages behind.
	 *
	 * `printed-notebook` (issue #591) is a PDF whose own info dictionary says OneNote
	 * printed it, so the notebook's hierarchy is not in it. Never for a DOCX, because
	 * OneNote's DOCX export goes through Word and leaves no provenance to read
	 * (`hasOneNotePdfProducer`'s own comment has the measurement).
	 *
	 * `printed-many-sections` and `onenote-scope-unknown` (issue #604) are about scope:
	 * OneNote's whole-notebook export drops pages that its section-scope export keeps, and
	 * the file imports cleanly either way, so the confirm screen is the last place a GM can
	 * be told before they spend credits on a partial export. Which of the two applies is
	 * decided by what the file actually carries, and the two cases are genuinely different:
	 * a print records its section in every page footer, and a Single File Web Page records
	 * nothing about scope at all. */
	notices: DetectedNotice[];
}

/**
 * An upload we recognise and have no reader for (issue #591). SPEC.md §15's "no opaque
 * credits" and guardrail 5 both say the same thing here: a job that cannot succeed must
 * not charge, so this is checked in the upload action, before a `tempId` exists and
 * therefore before anything downstream can create an `import_job` row at all.
 *
 * It refuses only an upload that is *nothing but* formats with no reader: a single file
 * that is one of them, or an archive whose every file is. That is the case that matters,
 * because it is what a GM produces when they zip the `.one` OneNote gave them, and it
 * leaves a real export carrying one stray unreadable file importable minus that file,
 * which `readsAsText` already skips. `path` is the first offending file, which the copy
 * names so the GM can see what it read rather than being told their upload was empty.
 */
export interface UploadRefusal {
	format: UnreadableUploadFormat;
	path: string;
}

export async function refuseUnreadableUpload(reader: SourceReader): Promise<UploadRefusal | null> {
	const paths = (await walkAllPaths(reader)).filter((p) => !p.startsWith('__MACOSX/'));
	if (paths.length === 0) return null;

	let firstUnreadable: UploadRefusal | null = null;
	for (const path of paths) {
		const { format } = await reader.sniffEntry(path);
		if (!isUnreadableUploadFormat(format)) return null;
		firstUnreadable ??= { format, path };
	}
	return firstUnreadable;
}

async function walkAllPaths(reader: SourceReader, prefix = ''): Promise<string[]> {
	const entries = await reader.list(prefix);
	const out: string[] = [];
	for (const entry of entries) {
		if (entry.kind === 'file') out.push(entry.path);
		else out.push(...(await walkAllPaths(reader, entry.path)));
	}
	return out;
}

async function looksLikeKankaExport(reader: SourceReader, jsonPaths: string[]): Promise<boolean> {
	// SPEC.md §6.9 / playbooks/kanka.md: each file is a JSON array of records sharing one
	// `entity_type` field - Kanka's own export shape, not a guess at file naming.
	for (const p of jsonPaths.slice(0, 6)) {
		try {
			const { content } = await reader.read(p);
			const parsed: unknown = JSON.parse(content);
			if (
				Array.isArray(parsed) &&
				parsed.some((r) => r && typeof r === 'object' && 'entity_type' in r)
			) {
				return true;
			}
		} catch {
			// Not JSON, or not shaped like a Kanka record - keep looking at the next file.
		}
	}
	return false;
}

/** Whether the export's HTML pages are OneNote's own (issue #592). Reads at most the
 * first few, in path order, because a real notebook's pages all carry the same head and
 * one look answers it: an export of two thousand pages must not pay two thousand reads to
 * be recognised. `isOneNoteHtml` checks the `ProgId` and `Generator` metas together, so a
 * page Word exported does not match. A read that throws is not evidence either way. */
async function firstHtmlDeclaresOneNote(
	reader: SourceReader,
	htmlPaths: readonly string[]
): Promise<boolean> {
	for (const path of [...htmlPaths].sort().slice(0, 3)) {
		try {
			if (isOneNoteHtml((await reader.read(path)).content)) return true;
		} catch {
			// A page this reader cannot turn into text says nothing about the export's shape.
		}
	}
	return false;
}

/** Given the uploaded archive's own contents, guesses which playbook applies. Never the
 * final word - D1's whole point is that the GM confirms or overrides this in a dropdown
 * before anything runs. */
export async function detectSource(reader: SourceReader): Promise<DetectedSource> {
	const paths = (await walkAllPaths(reader)).filter((p) => !p.startsWith('__MACOSX/'));
	const lower = paths.map((p) => p.toLowerCase());

	if (lower.some((p) => p.split('/').includes('.obsidian'))) {
		const notes = lower.filter((p) => p.endsWith('.md')).length;
		return {
			playbookId: 'obsidian',
			confident: true,
			detail: { kind: 'obsidian', notes },
			notices: []
		};
	}

	const jsonPaths = paths.filter((p) => p.toLowerCase().endsWith('.json'));
	if (jsonPaths.length > 0 && (await looksLikeKankaExport(reader, jsonPaths))) {
		return {
			playbookId: 'kanka',
			confident: true,
			detail: { kind: 'kanka', jsonFiles: jsonPaths.length },
			notices: []
		};
	}

	const hasJsonFolder = lower.some((p) => p.startsWith('json/'));
	const hasHtmlFolder = lower.some((p) => p.startsWith('html/'));
	if (hasJsonFolder && hasHtmlFolder) {
		return {
			playbookId: 'world-anvil',
			confident: true,
			detail: { kind: 'world-anvil' },
			notices: []
		};
	}

	const htmlPaths = paths.filter((p) => /\.html?$/i.test(p));
	if (htmlPaths.length > 0) {
		// onenote.md: an embedded attachment lives beside its page in a folder named after
		// the page with "_files" appended (notebook/section/page_files/image.png) - the
		// shape OneNote's own GetHierarchy/Publish export produces and no other source
		// mimics, so it is a stronger signal than a bare ".htm" file would be.
		const htmlStems = new Set(htmlPaths.map((p) => p.replace(/\.html?$/i, '')));
		const hasAttachmentFolder = paths.some((p) => {
			const match = /^(.*)_files\//.exec(p);
			return match !== null && htmlStems.has(match[1] ?? '');
		});
		// Issue #592: and the page's own bytes are the other signal, which closes a
		// limitation the OneNote import guide had to warn about. A notebook where no page
		// embeds an image has no attachment folder to key on, so the folder shape alone
		// missed it and a real export fell through to `generic`; three of the four `.mht`
		// files in the corpus have no resources at all, so the expansion this issue added
		// would have landed in the same hole. `meta name=ProgId content=OneNote.File` is
		// what OneNote writes into every page it exports, in the page tree and in the
		// envelope alike, and nothing else in this product's sources writes it.
		const declaresOneNote = await firstHtmlDeclaresOneNote(reader, htmlPaths);
		if (hasAttachmentFolder || declaresOneNote) {
			// Issue #604: a Single File Web Page that came from the whole notebook is missing
			// pages the same export at section scope keeps, and nothing in the envelope says
			// which scope it was. That was measured rather than assumed: at all three scopes
			// the corpus's `.mht` files carry one identical page-wrapper `div` style, one
			// `<head>`, one `Main-File` link and no section marker of any kind, so the only
			// thing that differs is how many pages are in it, which cannot tell a large
			// section from a small notebook. So the notice says we cannot tell, rather than
			// guessing from a page count. `oneNoteEnvelopes` is what keeps it off a real
			// exported page tree, which is produced page by page and loses nothing.
			//
			// Issue #603: and it is what keeps it off a `.onepkg` too, which is why that
			// reader counts itself in `oneStoreNotebooks` instead. The distinction is
			// measured rather than assumed. At notebook scope the `.mht` is missing 7.9 per
			// cent of the two section exports' tokens and 22 of their 75 pages entirely,
			// while the `.onepkg` of the same notebook carries every page of both sections,
			// in the same order, with the same `PageLevel`, and 0.00 and 0.28 per cent of
			// tokens unaccounted for, where that 0.28 is one page the GM edited between the
			// two exports and its own timestamps say so. So a `.onepkg` is the one
			// whole-notebook export that drops nothing, and warning about its scope would be
			// telling a GM to go and do something worse.
			const fromEnvelope = (reader.oneNoteEnvelopes ?? 0) > 0;
			return {
				playbookId: 'onenote',
				confident: true,
				detail: { kind: 'onenote', pages: htmlPaths.length },
				notices: fromEnvelope ? ['onenote-scope-unknown'] : []
			};
		}
	}

	// A single-file upload is the one case where the file's own bytes decide the playbook
	// (issue #591), and it is sniffed rather than trusted by extension for two reasons: a
	// file named `.pdf` that is not one used to reach the pdf playbook and cost a document
	// to fail inside `ArchiveEntryExtractionError`, and a `.docx` renamed to `.zip` used to
	// be unpacked into its own OOXML parts. Only sniffed here, and not for every entry of
	// a real export, because a sniff reads bytes and an export can hold ten thousand
	// entries; `documentsForPlaybook` sniffs per candidate where it is already reading
	// each one anyway.
	const sole = paths.length === 1 ? await reader.sniffEntry(paths[0]!) : null;
	if (sole?.format === 'pdf') {
		const notices: DetectedNotice[] = [];
		if (sole.printedFromOneNote) {
			notices.push('printed-notebook');
			// Issue #604: OneNote prints the section's name into every page footer, so a
			// print whose first and last page name different sections came from a
			// whole-notebook export, which is the one that drops pages. Only asked of a PDF
			// OneNote printed, and it reads two pages rather than all of them.
			const bytes = Buffer.from((await reader.readBinary(paths[0]!)).base64, 'base64');
			if (await printedNotebookCoversManySections(bytes)) notices.push('printed-many-sections');
		}
		return {
			playbookId: 'pdf',
			confident: true,
			detail: { kind: 'pdf' },
			notices
		};
	}
	if (sole?.format === 'docx') {
		return { playbookId: 'docx', confident: true, detail: { kind: 'docx' }, notices: [] };
	}

	const mdPaths = paths.filter((p) => p.toLowerCase().endsWith('.md'));
	if (paths.length > 0 && mdPaths.length === paths.length) {
		return {
			playbookId: 'obsidian',
			confident: false,
			detail: { kind: 'obsidian-unsure', markdownFiles: mdPaths.length },
			notices: []
		};
	}

	return {
		playbookId: 'generic',
		confident: false,
		detail: { kind: 'generic', files: paths.length },
		notices: []
	};
}

// ---------------------------------------------------------------------------------------
// Enumerating the documents a playbook will process, for the estimate step. Pure archive
// introspection again - this is what "214 documents" in D2's estimate card comes from.
// ---------------------------------------------------------------------------------------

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
	playbookId: KnownPlaybookId,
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
		// spent, and `admitAndCreateImportJob` refuses a job over the plan's document quota.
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

// ---------------------------------------------------------------------------------------
// D2 = B's estimate. Issue #272: this used to be a private copy of the same derivation
// (`COLD_START_ESTIMATE`/`estimateAveragesFor`), which is exactly why `packages/bench`'s
// e2e harness could not share it - that module imports `$app/env/private` (through
// `runtime-env.ts`), a SvelteKit-only alias, so nothing outside a SvelteKit app could import from here. The
// real derivation now lives in `@canonry/import`'s `estimate.ts` (its own doc comment has
// the full account of every playbook's constant, measured vs inferred, and issue #261's
// history of the onenote row specifically); this file just re-exports it under the name
// callers here already use.
// ---------------------------------------------------------------------------------------

export { estimateAveragesFor, budgetCreditsForEstimate, deriveJobBudget };

// ---------------------------------------------------------------------------------------
// Driver + similarity selection. Production wiring uses the real GatewayDriver - the
// composition root (@canonry/ai's createLanguageModel) every package's injected factory
// seam was waiting for now exists. This box has no AI_GATEWAY_* credentials (checked,
// 2026-08-14: unset), so hasLiveGatewayCredentials() is false here and every run this
// issue's own verification exercises goes through DeterministicExtractionDriver instead -
// see that class's own doc comment for exactly what it fakes and what it does not.
// ---------------------------------------------------------------------------------------

export function hasLiveGatewayCredentials(): boolean {
	// One key since the Vercel gateway switch (issue #97): the account/gateway pair was
	// Cloudflare's routing shape and no longer exists. Checking the dead vars here would have
	// reported 'no credentials' on a correctly configured box.
	return Boolean(env.AI_GATEWAY_API_KEY);
}

/** How a playbook can be read for a world (guardrail 4): by the configured model, by rules
 * alone, or not at all. With generation off no model reads anything; with it on and no model
 * configured, the parser stands in as before. */
export function importPath(
	playbookId: KnownPlaybookId,
	generation: boolean
): 'model' | 'rules' | 'needs_model' | 'generation_off' {
	const parsable = FAKE_DRIVER_SUPPORTED_PLAYBOOKS.has(playbookId);
	if (!generation) return parsable ? 'rules' : 'generation_off';
	return hasLiveGatewayCredentials() || parsable ? 'model' : 'needs_model';
}

async function universeGeneration(database: Db, universeId: string): Promise<boolean> {
	const [row] = await database
		.select({ aiEnabled: universe.aiEnabled })
		.from(universe)
		.where(eq(universe.id, universeId))
		.limit(1);
	return row?.aiEnabled ?? false;
}

export function resolveImportDriver(database: Db): { driver: ImportDriver; isFake: boolean } {
	if (!hasLiveGatewayCredentials()) {
		return { driver: new DeterministicExtractionDriver(FAKE_STEP_DELAY_MS), isFake: true };
	}
	// `runtime-env.ts`'s `env` is already typed as NodeJS.ProcessEnv, the shape
	// readGatewayCredentials reads field-by-field, so it goes in as is.
	const credentials = readGatewayCredentials(env);
	const models: ModelSelector = new DbModelSelector({
		resolvePurpose: async (purpose: ImportModelPurpose) => {
			const resolved = await resolveModel(database, purpose);
			return { provider: resolved.provider, modelId: resolved.modelId, params: resolved.params };
		},
		createLanguageModel: (provider, modelId) => createLanguageModel(provider, modelId, credentials)
	});
	// Identity: createLanguageModel above already wraps the model with the gateway
	// (packages/ai/src/composition.ts's own `gateway(factory(modelId))`), so applying a
	// second, non-identity wrapper here would double-wrap the same call.
	const identityGateway: GatewayWrapper = (model) => model;
	return { driver: new GatewayDriver({ gateway: identityGateway, models }), isFake: false };
}

/**
 * The similarity half of the same seam (issue #279, SPEC.md §6.4). Until this existed,
 * `importMatchSimilarity` was `lexicalTrigramSimilarity` unconditionally, so a production
 * import running the real `GatewayDriver` with real credentials still scored entity
 * matches with character-trigram Jaccard - near-blind to §6.4's own example, where "the
 * Gilded Rat" and "Il Ratto Dorato" are one inn.
 *
 * Same shape as `resolveImportDriver` above, and deliberately not a second pattern: one
 * credential check, the real thing when it passes, the deterministic stand-in when it does
 * not. A box with no `AI_GATEWAY_API_KEY` (this dev box, and CI) gets exactly the scorer it
 * got before, so nothing about a credentials-less run changes.
 *
 * The three differences from the driver resolver, all forced by what an embedding needs:
 *
 *  - it is async, because the vector width has to be known before the first score and
 *    comes from `model_config`'s `embedding` row rather than an env var (the account of why
 *    is in `#lib/server/media.ts`'s `similarityDeps`). Resolving it once per job also means a
 *    misconfigured row fails at wiring time rather than mid-decision;
 *  - it takes the asking user and universe, because `createGatewayEmbedder` records every
 *    call through `withUsage` and a shared instance would bill one user's embeddings to
 *    whoever booted it (the same reason `queryEmbedderFor` and `embeddingProviderFor` are
 *    built per request rather than memoised);
 *  - it hands back a `MatchThresholds` beside the scorer rather than only the scorer, because
 *    a threshold is a property of the score's distribution rather than of the decision, and
 *    cosine and trigram Jaccard do not share one. Issue #279's own measurement is why this is
 *    not a detail: `MATCH_THRESHOLDS`'s `newBelow: 0.5` is *below* the lowest cosine the
 *    corpus produced, so reusing it would have made the "new" outcome unreachable and turned
 *    every unmatched entity into a question. The pairing itself is `@canonry/import`'s
 *    `bandedSimilarity`, not this file's: `packages/bench` resolves a scorer for the same
 *    corpus and would otherwise hold a second copy of the same knowledge.
 *
 * The fallback on a resolution failure is noisy on purpose, for `#lib/server/copilot.ts`'s
 * reason: matching that has silently dropped back to token overlap looks exactly like
 * matching that works, and that is the failure mode which hid this gap for a month.
 */
export interface ImportSimilarityContext {
	userId: string;
	universeId: string | null;
}

export async function resolveImportSimilarity(
	database: Db,
	context: ImportSimilarityContext
): Promise<BandedSimilarity> {
	if (!hasLiveGatewayCredentials()) return bandedSimilarity(null);
	const credentials = readGatewayCredentials(env);
	let model: ResolvedModel;
	let vectorSize: number;
	try {
		model = await resolveModel(database, 'embedding');
		vectorSize = embeddingDimensionsFor(model.provider, model.modelId);
	} catch (error) {
		console.warn(
			`*** import matching is falling back to lexicalTrigramSimilarity: ${
				error instanceof Error ? error.message : String(error)
			} Entity matching in this process scores character-trigram overlap, so a translated ` +
				`or reworded name (SPEC.md §6.4's own example) will not match. ***`
		);
		return bandedSimilarity(null);
	}
	const embed = createGatewayEmbedder({
		db: database,
		model: {
			...model,
			model: createEmbeddingModel(model.provider, model.modelId, credentials)
		},
		userId: context.userId,
		universeId: context.universeId,
		// Import matching's own row (issue #309, migration 0044), not `index.embed`: what this
		// embeds is the semantic step of SPEC.md §6.4's matching order, an entity name plus the
		// context issue #310 gave it, so a re-import can tell an update from a duplicate. Both
		// rows are zero as reading operations (SPEC.md §15), so this changes no credit and no
		// euro; what it changes is that import matching's gateway spend is now separable from
		// canon-save's in `model_call`.
		operation: 'import.match.embed'
	});
	return bandedSimilarity({ embed, vectorSize });
}

/**
 * The third branch of the same seam (issue #629): which embedder `resolveRelationType`'s
 * semantic rung runs on. Until this existed the answer was `hashingEmbedder`,
 * unconditionally, on the reasoning written beside `startImportRun`'s own parameter: that
 * this box has no credentials and so the deterministic stand-in is the honest choice. The
 * premise is false on any box that does have them, because `resolveImportDriver` twenty
 * lines up returns the real `GatewayDriver` there, so a production import ran the real
 * model for extraction and a 256-bucket bag-of-words vectoriser for the one decision that
 * asks whether two relation labels mean the same thing.
 *
 * That is not a rung that quietly fails to fire. Measured on #613's recorded notebook, the
 * hashing stand-in crosses `SEMANTIC_REUSE_THRESHOLD` on a *collision*: "fondata da" scores
 * a perfect 1.0 against `appointed`'s Italian label and reaches a GM as "close enough in
 * meaning to reuse rather than duplicate", which is guardrail 3's own sentence attached to
 * a number with no meaning behind it. A false merge is the expensive direction to be wrong
 * in (decision L1: `key` is identity, so a merged type is one identity for two relations
 * and nothing flags it afterwards), which is exactly why the threshold's own comment sets
 * itself conservatively high. A stand-in that clears it by accident defeats that.
 *
 * So: the real embedder when there is a credential, and with no credential a rung that
 * *cannot* fire rather than one that fires arbitrarily. `NO_SEMANTIC_RUNG` returns zero
 * vectors, which `cosineSimilarity` scores at 0 by its own documented rule, so every label
 * falls through to `new-proposed` and a GM gets one honest question per unfamiliar word.
 * It says so once per job, `#lib/server/copilot.ts`'s reason: a rung that has degraded to
 * noise looks exactly like a rung that is working.
 */
const NO_SEMANTIC_RUNG_WIDTH = 1;

function noSemanticRungEmbedder(): Embedder {
	let warned = false;
	return async (texts: string[]) => {
		if (!warned) {
			warned = true;
			console.warn(
				'*** no AI_GATEWAY_API_KEY: resolveRelationType rung 2 (semantic reuse) is off in ' +
					'this process. Every relation label that is not an exact match in some shipped ' +
					'locale becomes its own new-type question. ***'
			);
		}
		return texts.map(() => new Array<number>(NO_SEMANTIC_RUNG_WIDTH).fill(0));
	};
}

export async function resolveRelationLabelEmbedder(
	database: Db,
	context: ImportSimilarityContext
): Promise<Embedder> {
	if (!hasLiveGatewayCredentials()) return noSemanticRungEmbedder();
	const credentials = readGatewayCredentials(env);
	let model: ResolvedModel;
	try {
		model = await resolveModel(database, 'embedding');
	} catch (error) {
		console.warn(
			`*** resolveRelationType rung 2 is off in this process: ${
				error instanceof Error ? error.message : String(error)
			} Every relation label that is not an exact match becomes its own new-type question. ***`
		);
		return noSemanticRungEmbedder();
	}
	return createGatewayEmbedder({
		db: database,
		model: {
			...model,
			model: createEmbeddingModel(model.provider, model.modelId, credentials)
		},
		userId: context.userId,
		universeId: context.universeId,
		// The same row import matching bills to, and for the same reason: this is a reading
		// operation on the import path, priced at zero (SPEC.md §15), and separating it from
		// `index.embed` is what issue #309 established. A rung that embeds one to three words
		// per relation is not worth a fourth price row of its own.
		operation: 'import.match.embed'
	});
}

/** The literal used to live here, hand-copied into `packages/bench/src/e2e/import.ts`
 * too - the exact shape issue #272 flagged for the budget constants, a private copy
 * with no way to notice a drift. `@canonry/import`'s `matching.ts` now owns both values;
 * this just re-exports them so `./onboarding.js`'s existing importers (this file's own
 * tests) keep working under the same names. Which of the two a job runs with is
 * `resolveImportSimilarity`'s answer, not a caller's choice. */
export { EMBEDDING_MATCH_THRESHOLDS, MATCH_THRESHOLDS };

// ---------------------------------------------------------------------------------------
// DeterministicExtractionDriver: implements packages/import's ImportDriver directly - the
// same seam driver.ts documents SpoleDriver will eventually fill ("nothing outside this
// package knows which driver runs behind startJob/cancel"). It is not an AI SDK model and
// makes no network call: for a Kanka export it parses the real JSON records and maps them
// through the exact table playbooks/kanka.md specifies; for Markdown/PDF/DOCX/generic text
// it takes the first heading (or first line) as a name and the rest as a summary. Every
// entity and relation it proposes is grounded in real bytes from the uploaded export - the
// dishonesty a fake model risks (guardrail 1: "a demo that fakes the click to look fast is
// worse than a slower path that is honest") is a fabricated *decision*, not a
// deterministic *rule*, and this driver only ever applies the latter. A short artificial
// delay between documents is the one thing here that is not "real": a live model's own
// network latency would otherwise be what makes D2 = B's live feed have anything to watch
// arrive, and FAKE_STEP_DELAY_MS stands in for that, nothing else.
// ---------------------------------------------------------------------------------------

const FAKE_STEP_DELAY_MS = 700;

function stripHtml(html: string): string {
	return html
		.replace(/<[^>]+>/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

/** The uploaded export is untrusted content (SPEC.md §6.5), so every read off its parsed
 * JSON goes through a runtime check rather than an assertion of a shape nobody verified. */
function asRecord(value: unknown): Record<string, unknown> | null {
	return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}
function readString(record: Record<string, unknown>, key: string): string | undefined {
	const value = record[key];
	return typeof value === 'string' ? value : undefined;
}
function readNumberOrString(record: Record<string, unknown>, key: string): string | undefined {
	const value = record[key];
	if (typeof value === 'string') return value;
	if (typeof value === 'number') return String(value);
	return undefined;
}
function readArray(record: Record<string, unknown>, key: string): unknown[] {
	const value = record[key];
	return Array.isArray(value) ? value : [];
}

const KANKA_TYPE_MAP: Record<string, ShippedEntityKind | undefined> = {
	character: 'character',
	location: 'place',
	organisation: 'faction',
	family: 'faction',
	item: 'item',
	event: 'event',
	journal: 'session',
	quest: 'event'
};

// playbooks/kanka.md's own worked examples ("Rival" -> rival/rival, "Reports to" ->
// reports to/commands); anything else falls back to a symmetric generic label rather than
// inventing a directional one it cannot ground in anything.
const KANKA_RELATION_LABELS: Record<string, { label: string; inverseLabel: string }> = {
	protects: { label: 'protects', inverseLabel: 'protected by' },
	leads: { label: 'leads', inverseLabel: 'led by' },
	rival: { label: 'rival', inverseLabel: 'rival' },
	'reports to': { label: 'reports to', inverseLabel: 'commands' }
};

interface FakeExtraction {
	entities: EntityProposalPayload[];
	relations: RelationProposalPayload[];
	leftOut?: Array<{ reason: 'embed' | 'too_long'; path: string }>;
}

/** The largest body a parser proposes, as the editor's form sends it (URL encoded, line breaks as
 * CRLF). The server refuses a request over 524288 bytes (adapter-node's `BODY_SIZE_LIMIT`
 * default, which nothing here raises), and the rest of the form needs room too. */
const EDITOR_BODY_LIMIT = 500_000;

const fitsTheEditor = (body: string) =>
	// The cheap bound first: encoding never makes more than nine bytes of a character.
	body.length * 9 <= EDITOR_BODY_LIMIT ||
	encodeURIComponent(body.replace(/\n/g, '\r\n')).length <= EDITOR_BODY_LIMIT;

function extractKankaDocument(
	documentId: string,
	sourcePath: string,
	content: string
): FakeExtraction {
	let parsed: unknown;
	try {
		parsed = JSON.parse(content);
	} catch {
		return { entities: [], relations: [] };
	}
	if (!Array.isArray(parsed)) return { entities: [], relations: [] };
	const records = parsed.map(asRecord);
	// issue #126, SPEC.md §17: this fallback driver is the "no AI_GATEWAY_* credentials"
	// stand-in for the real GatewayDriver (this file's own doc comment), so it detects
	// per document the same way that real loop does - the whole document's own text,
	// stamped onto every entity it proposes, never the interface's locale.
	const documentLanguage = detectLanguage(content);

	const entities: EntityProposalPayload[] = [];
	const localIdByEntityId = new Map<string, string>();

	records.forEach((record, index) => {
		if (!record) return;
		const kankaType = readString(record, 'entity_type');
		const mappedType = kankaType ? KANKA_TYPE_MAP[kankaType] : undefined;
		const name = readString(record, 'name');
		if (!mappedType || !name) return; // unmapped Kanka type (playbooks/kanka.md's own table): do not propose it.

		const localId = `${documentId}-e${index}`;
		const entityId = readNumberOrString(record, 'entity_id');
		if (entityId) localIdByEntityId.set(entityId, localId);

		const entry = readString(record, 'entry');
		const summary = (entry && htmlParagraphs(entry)) || `${name} appears in this export.`;
		entities.push({
			localId,
			type: mappedType,
			name,
			aliases: [],
			summary,
			sourceRef: { documentId, path: sourcePath },
			evidenceSpan: { start: 0, end: Math.min(summary.length, 400) },
			images: [],
			language: documentLanguage
		});
	});

	const relations: RelationProposalPayload[] = [];
	records.forEach((record, index) => {
		if (!record) return;
		const ownEntityId = readNumberOrString(record, 'entity_id');
		if (!ownEntityId || !localIdByEntityId.has(ownEntityId)) return;
		const fromLocalId = `${documentId}-e${index}`;
		const entry = readString(record, 'entry') ?? '';

		for (const rawRelation of readArray(record, 'relations')) {
			const relationRecord = asRecord(rawRelation);
			if (!relationRecord) continue;
			const targetId = readNumberOrString(relationRecord, 'target_id');
			const relationLabel = readString(relationRecord, 'relation');
			if (!targetId || !relationLabel) continue;
			// Only same-document targets resolve to a localId this run can use - a target in
			// a sibling file is a real Kanka case (kanka.md's own "propose a minimal entity
			// for it" step) this driver simplifies away; job-runner.ts would drop it anyway
			// on a first import, since neither side is an accepted entity yet.
			const toLocalId = localIdByEntityId.get(targetId);
			if (!toLocalId) continue;
			const known = KANKA_RELATION_LABELS[relationLabel.toLowerCase()];
			relations.push({
				fromLocalId,
				toLocalId,
				label: known?.label ?? relationLabel.toLowerCase(),
				inverseLabel: known?.inverseLabel ?? relationLabel.toLowerCase(),
				cardinality: 'many_to_many',
				sourceRef: { documentId, path: sourcePath },
				evidenceSpan: { start: 0, end: Math.min(entry.length, 400) }
			});
		}
	});

	return { entities, relations };
}

function entityTypeFromPath(sourcePath: string): ShippedEntityKind {
	const lower = sourcePath.toLowerCase();
	if (lower.includes('/locations/') || lower.includes('/places/')) return 'place';
	if (lower.includes('/factions/') || lower.includes('/organisations/')) return 'faction';
	if (lower.includes('/items/')) return 'item';
	if (lower.includes('/events/') || lower.includes('/sessions/')) return 'event';
	return 'character';
}

/** The paragraphs of an export's HTML field, as Markdown paragraphs, so an accepted entry keeps
 * the shape the GM wrote. */
function htmlParagraphs(html: string): string {
	return htmlToPlainText(html)
		.split('\n')
		.map((line) => line.trim())
		.filter((line) => line.length > 0)
		.join('\n\n');
}

/** Markdown, plain text, the already-extracted text of a PDF/DOCX entry (§6.1's
 * "unpack, render PDF pages, extract embedded images" is deterministic code - and
 * ArchiveSourceReader.read() already ran that real extraction before this ever sees the
 * content) and, since issue #305 widened what a generic upload enumerates, the flattened
 * text of an HTML page and the raw text of anything else readable. One entity per
 * document: the name is a `#` heading that opens the note and is its only one (several are a
 * template's sections), or else the file's name, and the body
 * is the whole note as written, without the frontmatter and that heading, with Obsidian's
 * syntax turned into the product's (`parsed-note.ts`). Nothing is summarised and no relation is
 * proposed: a parser declares only what the file declares (B198). */
function extractFreeTextDocument(
	documentId: string,
	sourcePath: string,
	content: string,
	/** Whether the text is a note's Markdown, whose Obsidian syntax is read. */
	markdown: boolean
): FakeExtraction {
	const withoutFrontmatter = content
		.replace(/\r\n/g, '\n')
		.replace(/^---\n[\s\S]*?\n---(\n|$)/, '');
	// issue #126, SPEC.md §17: same per-document detection the real GatewayDriver runs
	// (see extractKankaDocument's own comment above).
	const documentLanguage = detectLanguage(content);
	const parsed = markdown
		? readParsedNote(withoutFrontmatter)
		: { text: withoutFrontmatter.trim(), embeds: [] };
	const leftOut = parsed.embeds.map((path) => ({ reason: 'embed' as const, path }));
	const note = parsed.text;
	if (!note) return { entities: [], relations: [], leftOut };
	const lines = note.split('\n');
	const heading = lines.slice(1).some((line) => /^#\s/.test(line))
		? undefined
		: /^#\s+(.+)$/.exec(lines[0]!)?.[1];
	// Any extension, not only `.md`/`.txt`: since issue #305 a generic upload's document
	// can be a `.html`, `.csv` or `.rtf` file, and "people.csv" is a worse name for the
	// entity than "people". A stripped extension has to start with a letter and stay
	// short, so a document named "Session 4.2" keeps its own suffix.
	const filenameStem =
		sourcePath
			.split('/')
			.pop()
			?.replace(/\.[A-Za-z][A-Za-z0-9]{0,7}$/, '') ?? sourcePath;

	const name = (heading && stripMentionSyntax(heading).trim()) || filenameStem;
	// A note that is only its title keeps it: there is nothing else to show.
	const summary = (heading ? lines.slice(1).join('\n').trim() : note) || note;
	const start = Math.max(0, content.indexOf(summary.split('\n', 1)[0]!));

	return {
		entities: [
			{
				localId: `${documentId}-e0`,
				type: entityTypeFromPath(sourcePath),
				name,
				aliases: [],
				summary,
				sourceRef: { documentId, path: sourcePath },
				evidenceSpan: { start, end: Math.min(start + summary.length, start + 400) },
				images: [],
				language: documentLanguage
			}
		],
		relations: [],
		leftOut
	};
}

const WORLD_ANVIL_TEMPLATE_MAP: Record<string, ShippedEntityKind> = {
	settlement: 'place',
	location: 'place',
	condition: 'event',
	organization: 'faction',
	organisation: 'faction',
	character: 'character',
	person: 'character',
	item: 'item',
	document: 'item'
};

async function extractWorldAnvilDocument(
	documentId: string,
	jsonPath: string,
	jsonContent: string,
	sources: SourceReader
): Promise<FakeExtraction> {
	let parsed: unknown;
	try {
		parsed = JSON.parse(jsonContent);
	} catch {
		return { entities: [], relations: [] };
	}
	// issue #126, SPEC.md §17: detected on the document the real driver would see
	// (`document.sourcePath` resolves to this JSON file, not its HTML sibling - see
	// extractKankaDocument's own comment above for why this mirrors GatewayDriver).
	const documentLanguage = detectLanguage(jsonContent);
	const meta = asRecord(parsed);
	const title = meta ? readString(meta, 'title') : undefined;
	if (!meta || !title) return { entities: [], relations: [] };

	const htmlPath = jsonPath.replace(/^json\//i, 'html/').replace(/\.json$/i, '.html');
	let summary = `${title}, from ${jsonPath}.`;
	try {
		const { content } = await sources.read(htmlPath);
		const stripped = stripHtml(content);
		if (stripped.length > 0) summary = stripped;
	} catch {
		// Sibling HTML entry missing or unreadable - keep the title-only summary above.
	}

	const template = readString(meta, 'template');
	const type = template
		? (WORLD_ANVIL_TEMPLATE_MAP[template.toLowerCase()] ?? 'character')
		: 'character';
	return {
		entities: [
			{
				localId: `${documentId}-e0`,
				type,
				name: title,
				aliases: [],
				summary,
				sourceRef: { documentId, path: jsonPath },
				evidenceSpan: { start: 0, end: Math.min(summary.length, 400) },
				images: [],
				language: documentLanguage
			}
		],
		relations: []
	};
}

/** Issue #305: a generic upload's document can now be an HTML page, and this driver reads
 * a document by looking at its first heading and its first paragraph, so handing it raw
 * markup would name the entity after the file and summarise it as "<!DOCTYPE html>". That
 * would trade this issue's silent nothing for visible nonsense, which is not a fix. So the
 * markup is flattened first: `<title>` becomes a markdown heading (the page's own name,
 * which is what OneNote's and every other HTML export's title carries), every block-level
 * close becomes a newline so the page's paragraph structure survives the tag strip, and
 * the remaining tags and the five named entities a text export actually uses come out.
 * Deliberately not a parser: the real GatewayDriver hands the model the page as it is, and
 * this only exists to keep the no-credentials fallback honest on a format it now sees. */
function htmlToPlainText(html: string): string {
	const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]?.trim();

	const body = html // `<head>` goes whole: the only readable thing in it is the title, already hoisted
		// above, and leaving it in makes the page's own name the first line of its own
		// summary as well.
		.replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, '')
		.replace(/<(?:script|style)\b[^>]*>[\s\S]*?<\/(?:script|style)>/gi, '')
		.replace(/<\/(?:p|div|h[1-6]|li|tr|table|section|article|blockquote)\s*>/gi, '\n')
		.replace(/<br\s*\/?>/gi, '\n')
		.replace(/<[^>]+>/g, ' ')
		.replace(/&nbsp;/gi, ' ')
		.replace(/&lt;/gi, '<')
		.replace(/&gt;/gi, '>')
		.replace(/&quot;/gi, '"')
		.replace(/&#39;/g, "'")
		.replace(/&amp;/gi, '&')
		.replace(/[ \t]+/g, ' ');

	return title ? `# ${title}\n${body}` : body;
}

async function extractDeterministic(
	playbookId: string,
	documentId: string,
	sourcePath: string,
	sources: SourceReader
): Promise<FakeExtraction> {
	const { content } = await sources.read(sourcePath);
	const html = /\.html?$/i.test(sourcePath);
	const extraction =
		playbookId === 'kanka'
			? extractKankaDocument(documentId, sourcePath, content)
			: playbookId === 'world-anvil'
				? await extractWorldAnvilDocument(documentId, sourcePath, content, sources)
				: extractFreeTextDocument(
						documentId,
						sourcePath,
						html ? htmlToPlainText(content) : content,
						!html
					);
	const fitting = extraction.entities.filter((entity) => fitsTheEditor(entity.summary));
	if (fitting.length === extraction.entities.length) return extraction;
	const tooLong = { reason: 'too_long' as const, path: sourcePath };
	return {
		...extraction,
		entities: fitting,
		leftOut: [
			...(extraction.leftOut ?? []),
			...Array.from({ length: extraction.entities.length - fitting.length }, () => tooLong)
		]
	};
}

export class DeterministicExtractionDriver implements ImportDriver {
	private readonly cancelled = new Set<string>();

	/** `stepDelayMs` paces the documents where this stands in for a model, so the live feed has
	 * something to watch; a parser asked for by name runs as fast as it can. */
	constructor(private readonly stepDelayMs = 0) {}

	startJob(job: DriverImportJob) {
		const jobId = job.id;
		const cancelled = this.cancelled;
		const playbookId = job.playbook.id;
		const stepDelayMs = this.stepDelayMs;

		async function* generate(): AsyncGenerator<JobEvent> {
			let step = 0;
			for (const document of job.documents) {
				if (cancelled.has(jobId)) return;
				step += 1;
				yield {
					type: 'progress',
					jobId,
					documentId: document.id,
					step,
					status: 'running',
					entityCount: 0,
					relationCount: 0,
					detail: `reading ${document.sourcePath}`
				};

				const { promise: paused, resolve: unpause } = Promise.withResolvers<void>();
				setTimeout(unpause, stepDelayMs);
				await paused;
				if (cancelled.has(jobId)) return;

				const extraction = await extractDeterministic(
					playbookId,
					document.id,
					document.sourcePath,
					job.sources
				);
				for (const left of extraction.leftOut ?? []) {
					yield { type: 'left_out', jobId, documentId: document.id, step, ...left };
				}

				for (const payload of extraction.entities) {
					if (cancelled.has(jobId)) return;
					step += 1;
					yield {
						type: 'proposal',
						jobId,
						documentId: document.id,
						step,
						proposal: { kind: 'entity', payload }
					};
				}
				for (const payload of extraction.relations) {
					if (cancelled.has(jobId)) return;
					step += 1;
					yield {
						type: 'proposal',
						jobId,
						documentId: document.id,
						step,
						proposal: { kind: 'relation', payload }
					};
				}

				// issue #133: this still drives job-runner.ts's per-call `model_call` write
				// (agent 'import', operation `import.cheap`, zero tokens and zero cost since
				// nothing real ran) - a fake extractor gets the same bookkeeping shape a real
				// gateway call would, rather than a special case. The real per-document charge
				// stays job-runner.ts's own `chargeFor('import.document')` call, applied once
				// regardless of what this event reports, so credits here is always 0 rather
				// than a fabricated second charge.
				step += 1;
				yield {
					type: 'usage',
					jobId,
					documentId: document.id,
					step,
					purpose: 'cheap',
					provider: 'deterministic-fake',
					modelId: 'onboarding-fake-extractor-v1',
					inputTokens: 0,
					outputTokens: 0,
					credits: 0,
					costEur: 0,
					ownKey: false,
					latencyMs: stepDelayMs
				};

				step += 1;
				yield {
					type: 'progress',
					jobId,
					documentId: document.id,
					step,
					status: 'finished',
					entityCount: extraction.entities.length,
					relationCount: extraction.relations.length,
					detail: `${extraction.entities.length} entit${extraction.entities.length === 1 ? 'y' : 'ies'}, ${extraction.relations.length} relation(s)`
				};
			}
		}

		const iterable = generate();
		return Object.assign(iterable, { jobId });
	}

	cancel(jobId: string): void {
		this.cancelled.add(jobId);
	}
}

// ---------------------------------------------------------------------------------------
// Running a job. Issue #26: "a job has its own timeout independent of whatever HTTP
// request or browser tab started it" - so nothing waits for ImportJobRunner.run(), and the
// running-jobs map stops one job being run twice by this process. `import-queue.ts` decides
// which job runs and when; only it calls `startImportRun` in the product.
// ---------------------------------------------------------------------------------------

interface ImportRun {
	userId: string;
	cancelled: boolean;
	stop?: () => void;
}

/** The runs this process holds, each with what stops it once it has a driver. */
const runningJobs = new Map<string, ImportRun>();

/** A run keeps its unzipped upload until it ends, so only this many go at once (LOR-1702).
 * The queue holds one more until a place is free, and keeps one account to one running job. */
export const MAX_RUNNING_IMPORTS = 2;
let reservedRuns = 0;

/** A place for one more run, held until `startImportRun` has taken it over: the release to
 * call then, or on giving up. Null when there is none. */
export function reserveImportRun(): (() => void) | null {
	if (runningJobs.size + reservedRuns >= MAX_RUNNING_IMPORTS) return null;
	reservedRuns += 1;
	let held = true;
	return () => {
		if (held) reservedRuns -= 1;
		held = false;
	};
}

/** The jobs this process is running, and the accounts they run for. */
export function runningImports(): { jobIds: string[]; accounts: string[] } {
	return {
		jobIds: [...runningJobs.keys()],
		accounts: [...runningJobs.values()].map((run) => run.userId)
	};
}

/** Loads the artefact back off disk into a fresh `ArchiveSourceReader` (issue #591:
 * `openUpload`, so a single-file upload opens as its own one entry instead of failing to
 * parse as a zip). The name file sits beside the bytes at the path `storeUpload` wrote,
 * and `import_job.artefact_path` points at the bytes, so the name is derived from that
 * rather than stored a second time on the row. An artefact written before that file
 * existed opens under a dull name, which only matters for a single-document upload and
 * none of those could be started before this change anyway. */
export async function openArtefact(artefactPath: string): Promise<ArchiveSourceReader> {
	const bytes = bytesOf(await readFile(artefactPath));
	const fileName = await readFile(artefactPath.replace(/\.upload$/, '.name'), 'utf8').catch(
		() => 'upload'
	);
	return ArchiveSourceReader.openUpload(bytes, fileName, DEFAULT_ARCHIVE_LIMITS);
}

/** Ends a job that could not be run to the end: what it proposed stays to be decided. */
export function settleInterrupted(database: Db, job: ImportJobRow) {
	return settleStopped(database, job, 'failed', { v: 1, kind: 'interrupted' });
}

/** A settle of the queue's or a run's own, which a job taken from this process refuses. */
export async function settleStopped(
	database: Db,
	job: ImportJobRow,
	status: 'failed' | 'stopped_at_ceiling',
	note: OutcomeNotePayload
): Promise<void> {
	const proposals = await proposalsForImportJob(database, job.id);
	await settleImportJob(database, job.id, {
		status,
		outcomeNote: JSON.stringify(note),
		proposalsEmitted: proposals.length,
		...(job.leaseHolder ? { leaseHolder: job.leaseHolder } : {})
	});
}

/**
 * Runs a job that is `running` under this process's lease, from its row: what its documents
 * are, what is left of its budget and its time. Settles when the run has ended, however it
 * ended, and never rejects.
 */
export async function startImportRun(database: Db, job: ImportJobRow): Promise<void> {
	const userId = job.runBy;
	if (runningJobs.has(job.id) || !userId) return;
	// Registered before the first await, so its place is taken as soon as this returns.
	const run: ImportRun = { userId, cancelled: false };
	runningJobs.set(job.id, run);

	try {
		const playbookId = job.sourceType as KnownPlaybookId;
		// The job is read as it was quoted: a parser's stays free and local whatever the world
		// has switched on since.
		const byModel = job.reading !== 'rules';
		// Read here, the one place a run starts, so no caller can start a model on a world
		// that has switched generation off.
		if (byModel && !(await universeGeneration(database, job.universeId))) {
			await settleStopped(database, job, 'stopped_at_ceiling', {
				v: 1,
				kind: 'generation_off',
				documents: documentsSettled(job.checkpoint),
				proposals: job.proposalsEmitted
			});
			return;
		}
		const sources = await openArtefact(job.artefactPath);
		const documents = await documentsForPlaybook(playbookId, sources);
		// Both job limits come from `deriveJobBudget` together, so the timeout cannot drift
		// below what the estimate the GM agreed to implies. It used to be a flat five minutes
		// here, one minute past what a fourteen-document job was quoted, which cancelled it
		// mid-step with its proposals already emitted.
		const { timeoutMs } = deriveJobBudget(
			await estimateAveragesFor(database, playbookId),
			Math.max(0, documents.length - documentsSettled(job.checkpoint))
		);
		const similarityContext = { userId, universeId: job.universeId };
		const { driver, similarity, thresholds, embedRelationLabel } = byModel
			? {
					driver: resolveImportDriver(database).driver,
					...(await resolveImportSimilarity(database, similarityContext)),
					embedRelationLabel: await resolveRelationLabelEmbedder(database, similarityContext)
				}
			: {
					driver: new DeterministicExtractionDriver(),
					...bandedSimilarity(null),
					embedRelationLabel: noSemanticRungEmbedder()
				};
		const runner = new ImportJobRunner();
		const params: RunImportJobParams = {
			db: database,
			driver,
			dbJobId: job.id,
			universeId: job.universeId,
			sourceSystem: playbookId,
			// Reading by rules costs nothing, so there is nobody to charge.
			userId: byModel ? userId : null,
			playbook: await loadBuiltinPlaybook(playbookId),
			documents,
			sources,
			images: new InMemoryImageStore(),
			reading: byModel ? 'model' : 'rules',
			// The ceiling is the job's, so what an earlier run of it spent counts against it.
			budget: { maxCredits: job.budgetCredits - job.spentCredits },
			similarity,
			thresholds,
			// Issue #629: the real embedding model when this process has a credential, and a
			// rung that cannot fire when it does not. `resolveRelationLabelEmbedder` above
			// carries the account of why the old unconditional `hashingEmbedder` was worse
			// than either.
			embedRelationLabel,
			timeoutMs,
			locale: (job.locale ?? 'en') as Locale,
			leaseHolder: job.leaseHolder,
			afterRestart: job.restarts > 0
		};
		// Cancelled while the sources and models were being resolved: nothing starts.
		if (run.cancelled) return;
		run.stop = () => runner.cancel(driver, job.id);
		await runner.run(params);
	} catch (err) {
		if (err instanceof ImportLeaseLostError) {
			console.warn(`import job ${job.id} was taken from this process, which stops running it`);
		} else {
			console.error(`import job ${job.id} failed to run:`, err);
			// Left `running`, its lease expires and the sweep restarts it.
			await settleInterrupted(database, job).catch((settleErr) => {
				console.error(`import job ${job.id} could not be settled:`, settleErr);
			});
		}
	} finally {
		runningJobs.delete(job.id);
	}
}

/** Stops an import: the job is settled as cancelled first, which is what holds (a run that
 * finishes afterwards cannot settle it again), and then the run in this process is told to
 * stop. What was already proposed stays to be decided. False when the job had already ended. */
export async function cancelImportRun(database: Db, jobId: string): Promise<boolean> {
	const proposals = await proposalsForImportJob(database, jobId);
	const { settled } = await settleImportJob(database, jobId, {
		status: 'cancelled',
		outcomeNote: '',
		proposalsEmitted: proposals.length
	});
	const run = runningJobs.get(jobId);
	if (run) {
		run.cancelled = true;
		// The run keeps its place until it has ended: its upload is in memory until then.
		run.stop?.();
	}
	return settled;
}

/** How many of a job's documents were read, off its checkpoint: not one a ceiling, a cancel
 * or a failure stopped. */
export function documentsSettled(checkpoint: unknown): number {
	const documents = asRecord(asRecord(checkpoint)?.documents);
	if (!documents) return 0;
	return Object.values(documents).filter((entry) => {
		const status = asRecord(entry)?.status;
		return status === 'finished' || status === 'skipped_unchanged';
	}).length;
}

/** What continuing a stopped job would cost, or null when its upload is gone. */
export async function resumeEstimate(database: Db, job: ImportJobRow) {
	const stored = await stat(job.artefactPath).catch(() => null);
	if (!stored) return null;
	const playbookId = job.sourceType as KnownPlaybookId;
	const remaining = Math.max(0, job.documentCount - documentsSettled(job.checkpoint));
	const averages = await estimateAveragesFor(database, playbookId);
	return { playbookId, remaining, ...deriveJobBudget(averages, remaining) };
}

/** What is left of a job that stopped at its ceiling: how many documents no run has finished,
 * and the budget for them, estimated the way a new import is. Reads the upload. */
export async function resumePlan(database: Db, job: ImportJobRow) {
	const playbookId = job.sourceType as KnownPlaybookId;
	const reader = await openArtefact(job.artefactPath);
	const documents = await documentsForPlaybook(playbookId, reader);
	const recorded = asRecord(asRecord(job.checkpoint)?.documents) ?? {};
	const left = documents.filter((document) => {
		const status = asRecord(recorded[document.id])?.status;
		return status !== 'finished' && status !== 'skipped_unchanged';
	});
	const averages = await estimateAveragesFor(database, playbookId);
	return {
		playbookId,
		remaining: left.length,
		...deriveJobBudget(averages, left.length)
	};
}

// ---------------------------------------------------------------------------------------
// Reading back a running (or finished) job's live feed for the onboarding page's polling
// endpoint, and accepting the one proposal D7's own mock shows inline on the "first
// accept" screen. The full multi-proposal queue (D4, keyboard C6) is ReviewSurfaces'
// /w/[universe]/proposals?import=, linked to rather than rebuilt here.
// ---------------------------------------------------------------------------------------

export type ImportJobRow = typeof importJob.$inferSelect;
export type ProposalRow = typeof proposal.$inferSelect;

export async function getImportJobRow(database: Db, jobId: string): Promise<ImportJobRow | null> {
	const [row] = await database.select().from(importJob).where(eq(importJob.id, jobId)).limit(1);
	return row ?? null;
}

/** Every proposal this job's plans produced, oldest first, via proposal_plan.import_job_id
 * (added this wave once the review screen needed a real join instead of a time-window
 * approximation). */
export async function proposalsForImportJob(database: Db, jobId: string): Promise<ProposalRow[]> {
	const rows = await database
		.select({ proposal })
		.from(proposal)
		.innerJoin(proposalPlan, eq(proposal.planId, proposalPlan.id))
		.where(eq(proposalPlan.importJobId, jobId))
		.orderBy(proposal.createdAt);
	return rows.map((row) => row.proposal);
}
