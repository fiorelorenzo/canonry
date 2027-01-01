/**
 * The address of an entry on a players' wiki (LOR-2273): the name they were shown, for reading,
 * and the entry's id, which is what finds it. A live slug is made from a name the GM may not have
 * told, so it is never one of their addresses.
 */

/** A name as the part of an address: ASCII, lower case, hyphenated. */
export function slugifyEntityName(name: string): string {
	const base = name
		.normalize('NFKD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
	return base.length > 0 ? base : 'entry';
}

export function playerAddress(shownName: string, entityId: string): string {
	return `${slugifyEntityName(shownName)}-${entityId.replaceAll('-', '')}`;
}

/** The id an address names, whatever name stands beside it. */
export function entryIdAt(address: string): string | undefined {
	const hex = /(?:^|-)([0-9a-f]{32})$/.exec(address)?.[1];
	return hex?.replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
}
