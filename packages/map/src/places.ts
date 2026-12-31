/**
 * LOR-2235, LV5: the world seen by where things are, worked out from the claims that say it and
 * from nothing else (guardrails 3 and 7).
 *
 * Two predicates say where something is, both shipped (the host says which, on `MapData.predicates`):
 * - `located in` puts an entry at a place (and, legacy rows only, a place inside another);
 * - `part of` puts a place inside a place. Between anything else (a faction part of a faction,
 *   or of a city) it says nothing about where.
 * "Contains" is how both read backwards, not a predicate of its own. A GM's own predicate never
 * counts: the data model has no mark for "this one places things", so "rules", "fears" and
 * "lives in" point at a place alike and none is guessed.
 *
 * Where claims disagree, nothing is picked. An entry said to be in two places is on both. A
 * place said to be in two places, or in a ring of places, stands on its own, tied to each. A
 * proposal never undoes what was written: one that would close a ring stays a tie.
 */
import { atSession } from './session.ts';
import type { LineStyle, MapData } from './types.ts';

/** How a claim is said, which the map draws: solid, dotted or dashed. */
export interface Said {
	style: LineStyle;
	/** A proposal a model wrote, which alone is amber. */
	byModel: boolean;
}

/** A place something is said to be in, by its index in `MapData.nodes`. */
export interface Stay extends Said {
	place: number;
}

export interface Places {
	/** The places there are at the session, as indices in `MapData.nodes`. */
	places: number[];
	/** The place each place is drawn inside; one with none is an island of its own. */
	parent: Map<number, Stay>;
	/** Containment said but not drawn as one island in another. */
	ties: Array<Stay & { from: number }>;
	/** Where each entry is: more than one when the claims say so. */
	stays: Map<number, Stay[]>;
	/** The entries no claim puts anywhere. Sessions are not entries that are somewhere. */
	unplaced: number[];
}

const RANK: Record<LineStyle, number> = { written: 0, derived: 1, proposed: 2 };

type Targets = Map<number, Map<number, Said>>;

function add(targets: Targets, from: number, to: number, said: Said) {
	let of = targets.get(from);
	if (!of) targets.set(from, (of = new Map()));
	const same = of.get(to);
	if (!same || RANK[said.style] < RANK[same.style]) of.set(to, said);
	else if (RANK[said.style] === RANK[same.style]) same.byModel ||= said.byModel;
}

export function placesAt(map: MapData, session: number | null, keep: number | null = null): Places {
	const holds = atSession(map, session, keep);
	const there = map.nodes.map((_, index) => holds.node(index));
	const isPlace = (index: number) => map.nodes[index]!.kind === 'place' && there[index]!;

	const inside: Targets = new Map();
	const at: Targets = new Map();
	for (const [index, link] of map.links.entries()) {
		const where = map.predicates[link.p]!.where;
		if (!where || link.a === link.b || !isPlace(link.b) || !there[link.a]) continue;
		if (!holds.link(index)) continue;
		const said = { style: link.style, byModel: link.byModel };
		if (isPlace(link.a)) add(inside, link.a, link.b, said);
		else if (where === 'at') add(at, link.a, link.b, said);
	}

	/** Whether `from` is said, by claims that are not proposals, to be somewhere inside `to`. */
	const within = (from: number, to: number) => {
		const seen = new Set([from]);
		const next = [from];
		while (next.length > 0) {
			for (const [target, said] of inside.get(next.pop()!) ?? []) {
				if (said.style === 'proposed' || seen.has(target)) continue;
				if (target === to) return true;
				seen.add(target);
				next.push(target);
			}
		}
		return false;
	};

	const parent = new Map<number, Stay>();
	const ties: Places['ties'] = [];
	for (const [child, targets] of inside) {
		const best = Math.min(...[...targets.values()].map((said) => RANK[said.style]));
		const all = [...targets].map(([place, said]) => ({ place, ...said }));
		const strongest = all.filter((each) => RANK[each.style] === best);
		// The city and its district both named: the district is inside the city and says it.
		const nearest = strongest.filter(
			(far) =>
				!strongest.some(
					(near) => near !== far && within(near.place, far.place) && !within(far.place, near.place)
				)
		);
		if (nearest.length === 1) parent.set(child, nearest[0]!);
		else ties.push(...nearest.map((each) => ({ from: child, ...each })));
		// What a weaker claim says otherwise is still said, unless it follows from the stronger.
		for (const other of all) {
			if (RANK[other.style] === best) continue;
			if (nearest.some((each) => within(each.place, other.place))) continue;
			ties.push({ from: child, ...other });
		}
	}

	// A ring of places has no outside: each of them stands on its own. But a ring a proposal
	// closes is not one yet: the proposal is left as a tie and what was written stays nested.
	const settled = new Set<number>();
	for (const start of parent.keys()) {
		const path: number[] = [];
		const on = new Set<number>();
		let node: number | undefined = start;
		while (node !== undefined && !settled.has(node) && !on.has(node)) {
			on.add(node);
			path.push(node);
			node = parent.get(node)?.place;
		}
		if (node !== undefined && on.has(node)) {
			const ring = path.slice(path.indexOf(node));
			const proposed = ring.filter((member) => parent.get(member)!.style === 'proposed');
			for (const member of proposed.length > 0 ? proposed : ring) {
				ties.push({ from: member, ...parent.get(member)! });
				parent.delete(member);
			}
		}
		for (const member of path) settled.add(member);
	}

	/** Whether the island of `place` is drawn somewhere inside the island of `outer`. */
	const drawnIn = (place: number, outer: number) => {
		for (let link = parent.get(place); link && link.style !== 'proposed';) {
			if (link.place === outer) return true;
			link = parent.get(link.place);
		}
		return false;
	};

	const stays = new Map<number, Stay[]>();
	const unplaced: number[] = [];
	const places: number[] = [];
	for (const [index, node] of map.nodes.entries()) {
		if (!there[index]) continue;
		if (node.kind === 'place') {
			places.push(index);
			continue;
		}
		if (node.kind === 'session') continue;
		const all = [...(at.get(index) ?? [])].map(([place, said]) => ({ place, ...said }));
		if (all.length === 0) {
			unplaced.push(index);
			continue;
		}
		// At the inn and in its city: at the inn, unless only a weaker claim says the inn.
		stays.set(
			index,
			all
				.filter(
					(far) =>
						!all.some(
							(near) => RANK[near.style] <= RANK[far.style] && drawnIn(near.place, far.place)
						)
				)
				.sort((a, b) => RANK[a.style] - RANK[b.style] || a.place - b.place)
		);
	}

	return { places, parent, ties, stays, unplaced };
}
