/** LOR-1273: what the map of links sends the browser. */
import type { MapKind } from './shapes.ts';

/** What a predicate says about where something is (see `places.ts` for the rule). */
export type Where = 'at' | 'within';

/** RD3's legend: solid is written, dashed is proposed, dotted is worked out by a rule. */
export type LineStyle = 'written' | 'proposed' | 'derived';

export interface MapNode {
	id: string;
	slug: string;
	name: string;
	kind: MapKind;
	x: number;
	y: number;
	/** Links away from the entry the map is centred on. */
	depth: number;
	/** The first session anything says it: a session's own entry from its session, any other
	 * from the earliest start of its links. Null when it holds from the beginning. */
	since: number | null;
	/** The asset id of the entry's cover, where it has one. */
	cover: string | null;
}

export interface MapLink {
	/** Index of the subject and of the object in `MapData.nodes`. */
	a: number;
	b: number;
	/** Index in `MapData.predicates`. */
	p: number;
	style: LineStyle;
	/** Read from a sentence by the machine (RD3). */
	read: boolean;
	/** A proposal a model wrote, which alone is amber. */
	byModel: boolean;
	from: number | null;
	to: number | null;
}

/** A link with a start or an end, named in full: what changes between two sessions is read
 * from these, whichever part of the world is on screen. */
export interface DatedLink {
	a: { name: string; slug: string };
	b: { name: string; slug: string };
	p: number;
	style: LineStyle;
	byModel: boolean;
	from: number | null;
	to: number | null;
}

export interface MapData {
	/** Index of the entry the map is centred on; null in a world with no entries. */
	center: number | null;
	nodes: MapNode[];
	/** `where` is set on the predicates that say where something is (`places.ts`). */
	predicates: Array<{ key: string; label: string; where?: Where }>;
	links: MapLink[];
	/** False while only the centre's neighbourhood has been sent. */
	whole: boolean;
	/** Entries in the world, sent or not. */
	total: number;
	/** How many entries of each kind the world has, sent or not. */
	counts: Partial<Record<MapKind, number>>;
	sessions: Array<{ ordinal: number; name: string }>;
	dated: DatedLink[];
}
