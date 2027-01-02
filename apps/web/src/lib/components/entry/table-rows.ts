import { inlineRead } from '#lib/markdown.ts';
import type { ProseDiffRow } from '#lib/components/proposals/proseDiff.ts';

export interface TableRow {
	kind: 'kept' | 'removed' | 'added';
	cells: string[];
}

const cellsOf = (line: string) =>
	line
		.replace(/^\s*\||\|\s*$/g, '')
		.split(/(?<!\\)\|/)
		.map((cell) => inlineRead(cell.trim()).words);

/** A table row, or a run of words cut from one, said on a line where no table is drawn. */
export const saidInLine = (text: string) =>
	text.includes('|')
		? text
				.split(/(?<!\\)\|/)
				.map((cell) => cell.trim())
				.filter(Boolean)
				.join(' \u00b7 ')
		: text;

/** The diff's table rows as cells to draw. A reworded row is drawn twice, what left and what
 * arrived, since a cell by cell comparison would not say which row a word belonged to. */
export function tableRows(rows: Exclude<ProseDiffRow, { kind: 'gap' }>[]): TableRow[] {
	return rows.flatMap((row): TableRow[] =>
		row.kind === 'changed'
			? [
					{ kind: 'removed', cells: cellsOf(row.previousText) },
					{ kind: 'added', cells: cellsOf(row.text) }
				]
			: [{ kind: row.kind, cells: cellsOf(row.text) }]
	);
}
