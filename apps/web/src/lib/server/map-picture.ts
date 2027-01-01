/** The entries and lines a small map draws (LV1, LV6). */
import { inArray, strongestEntries, type Db } from '@canonry/db';
import { entity } from '@canonry/db/schema';

export interface MapPicture {
	entries: Array<{ id: string; slug: string; name: string; type: string; cover: string | null }>;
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
	const covers = new Map(
		rows.length === 0
			? []
			: (
					await db
						.select({ id: entity.id, cover: entity.coverAssetId })
						.from(entity)
						.where(
							inArray(
								entity.id,
								rows.map((row) => row.id)
							)
						)
				).map((row) => [row.id, row.cover])
	);
	return {
		entries: rows.map(({ id, slug, name, kind }) => ({
			id,
			slug,
			name,
			type: kind,
			cover: covers.get(id) ?? null
		})),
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
