import { playerAddress } from '@canonry/lang';

/** The address a player's link has for an entry. It is found by its id, so no name is written
 * beside it here (LOR-2273). */
export const addressOf = (row: { id: string }): string => playerAddress('', row.id);
