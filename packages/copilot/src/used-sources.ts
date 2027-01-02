/**
 * LOR-2278: only the sources an answer used are listed under it. The answering model ends with a
 * line naming them by number, which is taken off before anyone reads it.
 */
const OPENS = '[used:';
const MARKER = /\[used:([^\]\n]*)\]/gi;

export const USED_SOURCES_INSTRUCTION =
	'After your answer, and after any tool call, end with a last line of its own naming the ' +
	'numbers of the sources you took a fact from, for the answer or for a draft, in the order ' +
	'you used them: "[used: 2, 5]", or "[used: none]" when you used none of them, as when they ' +
	'do not say what is asked. A source you only read is not one you used. The line is taken ' +
	'off before the GM reads the answer. ';

/** What of a streaming answer may be shown: never the line, nor what may still become it. */
export function shownAnswer(text: string): string {
	let shown = text.replace(MARKER, '');
	const at = shown.lastIndexOf('[');
	if (at !== -1) {
		const tail = shown.slice(at).toLowerCase();
		if (OPENS.startsWith(tail) || tail.startsWith(OPENS)) shown = shown.slice(0, at);
	}
	return shown.trimEnd();
}

/** The finished answer without the line, and the places it named among `count` sources, in its
 * order; `null` when it named nothing, so nobody can tell what was used. */
export function readUsed(text: string, count: number): { answer: string; used: number[] | null } {
	const found = [...text.matchAll(MARKER)];
	if (found.length === 0) return { answer: text, used: null };
	const used = [
		...new Set(
			found.flatMap((match) => [...match[1]!.matchAll(/\d+/g)].map((n) => Number(n[0]) - 1))
		)
	].filter((index) => index >= 0 && index < count);
	return { answer: text.replace(MARKER, '').trimEnd(), used };
}
