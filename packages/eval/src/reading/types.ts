/**
 * The reading eval (LOR-1299, SPEC.md §14): what saving a sample-world entry has to read out of
 * it, in English and in Italian. A case is one entry's text, the claims it states and the new names
 * it mentions; the runner never touches a model or a database, it scores a `ReadingDetector` you
 * hand it. Duplicated like the other corpora: this package has no dependency on `@canonry/db`.
 */
export type ReadingEntityKind = 'character' | 'place' | 'faction' | 'item' | 'event' | 'session';

export interface ReadingEntity {
	slug: string;
	name: string;
	kind: ReadingEntityKind;
	/** Other names it goes by, in any language. */
	aliases?: string[];
}

/** A claim as a case and a detector name it: entries by name. */
export interface EvalReading {
	subject: string;
	/** A shipped predicate's key. */
	predicate: string;
	/** The object entry's name, or the value's words. */
	object: string;
	/** The sentence of the body it is read from, exactly as written there. */
	sentence: string;
}

export interface ReadingCase {
	id: string;
	locale: 'en' | 'it';
	/** The slug of the entry that is saved. */
	entry: string;
	body: string;
	/** Every claim the reading must write, and no others. */
	expect: EvalReading[];
	/** Every new name it must ask about, and no others. */
	drafts: string[];
	rationale: string;
}

export interface ReadingWorld {
	id: string;
	name: string;
	entities: ReadingEntity[];
	cases: ReadingCase[];
}

export interface DetectedReading {
	readings: EvalReading[];
	drafts: string[];
}

export type ReadingDetector = (input: {
	world: ReadingWorld;
	entry: ReadingCase;
}) => DetectedReading | Promise<DetectedReading>;

export interface ReadingCaseScore {
	worldId: string;
	caseId: string;
	locale: 'en' | 'it';
	/** Expected claims not read. */
	missed: EvalReading[];
	/** Claims read that nothing expected. */
	extra: EvalReading[];
	draftsMissed: string[];
	draftsExtra: string[];
}

export interface ReadingReport {
	cases: ReadingCaseScore[];
	/** Cases read exactly, over cases, per language. */
	passed: Record<'en' | 'it', { passed: number; total: number }>;
}
