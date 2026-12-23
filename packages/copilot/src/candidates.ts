/**
 * Impact candidates from graph and retrieval (issue #49, SPEC.md §5.1 step 2): "graph
 * neighbours within 2 hops, plus retrieval over mentions and embeddings."
 *
 * Deterministic and pure over an in-memory graph snapshot, on purpose: this is the exact
 * signature `packages/eval`'s `CandidateSelector` wants (see `eval-adapter.ts`), so the
 * harness in issue #99 scores the real algorithm, not a stand-in for it. The DB-backed
 * loader that turns a universe into this shape lives in `db-graph.ts`; nothing in this
 * file touches `@canonry/db`.
 *
 * Four sources feed the pool, and all four matter for recall - a fixture case in
 * `packages/eval`'s corpus (`valdoria-reach`'s "gilded-rat-turns-away-collectors") only
 * reaches Aldric Vane through a *reverse* mention: his own body links to the Gilded Rat,
 * the entity that changed, even though no formal `relation` row connects them at all.
 * Graph hops alone would miss him entirely.
 */
import type { EntityNeighbour } from '@canonry/indexing';
import { fenceSafeSentences, isDeterminer, withoutArticle } from '@canonry/lang';
import { freshStatements, type FactChange } from './diff.js';

export interface GraphEntity {
	id: string;
	type: string;
	name: string;
	aliases: string[];
	body: string;
	/** SPEC.md §17: the entry's own recorded content language (`entity.language`), null
	 * when unknown or genuinely mixed. Carried on the in-memory graph so propagate.ts,
	 * audit.ts and complete.ts can feed it straight into `@canonry/lang`'s
	 * `canonLanguageFor` without a second query - never guessed from the reader's locale. */
	language: string | null;
}

export interface GraphRelationEdge {
	fromId: string;
	toId: string;
	/** `relation_type.key` (decision L1, #195) - stable identity, not the display label.
	 * A model proposes words; nothing here compares against them once a proposal exists,
	 * only K1's resolver (relation-types.ts) still matches on the raw label, because that
	 * is the one place a proposed word actually needs reconciling against the catalogue. */
	key: string;
	/** Read from an entry's text and asserted by nobody (LOR-1299). */
	read?: boolean;
	/** Worked out by a rule and stated nowhere (LOR-1236). */
	derived?: boolean;
	/** Held until a session the world has gone past, and says nothing about now (LOR-1307). */
	ended?: boolean;
}

/** An in-memory snapshot of one universe's canon graph, small enough to hold in memory
 * whole - the same shape `packages/eval`'s `PropagationWorld` already uses, and the shape
 * `db-graph.ts` builds from Postgres for real universes. */
export interface CandidateGraph {
	entities: GraphEntity[];
	relations: GraphRelationEdge[];
}

export interface RelationEvidence {
	kind: 'relation';
	hops: number;
	/** `relation_type.key` values travelled from the edited entity to this candidate, one
	 * per hop - identity, not the display label (decision L1, #195). */
	path: string[];
	/** Set when an edge of the path was read from an entry's text (guardrail 2). */
	read?: boolean;
	/** Set when an edge of the path was worked out by a rule (guardrail 2). */
	derived?: boolean;
}

export interface MentionEvidence {
	kind: 'mention';
	/** 'forward': the candidate is named in the edit's new text. 'reverse': the candidate's
	 * own (unedited) body already names the entity that just changed - the connection SPEC
	 * calls "retrieval over mentions" and a formal relation would miss. */
	direction: 'forward' | 'reverse';
	matchedText: string;
	/** Guardrail 3's evidence: the exact sentence carrying the mention. */
	sourceSentence: string;
}

export interface EmbeddingEvidence {
	kind: 'embedding';
	similarity: number;
	sourceSentence: string;
}

export type CandidateEvidence = RelationEvidence | MentionEvidence | EmbeddingEvidence;

export interface CandidateEntry {
	entityId: string;
	/** Every path that surfaced this candidate - an entity found two ways (e.g. named
	 * directly *and* one relation hop away) carries two entries, and both feed the score. */
	evidence: CandidateEvidence[];
	/** Base relevance, before issue #56's reject-history adjustment. */
	score: number;
}

const MAX_HOPS = 2;
const RELATION_HOP_SCORE: Record<number, number> = { 1: 1, 2: 0.5 };
const FORWARD_MENTION_SCORE = 1;
const REVERSE_MENTION_SCORE = 0.8;
const EMBEDDING_WEIGHT = 0.6;

/** LOR-1318: how much a neighbour through each shipped predicate is worth, as a share of a
 * neighbour through a bond between people: how often a change at one end asks for a change at the
 * other. Being somewhere says least, and is what joins the most entries to a place. A universe's
 * own predicate is taken as a middling one. */
export const PREDICATE_WEIGHTS: Readonly<Record<string, number>> = {
	appointed: 1,
	commands: 1,
	employs: 1,
	member_of: 1,
	parent_of: 1,
	owns: 0.9,
	protects: 0.9,
	ally_of: 0.8,
	part_of: 0.6,
	located_in: 0.5
};
export const DEFAULT_PREDICATE_WEIGHT = 0.8;

export const predicateWeight = (key: string): number =>
	PREDICATE_WEIGHTS[key] ?? DEFAULT_PREDICATE_WEIGHT;

interface Step {
	toId: string;
	key: string;
	read: boolean;
	derived: boolean;
}

function buildAdjacency(relations: GraphRelationEdge[]): Map<string, Step[]> {
	const adjacency = new Map<string, Step[]>();
	const add = (fromId: string, toId: string, rel: GraphRelationEdge): void => {
		const edge = { toId, key: rel.key, read: rel.read === true, derived: rel.derived === true };
		const edges = adjacency.get(fromId);
		if (edges) edges.push(edge);
		else adjacency.set(fromId, [edge]);
	};
	for (const rel of relations) {
		// Relations are undirected for reachability purposes here - candidate-finding cares
		// whether two entities are connected at all, not which end declared the relation.
		add(rel.fromId, rel.toId, rel);
		add(rel.toId, rel.fromId, rel);
	}
	return adjacency;
}

/** How an entry is reached: the keys of the edges travelled, `read` when one of them was read
 * from an entry's text, `derived` when a rule worked one out, and the weight of the path, the
 * product of its predicates'. */
export interface Neighbor {
	hops: number;
	path: string[];
	weight: number;
	read?: boolean;
	derived?: boolean;
}

/** BFS to `maxHops`, fewest relations first: the first hop count that reaches a node is its own,
 * and of the paths of that length the heaviest is kept, the first listed on a tie. Exported for
 * `audit.ts`: SPEC.md §5.2's "sub-graph touched by recent edits" is propagation's own impact
 * radius, not a second one audit should compute differently. */
export function graphNeighbors(
	graph: CandidateGraph,
	startId: string,
	maxHops: number
): Map<string, Neighbor> {
	const adjacency = buildAdjacency(graph.relations);
	const visited = new Map<string, Neighbor>();
	visited.set(startId, { hops: 0, path: [], weight: 1 });
	let frontier: string[] = [startId];

	for (let hop = 1; hop <= maxHops; hop++) {
		const next = new Map<string, Neighbor>();
		for (const id of frontier) {
			const from = visited.get(id)!;
			for (const edge of adjacency.get(id) ?? []) {
				if (visited.has(edge.toId)) continue;
				const weight = from.weight * predicateWeight(edge.key);
				if ((next.get(edge.toId)?.weight ?? -1) >= weight) continue;
				next.set(edge.toId, {
					hops: hop,
					path: [...from.path, edge.key],
					weight,
					...(from.read || edge.read ? { read: true } : {}),
					...(from.derived || edge.derived ? { derived: true } : {})
				});
			}
		}
		for (const [id, info] of next) visited.set(id, info);
		frontier = [...next.keys()];
	}

	visited.delete(startId);
	return visited;
}

/** Exported for `ask.ts` and `audit.ts`: any entity's searchable names are its canonical
 * name plus its aliases, not something either file should reimplement. */
export function namesFor(entity: GraphEntity): string[] {
	return [entity.name, ...entity.aliases].filter((name) => name.trim().length > 0);
}

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export interface MentionHit {
	entity: GraphEntity;
	matchedText: string;
}

/** True when `text` names `name`, as a `[[wikilink]]` or as a bare case-insensitive
 * whole-phrase match. A name with a leading article is also named without it ("dal Registro
 * Cenere" names "Il Registro Cenere", LOR-1711), then only as the name spells the rest, only when
 * that starts with a capital and is not itself an article ("The The"), and, when it is one word,
 * only after a determiner: "dei Custodi" names "I Custodi", "Watch your step" does not name "The
 * Watch". The one place that matching rule lives: `mentionsIn` below reads it per entity name and
 * alias, and `ask.ts` reads it to decide whether a quoted sentence's own entry is actually
 * named by what the GM asked for (issue #270). */
export function namesEntityIn(text: string, name: string): boolean {
	const written = straight(text);
	const full = straight(name);
	if (standsIn(written, full, 'i')) return true;
	const bare = withoutArticle(full);
	if (bare === full || !/^\p{Lu}/u.test(bare) || isDeterminer(bare)) return false;
	if (/\s/.test(bare)) return standsIn(written, bare, '');
	const after = new RegExp(`(\\p{L}+)(?:\\s+|')${escapeRegExp(bare)}(?!\\w)`, 'gu');
	return (
		new RegExp(`\\[\\[\\s*${escapeRegExp(bare)}\\s*\\]\\]`).test(written) ||
		Array.from(written.matchAll(after)).some((match) => isDeterminer(match[1]!))
	);
}

const straight = (text: string): string => text.replace(/\u2019/g, "'");

function standsIn(text: string, name: string, flags: '' | 'i'): boolean {
	const escaped = escapeRegExp(name);
	return (
		new RegExp(`\\[\\[\\s*${escaped}\\s*\\]\\]`, flags).test(text) ||
		new RegExp(`(?:^|[^\\w])${escaped}(?:$|[^\\w])`, flags).test(text)
	);
}

/** Every entity from `pool` that `sentence` names, as a `[[wikilink]]` or as a bare
 * case-insensitive whole-phrase match. One hit per entity per sentence is enough evidence,
 * even if both its name and an alias happen to match. Exported for `audit.ts`: a flag's
 * candidate pairs are found the same way a propagation candidate is (SPEC.md §5.2's
 * "sub-graph touched by recent edits" is propagation's own impact radius). */
export function mentionsIn(sentence: string, pool: GraphEntity[]): MentionHit[] {
	const results: MentionHit[] = [];
	for (const entity of pool) {
		for (const name of namesFor(entity)) {
			if (namesEntityIn(sentence, name)) {
				results.push({ entity, matchedText: name });
				break;
			}
		}
	}
	return results;
}

export interface EmbeddingMatch {
	entityId: string;
	similarity: number;
	sourceSentence: string;
}

export interface BuildCandidatePoolOptions {
	maxHops?: number;
	/** The entries nearest the edited one in the vector index (LOR-1320), taken only when no
	 * relation and no mention found any candidate: beside one of those they add noise and
	 * nothing expected (`docs/eval.md`). */
	embeddingMatches?: EmbeddingMatch[];
}

/** Guardrail 3: a neighbour is shown with the opening sentence of its entry as it is now, so
 * an entry with nothing written in it is left out. */
export function neighbourMatches(
	graph: CandidateGraph,
	neighbours: readonly EntityNeighbour[]
): EmbeddingMatch[] {
	return neighbours.flatMap(({ entityId, similarity }) => {
		const body = graph.entities.find((entry) => entry.id === entityId)?.body ?? '';
		const sourceSentence = fenceSafeSentences(body).find((unit) => !/^#{1,6}\s/.test(unit));
		return sourceSentence ? [{ entityId, similarity, sourceSentence }] : [];
	});
}

/** The candidate pool for one edit (issue #49): graph neighbours within `maxHops`
 * (default 2), entities the edit's new/changed text names, entities that already mention
 * the one that changed, and, when those find none, the embedding hits the caller supplied. Pure and
 * database-free - `entityId` is whatever id space `graph` uses (a slug in
 * `packages/eval`'s corpus, a UUID for a real universe). */
export function buildCandidatePool(
	graph: CandidateGraph,
	editedEntityId: string,
	diff: FactChange[],
	options: BuildCandidatePoolOptions = {}
): CandidateEntry[] {
	const maxHops = options.maxHops ?? MAX_HOPS;
	const byId = new Map(graph.entities.map((entity) => [entity.id, entity]));
	const editedEntity = byId.get(editedEntityId);
	if (!editedEntity) {
		throw new Error(`buildCandidatePool: unknown edited entity "${editedEntityId}"`);
	}

	const entries = new Map<string, CandidateEntry>();
	const ensure = (id: string): CandidateEntry => {
		const existing = entries.get(id);
		if (existing) return existing;
		const created: CandidateEntry = { entityId: id, evidence: [], score: 0 };
		entries.set(id, created);
		return created;
	};

	// 1. Graph neighbours within maxHops.
	for (const [id, info] of graphNeighbors(graph, editedEntityId, maxHops)) {
		if (!byId.has(id)) continue;
		const entry = ensure(id);
		entry.evidence.push({
			kind: 'relation',
			hops: info.hops,
			path: info.path,
			...(info.read ? { read: true } : {}),
			...(info.derived ? { derived: true } : {})
		});
		entry.score += (RELATION_HOP_SCORE[info.hops] ?? 0) * info.weight;
	}

	// 2. Forward mention: who does the edit's new/changed text name?
	const freshSentences = freshStatements(diff);
	const othersPool = graph.entities.filter((entity) => entity.id !== editedEntityId);
	for (const sentence of freshSentences) {
		for (const { entity, matchedText } of mentionsIn(sentence, othersPool)) {
			const entry = ensure(entity.id);
			entry.evidence.push({
				kind: 'mention',
				direction: 'forward',
				matchedText,
				sourceSentence: sentence
			});
			entry.score += FORWARD_MENTION_SCORE;
		}
	}

	// 3. Reverse mention: which other entities already talk about the one that changed?
	for (const other of othersPool) {
		for (const sentence of fenceSafeSentences(other.body)) {
			for (const { matchedText } of mentionsIn(sentence, [editedEntity])) {
				const entry = ensure(other.id);
				entry.evidence.push({
					kind: 'mention',
					direction: 'reverse',
					matchedText,
					sourceSentence: sentence
				});
				entry.score += REVERSE_MENTION_SCORE;
			}
		}
	}

	// 4. Embeddings, for a change nothing above ties to any entry.
	for (const match of entries.size === 0 ? (options.embeddingMatches ?? []) : []) {
		if (match.entityId === editedEntityId || !byId.has(match.entityId)) continue;
		const entry = ensure(match.entityId);
		entry.evidence.push({
			kind: 'embedding',
			similarity: match.similarity,
			sourceSentence: match.sourceSentence
		});
		entry.score += match.similarity * EMBEDDING_WEIGHT;
	}

	return Array.from(entries.values());
}
