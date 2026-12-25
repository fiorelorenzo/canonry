/**
 * The metadata pass over each chunk (SPEC.md §7/§11.3): sectionSummary /
 * questionsThisExcerptCanAnswer / excerptKeywords. Injected as a `ChunkExtractor` (the same
 * seam idiom as packages/eval's `Retriever` and packages/import's `ModelSelector`), so the
 * pipeline never depends on which implementation produced the metadata.
 */
export interface ChunkMetadata {
	sectionSummary: string;
	questionsThisExcerptCanAnswer: string[];
	excerptKeywords: string[];
}

export interface ExtractionInput {
	pageTitle: string;
	breadcrumb: string;
	text: string;
}

export type ChunkExtractor = (input: ExtractionInput) => Promise<ChunkMetadata>;

const STOPWORDS = new Set([
	'the',
	'a',
	'an',
	'of',
	'and',
	'or',
	'to',
	'in',
	'on',
	'at',
	'for',
	'with',
	'is',
	'are',
	'was',
	'were',
	'it',
	'its',
	'this',
	'that',
	'as',
	'by',
	'from'
]);

/** The extractor every indexing run uses: no model call, so it needs no gateway credentials
 * and produces the same output for the same input every time. */
export const heuristicExtractor: ChunkExtractor = async (input) => {
	const words = input.text
		.toLowerCase()
		.replace(/[^a-z0-9\s]/g, ' ')
		.split(/\s+/)
		.filter((word) => word.length > 3 && !STOPWORDS.has(word));

	const frequency = new Map<string, number>();
	for (const word of words) frequency.set(word, (frequency.get(word) ?? 0) + 1);
	const excerptKeywords = [...frequency.entries()]
		.sort((a, b) => b[1] - a[1])
		.slice(0, 8)
		.map(([word]) => word);

	const firstSentence = /^[^.!?]*[.!?]/.exec(input.text.trim())?.[0]?.trim();
	const sectionSummary = firstSentence ?? input.text.trim().slice(0, 160);

	return {
		sectionSummary,
		questionsThisExcerptCanAnswer: [`What does ${input.breadcrumb} say about this?`],
		excerptKeywords
	};
};
