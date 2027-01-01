/**
 * LOR-1273: the map of links of one world, for its members only. Nothing here applies a
 * revelation rule, so it never reaches the players.
 */
import {
	eq,
	predicateWords,
	proposedLinks,
	sessionsForUniverse,
	storedLinks,
	type Db
} from '@canonry/db';
import { entity, entityKind } from '@canonry/db/schema';
import { kindCatalogueFor } from '#lib/server/kinds.ts';
import { namings } from '#lib/server/entry-mentions.ts';
import { isLocale, messages } from '#lib/i18n/index.ts';
import { MENTION_KEY } from '#lib/map/link-detail.ts';
import {
	layoutMap,
	type DatedLink,
	type LineStyle,
	type MapData,
	type MapLink
} from '@canonry/map';
import { whereOf } from '#lib/map/where.ts';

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
	const [rows, claims, proposed, sessions, kinds, named] = await Promise.all([
		db
			.select({
				id: entity.id,
				slug: entity.slug,
				name: entity.name,
				kind: entityKind.key,
				session: entity.sessionOrdinal,
				cover: entity.coverAssetId
			})
			.from(entity)
			.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
			.where(eq(entity.universeId, universeId))
			.orderBy(entity.name, entity.id),
		storedLinks(db, universeId),
		proposedLinks(db, universeId),
		sessionsForUniverse(db, universeId),
		kindCatalogueFor(db, universeId, options.locale),
		namings(db, universeId)
	]);

	// One edge for one link, however many claims say it: a sentence read twice, or read and
	// also written by the GM, is one line, one row and one change between sessions.
	const merged = new Map<string, Edge>();
	const add = (edge: Edge) => {
		const key = `${edge.a} ${edge.b} ${edge.predicateId} ${edge.style} ${edge.from} ${edge.to}`;
		const same = merged.get(key);
		if (!same) merged.set(key, edge);
		else {
			same.read &&= edge.read;
			same.byModel ||= edge.byModel;
		}
	};
	for (const c of claims) {
		add({
			a: c.subjectEntityId,
			b: c.objectEntityId,
			predicateId: c.predicateId,
			style: c.sourceKind === 'derived' ? 'derived' : 'written',
			read: c.sourceKind === 'reading',
			byModel: false,
			from: c.validFrom,
			to: c.validTo
		});
	}
	for (const p of proposed) {
		add({
			a: p.subjectEntityId,
			b: p.objectEntityId,
			predicateId: p.predicateId,
			style: 'proposed',
			read: false,
			byModel: p.byModel,
			from: p.validFrom,
			to: p.validTo
		});
	}
	// A link with no date holds at every session, so a dated copy of it says nothing more and
	// would be listed as appearing where the line already was.
	const undated = new Map<string, Edge>();
	const link = (e: Edge) => `${e.a} ${e.b} ${e.predicateId} ${e.style}`;
	for (const e of merged.values()) {
		if (e.from === null && e.to === null) undated.set(link(e), e);
	}
	const edges = [...merged.values()].filter((e) => {
		const whole = undated.get(link(e));
		if (!whole || whole === e) return true;
		whole.read &&= e.read;
		whole.byModel ||= e.byModel;
		return false;
	});

	// A name in a text is a line where nothing else joins the two (it agrees with "Citata in").
	const joined = new Set(edges.flatMap((e) => [`${e.a} ${e.b}`, `${e.b} ${e.a}`]));
	for (const { from, to } of named) {
		if (joined.has(`${from} ${to}`)) continue;
		joined.add(`${from} ${to}`).add(`${to} ${from}`);
		edges.push({
			a: from,
			b: to,
			predicateId: MENTION_KEY,
			style: 'derived',
			read: false,
			byModel: false,
			from: null,
			to: null
		});
	}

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
	const counts: MapData['counts'] = {};
	for (const row of rows) {
		const kind = kinds.root(row.kind);
		counts[kind] = (counts[kind] ?? 0) + 1;
	}

	const words = await predicateWords(
		db,
		edges.flatMap((e) => (e.predicateId === MENTION_KEY ? [] : [e.predicateId])),
		options.locale
	);
	if (edges.some((e) => e.predicateId === MENTION_KEY)) {
		const locale = isLocale(options.locale) ? options.locale : 'en';
		const label = messages(locale).entry.page.names;
		words.set(MENTION_KEY, { key: MENTION_KEY, label, inverseLabel: label, shipped: false });
	}
	const predicateAt = new Map([...words.keys()].map((id, index) => [id, index]));

	// Over every link, sent or not: a part of the world dates an entry as the whole does.
	const starts = new Map<number, number>();
	for (const [index, { from, predicateId }] of edges.entries()) {
		// A name says nothing of when.
		if (predicateId === MENTION_KEY) continue;
		for (const end of pairs[index]!) {
			starts.set(end, Math.min(starts.get(end) ?? Infinity, from ?? 0));
		}
	}

	const links: MapLink[] = [];
	const dated: DatedLink[] = [];
	for (const [index, edge] of edges.entries()) {
		const [a, b] = pairs[index]!;
		const p = predicateAt.get(edge.predicateId)!;
		const { style, from, to } = edge;
		if (from !== null || to !== null) {
			const named = (i: number) => ({ name: rows[i]!.name, slug: rows[i]!.slug });
			dated.push({ a: named(a), b: named(b), p, style, byModel: edge.byModel, from, to });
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
			since: rows[i]!.session ?? (starts.get(i) || null),
			cover: rows[i]!.cover,
			...placed[i]!
		})),
		predicates: [...words.values()].map(({ key, label, shipped }) => ({
			key,
			label,
			where: whereOf(key, shipped)
		})),
		links,
		whole: shown.length === rows.length,
		total: rows.length,
		counts,
		sessions: sessions.map(({ ordinal, name }) => ({ ordinal, name })),
		dated
	};
}
