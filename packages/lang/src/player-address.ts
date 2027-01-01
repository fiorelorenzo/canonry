/**
 * The address of an entry on a players' wiki (LOR-2273): the name they were shown, for reading,
 * and the start of the entry's id, which is what finds it. A live slug is made from a name the GM
 * may not have told, so it is never one of their addresses.
 */

/** As much of an id as an address carries, unless two entries of a world share it. */
export const ADDRESS_ID_LENGTH = 10;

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

export function playerAddress(
	shownName: string,
	entityId: string,
	length: number = ADDRESS_ID_LENGTH
): string {
	return `${slugifyEntityName(shownName)}-${entityId.replaceAll('-', '').slice(0, length)}`;
}

/** The start of an id that an address carries, whatever name stands beside it. */
export function addressKey(address: string): string | undefined {
	return /(?:^|-)([0-9a-f]{10,32})$/.exec(address)?.[1];
}
