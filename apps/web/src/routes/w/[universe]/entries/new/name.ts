/** A typed name as it is stored: trimmed, its runs of blank space one space. Anything that is
 * not text is no name. */
export function newEntryName(value: unknown): string {
	return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}
