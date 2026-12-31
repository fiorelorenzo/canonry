/** The entries and lines a small map draws (LV1, LV6). */
import { strongestEntries, type Db } from '@canonry/db';

export interface MapPicture {
	entries: Array<{ id: string; slug: string; name: string; type: string }>;
	links: Array<{
		/** The link's predicate, to tell two links of the same pair apart. */
		predicate: string;
		a: number;
		b: number;
		style: 'written' | 'proposed' | 'derived';
		byModel: boolean;
		read: boolean;
		words: string;
	}>;
}

/** The most linked entries, or the surroundings of `around`: links by their place in the list. */
export async function mapPicture(
	db: Db,
	universeId: string,
	limit: number,
	around: readonly string[] = []
): Promise<MapPicture> {
	const rows = await strongestEntries(db, universeId, limit, around);
	const at = new Map(rows.map((row, index) => [row.id, index]));
	return {
		entries: rows.map(({ id, slug, name, kind }) => ({ id, slug, name, type: kind })),
		links: rows.flatMap((row, a) =>
			row.links.map(({ to, predicate, style, read }) => ({
				predicate,
				a,
				b: at.get(to)!,
				style,
				byModel: false,
				read,
				// A small map opens no line, so no line says anything.
				words: ''
			}))
		)
	};
}
