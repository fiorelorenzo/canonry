/**
 * LOR-1263: recording a played session, as the app composes it. Off unless `SESSION_RECORDING` is
 * exactly `on` and the server has its key (`RECORDINGS_ENCRYPTION_KEY`): off, every route answers
 * 404 and no job runs, while the sweep still deletes what is left on disk.
 */
import path from 'node:path';
import { error } from '@sveltejs/kit';
import { gatewayTranscriber, readGatewayCredentials, resolveModel } from '@canonry/ai';
import { universeAccessBySlug, type UniverseAccess } from '@canonry/db';
import {
	claimRecording,
	ffmpegTools,
	gatewayReader,
	readMediaRoot,
	readRecordingsKey,
	RecordingFiles,
	runRecording,
	SessionError,
	sweepRecordings,
	type SessionDeps,
	type SessionErrorCode,
	type SessionStore,
	type SweepStore
} from '@canonry/import';
import { messages, type Locale } from '#lib/i18n/index.ts';
import { db } from './db.ts';
import { DurableJobPoller } from './jobs/queue.ts';
import { env } from './runtime-env.ts';

export function recordingEnabled(): boolean {
	return env.SESSION_RECORDING === 'on' && Boolean(env.RECORDINGS_ENCRYPTION_KEY);
}

const files = () => new RecordingFiles(path.join(readMediaRoot(env), '.recordings'));

const sweepStore = (): SweepStore => ({ db: db(), files: files(), now: () => new Date() });

export function sessionStore(): SessionStore {
	return { ...sweepStore(), masterKey: readRecordingsKey(env) };
}

export function sessionDeps(): SessionDeps {
	return {
		...sessionStore(),
		audio: ffmpegTools(),
		transcriber: async () =>
			gatewayTranscriber(await resolveModel(db(), 'transcription'), readGatewayCredentials(env)),
		reader: async () => {
			const model = await resolveModel(db(), 'premium');
			return { model, read: gatewayReader(model, readGatewayCredentials(env)) };
		}
	};
}

const STATUS: Record<SessionErrorCode, number> = {
	notFound: 404,
	aiOff: 403,
	state: 409,
	consent: 409,
	paused: 409,
	taken: 409,
	conflict: 409,
	credits: 402,
	tooLarge: 413,
	invalid: 400
};

/** Runs `work`, answering a refusal of the engine with its status and code. */
export async function answering(work: () => Promise<unknown>): Promise<Response> {
	try {
		const result = await work();
		return Response.json(result ?? { ok: true });
	} catch (refusal) {
		if (!(refusal instanceof SessionError)) throw refusal;
		return Response.json(
			{ code: refusal.code, message: refusal.message },
			{ status: STATUS[refusal.code] }
		);
	}
}

interface GmEvent {
	params: { universe?: string };
	locals: { user: { id: string } | null; locale: Locale };
	request?: Request;
}

/** The account whose browser captured what is being sent. */
export const ACCOUNT_HEADER = 'x-account';

/**
 * The world, for its GM (owner or editor) and nobody else: a viewer, a stranger and a server with
 * recording off all get the same 404. A `+server.ts` inherits no layout's check. What one account
 * captured is taken from that account alone: a tab left open while somebody else signed in sends
 * nothing under their name.
 */
export async function requireRecordingAccess(
	event: GmEvent
): Promise<UniverseAccess & { userId: string }> {
	const notFound = messages(event.locals.locale).table.server.notFound;
	const slug = event.params.universe;
	if (!recordingEnabled() || !event.locals.user || !slug) error(404, notFound);
	const access = await universeAccessBySlug(db(), slug, event.locals.user.id);
	if (!access || access.role === 'viewer') error(404, notFound);
	const captured = event.request?.headers.get(ACCOUNT_HEADER);
	if (captured && captured !== event.locals.user.id) error(403, notFound);
	return { ...access, userId: event.locals.user.id };
}

const SWEEP_EVERY_MS = 60_000;

let started = false;

/** Starts this process's recording worker (one job at a time) and its sweep, once. Never under
 * vitest, for the reason `startCanonSaveJobWorker` gives. */
export function startRecordingWorker(): void {
	if (process.env.VITEST || started) return;
	started = true;
	if (recordingEnabled()) {
		new DurableJobPoller(
			{ pollIntervalMs: 5_000, maxConcurrent: 1 },
			{
				claimNext: (holder) => claimRecording(sessionStore(), holder),
				run: (row) => runRecording(sessionDeps(), row)
			}
		).start();
	}
	// Deleting needs no key: what was recorded is swept even once recording is turned off and the
	// key taken away.
	const sweep = () =>
		sweepRecordings(sweepStore()).catch((error: unknown) => {
			console.error('recording sweep failed', error);
		});
	setInterval(sweep, SWEEP_EVERY_MS).unref();
	void sweep();
}
