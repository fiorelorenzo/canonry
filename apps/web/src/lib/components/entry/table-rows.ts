import type { ProseDiffRow } from '#lib/components/proposals/proseDiff.ts';

export interface TableRow {
	kind: 'kept' | 'removed' | 'added';
	cells: string[];
}

const cellsOf = (line: string) =>
	line
		.replace(/^\s*\||\|\s*$/g, '')
		.split(/(?<!\\)\|/)
		.map((cell) => cell.trim());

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
