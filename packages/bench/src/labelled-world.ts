/**
 * A real world as a GM who accepted everything would have it, built from its labels and the text
 * of its pages and never from an import, so that a bad import cannot hide a bad edit, answer or
 * search. Every passage of every page ends up in some entry:
 *
 * - an entry holds the passages of its `pages` that name it (all of a page titled after it), and
 *   whatever a label quotes about it, up to a length;
 * - what no entry holds becomes an entry named after its page, as an import makes of notes;
 * - a passage holding a labelled secret is fenced as one.
 *
 * Private for a private corpus: nothing here is printed.
 */
import { eq, isNull, refreshDerivedClaims, type Db } from '@canonry/db';
import {
	claim,
	entity,
	relationType,
	revision,
	SHIPPED_ENTITY_KIND_ID,
	type EntityKindKey
} from '@canonry/db/schema';
import { SHIPPED_CONSTRAINT_PREDICATES } from '@canonry/eval';
import { detectLanguage, nameKey, untaggedAliases } from '@canonry/lang';
import { slugify } from './corpus/slug.js';
import { readLabels, type Labels } from './labels.js';
import { corpusPages, flatten, type Page } from './pages.js';

export interface WorldEntry {
	name: string;
	kind: EntityKindKey;
	aliases: string[];
	body: string;
	/** The ids of the pages whose passages the body holds. */
	pages: string[];
}

export interface WorldRelation {
	subject: string;
	predicate: string;
	/** An entry's name, or a value's words for a literal predicate. */
	object: string;
	literal: boolean;
}

export interface BuiltWorld {
	entries: WorldEntry[];
	relations: WorldRelation[];
}

/** The longest body built of passages nothing requires. */
const BODY_CHARS = 3000;
/** A line longer than this is cut into passages at sentence ends. */
const PASSAGE_CHARS = 1200;

interface Passage {
	page: string;
	/** Its place in the whole corpus: bodies read in page order. */
	at: number;
	text: string;
	secret: boolean;
}

const LITERAL = new Set(
	SHIPPED_CONSTRAINT_PREDICATES.filter((p) => p.objectKind === 'literal').map((p) => p.key)
);

function cut(line: string): string[] {
	if (line.length <= PASSAGE_CHARS) return [line];
	const out: string[] = [''];
	for (const sentence of line.split(/(?<=[.!?;])\s+/)) {
		const last = out.at(-1)!;
		if (last !== '' && last.length + sentence.length >= PASSAGE_CHARS) out.push(sentence);
		else out[out.length - 1] = last === '' ? sentence : `${last} ${sentence}`;
	}
	return out;
}

/** The fewest consecutive passages that hold this quote, or none. */
function holding(passages: readonly Passage[], quote: string): Passage[] {
	const wanted = flatten(quote);
	for (let width = 1; width <= 12; width++) {
		for (let from = 0; from + width <= passages.length; from++) {
			const window = passages.slice(from, from + width);
			if (flatten(window.map((p) => p.text).join(' ')).includes(wanted)) return window;
		}
	}
	return [];
}

function naming(names: readonly string[]): (text: string) => boolean {
	const long = names.filter((n) => n.length >= 3);
	if (long.length === 0) return () => false;
	const escaped = long.map((n) => n.normalize('NFC').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
	const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(?:${escaped.join('|')})(?![\\p{L}\\p{N}])`, 'iu');
	return (text) => pattern.test(text.normalize('NFC'));
}

/** A page's own title: the last part of its id, without the number of a repeated one. */
const titleOf = (id: string) => id.replace(/#\d+$/, '').split('/').at(-1)!;

export function buildWorld(labels: Labels, pages: readonly Page[]): BuiltWorld {
	let at = 0;
	const passages = new Map(
		pages.map((page) => [
			page.id,
			page.text
				.split('\n')
				.map((line) => line.trim())
				.filter((line) => line !== '')
				.flatMap(cut)
				.map((text): Passage => ({ page: page.id, at: at++, text, secret: false }))
		])
	);
	const on = (id: string) => passages.get(id) ?? [];
	for (const secret of labels.secrets) {
		for (const passage of holding(on(secret.page), secret.quote)) passage.secret = true;
	}

	const labelled = labels.entries.filter((e) => e.need !== 'must_not');
	const byName = new Map(
		labelled.flatMap((e) => [e.name, ...e.aliases].map((n) => [nameKey(n), e.name] as const))
	);
	const required = new Map<string, Set<Passage>>(labelled.map((e) => [e.name, new Set()]));
	const need = (name: string, held: readonly Passage[]) => {
		const set = required.get(byName.get(nameKey(name)) ?? '');
		for (const passage of held) set?.add(passage);
	};
	for (const relation of labels.relations) {
		need(relation.subject, holding(on(relation.page), relation.quote));
	}
	for (const secret of labels.secrets) {
		for (const about of secret.about) need(about, holding(on(secret.page), secret.quote));
	}
	for (const edit of labels.edits) {
		const entry = labelled.find((e) => e.name === byName.get(nameKey(edit.entry)));
		for (const id of [...(entry?.pages ?? []), ...(entry?.mentions ?? [])]) {
			const held = holding(on(id), edit.find);
			if (held.length === 0) continue;
			need(edit.entry, held);
			break;
		}
		for (const c of edit.contradictions) need(c.entry, holding(on(c.page), c.quote));
	}

	const used = new Set<Passage>();
	const bodyOf = (held: readonly Passage[]) =>
		held
			.toSorted((a, b) => a.at - b.at)
			.map((p) => (p.secret ? `:::secret\n${p.text}\n:::` : p.text))
			.join('\n\n');

	const entries: WorldEntry[] = labelled.map((entry) => {
		const names = [entry.name, ...entry.aliases];
		const named = naming(names);
		const keys = new Set(names.map(nameKey));
		const held = new Set(required.get(entry.name));
		let length = [...held].reduce((sum, p) => sum + p.text.length, 0);
		const take = (candidates: readonly Passage[]) => {
			for (const passage of candidates) {
				if (held.has(passage) || length + passage.text.length > BODY_CHARS) continue;
				held.add(passage);
				length += passage.text.length;
			}
		};
		// A page titled after the entry is about it from end to end.
		for (const id of entry.pages) if (keys.has(nameKey(titleOf(id)))) take(on(id));
		for (const id of entry.pages) take(on(id).filter((p) => named(p.text)));
		// A page that speaks of it without its name: the page's opening.
		if (held.size === 0) for (const id of entry.pages) take(on(id).slice(0, 2));
		// Only ever named: the passages that name it, so that it is not an empty entry.
		if (held.size === 0) {
			for (const id of entry.mentions) take(on(id).filter((p) => named(p.text)));
		}
		for (const passage of held) used.add(passage);
		return {
			name: entry.name,
			kind: entry.kinds[0]!,
			aliases: entry.aliases,
			body: bodyOf([...held]),
			pages: [...new Set([...held].map((p) => p.page))]
		};
	});

	const taken = new Set(byName.keys());
	const free = (title: string) => {
		for (let n = 1; ; n++) {
			const name = n === 1 ? title : `${title} (${n})`;
			if (!taken.has(nameKey(name))) {
				taken.add(nameKey(name));
				return name;
			}
		}
	};
	for (const page of pages) {
		let part: Passage[] = [];
		let length = 0;
		const close = () => {
			if (part.length === 0) return;
			entries.push({
				name: free(titleOf(page.id)),
				kind: 'event',
				aliases: [],
				body: bodyOf(part),
				pages: [page.id]
			});
			part = [];
			length = 0;
		};
		for (const passage of on(page.id).filter((p) => !used.has(p))) {
			if (length + passage.text.length > BODY_CHARS) close();
			part.push(passage);
			length += passage.text.length;
		}
		close();
	}

	const relations = labels.relations.map((r): WorldRelation => {
		const literal = LITERAL.has(r.predicate);
		return {
			subject: byName.get(nameKey(r.subject)) ?? r.subject,
			predicate: r.predicate,
			object: literal ? r.object : (byName.get(nameKey(r.object)) ?? r.object),
			literal
		};
	});
	return { entries, relations };
}

/** The world of a labelled corpus, such as `onenote-luca`. */
export async function labelledWorld(corpus: string): Promise<BuiltWorld> {
	const labels = readLabels(corpus);
	if (!labels) throw new Error(`${corpus} has no labels`);
	return buildWorld(labels, await corpusPages(corpus));
}

/**
 * Writes a built world into an empty universe, as entries with a human first revision and GM
 * claims, and derives what the rules derive. It indexes nothing: call `indexCorpus` after.
 */
export async function seedBuiltWorld(
	db: Db,
	universeId: string,
	world: BuiltWorld
): Promise<{ idByName: Map<string, string>; droppedRelations: number }> {
	const slugs = new Set<string>();
	const slugOf = (name: string) => {
		const base = slugify(name);
		let slug = base;
		for (let n = 2; slugs.has(slug); n++) slug = `${base}-${n}`;
		slugs.add(slug);
		return slug;
	};
	const idByName = new Map<string, string>();
	for (let from = 0; from < world.entries.length; from += 200) {
		const chunk = world.entries.slice(from, from + 200);
		const rows = await db
			.insert(entity)
			.values(
				chunk.map((e) => ({
					universeId,
					kindId: SHIPPED_ENTITY_KIND_ID[e.kind as keyof typeof SHIPPED_ENTITY_KIND_ID],
					name: e.name,
					slug: slugOf(e.name),
					aliases: untaggedAliases(e.aliases),
					body: e.body,
					language: detectLanguage(e.body),
					languageSource: 'detected' as const
				}))
			)
			.returning({ id: entity.id, name: entity.name, aliases: entity.aliases, body: entity.body });
		for (const row of rows) idByName.set(row.name, row.id);
		await db.insert(revision).values(
			rows.map((row) => ({
				universeId,
				entityId: row.id,
				authorKind: 'human' as const,
				name: row.name,
				aliases: row.aliases,
				body: row.body
			}))
		);
	}

	const predicates = new Map(
		(
			await db
				.select({ id: relationType.id, key: relationType.key })
				.from(relationType)
				.where(isNull(relationType.universeId))
		).map((row) => [row.key, row.id])
	);
	let droppedRelations = 0;
	for (const r of world.relations) {
		const predicateId = predicates.get(r.predicate);
		const subjectEntityId = idByName.get(r.subject);
		const objectEntityId = r.literal ? null : (idByName.get(r.object) ?? null);
		if (!predicateId || !subjectEntityId || (!r.literal && !objectEntityId)) {
			droppedRelations++;
			continue;
		}
		try {
			await db
				.insert(claim)
				.values({
					universeId,
					predicateId,
					subjectEntityId,
					objectEntityId,
					objectLiteral: r.literal ? { value: r.object } : null,
					sourceKind: 'gm',
					authorKind: 'human'
				})
				.onConflictDoNothing();
		} catch {
			// The claim trigger refuses what the predicate does not admit.
			droppedRelations++;
		}
	}
	await refreshDerivedClaims(db, universeId);
	return { idByName, droppedRelations };
}
