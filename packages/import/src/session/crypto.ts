/**
 * Sound at rest: AES-256-GCM, one random key per recording, that key wrapped by the server's
 * (`RECORDINGS_ENCRYPTION_KEY`). Deleting a recording's sound drops its key and its files.
 */
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;

/** The server's key, from `RECORDINGS_ENCRYPTION_KEY` (`openssl rand -base64 32`). */
export function readRecordingsKey(env: Record<string, string | undefined>): Buffer {
	const value = env.RECORDINGS_ENCRYPTION_KEY;
	const key = value ? Buffer.from(value, 'base64') : null;
	if (!key || key.length !== KEY_BYTES) {
		throw new Error(
			'RECORDINGS_ENCRYPTION_KEY is not a 32 byte key (`openssl rand -base64 32`): nothing can be recorded without it.'
		);
	}
	return key;
}

/** `plain`, sealed with `key` and bound to `aad`: iv, tag, ciphertext. */
export function seal(key: Buffer, plain: Uint8Array, aad: string): Buffer {
	const iv = randomBytes(IV_BYTES);
	const cipher = createCipheriv(ALGORITHM, key, iv);
	cipher.setAAD(Buffer.from(aad));
	const body = Buffer.concat([cipher.update(plain), cipher.final()]);
	return Buffer.concat([iv, cipher.getAuthTag(), body]);
}

export function open(key: Buffer, sealed: Buffer, aad: string): Buffer {
	const decipher = createDecipheriv(ALGORITHM, key, sealed.subarray(0, IV_BYTES));
	decipher.setAAD(Buffer.from(aad));
	decipher.setAuthTag(sealed.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
	return Buffer.concat([decipher.update(sealed.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]);
}

export function newDataKey(master: Buffer, recordingId: string): string {
	return seal(master, randomBytes(KEY_BYTES), recordingId).toString('base64');
}

export function unwrapDataKey(master: Buffer, wrapped: string, recordingId: string): Buffer {
	return open(master, Buffer.from(wrapped, 'base64'), recordingId);
}

/** What the GM typed is sealed with a key of its own: the recap shows it after the sound and the
 * sound's key are gone, and it goes when the recording is deleted. */
const noteKey = (master: Buffer, recordingId: string) =>
	createHmac('sha256', master).update(`note:${recordingId}`).digest();

export function sealNote(master: Buffer, recordingId: string, text: string): string {
	return seal(noteKey(master, recordingId), Buffer.from(text), recordingId).toString('base64');
}

export function openNote(master: Buffer, recordingId: string, sealed: string): string {
	return open(noteKey(master, recordingId), Buffer.from(sealed, 'base64'), recordingId).toString();
}
