/**
 * LV6: a short change reads at a glance as the old sentence over the new one, the words that
 * change marked. A long one stays the inline diff, where it is read in place.
 */
import type { ProseDiff } from './proseDiff.ts';

export interface Run {
	text: string;
	changed: boolean;
}

/** One sentence as it stands and as it would read; null on the side that does not have it. */
export interface SentenceChange {
	before: Run[] | null;
	after: Run[] | null;
}

/** More than this many sentences, or characters on either side, is a long change. */
const SENTENCES = 2;
const CHARACTERS = 320;

export function shortChange(diff: ProseDiff): SentenceChange[] | null {
	const changes: SentenceChange[] = [];
	for (const row of diff.rows) {
		if (row.kind === 'gap') continue;
		// A kept passage says where it starts and ends, which only the inline diff draws.
		// So are pictures and addresses.
		if (row.secret || row.picture || row.addresses) return null;
		if (row.kind === 'kept') continue;
		if (row.heading) return null;
		if (row.kind === 'removed') {
			changes.push({ before: [{ text: row.text, changed: true }], after: null });
		} else if (row.kind === 'added') {
			changes.push({ before: null, after: [{ text: row.text, changed: true }] });
		} else {
			const side = (dropped: 'added' | 'removed') =>
				row.spans
					.filter((span) => span.kind !== dropped)
					.map((span) => ({ text: span.text, changed: span.kind !== 'kept' }));
			changes.push({ before: side('added'), after: side('removed') });
		}
	}
	const length = (side: 'before' | 'after') =>
		changes.flatMap((change) => change[side] ?? []).reduce((sum, run) => sum + run.text.length, 0);
	const short =
		changes.length > 0 &&
		// A sentence taken away is only marked as proposed by the inline diff (guardrail 2).
		changes.every((change) => change.after !== null) &&
		changes.length <= SENTENCES &&
		length('before') <= CHARACTERS &&
		length('after') <= CHARACTERS;
	return short ? changes : null;
}
