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
import { ArchiveSourceReader, DEFAULT_ARCHIVE_LIMITS, type SourceReader } from '@canonry/import';
import {
	messages,
	type DetectedDetail,
	type DetectedNotice,
	type Locale
} from '#lib/i18n/index.ts';
import { db } from '#lib/server/db.ts';
import { takeStoredRead } from '#lib/server/large-work.ts';
import { MAX_IMPORT_UPLOAD_BYTES, MAX_IMPORT_UPLOAD_MB } from '#lib/upload-limits.ts';
import {
	admitAndCreateImportJob,
	deriveJobBudget,
	detectSource,
	documentsForPlaybook,
	estimateAveragesFor,
	FAKE_DRIVER_SUPPORTED_PLAYBOOKS,
	hasLiveGatewayCredentials,
	IMPORT_CONCURRENCY_LIMIT,
	importPath,
	ImportQuotaExceededError,
	KNOWN_PLAYBOOK_IDS,
	loadBuiltinPlaybook,
	openStoredUpload,
	PLAYBOOK_LABELS,
	refuseUnreadableUpload,
	startImportRun,
	reserveImportRun,
	storeUpload,
	tempUploadPath,
	type KnownPlaybookId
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

export async function previewUpload(
	form: FormData,
	{ userId, locale, generation }: Importer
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
	let reader: ArchiveSourceReader;
	try {
		reader = ArchiveSourceReader.openUpload(bytes, file.name, DEFAULT_ARCHIVE_LIMITS);
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		return { ok: false, status: 400, error: t.unreadableFile(file.name, message) };
	}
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
	const { tempId } = await storeUpload(bytes, file.name, userId);
	return {
		ok: true,
		preview: await preview({
			tempId,
			fileName: file.name,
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

const busy = (locale: Locale) => ({
	ok: false as const,
	status: 429,
	error: messages(locale).import.upload.errors.serverBusy
});

async function showAgain(
	stored: ReturnType<typeof storedUpload>,
	{ userId, locale, generation }: Importer
): Promise<ImportStep> {
	const upload = stored && (await openStoredUpload(stored.tempId, userId));
	if (!stored || !upload) {
		return { ok: false, status: 400, error: messages(locale).import.upload.errors.lostUpload };
	}
	return {
		ok: true,
		preview: await preview({
			...stored,
			confident: true,
			detail: null,
			notices: [],
			reader: upload.reader,
			generation
		})
	};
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
	const t = messages(input.locale).import.upload.errors;
	const upload = stored && (await openStoredUpload(stored.tempId, input.userId));
	if (!stored || !upload) return { ok: false, status: 400, error: t.lostUpload };
	const { tempId, playbookId } = stored;
	const { bytes, reader } = upload;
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
	const { estimate, budgetCredits, timeoutMs } = await estimateFor(playbookId, documents.length);
	// Before the world is made for it: a refused import leaves nothing behind.
	const releaseRun = reserveImportRun(input.userId);
	if (!releaseRun) return { ok: false, status: 429, error: t.importsBusy, preview: shown };
	try {
		return await runImport(await input.target());
	} finally {
		releaseRun();
	}

	async function runImport(target: ImportTarget): Promise<Started> {
		let admission;
		try {
			admission = await admitAndCreateImportJob(db(), {
				universeId: target.universeId,
				createdBy: input.userId,
				sourceType: playbookId,
				playbook: playbook.id,
				playbookVersion: playbook.version,
				artefactPath: tempUploadPath(tempId),
				artefactBytes: bytes.byteLength,
				artefactSha256: createHash('sha256').update(bytes).digest('hex'),
				documentCount: documents.length,
				budgetCredits,
				estimate: { ...estimate, estimatedCredits: shown.estimatedCredits },
				concurrencyLimit: IMPORT_CONCURRENCY_LIMIT
			});
		} catch (err) {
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

		if (admission.admitted) {
			startImportRun(db(), {
				dbJobId: admission.jobId,
				universeId: target.universeId,
				sourceSystem: playbookId,
				userId: input.userId,
				playbook,
				documents,
				artefactPath: tempUploadPath(tempId),
				budgetCredits,
				timeoutMs,
				locale: input.locale
			});
		}
		return { ok: true, jobId: admission.jobId };
	}
}
