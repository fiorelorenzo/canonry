import { playerAddress } from '@canonry/lang';

/** The address a player's link has for an entry: the name it is shown by and the start of its
 * id, which is what finds it (LOR-2273). */
export const addressOf = (row: { id: string; name?: string }): string =>
	playerAddress(row.name ?? '', row.id);
