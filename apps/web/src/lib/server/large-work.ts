/**
 * A large upload stays in memory while it is received, unpacked or read again, so only a few
 * may be at once in the process, and one per account (LOR-1702). The request guard and every
 * read of an upload take their places here. An archive counts for what it unpacks to
 * (LOR-1714).
 */
import { readFile, stat } from 'node:fs/promises';
import { declaredUnpackedBytes } from '@canonry/import';

export const MAX_LARGE_WORK = 2;
/** Below this a body or a file is nobody's concern: adapter-node's own default limit. */
export const LARGE_BYTES = 512 * 1024;

const holders = new Set<string>();

/** A place for `account`: the call that gives it back, or null when there is none. */
export function takeLargeSlot(account: string): (() => void) | null {
	if (holders.size >= MAX_LARGE_WORK || holders.has(account)) return null;
	holders.add(account);
	return () => {
		holders.delete(account);
	};
}

/** The same for work on bytes already at hand: a place when they unpack to a large file. */
export function takeUnpackedSlot(account: string, bytes: Uint8Array): (() => void) | null {
	return Math.max(bytes.byteLength, declaredUnpackedBytes(bytes)) > LARGE_BYTES
		? takeLargeSlot(account)
		: () => {};
}

/** The same before reading a stored file. A small one that unpacks to little, or one that is
 * not there, needs no place. */
export async function takeStoredRead(account: string, file: string): Promise<(() => void) | null> {
	const size = await stat(file).then(
		(found) => found.size,
		() => 0
	);
	if (size > LARGE_BYTES) return takeLargeSlot(account);
	// Small enough to read here and see what its directory declares.
	const bytes = await readFile(file).catch(() => null);
	return bytes ? takeUnpackedSlot(account, bytes) : () => {};
}
