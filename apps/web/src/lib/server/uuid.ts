import { z } from 'zod';

const UUID = z.string().uuid();

/** An id an address or a request names, or null when it cannot be one: it never reaches a
 * uuid column to fail there. */
export function asUuid(value: unknown): string | null {
	const parsed = UUID.safeParse(value);
	return parsed.success ? parsed.data : null;
}
