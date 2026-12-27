// The GM's rules pages as sources (LOR-2090), for `search_canon` and Ask alike: by their words,
// which needs no model and no index, and from the index's hits. Both quote the page as it reads
// now. GM only.
import { and, eq, inArray, type Db } from '@canonry/db';
import { rulesPage } from '@canonry/db/schema';
import { chunkRulesPage, rulesBlocks, type RulesChunk, type RulesUnit } from '@canonry/indexing';
import {
	contentTokens,
	functionTokens,
	jaccard,
	sharedWithQuestion,
	stripMentionSyntax,
	type Locale
} from '@canonry/lang';
import type { Audience } from '../context.js';
import { MIN_SHARED_CONTENT_WORDS } from './text.js';

export interface RulesSource {
	kind: 'rules';
	page: { id: string; title: string };
	/** The row, list item or sentence the question touched, or the title of a page with no text. */
	statement: string;
	/** `[start, end)` in UTF-16 code units of the stored body. */
	span: { start: number; end: number };
	/** The passage it stands in, with the table's header above a row, for a model to read. */
	passage: string;
	/** How many of the question's content words it answers, and how close it is to the question. */
	shared: number;
	score: number;
}

interface Page {
	id: string;
	title: string;
	body: string;
}

interface Best {
	unit: RulesUnit;
	shared: number;
	score: number;
}

/** The unit of `page` that answers most of the question, scored as an entry's sentences are, with
 * the title, the headings and the table's header counting towards the floor as a name does. */
function bestUnit(
	page: Page,
	question: string,
	locale: Locale,
	within: (unit: RulesUnit) => boolean = () => true
): Best | null {
	const skip = functionTokens(locale);
	const asked = contentTokens(question, skip);
	let best: Best | null = null;
	for (const block of rulesBlocks(page.body)) {
		const around = contentTokens(
			[page.title, ...block.headings, block.header ?? ''].join(' '),
			skip
		);
		for (const unit of block.units) {
			if (!within(unit)) continue;
			const tokens = contentTokens(unit.text, skip);
			const shared = sharedWithQuestion(tokens, around, asked);
			const score = jaccard(tokens, asked);
			if (!best || shared > best.shared || (shared === best.shared && score > best.score)) {
				best = { unit, shared, score };
			}
		}
	}
	return best;
}

/** The source `best` makes of a page: its unit, and what a model reads around it, which is the
 * chunks the index matched where there are any and the unit's own otherwise. A page with no unit
 * is its title. */
function sourceOf(
	page: Page,
	best: Best | null,
	chunks: RulesChunk[],
	matched: RulesChunk[] = []
): RulesSource {
	const found = { id: page.id, title: page.title };
	if (!best) {
		return {
			kind: 'rules',
			page: found,
			statement: page.title,
			span: { start: 0, end: 0 },
			passage: page.title,
			shared: 0,
			score: 0
		};
	}
	const { unit, shared, score } = best;
	const statement = stripMentionSyntax(unit.text.replace(/\s*\r?\n\s*/g, ' '));
	const passage =
		matched.length > 0
			? matched.map((chunk) => chunk.text).join('\n\n')
			: (chunks.find((chunk) => unit.start >= chunk.start && unit.end <= chunk.end)?.text ??
				statement);
	return {
		kind: 'rules',
		page: found,
		statement,
		span: { start: unit.start, end: unit.end },
		passage,
		shared,
		score
	};
}

const columns = { id: rulesPage.id, title: rulesPage.title, body: rulesPage.body };

/** The pages that answer a question's words, the one that answers most of it first. Nothing for
 * anyone but the GM. */
export async function lexicalRulesSearch(
	db: Db,
	where: { universeId: string; locale: Locale; audience: Audience },
	question: string
): Promise<RulesSource[]> {
	if (where.audience !== 'gm') return [];
	const asked = contentTokens(question, functionTokens(where.locale));
	if (asked.size === 0) return [];
	const required = Math.min(MIN_SHARED_CONTENT_WORDS, asked.size);
	const pages = await db
		.select(columns)
		.from(rulesPage)
		.where(eq(rulesPage.universeId, where.universeId));

	const skip = functionTokens(where.locale);
	return pages
		.flatMap((page) => {
			const best = bestUnit(page, question, where.locale);
			// A page with no text is found by its title.
			const shared = best
				? best.shared
				: sharedWithQuestion(contentTokens(page.title, skip), new Set(), asked);
			// Only a page that answers is cut into the chunks around its unit.
			return shared >= required
				? [{ ...sourceOf(page, best, chunkRulesPage(page.title, page.body)), shared }]
				: [];
		})
		.sort((a, b) => b.shared - a.shared || b.score - a.score);
}

/** The pages of this world among `matched`, which holds the chunks of each the index found, as
 * they read now. A page that is gone, or another world's, gives nothing. */
export async function rulesSourcesById(
	db: Db,
	universeId: string,
	matched: ReadonlyMap<string, ReadonlySet<string>>,
	where: { question: string; locale: Locale }
): Promise<Map<string, RulesSource>> {
	if (matched.size === 0) return new Map();
	const pages = await db
		.select(columns)
		.from(rulesPage)
		.where(and(eq(rulesPage.universeId, universeId), inArray(rulesPage.id, [...matched.keys()])));
	return new Map(
		pages.map((page) => {
			// The unit is taken from what the index matched where that is still in the page.
			const chunks = chunkRulesPage(page.title, page.body);
			const still = chunks.filter((chunk) => matched.get(page.id)!.has(chunk.text));
			const best = bestUnit(
				page,
				where.question,
				where.locale,
				still.length === 0
					? undefined
					: (unit) => still.some((chunk) => unit.start >= chunk.start && unit.end <= chunk.end)
			);
			return [page.id, sourceOf(page, best, chunks, still)];
		})
	);
}
