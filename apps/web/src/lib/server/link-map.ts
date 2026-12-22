/**
 * LOR-1273: the map of links of one world, for its members only. Nothing here applies a
 * revelation rule, so it never reaches the players.
 */
import {
	claimsHoldingAt,
	eq,
	predicateWords,
	proposedLinks,
	sessionsForUniverse,
	type Db
} from '@canonry/db';
import { entity, entityKind } from '@canonry/db/schema';
import { kindCatalogueFor } from '#lib/server/kinds.ts';
import { layoutMap } from '#lib/map/layout.ts';
import type { DatedLink, LineStyle, MapData, MapLink } from '#lib/map/types.ts';

/** What is sent at first: this many links out from the centre, and no more than this many
 * entries. */
export const NEIGHBOURHOOD_DEPTH = 2;
export const NEIGHBOURHOOD_ENTRIES = 150;

interface Edge {
	a: string;
	b: string;
	predicateId: string;
	style: LineStyle;
	read: boolean;
	byModel: boolean;
	from: number | null;
	to: number | null;
}

export async function linkMap(
	db: Db,
	universeId: string,
	options: { center: string | null; whole: boolean; locale: string }
): Promise<MapData> {
	const [rows, claims, proposed, sessions, kinds] = await Promise.all([
		db
			.select({ id: entity.id, slug: entity.slug, name: entity.name, kind: entityKind.key })
			.from(entity)
			.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
			.where(eq(entity.universeId, universeId))
			.orderBy(entity.name, entity.id),
		claimsHoldingAt(db, universeId, null),
		proposedLinks(db, universeId),
		sessionsForUniverse(db, universeId),
		kindCatalogueFor(db, universeId, options.locale)
	]);

	const edges: Edge[] = [
		...claims.flatMap((c) =>
			c.objectEntityId === null
				? []
				: [
						{
							a: c.subjectEntityId,
							b: c.objectEntityId,
							predicateId: c.predicateId,
							style: c.derivation ? ('derived' as const) : ('written' as const),
							read: c.sourceKind === 'reading',
							byModel: false,
							from: c.validFrom,
							to: c.validTo
						}
					]
		),
		...proposed.map((p) => ({
			a: p.subjectEntityId,
			b: p.objectEntityId,
			predicateId: p.predicateId,
			style: 'proposed' as const,
			read: false,
			byModel: p.byModel,
			from: p.validFrom,
			to: p.validTo
		}))
	];

	const indexOf = new Map(rows.map((row, index) => [row.id, index]));
	const pairs = edges.map((e) => [indexOf.get(e.a)!, indexOf.get(e.b)!] as const);
	let center = rows.findIndex((row) => row.slug === options.center);
	if (center === -1 && rows.length > 0) {
		const links = new Array<number>(rows.length).fill(0);
		for (const [a, b] of pairs) {
			links[a]!++;
			links[b]!++;
		}
		center = links.indexOf(Math.max(...links));
	}
	const placed = center === -1 ? [] : layoutMap(rows.length, pairs, center);

	let shown = [...rows.keys()];
	if (!options.whole && rows.length > NEIGHBOURHOOD_ENTRIES) {
		shown = shown
			.filter((i) => placed[i]!.depth <= NEIGHBOURHOOD_DEPTH)
			.sort((a, b) => placed[a]!.depth - placed[b]!.depth || a - b)
			.slice(0, NEIGHBOURHOOD_ENTRIES);
	}
	const sent = new Map(shown.map((row, index) => [row, index]));

	const words = await predicateWords(
		db,
		edges.map((e) => e.predicateId),
		options.locale
	);
	const predicateAt = new Map([...words.keys()].map((id, index) => [id, index]));

	const links: MapLink[] = [];
	const dated: DatedLink[] = [];
	for (const [index, edge] of edges.entries()) {
		const [a, b] = pairs[index]!;
		const p = predicateAt.get(edge.predicateId)!;
		const { style, from, to } = edge;
		if (from !== null || to !== null) {
			const named = (i: number) => ({ name: rows[i]!.name, slug: rows[i]!.slug });
			dated.push({ a: named(a), b: named(b), p, style, from, to });
		}
		if (sent.has(a) && sent.has(b)) {
			links.push({
				a: sent.get(a)!,
				b: sent.get(b)!,
				p,
				style,
				read: edge.read,
				byModel: edge.byModel,
				from,
				to
			});
		}
	}

	return {
		center: center === -1 ? null : sent.get(center)!,
		nodes: shown.map((i) => ({
			id: rows[i]!.id,
			slug: rows[i]!.slug,
			name: rows[i]!.name,
			kind: kinds.root(rows[i]!.kind),
			...placed[i]!
		})),
		predicates: [...words.values()].map(({ key, label }) => ({ key, label })),
		links,
		whole: shown.length === rows.length,
		total: rows.length,
		sessions: sessions.map(({ ordinal, name }) => ({ ordinal, name })),
		dated
	};
}
