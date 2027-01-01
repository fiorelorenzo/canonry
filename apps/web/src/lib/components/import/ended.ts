/** An import that ended is news, said once: the key to remember having said it, or `null` when
 * there is nothing new to say. */
import type { ImportSign } from './sign.ts';

export function importNews(sign: ImportSign | null, said: string | null): string | null {
	if (!sign || (sign.state !== 'finished' && sign.state !== 'stopped')) return null;
	const key = `${sign.jobId}:${sign.state}`;
	return key === said ? null : key;
}
