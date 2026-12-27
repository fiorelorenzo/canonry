/**
 * What an import's canon holds against what a person (or the repository's own world) says is
 * in the export. Pure: entries are matched by name or alias in either language, as the product
 * resolves a mention (`entriesNamed`), and relations by the entries at their ends.
 */
import { SHIPPED_CONSTRAINT_PREDICATES } from '@canonry/eval';
import { entriesNamed, nameKey } from '@canonry/lang';
import type { Labels } from './labels.js';
import { flatten } from './pages.js';

export interface GoldEntry {
	name: string;
	aliases: string[];
	kinds: readonly string[];
	need: 'must' | 'may' | 'must_not';
}

export interface GoldRelation {
	subject: string;
	predicate: string;
	/** An entry's name, or a value's words. */
	object: string;
	/** The object is a value (`status`, `statement`): a fact the import does not write. */
	literal: boolean;
	need: 'must' | 'may';
}

export interface Gold {
	entries: GoldEntry[];
	relations: GoldRelation[];
	/** Pairs the text ties in a way no predicate says: a tie found between them is not judged,
	 * unless the pair also has a labelled tie or the predicate is one the text denies. */
	otherTies?: Array<{ subject: string; object: string; denies: readonly string[] }>;
	/** The share of these labels a person has read. */
	checkedShare: number;
	/** Passages only the GM may see, and who they are about. */
	secrets?: Array<{ quote: string; about: string[] }>;
	/** The titles (`titleKey`) of the pages that are mostly rules or price lists. */
	rulesPages?: ReadonlySet<string>;
}

export interface FoundEntry {
	name: string;
	aliases: string[];
	kind: string;
}

export interface FoundRelation {
	subject: string;
	predicate: string;
	object: string;
	/** The object is a value and not an entry. */
	literal: boolean;
}

const LITERAL = new Set(
	SHIPPED_CONSTRAINT_PREDICATES.filter((p) => p.objectKind === 'literal').map((p) => p.key)
);

/** The shipped predicates that read the same from either end. */
const SYMMETRIC = new Set(['ally_of']);

/** The labels of a corpus narrowed to the pages one export holds. An entry these pages only
 * name is allowed and not required. */
export function goldFromLabels(labels: Labels, pages: ReadonlySet<string>): Gold {
	const on = (ids: readonly string[]) => ids.some((id) => pages.has(id));
	const entries = labels.entries
		.filter((e) => on(e.pages) || on(e.mentions))
		.map((e) => (e.need === 'must' && !on(e.pages) ? { ...e, need: 'may' as const } : e));
	const relations = labels.relations
		.filter((r) => pages.has(r.page))
		.map((r) => ({ ...r, literal: LITERAL.has(r.predicate) }));
	const otherTies = labels.otherTies.filter((t) => pages.has(t.page));
	const all = [...entries, ...relations];
	return {
		entries,
		relations,
		otherTies,
		checkedShare:
			all.length === 0 ? 0 : all.filter((l) => l.status === 'checked').length / all.length,
		secrets: labels.secrets.filter((s) => pages.has(s.page))
	};
}

/** Every entry of the gold a name stands for: none, one, or several it does not tell apart. */
function lookup(gold: readonly GoldEntry[]) {
	const entries = gold.map((entry) => ({
		entry,
		name: entry.name,
		aliases: entry.aliases.map((text) => ({ text, language: null }))
	}));
	return (names: readonly string[]): GoldEntry | undefined => {
		for (const name of names) {
			const [match] = entriesNamed(entries, name);
			if (match) return match.entry;
		}
		return undefined;
	};
}

export interface EntryScore {
	found: number;
	missed: number;
	/** Entries that match nothing labelled, a `must_not`, or an entry another one already is. */
	wrong: number;
	recall: number | null;
	precision: number | null;
	kindRight: number | null;
	/** The gold entry each found entry stands for, by its position. */
	matched: (GoldEntry | undefined)[];
}

export function scoreEntries(found: readonly FoundEntry[], gold: readonly GoldEntry[]): EntryScore {
	const find = lookup(gold);
	const matched = found.map((e) => find([e.name, ...e.aliases]));
	const hit = new Set<GoldEntry>();
	let right = 0;
	let wrong = 0;
	let kinds = 0;
	for (const [at, entry] of matched.entries()) {
		if (!entry || entry.need === 'must_not' || hit.has(entry)) {
			wrong++;
			continue;
		}
		hit.add(entry);
		right++;
		if (entry.kinds.includes(found[at]!.kind)) kinds++;
	}
	const must = gold.filter((e) => e.need === 'must');
	const got = must.filter((e) => hit.has(e)).length;
	return {
		found: got,
		missed: must.length - got,
		wrong,
		recall: must.length === 0 ? null : got / must.length,
		precision: found.length === 0 ? null : right / found.length,
		kindRight: right === 0 ? null : kinds / right,
		matched
	};
}

/** The precision with the wrong entries that come only from rules pages left out, and how many
 * they are. `sources` gives the titles an entry was proposed from, by its position. */
export function withoutRules(
	score: EntryScore,
	sources: readonly (readonly string[])[],
	rulesPages: ReadonlySet<string>
): { wrongOnRules: number; precisionOffRules: number | null } {
	const wrongOnRules = score.matched.filter((entry, at) => {
		const from = sources[at] ?? [];
		const wrong = !entry || entry.need === 'must_not';
		return wrong && from.length > 0 && from.every((title) => rulesPages.has(title));
	}).length;
	const judged = score.matched.length - wrongOnRules;
	return {
		wrongOnRules,
		precisionOffRules: judged === 0 ? null : (score.matched.length - score.wrong) / judged
	};
}

export interface RelationScore {
	/** Over the relations between two entries, which are what an import writes. */
	recall: number | null;
	precision: number | null;
	/** How many of them the recall is taken over, and the precision. */
	mustRelations: number;
	relations: number;
	/** The ties left out of the precision because their pair is one of `otherTies`. */
	unjudged: number;
	/** The labelled values (`status`, `statement`), and how many of them are in canon. */
	factsLabelled: number;
	factsFound: number;
}

/** A relation holds when both ends stand for the labelled entries, either way round for a
 * symmetric predicate; a value when its words are those of the label, one inside the other. */
export function scoreRelations(found: readonly FoundRelation[], gold: Gold): RelationScore {
	const find = lookup(gold.entries);
	const is = (name: string, meant: string) => {
		const entry = find([name]);
		return entry !== undefined && entry === find([meant]);
	};
	const same = (a: FoundRelation, b: GoldRelation) => {
		if (a.predicate !== b.predicate || a.literal !== b.literal) return false;
		if (b.literal) {
			const [said, meant] = [a.object, b.object].map((t) => flatten(t).toLowerCase());
			return is(a.subject, b.subject) && (said!.includes(meant!) || meant!.includes(said!));
		}
		if (is(a.subject, b.subject) && is(a.object, b.object)) return true;
		return SYMMETRIC.has(a.predicate) && is(a.subject, b.object) && is(a.object, b.subject);
	};
	const inCanon = (r: GoldRelation) => found.some((f) => same(f, r));
	const linked = gold.relations.filter((r) => !r.literal);
	const must = linked.filter((r) => r.need === 'must');
	const joins = (f: FoundRelation, a: string, b: string) =>
		(is(f.subject, a) && is(f.object, b)) || (is(f.subject, b) && is(f.object, a));
	const excused = (f: FoundRelation) => {
		const ties = gold.otherTies?.filter((t) => joins(f, t.subject, t.object)) ?? [];
		return (
			ties.length > 0 &&
			!ties.some((t) => t.denies.includes(f.predicate)) &&
			!linked.some((r) => joins(f, r.subject, r.object))
		);
	};
	let right = 0;
	let unjudged = 0;
	const between = found.filter((f) => {
		if (f.literal) return false;
		const stated = linked.some((r) => same(f, r));
		if (stated) right += 1;
		if (stated || !excused(f)) return true;
		unjudged += 1;
		return false;
	});
	const facts = gold.relations.filter((r) => r.literal);
	return {
		recall: must.length === 0 ? null : must.filter(inCanon).length / must.length,
		precision: between.length === 0 ? null : right / between.length,
		mustRelations: must.length,
		relations: between.length,
		unjudged,
		factsLabelled: facts.length,
		factsFound: facts.filter(inCanon).length
	};
}

/** Entries of one canon whose name is another's name or alias: what an import must never leave.
 * Two entries may share an alias, which the product reads as ambiguous. */
export function duplicates(found: readonly FoundEntry[]): number {
	const named = new Map<string, number>();
	const doubled = new Set<number>();
	for (const [at, entry] of found.entries()) {
		const key = nameKey(entry.name);
		if (named.has(key)) doubled.add(at);
		else named.set(key, at);
	}
	for (const [at, entry] of found.entries()) {
		for (const alias of entry.aliases) {
			const owner = named.get(nameKey(alias));
			if (owner !== undefined && owner !== at) doubled.add(at);
		}
	}
	return doubled.size;
}

/** How alike the entries of several imports of one notebook are: the mean, over every pair, of
 * what both found out of what either did. */
export function agreement(sets: readonly ReadonlySet<string>[]): number | null {
	const scores: number[] = [];
	for (const [at, first] of sets.entries()) {
		for (const second of sets.slice(at + 1)) {
			const both = [...first].filter((key) => second.has(key)).length;
			const either = first.size + second.size - both;
			scores.push(either === 0 ? 1 : both / either);
		}
	}
	return scores.length === 0 ? null : scores.reduce((a, s) => a + s, 0) / scores.length;
}
