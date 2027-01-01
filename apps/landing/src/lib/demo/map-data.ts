/** The example world as the map takes it. */
import type { EngineLink, EngineNode, MapData } from '@canonry/map';
import type { Locale } from '#lib/i18n.ts';
import { ENTRIES, entryOf, LINKS, placeAt, SESSIONS, WITHIN, type DemoEntry } from './world.ts';

const WORDS = {
	en: { within: 'is part of', at: 'is at' },
	it: { within: 'fa parte di', at: 'è a' }
};

/** Where an entry starts before the layout settles it: a spiral, so it is the same each time. */
const spiral = (i: number) => ({
	x: Math.cos(i * 2.4) * 70 * Math.sqrt(i),
	y: Math.sin(i * 2.4) * 70 * Math.sqrt(i)
});

const node = (each: DemoEntry, i: number, locale: Locale): EngineNode => ({
	id: each.id,
	name: each.name[locale],
	kind: each.kind,
	...spiral(i)
});

/** The links of some entries at one session, for the map of links. */
export function linksMap(
	locale: Locale,
	ids: readonly string[],
	session: number
): { nodes: EngineNode[]; links: EngineLink[] } {
	const index = new Map(ids.map((id, i) => [id, i]));
	const links: EngineLink[] = [];
	const add = (from: string, to: string, words: string) => {
		const a = index.get(from);
		const b = index.get(to);
		if (a !== undefined && b !== undefined)
			links.push({ a, b, words, style: 'written', byModel: false, read: false });
	};
	for (const [from, to, since, en, it] of LINKS)
		if (since <= session) add(from, to, locale === 'it' ? it : en);
	for (const [child, parent] of WITHIN) add(child, parent, WORDS[locale].within);
	for (const id of ids) {
		const place = placeAt(entryOf(id), session);
		if (place) add(id, place, WORDS[locale].at);
	}
	return { nodes: ids.map((id, i) => node(entryOf(id), i, locale)), links };
}

/** The whole world with when each thing holds, for the map of places and its sessions. */
export function placesMap(locale: Locale): MapData {
	const index = new Map(ENTRIES.map((each, i) => [each.id, i]));
	const links: MapData['links'] = WITHIN.map(([child, parent]) => ({
		a: index.get(child)!,
		b: index.get(parent)!,
		p: 0,
		style: 'written',
		read: false,
		byModel: false,
		from: null,
		to: null
	}));
	for (const each of ENTRIES)
		for (const [i, [from, place]] of each.stays.entries()) {
			const next = each.stays[i + 1]?.[0];
			links.push({
				a: index.get(each.id)!,
				b: index.get(place)!,
				p: 1,
				style: 'written',
				read: false,
				byModel: false,
				from,
				to: next === undefined ? null : next - 1
			});
		}
	return {
		center: null,
		nodes: ENTRIES.map((each, i) => ({
			...node(each, i, locale),
			slug: each.id,
			depth: 0,
			since: each.since,
			cover: null
		})),
		predicates: [
			{ key: 'part_of', label: WORDS[locale].within, where: 'within' },
			{ key: 'located_in', label: WORDS[locale].at, where: 'at' }
		],
		links,
		whole: true,
		total: ENTRIES.length,
		// Only the app's map filters by kind.
		counts: {},
		sessions: SESSIONS[locale].map((name, i) => ({ ordinal: i + 1, name })),
		dated: []
	};
}
