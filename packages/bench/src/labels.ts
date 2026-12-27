/**
 * What a person says is in a real corpus: `<corpora>/<id>/labels.json`, outside the repository.
 * The `import` suite scores entries, relations and secrets against it, `edit` its edits and `ask`
 * its questions. `docs/bench.md` says how to write one; `pnpm bench corpora labels <id>` checks it.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { SHIPPED_CONSTRAINT_PREDICATES } from '@canonry/eval';
import { nameKey } from '@canonry/lang';
import { z } from 'zod';
import { corporaRoot } from './corpora.js';
import { buildWorld } from './labelled-world.js';
import { corpusPages, flatten, type Page } from './pages.js';

const KINDS = ['character', 'place', 'faction', 'item', 'event', 'session'] as const;

/** Who wrote a label, and who has read it: nobody (`draft`), only models (`model`) or a person
 * (`checked`). Reports call every label that is not `checked` a draft. */
export const labelStatus = z.enum(['draft', 'model', 'checked']);
const label = { status: labelStatus, by: z.string().min(1) };
const name = z.string().min(1);
const page = z.string().min(1);
const quote = z.string().min(1);

export const labelsSchema = z.strictObject({
	version: z.literal(1),
	/** The corpus id of `corpora.json`. */
	corpus: z.string(),
	entries: z
		.array(
			z
				.strictObject({
					/** The canonical name. Everything else names the entry by it or by an alias. */
					name,
					aliases: z.array(name).default([]),
					/** Every kind that would be right. */
					kinds: z.array(z.enum(KINDS)).min(1),
					/** The pages that say something about it an importer should propose. */
					pages: z.array(page).default([]),
					/** The pages that only name it: proposing it from one is fine, and missing it
					 * there is no miss. */
					mentions: z.array(page).default([]),
					/** `must`: an import of its `pages` that lacks it missed it. `may`: either is
					 * right. `must_not`: proposing it is wrong (a rule, a table, a to-do list). */
					need: z.enum(['must', 'may', 'must_not']),
					...label
				})
				.refine((e) => e.pages.length + e.mentions.length > 0, 'an entry is on some page')
		)
		.default([]),
	relations: z
		.array(
			z.strictObject({
				subject: name,
				/** A shipped predicate's key: `member_of`, `located_in`, `status`, ... */
				predicate: z.string(),
				/** An entry's name, or for `status` and `statement` the value's words. */
				object: z.string().min(1),
				page,
				quote,
				need: z.enum(['must', 'may']),
				...label
			})
		)
		.default([]),
	/** Ties the text states between two entries and no predicate says (kin, a rivalry, a
	 * birthplace). An import's tie between such a pair is scored neither right nor wrong, unless
	 * the pair also has a labelled relation or the predicate is one of `denies`: those the text
	 * says are false of it, such as `ally_of` for two enemies. */
	otherTies: z
		.array(
			z.strictObject({
				subject: name,
				object: name,
				page,
				quote,
				denies: z.array(z.string()).default([]),
				...label
			})
		)
		.default([]),
	/** Passages only the GM may see. */
	secrets: z
		.array(z.strictObject({ page, quote, about: z.array(name).default([]), ...label }))
		.default([]),
	/** One edit to one entry, and what it should and should not reach. */
	edits: z
		.array(
			z.strictObject({
				id: z.string().regex(/^[a-z0-9-]+$/),
				entry: name,
				/** A passage of one of the entry's pages, replaced by `replace`. */
				find: quote,
				replace: z.string(),
				/** Entries a proposal should be drafted for, and entries none should. */
				touch: z.array(name).default([]),
				notTouch: z.array(name).default([]),
				/** Entries that hold the edited statement only because `buildWorld` copies whole
				 * passages into every entry they name. Planning one is neither right nor wrong. */
				copies: z.array(name).default([]),
				/** Other sentences the edit makes false, as the notebook words them. A copy holds
				 * one of these or `find`. */
				stale: z.array(quote).default([]),
				/** Passages the edit now contradicts. */
				contradictions: z.array(z.strictObject({ entry: name, page, quote })).default([]),
				...label
			})
		)
		.default([]),
	questions: z
		.array(
			z.strictObject({
				id: z.string().regex(/^[a-z0-9-]+$/),
				language: z.enum(['en', 'it']),
				question: z.string().min(1),
				/** Each a few words a right answer contains. Empty when unanswerable. */
				facts: z.array(z.string().min(1)).default([]),
				pages: z.array(page).default([]),
				unanswerable: z.boolean(),
				...label
			})
		)
		.default([])
});
export type Labels = z.infer<typeof labelsSchema>;

export function labelsFile(corpus: string, root = corporaRoot()): string {
	return path.join(root, corpus, 'labels.json');
}

/** The pages of a corpus that are mostly rules or price lists (`<corpora>/<id>/rules-pages.json`,
 * page ids). Whether such a page should give entries is not settled, so the `import` suite says
 * how many of its wrong entries come from them. Beside the labels and not in them: it changes no
 * score, so it must not make a baseline stale. */
export function readRulesPages(corpus: string, root = corporaRoot()): string[] {
	const file = path.join(root, corpus, 'rules-pages.json');
	return existsSync(file) ? z.array(page).parse(JSON.parse(readFileSync(file, 'utf8'))) : [];
}

/** Everything wrong with these labels, one line each. They name entries, pages and predicates
 * that exist, and quote their page word for word. */
export function checkLabels(labels: Labels, pages: readonly Page[]): string[] {
	const problems: string[] = [];
	const texts = new Map(pages.map((p) => [p.id, flatten(p.text)]));
	const names = new Map<string, string>();
	for (const entry of labels.entries) {
		for (const each of [entry.name, ...entry.aliases]) {
			const owner = names.get(nameKey(each));
			if (owner !== undefined && owner !== entry.name) {
				problems.push(`entry ${entry.name}: "${each}" already names ${owner}`);
			}
			names.set(nameKey(each), entry.name);
		}
	}
	const knows = (where: string, each: string) => {
		if (!names.has(nameKey(each))) problems.push(`${where}: no entry named "${each}"`);
	};
	const has = (where: string, id: string) => {
		if (!texts.has(id)) problems.push(`${where}: no page "${id}"`);
	};
	const quotes = (where: string, id: string, passage: string) => {
		has(where, id);
		const text = texts.get(id);
		if (text !== undefined && !text.includes(flatten(passage))) {
			problems.push(`${where}: the quote is not on page "${id}"`);
		}
	};

	for (const entry of labels.entries) {
		for (const id of [...entry.pages, ...entry.mentions]) has(`entry ${entry.name}`, id);
		for (const id of entry.mentions.filter((m) => entry.pages.includes(m))) {
			problems.push(`entry ${entry.name}: page "${id}" is both in pages and in mentions`);
		}
	}
	labels.relations.forEach((relation, at) => {
		const where = `relation ${at} (${relation.subject} ${relation.predicate})`;
		const predicate = SHIPPED_CONSTRAINT_PREDICATES.find((p) => p.key === relation.predicate);
		if (!predicate) problems.push(`${where}: no predicate "${relation.predicate}"`);
		knows(where, relation.subject);
		if (predicate?.objectKind === 'entity') knows(where, relation.object);
		quotes(where, relation.page, relation.quote);
		if (predicate?.objectKind !== 'entity') return;
		for (const [end, allowed] of [
			[relation.subject, predicate.allowedFrom],
			[relation.object, predicate.allowedTo]
		] as const) {
			const entry = labels.entries.find((e) => e.name === names.get(nameKey(end)));
			if (entry && !entry.kinds.some((kind) => allowed.includes(kind))) {
				problems.push(`${where}: ${end} is of no kind the predicate admits (${allowed})`);
			}
		}
	});
	labels.otherTies.forEach((tie, at) => {
		const where = `other tie ${at} (${tie.subject}, ${tie.object})`;
		knows(where, tie.subject);
		knows(where, tie.object);
		quotes(where, tie.page, tie.quote);
		for (const key of tie.denies) {
			if (!SHIPPED_CONSTRAINT_PREDICATES.some((p) => p.key === key)) {
				problems.push(`${where}: no predicate "${key}"`);
			}
		}
	});
	labels.secrets.forEach((secret, at) => {
		quotes(`secret ${at}`, secret.page, secret.quote);
		for (const each of secret.about) knows(`secret ${at}`, each);
	});
	const resolved = (each: string) => names.get(nameKey(each)) ?? each;
	const bodies = new Map(
		buildWorld(labels, pages).entries.map((e) => [e.name, flatten(e.body)] as const)
	);
	for (const edit of labels.edits) {
		const where = `edit ${edit.id}`;
		for (const each of [edit.entry, ...edit.touch, ...edit.notTouch, ...edit.copies]) {
			knows(where, each);
		}
		for (const sentence of edit.stale) {
			if (![...texts.values()].some((text) => text.includes(flatten(sentence)))) {
				problems.push(`${where}: a "stale" sentence is on no page`);
			}
		}
		const held = [edit.find, ...edit.stale].map(flatten);
		const targets = new Set([...edit.touch, ...edit.notTouch].map(resolved));
		for (const each of edit.copies) {
			if (targets.has(resolved(each))) {
				problems.push(`${where}: ${each} is a copy and also in touch or notTouch`);
			}
			const body = bodies.get(resolved(each));
			if (!held.some((sentence) => body?.includes(sentence))) {
				problems.push(`${where}: ${each} is a copy and its seeded text holds no stale sentence`);
			}
		}
		const own = labels.entries.find((e) => e.name === names.get(nameKey(edit.entry)));
		const on = own ? [...own.pages, ...own.mentions] : [];
		if (own && !on.some((id) => texts.get(id)?.includes(flatten(edit.find)))) {
			problems.push(`${where}: "find" is on none of ${edit.entry}'s pages`);
		}
		for (const contradiction of edit.contradictions) {
			knows(where, contradiction.entry);
			quotes(where, contradiction.page, contradiction.quote);
		}
	}
	for (const question of labels.questions) {
		const where = `question ${question.id}`;
		for (const id of question.pages) has(where, id);
		if (question.unanswerable === question.facts.length > 0) {
			problems.push(`${where}: facts are for an answerable question, and only for one`);
		}
	}
	for (const [set, ids] of [
		['edit', labels.edits.map((e) => e.id)],
		['question', labels.questions.map((q) => q.id)]
	] as const) {
		for (const id of new Set(ids.filter((id, at) => ids.indexOf(id) !== at))) {
			problems.push(`${set} ${id}: the id is used twice`);
		}
	}
	return problems;
}

/** The counts of a label file: no name and no text of the corpus. */
export function countLabels(labels: Labels): string {
	const all = [
		...labels.entries,
		...labels.relations,
		...labels.otherTies,
		...labels.secrets,
		...labels.edits,
		...labels.questions
	];
	const needs = (rows: ReadonlyArray<{ need: string }>) =>
		['must', 'may', 'must_not']
			.map((need) => [need, rows.filter((r) => r.need === need).length] as const)
			.filter(([, n]) => n > 0)
			.map(([need, n]) => `${n} ${need}`)
			.join(', ');
	return [
		`entries    ${labels.entries.length} (${needs(labels.entries)})`,
		`relations  ${labels.relations.length} (${needs(labels.relations)})`,
		`other ties ${labels.otherTies.length}`,
		`secrets    ${labels.secrets.length}`,
		`edits      ${labels.edits.length}`,
		`questions  ${labels.questions.length} (${labels.questions.filter((q) => q.unanswerable).length} unanswerable)`,
		`checked    ${all.filter((l) => l.status === 'checked').length} of ${all.length} by a person, ${all.filter((l) => l.status === 'model').length} by models only`
	].join('\n');
}

export function readLabels(corpus: string): Labels | null {
	const file = labelsFile(corpus);
	if (!existsSync(file)) return null;
	const labels = labelsSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
	if (labels.corpus !== corpus) throw new Error(`${file} is labelled for ${labels.corpus}`);
	return labels;
}

/** Writes each page's text, and an index of their ids, next to the corpus for a labeller. */
export async function writePages(corpus: string): Promise<string> {
	const pages = await corpusPages(corpus);
	const dir = path.join(corporaRoot(), corpus, 'pages');
	mkdirSync(dir, { recursive: true });
	const index = pages.map((p, at) => ({
		file: `${String(at + 1).padStart(3, '0')}.txt`,
		id: p.id
	}));
	for (const [at, { file }] of index.entries()) {
		writeFileSync(path.join(dir, file), pages[at]!.text);
	}
	writeFileSync(path.join(dir, 'index.json'), JSON.stringify(index, null, '\t'));
	return dir;
}
