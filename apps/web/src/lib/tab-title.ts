/** What a browser tab says: the page, then the world it is in, then Canonry (LOR-2266). One
 * format, so a row of tabs reads as one product. */
export function tabTitle(...parts: (string | null | undefined)[]): string {
	return [...parts.filter(Boolean), 'Canonry'].join(' · ');
}
