/**
 * The reading eval (LOR-1299, LOR-1310, SPEC.md §14): what saving a sample-world entry has to
 * read out of it, and which flags the rules must then raise, in English, in Italian and in a
 * world written in both. A case is one entry's text, the claims it states and the new names it
 * mentions; a contradiction names cases whose claims, together, the rules must or must not flag.
 * The runner never touches a model or a database, it scores a `ReadingDetector` you hand it.
 * Duplicated like the other corpora: this package has no dependency on `@canonry/db`.
 */
import type { ExpectedFlag } from '../constraints/types.js';

export type ReadingLocale = 'en' | 'it' | 'mixed';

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
	/** The slug of the entry that is saved. */
	entry: string;
	body: string;
	/** Every claim the reading must write, and no others. */
	expect: EvalReading[];
	/** Every new name it must ask about, and no others. */
	drafts: string[];
	rationale: string;
}

/** Cases whose claims are held together, as one world, and what the rules must say of them. */
export interface ReadingContradiction {
	id: string;
	cases: string[];
	/** Every flag those claims must raise, and no others. Empty when they must raise none. */
	expect: ExpectedFlag[];
	rationale: string;
}

export interface ReadingWorld {
	/** The world's id, with the language it is written in. */
	id: string;
	name: string;
	locale: ReadingLocale;
	entities: ReadingEntity[];
	cases: ReadingCase[];
	contradictions: ReadingContradiction[];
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
	locale: ReadingLocale;
	/** Expected claims not read. */
	missed: EvalReading[];
	/** Claims read that nothing expected. */
	extra: EvalReading[];
	draftsMissed: string[];
	draftsExtra: string[];
	/** Why the detector gave no answer. The case is then left out of every count but `failed`. */
	error?: string;
}

export interface ContradictionScore {
	worldId: string;
	id: string;
	locale: ReadingLocale;
	missed: ExpectedFlag[];
	/** Flags raised that nothing expected. */
	extra: ExpectedFlag[];
}

/** The counts precision and recall are made of. */
export interface ReadingTotals {
	/** Cases read exactly, of the cases the detector answered. */
	passed: number;
	cases: number;
	/** Cases the detector failed on, which say nothing about how well it reads. */
	failed: number;
	/** Claims read, those of them expected, and claims expected. */
	read: number;
	correct: number;
	expected: number;
	flagsExpected: number;
	flagsFound: number;
	flagsExtra: number;
}

export interface ReadingReport {
	cases: ReadingCaseScore[];
	/** Those whose every case was answered. */
	contradictions: ContradictionScore[];
	locales: Record<ReadingLocale, ReadingTotals>;
	worlds: { id: string; locale: ReadingLocale; totals: ReadingTotals }[];
}
