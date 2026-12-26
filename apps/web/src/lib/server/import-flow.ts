/**
 * The one import, for the two places it starts from (LOR-1598): a world that exists
 * (`/w/[universe]/import`) and the first screen, where the world may not exist yet
 * (`/onboarding`). Three steps over one upload kept on disk:
 *
 * - `previewUpload`: read the file, refuse a format nothing reads (#591), detect the
 *   playbook and estimate. Spends nothing and creates nothing.
 * - `previewAgain`: the same preview for a playbook the GM picked instead.
 * - `startImport`: the one step that spends. It is given how to find the world, so the first
 *   screen creates one only here, on the GM's click, and takes it back if the job is refused.
 *
 * Which driver runs stays behind `#lib/server/onboarding.ts` and `packages/import`.
 */
import { createHash } from 'node:crypto';
import { eq, type Db } from '@canonry/db';
import { universe } from '@canonry/db/schema';
import {
	createImportJobWithinQuota,
	documentsForPlaybook,
	openUploadReader,
	type SourceReader,
	type UploadReader,
	UploadReaderBusyError,
	uploadRefusalReason,
	type UploadRefusalReason
} from '@canonry/import';
import {
	messages,
	type DetectedDetail,
	type DetectedNotice,
	type Locale
} from '#lib/i18n/index.ts';
import { db } from '#lib/server/db.ts';
import { takeStoredRead, takeUnpackedSlot } from '#lib/server/large-work.ts';
import { startQueuedImports } from '#lib/server/import-queue.ts';
import { MAX_IMPORT_UPLOAD_BYTES, MAX_IMPORT_UPLOAD_MB } from '#lib/upload-limits.ts';
import {
	deriveJobBudget,
	detectSource,
	estimateAveragesFor,
	FAKE_DRIVER_SUPPORTED_PLAYBOOKS,
	hasLiveGatewayCredentials,
	importPath,
	ImportQuotaExceededError,
	KNOWN_PLAYBOOK_IDS,
	loadBuiltinPlaybook,
	openStoredUpload,
	PLAYBOOK_LABELS,
	refuseUnreadableUpload,
	storeUpload,
	tempUploadPath,
	type KnownPlaybookId,
	type ReopenedUpload
} from '#lib/server/onboarding.ts';

/** Why "Start import" cannot be pressed. */
export type PreviewBlockedReason = 'no_documents' | 'needs_live_model' | 'generation_off';

export interface ImportPreview {
	stage: 'preview';
	tempId: string;
	fileName: string;
	fileBytes: number;
	playbookId: KnownPlaybookId;
	confident: boolean;
	detail: DetectedDetail | null;
	notices: DetectedNotice[];
	documentCount: number;
	estimatedMinutes: number;
	estimatedCredits: number;
	/** The world has generation switched off: what can be read is read by rules alone. */
	generationOff: boolean;
	blocked: PreviewBlockedReason | null;
	error?: string;
}

export type ImportStep =
	| { ok: true; preview: ImportPreview }
	| { ok: false; status: number; error: string; preview?: ImportPreview };

export function isKnownPlaybookId(value: unknown): value is KnownPlaybookId {
	return typeof value === 'string' && (KNOWN_PLAYBOOK_IDS as readonly string[]).includes(value);
}

/** What the page needs to offer an import, whatever world it goes to. */
export function intakeData() {
	return {
		playbookLabels: PLAYBOOK_LABELS,
		playbookIds: KNOWN_PLAYBOOK_IDS,
		fakeDriverSupported: hasLiveGatewayCredentials() ? null : [...FAKE_DRIVER_SUPPORTED_PLAYBOOKS]
	};
}

async function estimateFor(playbookId: KnownPlaybookId, documentCount: number) {
	const averages = await estimateAveragesFor(db(), playbookId);
	return deriveJobBudget(averages, documentCount);
}

async function preview(input: {
	tempId: string;
	fileName: string;
	fileBytes: number;
	playbookId: KnownPlaybookId;
	confident: boolean;
	detail: DetectedDetail | null;
	notices: DetectedNotice[];
	reader: SourceReader;
	generation: boolean;
}): Promise<ImportPreview> {
	const documents = await documentsForPlaybook(input.playbookId, input.reader);
	const { estimate } = await estimateFor(input.playbookId, documents.length);
	const path = importPath(input.playbookId, input.generation);
	const byRules = path === 'rules';
	return {
		stage: 'preview',
		tempId: input.tempId,
		fileName: input.fileName,
		fileBytes: input.fileBytes,
		playbookId: input.playbookId,
		confident: input.confident,
		detail: input.detail,
		notices: input.notices,
		documentCount: documents.length,
		estimatedMinutes: byRules ? 1 : estimate.estimatedMinutes,
		estimatedCredits: byRules ? 0 : estimate.estimatedCredits,
		generationOff: !input.generation,
		blocked:
			documents.length === 0
				? 'no_documents'
				: path === 'needs_model'
					? 'needs_live_model'
					: path === 'generation_off'
						? 'generation_off'
						: null
	};
}

/** Who is importing, in which language, and whether the world they import into has
 * generation on (a world not made yet has). */
export interface Importer {
	userId: string;
	locale: Locale;
	generation: boolean;
}

/** `placeHeld` is whether the request guard already holds this upload's place
 * (`arrivesLarge`). */
export async function previewUpload(
	form: FormData,
	{ userId, locale, generation, placeHeld = false }: Importer & { placeHeld?: boolean }
): Promise<ImportStep> {
	const t = messages(locale).import.upload.errors;
	const file = form.get('file');
	if (!(file instanceof File) || file.size === 0) {
		return { ok: false, status: 400, error: t.chooseFile };
	}
	if (file.size > MAX_IMPORT_UPLOAD_BYTES) {
		return { ok: false, status: 413, error: t.tooLarge(MAX_IMPORT_UPLOAD_MB) };
	}
	const bytes = new Uint8Array(await file.arrayBuffer());
	// A small file can unpack into a large one, which is what has to fit in memory.
	const release = placeHeld ? () => {} : takeUnpackedSlot(userId, bytes);
	if (!release) return busy(locale);
	try {
		return await readUpload(file.name, bytes, { userId, locale, generation });
	} finally {
		release();
	}
}

type Refused = Extract<ImportStep, { ok: false }>;

const refusedFile = (locale: Locale, fileName: string, reason: UploadRefusalReason): Refused => ({
	ok: false,
	status: 400,
	error: messages(locale).import.upload.errors.refusedFile(fileName, reason)
});

/** What `read` returns, or the refusal for a file the reader could not get through. Any
 * other failure is thrown. */
async function orRefused<T>(
	locale: Locale,
	fileName: string,
	read: () => Promise<T>
): Promise<T | Refused> {
	try {
		return await read();
	} catch (err) {
		if (err instanceof UploadReaderBusyError) return busy(locale);
		const reason = uploadRefusalReason(err);
		if (!reason) throw err;
		return refusedFile(locale, fileName, reason);
	}
}

async function readUpload(
	fileName: string,
	bytes: Uint8Array,
	importer: Importer
): Promise<ImportStep> {
	let reader: UploadReader;
	try {
		// In a process of its own, where the OneNote files an archive holds become pages and
		// Kanka records are read.
		reader = await openUploadReader(bytes, fileName, { owner: importer.userId });
	} catch (err) {
		if (err instanceof UploadReaderBusyError) return busy(importer.locale);
		const reason = uploadRefusalReason(err);
		if (!reason) console.error('reading an upload failed:', err);
		return refusedFile(importer.locale, fileName, reason ?? 'damaged');
	}
	try {
		return await orRefused(importer.locale, fileName, () =>
			previewUploaded(fileName, bytes, reader, importer)
		);
	} finally {
		reader.close();
	}
}

async function previewUploaded(
	fileName: string,
	bytes: Uint8Array,
	reader: UploadReader,
	{ userId, locale, generation }: Importer
): Promise<ImportStep> {
	const t = messages(locale).import.upload.errors;
	// #591: refused before anything is stored, so no path leads from this upload to a job.
	const refusal = await refuseUnreadableUpload(reader);
	if (refusal) {
		return {
			ok: false,
			status: 400,
			error: t.unreadableFormat(refusal.format, refusal.path)
		};
	}
	const detected = await detectSource(reader);
	const { tempId } = await storeUpload(bytes, fileName, userId);
	return {
		ok: true,
		preview: await preview({
			tempId,
			fileName,
			fileBytes: bytes.byteLength,
			playbookId: detected.playbookId,
			confident: detected.confident,
			detail: detected.detail,
			notices: detected.notices,
			reader,
			generation
		})
	};
}

function storedUpload(form: FormData) {
	const tempId = String(form.get('tempId') ?? '');
	const playbookId = form.get('playbookId');
	if (!isKnownPlaybookId(playbookId)) return null;
	return {
		tempId,
		playbookId,
		fileName: String(form.get('fileName') ?? 'upload'),
		fileBytes: Number(form.get('fileBytes') ?? 0)
	};
}

export async function previewAgain(form: FormData, importer: Importer): Promise<ImportStep> {
	const stored = storedUpload(form);
	const release = stored
		? await takeStoredRead(importer.userId, tempUploadPath(stored.tempId))
		: null;
	if (stored && !release) return busy(importer.locale);
	try {
		return await showAgain(stored, importer);
	} finally {
		release?.();
	}
}

const busy = (locale: Locale): Refused => ({
	ok: false,
	status: 429,
	error: messages(locale).import.upload.errors.serverBusy
});

async function showAgain(
	stored: ReturnType<typeof storedUpload>,
	{ userId, locale, generation }: Importer
): Promise<ImportStep> {
	const lost = {
		ok: false as const,
		status: 400,
		error: messages(locale).import.upload.errors.lostUpload
	};
	if (!stored) return lost;
	return orRefused(locale, stored.fileName, async () => {
		const upload = await openStoredUpload(stored.tempId, userId);
		if (!upload) return lost;
		try {
			return {
				ok: true as const,
				preview: await preview({
					...stored,
					confident: true,
					detail: null,
					notices: [],
					reader: upload.reader,
					generation
				})
			};
		} finally {
			upload.reader.close();
		}
	});
}

/** Switches a world's generation on, which the caller has checked the account may do. */
export async function turnGenerationOn(database: Db, universeId: string): Promise<void> {
	await database.update(universe).set({ aiEnabled: true }).where(eq(universe.id, universeId));
}

/** The world an import goes to, and how to take back one that was made only for it. */
export interface ImportTarget {
	universeId: string;
	discard?: () => Promise<void>;
}

type Started = { ok: true; jobId: string } | Extract<ImportStep, { ok: false }>;

export async function startImport(
	form: FormData,
	input: Importer & { target: () => Promise<ImportTarget> }
): Promise<Started> {
	const stored = storedUpload(form);
	const release = stored ? await takeStoredRead(input.userId, tempUploadPath(stored.tempId)) : null;
	if (stored && !release) return busy(input.locale);
	try {
		return await admitAndStart(stored, input);
	} finally {
		release?.();
	}
}

async function admitAndStart(
	stored: ReturnType<typeof storedUpload>,
	input: Importer & { target: () => Promise<ImportTarget> }
): Promise<Started> {
	const lost = {
		ok: false as const,
		status: 400,
		error: messages(input.locale).import.upload.errors.lostUpload
	};
	if (!stored) return lost;
	return orRefused(input.locale, stored.fileName, async () => {
		const upload = await openStoredUpload(stored.tempId, input.userId);
		if (!upload) return lost;
		try {
			return await admitStored(stored, upload, input);
		} finally {
			upload.reader.close();
		}
	});
}

async function admitStored(
	stored: NonNullable<ReturnType<typeof storedUpload>>,
	{ bytes, reader }: ReopenedUpload,
	input: Importer & { target: () => Promise<ImportTarget> }
): Promise<Started> {
	const t = messages(input.locale).import.upload.errors;
	const { tempId, playbookId } = stored;
	const shown = await preview({
		...stored,
		confident: true,
		detail: null,
		notices: [],
		reader,
		generation: input.generation
	});
	const refused = (error: string) => ({ ok: false as const, status: 400, error, preview: shown });
	if (shown.blocked) {
		const label = PLAYBOOK_LABELS[playbookId];
		return refused(
			shown.blocked === 'no_documents'
				? t.noDocumentsFound
				: shown.blocked === 'generation_off'
					? t.generationOff(label)
					: t.needsLiveModel(label)
		);
	}

	const documents = await documentsForPlaybook(playbookId, reader);
	const playbook = await loadBuiltinPlaybook(playbookId);
	const { estimate, budgetCredits } = await estimateFor(playbookId, documents.length);
	const target = await input.target();
	let job;
	try {
		job = await createImportJobWithinQuota(db(), {
			universeId: target.universeId,
			createdBy: input.userId,
			locale: input.locale,
			// What `shown` quoted: a parser's import costs nothing and stays one.
			reading: input.generation ? 'model' : 'rules',
			sourceType: playbookId,
			playbook: playbook.id,
			playbookVersion: playbook.version,
			artefactPath: tempUploadPath(tempId),
			artefactBytes: bytes.byteLength,
			artefactSha256: createHash('sha256').update(bytes).digest('hex'),
			documentCount: documents.length,
			budgetCredits,
			estimate: { ...estimate, estimatedCredits: shown.estimatedCredits }
		});
	} catch (err) {
		// A refused import leaves nothing behind, the world made for it included.
		await target.discard?.();
		if (!(err instanceof ImportQuotaExceededError)) throw err;
		return refused(
			err.reason === 'jobs_quota'
				? t.refused.jobsQuota
				: err.reason === 'documents_quota'
					? t.refused.documentsQuota
					: t.refused.insufficientCredits
		);
	}
	// Starts it now when there is a place, and leaves it waiting when there is not.
	await startQueuedImports(db());
	return { ok: true, jobId: job.id };
}
