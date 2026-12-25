/** One side of a flag: what one entry says (guardrail 3). */
export interface FlagSide {
	key: string;
	entityName: string;
	entitySlug: string | null;
	/** The sentence, quoted. Null for a claim nothing was quoted for, which shows its line. */
	quote: string | null;
	/** Where the quote was read in the entry's text, to tell two identical sentences apart. */
	quoteAt: number | null;
	/** A rule's claim as a line, in the reader's language. */
	line: string | null;
	/** Who said it, for a rule's claim. */
	saidBy: string | null;
	/** The quote is in a secret or a GM note, or in an entry for the GM alone (LOR-1979). */
	secret?: boolean;
	/** Set when this side was read from the GM's own text: "the reading is wrong" takes it back. */
	readingClaimId: string | null;
}

/** A flag as it is shown everywhere (LOR-1584): two sentences that do not add up, and never
 * which of them is right. */
export interface FlagView {
	id: string;
	source: 'audit' | 'rules';
	/** Why it was raised, in words. */
	reason: string;
	sides: FlagSide[];
	entries: { id: string; name: string; slug: string }[];
}
