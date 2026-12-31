/**
 * LOR-2237: what the map beside an entry draws of the entry's links. Only the links that hold
 * at the latest session, as on the map of the world; the list beside has the ended ones too, with
 * when they held. Every linked entry is one token however many links join the two, and past the
 * room there is only the strongest fit: the ones the last save's plan names, then the ones the
 * text names, then those somebody wrote, then the rest, the more links the stronger. A phone's
 * strip holds `STRIP_NEIGHBOURS` in all, the plan's entries that nothing links included. The list
 * beside the map has every link.
 */

import { claimHoldsAt } from '@canonry/db/schema';

export const MAP_NEIGHBOURS = 24;
export const STRIP_NEIGHBOURS = 4;

export interface NeighbourLink {
	words: string;
	style: 'written' | 'derived';
	read: boolean;
}

/** An entry as the map takes it. */
export interface MapEntry {
	id: string;
	slug: string;
	name: string;
	/** The entry's kind key, the world's own included. */
	type: string;
}

export interface Neighbour extends MapEntry {
	links: NeighbourLink[];
}

export function neighbourhood(
	relations: ReadonlyArray<{
		other: MapEntry;
		link: NeighbourLink;
		validFrom: number | null;
		validTo: number | null;
	}>,
	{
		touched,
		answered,
		mentioned,
		session,
		strip = false
	}: {
		/** What the last save's plan names. */
		touched: MapEntry[];
		/** The plan has answered, so the map says what it names. */
		answered: boolean;
		mentioned: ReadonlySet<string>;
		/** The latest session's number; null in a world with none. */
		session: number | null;
		strip?: boolean;
	}
): {
	/** The linked entries that are drawn. */
	shown: Neighbour[];
	/** What of the plan the map is told of, linked or not; null until it answers. */
	named: MapEntry[] | null;
	/** How many entries are linked. */
	total: number;
	/** How many a strip has no room for. */
	more: number;
} {
	const byId = new Map<string, Neighbour>();
	for (const { other, link, validFrom, validTo } of relations) {
		if (!claimHoldsAt({ validFrom, validTo }, session)) continue;
		const found = byId.get(other.id);
		if (found) found.links.push(link);
		else byId.set(other.id, { ...other, links: [link] });
	}
	const planned = new Set(touched.map((each) => each.id));
	const rank = (each: Neighbour) =>
		planned.has(each.id)
			? 0
			: mentioned.has(each.name.toLowerCase())
				? 1
				: each.links.some((link) => link.style === 'written')
					? 2
					: 3;
	const linked = [...byId.values()];
	const total = linked.length;
	const all =
		strip && answered
			? [
					...linked,
					...touched.flatMap((each) => (byId.has(each.id) ? [] : [{ ...each, links: [] }]))
				]
			: linked;
	const limit = strip ? STRIP_NEIGHBOURS : MAP_NEIGHBOURS;
	const picked =
		all.length <= limit
			? all
			: all.sort((a, b) => rank(a) - rank(b) || b.links.length - a.links.length).slice(0, limit);
	let named: MapEntry[] | null = null;
	if (answered) {
		const drawn = new Set(picked.map((each) => each.id));
		named = strip ? touched.filter((each) => drawn.has(each.id)) : touched;
	}
	return {
		shown: picked.filter((each) => each.links.length > 0),
		named,
		total,
		more: strip ? all.length - picked.length : 0
	};
}
