/**
 * Who is on trial, and why.
 *
 * `model_config` has one active row per purpose (`packages/db/src/schema/model.ts`). The
 * shortlists below are the field measured against the current rows, and the bench is what turns
 * a field into a decision.
 *
 * Two rules for being on a shortlist:
 *
 * 1. **The gateway can route it.** Everything here is a slug from `GET /v1/models`.
 * 2. **The purpose's own requirements are met.** `cheap` and `premium` both drive
 *    `generateObject` and, for import, a tool-calling loop, so a model without `tools` in
 *    `supported_parameters` is not a candidate at any price. `multimodal` additionally
 *    needs `image` in its input modalities, because the whole job is looking at a page.
 *
 * `KNOWN_PROVIDERS` in `packages/ai/src/composition.ts` lists the providers an admin may
 * select, and its doc comment gives the reason: "a typo cannot point a purpose at a model
 * nobody has evaluated". The bench routes through its own factory (`factory.ts`), so a
 * candidate outside that list can be measured without first being blessed. One marked
 * `outsideKnownProviders` that wins has to be paid for with a one-line change to
 * `KNOWN_PROVIDERS` and a note saying what it scored.
 */

export type BenchPurpose = 'cheap' | 'premium' | 'multimodal' | 'import';

export interface Candidate {
	/** The gateway slug, `provider/model`. Split on the first `/` for `model_config`. */
	slug: string;
	/** One line on why this one is in the field. Not marketing copy: the reason a reader
	 * would need to know why it is here and not something else. */
	why: string;
	/** True when `packages/ai`'s `KNOWN_PROVIDERS` does not carry this provider yet. */
	outsideKnownProviders?: boolean;
	/** The row `model_config` holds today for this purpose. Exactly one per purpose. */
	incumbent?: boolean;
	/** Set when `--preflight` found the model cannot do something every task needs. The
	 * candidate stays on the list with its reason: a shortlist that silently loses a row is
	 * a shortlist nobody can audit, and "we tried it and it cannot emit an object" is the
	 * most useful thing to know about a cheap model. */
	disqualified?: string;
}

/**
 * The December 2026 field (LOR-1297): the models released since the August run that the gateway
 * routes and that cost no more than four times the current choice for the purpose, at the list
 * prices of 2026-12-24 (USD per million tokens, input / output). Over that line on `cheap` and
 * `multimodal`, and so not measured there: `google/gemini-4-hydrogen` (1.50/7.50),
 * `openai/gpt-6.2-sol` and `anthropic/claude-sonnet-5.5` (2/10) and `google/gemini-4-neon`
 * (3/15). The August field and its results are in `docs/models.md`.
 */

/**
 * `cheap` runs the bulk work: reading every saved entry (`reading.extract`), ranking a
 * propagation plan's candidates (`propagate.plan`), judging whether two statements disagree
 * (`audit.flag`), and the import loop's per-document extraction. Volume is the defining
 * property.
 */
export const CHEAP_CANDIDATES: Candidate[] = [
	{ slug: 'google/gemini-3.1-flash-lite', why: 'the incumbent, 0.25/1.50', incumbent: true },
	{ slug: 'anthropic/claude-haiku-5.5', why: 'cheaper than the incumbent, 0.10/0.50' },
	{ slug: 'openai/gpt-6.1-terra', why: 'four times the incumbent input price, 1/5' }
];

/**
 * `premium` writes prose a GM reads and decides on: the per-entry diffs of a propagation
 * plan (`propagate.diff`), a thin entry's completion (`entry.complete`), and the Ask
 * answer (`ask.answer`). Volume is low and the cost of a bad output is high.
 */
export const PREMIUM_CANDIDATES: Candidate[] = [
	{ slug: 'openai/gpt-6.1-terra@low', why: 'the incumbent, 1/5 (LOR-2013)', incumbent: true },
	{ slug: 'openai/gpt-5.4', why: 'the row it replaced, 2.50/15' },
	{ slug: 'anthropic/claude-haiku-5.5', why: "a twenty-fifth of the incumbent's price, 0.10/0.50" },
	{ slug: 'google/gemini-4-hydrogen', why: '1.50/7.50' },
	{ slug: 'openai/gpt-6.2-sol', why: '2/10' },
	{ slug: 'anthropic/claude-sonnet-5.5', why: '2/10' },
	{ slug: 'google/gemini-4-neon', why: '3/15' }
];

/**
 * `multimodal` exists for one job in the whole product: SPEC.md §6.3's `page_image`, which
 * renders one page of a PDF and hands it to a model that can look at it. Every candidate takes
 * image input.
 */
export const MULTIMODAL_CANDIDATES: Candidate[] = [
	{ slug: 'google/gemini-3.1-flash-lite', why: 'the incumbent', incumbent: true },
	{ slug: 'anthropic/claude-haiku-5.5', why: 'cheaper than the incumbent' },
	{ slug: 'openai/gpt-6.1-terra', why: 'four times the incumbent input price' },
	{ slug: 'google/gemma-4-31b-it', why: 'open weights, 0.14/0.40' },
	{ slug: 'google/gemini-3.5-flash-lite', why: '0.30/2.50' },
	{ slug: 'google/gemini-helium@minimal', why: 'the newest fast Gemini, 1.50/7.50, not thinking' }
];

/** `import` reads an uploaded document and proposes what is in it (LOR-1792). */
export const IMPORT_CANDIDATES: Candidate[] = [
	{ slug: 'anthropic/claude-haiku-5.5', why: 'the incumbent, 0.10/0.50', incumbent: true },
	{ slug: 'google/gemini-3.1-flash-lite', why: '0.25/1.50, the row it replaced (LOR-1792)' }
];

export const CANDIDATES: Record<BenchPurpose, Candidate[]> = {
	import: IMPORT_CANDIDATES,
	cheap: CHEAP_CANDIDATES,
	premium: PREMIUM_CANDIDATES,
	multimodal: MULTIMODAL_CANDIDATES
};

/**
 * The two models that score the prose tasks. Two rather than one, from different houses,
 * because a judge scoring its own family higher is the documented failure mode of
 * LLM-as-judge and a single judge gives no way to see it. The bench reports both scores and
 * their disagreement, and a task where the judges disagree by more than a point is reported
 * as unresolved rather than averaged into a false precision.
 *
 * Both are deliberately at the top of their houses' lines: judging is cheap here (a few
 * hundred outputs) and a weak judge is the one place where saving money buys nothing.
 */
export const JUDGES = ['openai/gpt-5.4', 'anthropic/claude-opus-4.8'] as const;
export type Judge = (typeof JUDGES)[number];

export function splitSlug(slug: string): { provider: string; modelId: string } {
	const cut = slug.indexOf('/');
	if (cut <= 0) throw new Error(`${slug} is not a provider/model slug`);
	return { provider: slug.slice(0, cut), modelId: slug.slice(cut + 1) };
}
