/** The entries and lines a small map draws (LV1, LV6). */
import { inArray, strongestEntries, type Db } from '@canonry/db';
import { entity } from '@canonry/db/schema';
import { MENTION_KEY } from '#lib/map/link-detail.ts';
import { namings } from '#lib/server/entry-mentions.ts';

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
	const links = rows.flatMap((row, a) =>
		row.links.map(({ to, predicate, style, read }) => ({
			predicate,
			a,
			b: at.get(to)!,
			style: style as MapPicture['links'][number]['style'],
			byModel: false,
			read,
			// A small map opens no line, so no line says anything.
			words: ''
		}))
	);
	// And a line for a name in a text, where nothing else joins the two.
	const joined = new Set(links.flatMap(({ a, b }) => [`${a} ${b}`, `${b} ${a}`]));
	for (const { from, to } of await namings(db, universeId, new Set(at.keys()))) {
		const [a, b] = [at.get(from)!, at.get(to)!];
		if (joined.has(`${a} ${b}`)) continue;
		joined.add(`${a} ${b}`).add(`${b} ${a}`);
		links.push({
			predicate: MENTION_KEY,
			a,
			b,
			style: 'derived',
			byModel: false,
			read: false,
			words: ''
		});
	}
	return {
		entries: rows.map(({ id, slug, name, kind }) => ({
			id,
			slug,
			name,
			type: kind,
			cover: covers.get(id) ?? null
		})),
		links
	};
}
