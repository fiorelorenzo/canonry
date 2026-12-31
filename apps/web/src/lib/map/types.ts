/** LOR-1273: what the map of links sends the browser. */
import type { DerivationChain, ReadSentence } from '@canonry/db';
import type { ClaimSourceKind, ShippedEntityKind } from '@canonry/db/schema';
import type { NormalizedEvidence } from '#lib/components/proposals/evidence.ts';
import type { Where } from './where.ts';

/** RD3's legend: solid is written, dashed is proposed, dotted is worked out by a rule. */
export type LineStyle = 'written' | 'proposed' | 'derived';

export interface MapNode {
	id: string;
	slug: string;
	name: string;
	kind: ShippedEntityKind;
	x: number;
	y: number;
	/** Links away from the entry the map is centred on. */
	depth: number;
	/** The first session anything says it: a session's own entry from its session, any other
	 * from the earliest start of its links. Null when it holds from the beginning. */
	since: number | null;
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
	sessions: Array<{ ordinal: number; name: string }>;
	dated: DatedLink[];
}

/** One link between two entries, as the line that stands for it opens it. */
export interface LinkDetail {
	id: string;
	subject: { name: string; slug: string };
	object: { name: string; slug: string };
	key: string;
	label: string;
	style: LineStyle;
	/** Null while it is only proposed. */
	sourceKind: ClaimSourceKind | null;
	byModel: boolean;
	from: number | null;
	to: number | null;
	validLabel: string | null;
	sentence: ReadSentence | null;
	evidence: NormalizedEvidence | null;
	chain: DerivationChain | null;
}
