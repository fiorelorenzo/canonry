/** LOR-1263: what every part of a recording's life is given, its limits and its refusals. */
import type { Db } from '@canonry/db';
import type { RecordingState } from '@canonry/db/schema';
import type { RecordingFiles } from './files.js';

export interface SessionStore {
	db: Db;
	files: RecordingFiles;
	/** The server's key, which wraps each recording's own. */
	masterKey: Buffer;
	now(): Date;
	/** Smaller or larger limits than `CAPS`. */
	caps?: Partial<typeof CAPS>;
}

/** What deleting sound needs: no key, so the sweep runs where none is set. */
export type SweepStore = Omit<SessionStore, 'masterKey'>;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** A recording that nobody closed is closed at this length. */
export const LIVE_CAP_MS = 8 * HOUR;
/** No chunk for this long while recording: the device is interrupted. */
export const INTERRUPTED_AFTER_MS = 2 * MINUTE;
/** No chunk for this long: the server closes the recording. */
export const IDLE_CLOSE_MS = 30 * MINUTE;
/** How long a stopped device has to send what it still holds before the server calls it gone. */
export const FINISHING_MS = 10 * MINUTE;
/** How long the server waits, after the GM ended it, for a gone device before it writes out what
 * it has. One the GM never ended is never written out by itself. */
export const DEVICE_WAIT_MS = 24 * HOUR;
/** A recording never started, or an upload never finished. */
export const DRAFT_EXPIRY_MS = 24 * HOUR;
/** Consent answers stand for one evening: a start asks again after this. */
export const EVENING_MS = 12 * HOUR;
/** The device's clock for a moment of the recording runs behind the server's by about one trip. */
export const CLOCK_SKEW_MS = 1000;
/** Sound is never kept longer than this, whatever went wrong. */
export const AUDIO_MAX_AGE_MS = 7 * 24 * HOUR;
/** How long the GM has to name the voices of one microphone before the recap is read without. */
export const NAMING_GRACE_MS = 10 * MINUTE;
export const MAX_ATTEMPTS = 3;
/** Hours held when a recording starts, or fewer when the balance covers fewer. */
export const HOLD_HOURS_AT_START = 4;
export const MAX_CHUNK_BYTES = 8 * 1024 * 1024;
const GIB = 1024 * 1024 * 1024;
/** The sound kept at once, by one recording, one account and one world, and the length one
 * recording is decoded up to, its tracks together. */
export const CAPS = {
	recordingBytes: 2 * GIB,
	accountBytes: 6 * GIB,
	worldBytes: 4 * GIB,
	decodedSeconds: 48 * 3600
};
/** The longest one file of sound is decoded. */
export const MAX_TRACK_SECONDS = 12 * 3600;
export const MAX_TRACKS = 20;
export const MAX_TRANSCRIPT_BYTES = 5 * 1024 * 1024;

export const LIVE_STATES = ['recording', 'paused', 'interrupted'] as const;

/** States a recording is in once its sound has served or never will. */
export const SOUND_GONE_STATES: readonly RecordingState[] = [
	'naming_speakers',
	'proposing',
	'in_review',
	'done',
	'discarded',
	'expired',
	'deleted'
];

export type SessionErrorCode =
	| 'notFound'
	| 'aiOff'
	| 'state'
	| 'consent'
	| 'paused'
	| 'taken'
	| 'conflict'
	| 'credits'
	| 'tooLarge'
	| 'invalid';

/** A refusal a route answers with, by its code. */
export class SessionError extends Error {
	constructor(
		readonly code: SessionErrorCode,
		message: string
	) {
		super(message);
		this.name = 'SessionError';
	}
}
