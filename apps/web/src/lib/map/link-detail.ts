/** LOR-1273: what opening a line of the map sends the browser. */
import type { LineStyle } from '@canonry/map';
import type { DerivationChain, ReadSentence } from '@canonry/db';
import type { ClaimSourceKind } from '@canonry/db/schema';
import type { NormalizedEvidence } from '#lib/components/proposals/evidence.ts';

/** The word of a line that stands for a name in a text, and for no link anybody wrote. */
export const MENTION_KEY = 'mention';

/** One link between two entries, as the line that stands for it opens it. */
export interface LinkDetail {
	id: string;
	subject: { name: string; slug: string };
	object: { name: string; slug: string };
	key: string;
	label: string;
	style: LineStyle;
	/** Null while it is only proposed. */
	sourceKind: ClaimSourceKind | null;
	byModel: boolean;
	from: number | null;
	to: number | null;
	validLabel: string | null;
	sentence: ReadSentence | null;
	evidence: NormalizedEvidence | null;
	chain: DerivationChain | null;
}
