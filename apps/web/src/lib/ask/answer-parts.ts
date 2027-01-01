/** An answer cut where it names an entry, so each name carries its kind's token and opens the
 * entry (LOR-2256). */
import { stripMentionSyntax } from '@canonry/lang';
import { knownNames, type NameIndex } from '#lib/components/entry/live-links.ts';

export interface AnswerPart {
	text: string;
	/** Set where `text` names this entry. */
	slug?: string;
}

export function answerParts(answer: string, index: NameIndex): AnswerPart[] {
	const text = stripMentionSyntax(answer);
	const parts: AnswerPart[] = [];
	let from = 0;
	for (const { start, end, slug } of knownNames(text, index)) {
		// A name two entries go by is nobody's link.
		if (slug === null) continue;
		if (start > from) parts.push({ text: text.slice(from, start) });
		parts.push({ text: text.slice(start, end), slug });
		from = end;
	}
	if (from < text.length) parts.push({ text: text.slice(from) });
	return parts;
}
