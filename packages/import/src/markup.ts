/**
 * Reading tags out of an export's HTML in one pass (LOR-1971). An upload is somebody else's
 * text and is read in the web process, so a pattern that scans to the end of the text once
 * for every unclosed `<style>` or `<table` lets one file hold every request. Each function
 * here reads what the regular expression in its comment reads, and nothing else.
 */

export interface ElementSpan {
	/** The `<` of the opening tag. */
	start: number;
	contentStart: number;
	contentEnd: number;
	/** Just past the `>` of the closing tag. */
	end: number;
}

/** The matches of `/<name\b[^>]*>[\s\S]*?<\/name\s*>/gi`. `name` may be an alternation. */
export function* elementSpans(html: string, name: string): Generator<ElementSpan> {
	const open = new RegExp(`<(?:${name})\\b`, 'gi');
	const close = new RegExp(`</(?:${name})\\s*>`, 'gi');
	for (let opened = open.exec(html); opened; opened = open.exec(html)) {
		const bracket = html.indexOf('>', open.lastIndex);
		if (bracket === -1) return;
		close.lastIndex = bracket + 1;
		const closed = close.exec(html);
		// With no closing tag from here there is none for a later opening tag either.
		if (!closed) return;
		yield {
			start: opened.index,
			contentStart: bracket + 1,
			contentEnd: closed.index,
			end: close.lastIndex
		};
		open.lastIndex = close.lastIndex;
	}
}

/** `html` with every `name` element replaced by what `replacement` makes of it. */
export function replaceElements(
	html: string,
	name: string,
	replacement: (element: string) => string
): string {
	let out = '';
	let cursor = 0;
	for (const { start, end } of elementSpans(html, name)) {
		out += html.slice(cursor, start) + replacement(html.slice(start, end));
		cursor = end;
	}
	return cursor === 0 ? html : out + html.slice(cursor);
}

/** What is inside the first `name` element, or undefined when there is none. */
export function firstElementContent(html: string, name: string): string | undefined {
	const { value } = elementSpans(html, name).next();
	return value ? html.slice(value.contentStart, value.contentEnd) : undefined;
}

/**
 * `text.replace(pattern, replacement)` for a pattern that ends in `closer` and reaches it
 * through characters that cannot include it: only what comes before the last `closer` can
 * match, and leaving the rest out keeps the pattern from scanning it once for every start.
 */
export function replaceClosed(
	text: string,
	pattern: RegExp,
	replacement: string,
	closer = '>'
): string {
	const last = text.lastIndexOf(closer);
	if (last === -1) return text;
	const end = last + closer.length;
	return text.slice(0, end).replace(pattern, replacement) + text.slice(end);
}

/** `text` up to its last `>`: all a pattern ending `[^>]*>` can match in. */
export const closedPart = (text: string): string => text.slice(0, text.lastIndexOf('>') + 1);
