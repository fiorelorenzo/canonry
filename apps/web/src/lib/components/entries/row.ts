/**
 * One row of the entry list as the loader hands it over: enough for the table and for the
 * preview beside it, so moving the selection asks the server for nothing (LOR-1597).
 */
import type { EntityNeighbour } from '@canonry/db';
import type { EntityKindKey } from '@canonry/db/schema';

export interface EntryRow {
	id: string;
	name: string;
	type: EntityKindKey;
	slug: string;
	/** The entry's opening, without its secret and GM-note blocks. */
	preview: string;
	/** Which of those blocks it holds, for the preview to say so in words. */
	holds: { secret: boolean; gmnote: boolean };
	updatedAt: Date;
	relationCount: number;
	factCount: number;
	revealed: boolean;
	waitingCount: number;
	/** The first linked entries by name, and how many there are in all. */
	linked: EntityNeighbour[];
	linkedTotal: number;
}
