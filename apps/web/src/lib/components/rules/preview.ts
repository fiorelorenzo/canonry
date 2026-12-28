/**
 * The one line a rules page shows in the list: its opening as plain words. Headings and tables
 * are passed over while there is a sentence to show; a page that is only a table gives its cells,
 * without the pipes and the line under its header.
 */
import { plainPreview } from '#lib/components/entries/plain-preview.ts';

const TABLE_RULE = /^[ \t]*\|?[ \t]*:?-{2,}[ \t:|-]*$/gm;
const HEADING_OR_ROW = /^[ \t]*(?:#{1,6}[ \t]|\|).*$/gm;
const LIMIT = 200;

export function rulesPreview(opening: string): string {
	return (
		plainPreview(opening.replace(HEADING_OR_ROW, ''), LIMIT) ||
		plainPreview(opening.replace(TABLE_RULE, '').replace(/\|/g, ' '), LIMIT)
	);
}
