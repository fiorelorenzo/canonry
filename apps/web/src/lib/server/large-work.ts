/**
 * A large upload stays in memory while it is received, unpacked or read again, so only a few
 * may be at once in the process, and one per account (LOR-1702). The request guard and every
 * read of a stored file take their places here.
 */
import { stat } from 'node:fs/promises';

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

/** The same before reading a stored file. A small one, or one that is not there, needs no
 * place. */
export async function takeStoredRead(account: string, file: string): Promise<(() => void) | null> {
	const size = await stat(file).then(
		(found) => found.size,
		() => 0
	);
	return size > LARGE_BYTES ? takeLargeSlot(account) : () => {};
}
