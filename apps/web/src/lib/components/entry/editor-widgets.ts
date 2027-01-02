/**
 * What the writing editor draws in place of Markdown (LOR-2264): the kind's token beside a name,
 * a hidden block's label, a list's bullet, images and tables. Each is only a view: the text stays
 * the Markdown, and a change made in one of them is an edit of that text.
 */
import { WidgetType, type EditorView } from '@codemirror/view';
import { redo, undo } from '@codemirror/commands';
import {
	IMAGE_WIDTH_PERCENTS,
	kindToken,
	matchImageToken,
	type KindedTarget
} from '#lib/markdown.ts';
import { toast } from '../ui/toast/toasts.svelte.ts';
import {
	formatTable,
	parseTable,
	tableRanges,
	withoutFences,
	type TableData
} from './editor-doc.ts';

export interface EditorWords {
	hidden: string;
	gmNote: string;
	hiddenEnd: string;
	gmNoteEnd: string;
	hiddenInCell: string;
	tableHidden: string;
	table: string;
	tableHead: [string, string];
	headerCell: (column: number) => string;
	cell: (row: number, column: number) => string;
	addRow: string;
	addColumn: string;
	removeRow: string;
	removeColumn: string;
	removeTable: string;
	image: string;
	removeImage: string;
	width: string;
	widths: [string, string, string];
}

export class TokenWidget extends WidgetType {
	constructor(readonly kind: KindedTarget['kind']) {
		super();
	}
	eq(other: TokenWidget) {
		return other.kind === this.kind;
	}
	toDOM() {
		const span = document.createElement('span');
		if (this.kind) span.innerHTML = kindToken(this.kind);
		return span;
	}
}

export class BulletWidget extends WidgetType {
	eq() {
		return true;
	}
	toDOM() {
		const span = document.createElement('span');
		span.className = 'cm-bullet';
		span.setAttribute('aria-hidden', 'true');
		span.textContent = '•';
		return span;
	}
}

/** The line over a hidden block, where its opening fence is. */
export class HiddenLabelWidget extends WidgetType {
	constructor(readonly label: string) {
		super();
	}
	eq(other: HiddenLabelWidget) {
		return other.label === this.label;
	}
	toDOM() {
		const div = document.createElement('div');
		div.className = 'cm-hidden-label';
		div.textContent = this.label;
		return div;
	}
}

/** The foot of a hidden block, where its closing fence is: drawn as a strip, said in words. */
export class HiddenEndWidget extends WidgetType {
	constructor(readonly words: string) {
		super();
	}
	eq(other: HiddenEndWidget) {
		return other.words === this.words;
	}
	toDOM() {
		const div = document.createElement('div');
		div.className = 'cm-hidden-end';
		const said = document.createElement('span');
		said.className = 'sr-only';
		said.textContent = this.words;
		div.append(said);
		return div;
	}
}

function button(label: string, text: string, run: () => void): HTMLButtonElement {
	const element = document.createElement('button');
	element.type = 'button';
	element.textContent = text;
	if (label !== text) element.setAttribute('aria-label', label);
	// The caret stays where it is, and a phone's keyboard stays up.
	element.addEventListener('mousedown', (event) => event.preventDefault());
	element.addEventListener('click', run);
	return element;
}

export class ImageWidget extends WidgetType {
	constructor(
		readonly source: string,
		readonly words: EditorWords,
		readonly hidden: boolean
	) {
		super();
	}
	eq(other: ImageWidget) {
		return other.source === this.source && other.hidden === this.hidden;
	}
	toDOM(view: EditorView) {
		const image = matchImageToken(this.source, 0)!;
		const figure = document.createElement('div');
		figure.className = this.hidden ? 'cm-image cm-hidden-widget' : 'cm-image';
		figure.setAttribute('contenteditable', 'false');
		const img = document.createElement('img');
		img.src = image.url;
		img.alt = image.alt;
		if (image.widthPercent) img.style.width = `${image.widthPercent}%`;
		img.addEventListener('load', () => view.requestMeasure());
		const tools = document.createElement('div');
		tools.className = 'cm-block-tools';
		tools.setAttribute('role', 'group');
		tools.setAttribute('aria-label', this.words.width);
		const replace = (insert: string) => {
			const from = view.posAtDOM(figure);
			view.dispatch({
				changes: { from, to: from + this.source.length, insert },
				userEvent: 'input.image'
			});
		};
		IMAGE_WIDTH_PERCENTS.forEach((percent, i) => {
			const choice = button(this.words.widths[i]!, this.words.widths[i]!, () =>
				replace(`![${image.alt}](${image.url} =${percent}%)`)
			);
			choice.setAttribute('aria-pressed', String((image.widthPercent ?? 100) === percent));
			tools.append(choice);
		});
		tools.append(button(this.words.removeImage, this.words.removeImage, () => replace('')));
		figure.append(img, tools);
		return figure;
	}
	ignoreEvent() {
		return true;
	}
}

/** A cell as it reads while nobody is in it: a mention as its name, bold and italic unmarked. */
function showCell(editable: HTMLElement): void {
	const raw = editable.dataset.raw ?? '';
	editable.textContent = raw.replace(/\[\[([^\]]+)\]\]|\*\*([^*]+)\*\*|\*([^*]+)\*/g, '$1$2$3');
}

const caretToEnd = (element: HTMLElement) => {
	const range = document.createRange();
	range.selectNodeContents(element);
	range.collapse(false);
	const selection = getSelection();
	selection?.removeAllRanges();
	selection?.addRange(range);
};

/** A cell of a hidden table carries its text off as hidden text, and text that is hidden does
 * not go into a table the players read (guardrail 6). */
function guardCell(cell: HTMLElement, host: HTMLElement, words: EditorWords): void {
	const hidden = () => host.classList.contains('cm-hidden-widget');
	const carry = (data: DataTransfer | null) => {
		const text = getSelection()?.toString();
		if (!hidden() || !text || !data) return false;
		data.setData('text/plain', `:::secret\n${text}\n:::`);
		return true;
	};
	cell.addEventListener('copy', (event) => {
		if (carry(event.clipboardData)) event.preventDefault();
	});
	cell.addEventListener('cut', (event) => {
		if (!carry(event.clipboardData)) return;
		event.preventDefault();
		document.execCommand('delete');
	});
	cell.addEventListener('dragstart', (event) => void carry(event.dataTransfer));
	const put = (event: Event, data: DataTransfer | null) => {
		const text = data?.getData('text/plain') ?? '';
		const bare = withoutFences(text).replace(/:::(secret|gmnote)[ \t]*/g, '');
		if (bare === text) return;
		event.preventDefault();
		if (!hidden()) return toast(words.hiddenInCell);
		cell.focus();
		document.execCommand('insertText', false, bare);
	};
	cell.addEventListener('paste', (event) => put(event, event.clipboardData));
	cell.addEventListener('drop', (event) => put(event, event.dataTransfer));
}

interface TableHost extends HTMLElement {
	table?: TableData;
	/** Something was typed in it since it was drawn: only then does Tab grow it. */
	typed?: boolean;
	at?: { row: number; column: number };
}

export class TableWidget extends WidgetType {
	constructor(
		readonly source: string,
		readonly words: EditorWords,
		readonly hidden: boolean
	) {
		super();
	}
	eq(other: TableWidget) {
		return other.source === this.source && other.hidden === this.hidden;
	}

	toDOM(view: EditorView) {
		const host: TableHost = document.createElement('div');
		host.setAttribute('contenteditable', 'false');
		this.draw(host, view);
		return host;
	}

	updateDOM(host: TableHost, view: EditorView) {
		const next = parseTable(this.source);
		const now = host.table;
		if (
			!now ||
			now.rows.length !== next.rows.length ||
			now.delimiters.length !== next.delimiters.length
		) {
			this.draw(host, view);
			return true;
		}
		host.className = this.hidden ? 'cm-table cm-hidden-widget' : 'cm-table';
		host.table = next;
		const cells = host.querySelectorAll<HTMLElement>('[data-cell]');
		next.rows.flat().forEach((value, i) => {
			const cell = cells[i]!;
			cell.dataset.raw = value;
			if (cell !== document.activeElement) showCell(cell);
			else if (cell.textContent?.trim() !== value) {
				cell.textContent = value;
				caretToEnd(cell);
			}
		});
		return true;
	}

	ignoreEvent() {
		return true;
	}

	private draw(host: TableHost, view: EditorView): void {
		const words = this.words;
		const table = parseTable(this.source);
		const focused = host.contains(document.activeElement);
		host.table = table;
		host.className = this.hidden ? 'cm-table cm-hidden-widget' : 'cm-table';
		host.replaceChildren();

		/** Where the table stands now, which the text before it moves. */
		const range = () => {
			const at = view.posAtDOM(host);
			return tableRanges(view.state.doc.toString()).find((r) => r.from <= at && at <= r.to);
		};
		const write = (data: TableData) => {
			const here = range();
			if (here) {
				view.dispatch({
					changes: { from: here.from, to: here.to, insert: formatTable(data) },
					userEvent: 'input.table'
				});
			}
		};
		const leave = (direction: -1 | 1) => {
			const here = range();
			if (!here) return;
			const at = direction < 0 ? here.from - 1 : here.to + 1;
			view.focus();
			view.dispatch({
				selection: { anchor: Math.max(0, Math.min(at, view.state.doc.length)) },
				scrollIntoView: true
			});
		};
		const cellAt = (row: number, column: number) =>
			host.querySelector<HTMLElement>(`[data-cell="${row}:${column}"]`);
		const focusCell = (row: number, column: number) => {
			cellAt(row, column)?.focus();
		};
		/** The cells as they read now, the one being typed in included. */
		const read = (): TableData => ({
			delimiters: [...host.table!.delimiters],
			rows: host.table!.rows.map((row, r) =>
				row.map((_, c) => cellAt(r, c)?.dataset.raw ?? row[c]!)
			)
		});
		const addRow = (after: number) => {
			const data = read();
			data.rows.splice(
				after + 1,
				0,
				data.delimiters.map(() => '')
			);
			write(data);
		};

		const scroll = document.createElement('div');
		scroll.className = 'cm-table-scroll';
		const element = document.createElement('table');
		element.setAttribute('aria-label', words.table);
		const body = document.createElement('tbody');
		table.rows.forEach((row, r) => {
			const line = document.createElement('tr');
			row.forEach((value, c) => {
				const td = document.createElement(r === 0 ? 'th' : 'td');
				const name = r === 0 ? words.headerCell(c + 1) : words.cell(r, c + 1);
				if (r === 0) td.setAttribute('aria-label', value || name);
				const cell = document.createElement('div');
				cell.setAttribute('contenteditable', 'plaintext-only');
				cell.setAttribute('role', 'textbox');
				cell.setAttribute('aria-label', name);
				cell.spellcheck = false;
				cell.dataset.cell = `${r}:${c}`;
				// An empty header says what could go there without writing it.
				if (r === 0) cell.dataset.placeholder = words.tableHead[c] ?? words.headerCell(c + 1);
				cell.dataset.raw = value;
				showCell(cell);
				cell.addEventListener('focus', () => {
					host.at = { row: r, column: c };
					if (cell.textContent !== cell.dataset.raw) {
						cell.textContent = cell.dataset.raw ?? '';
						caretToEnd(cell);
					}
				});
				cell.addEventListener('blur', () => showCell(cell));
				guardCell(cell, host, words);
				cell.addEventListener('input', () => {
					host.typed = true;
					cell.dataset.raw = (cell.textContent ?? '').replace(/\s*\n\s*/g, ' ');
					// The guard hides the whole table for an opener written in a cell.
					const hides =
						/:::(secret|gmnote)/.test(cell.dataset.raw) &&
						!host.classList.contains('cm-hidden-widget');
					write(read());
					if (hides) toast(words.tableHidden);
				});
				// The cell's own undo knows nothing of the text the table is part of.
				cell.addEventListener('beforeinput', (event) => {
					if (event.inputType === 'historyUndo') undo(view);
					else if (event.inputType === 'historyRedo') redo(view);
					else return;
					event.preventDefault();
				});
				cell.addEventListener('keydown', (event) => {
					const mod = event.metaKey || event.ctrlKey;
					const key = event.key.toLowerCase();
					const rows = host.table!.rows.length;
					const columns = host.table!.delimiters.length;
					if (mod && (key === 'z' || key === 'y')) {
						if (key === 'y' || event.shiftKey) redo(view);
						else undo(view);
					} else if (key === 'tab') {
						const next = r * columns + c + (event.shiftKey ? -1 : 1);
						// Past the last cell, Tab writes a new row, as a sheet does. Tabbing through
						// a table nobody is writing goes on to its tools and changes nothing.
						if (next >= rows * columns) {
							if (!host.typed) return;
							addRow(r);
							focusCell(r + 1, 0);
						} else if (next < 0) leave(-1);
						else focusCell(Math.floor(next / columns), next % columns);
					} else if (key === 'enter') {
						if (r === rows - 1) addRow(r);
						focusCell(r + 1, c);
					} else if (key === 'escape') leave(1);
					else if (key === 'arrowup' && r === 0) leave(-1);
					else if (key === 'arrowdown' && r === rows - 1) leave(1);
					else if (key === 'arrowup') focusCell(r - 1, c);
					else if (key === 'arrowdown') focusCell(r + 1, c);
					else return;
					event.preventDefault();
					event.stopPropagation();
				});
				td.append(cell);
				line.append(td);
			});
			body.append(line);
		});
		element.append(body);
		scroll.append(element);

		const tools = document.createElement('div');
		tools.className = 'cm-block-tools';
		tools.append(
			button(words.addRow, words.addRow, () => {
				const row = host.at?.row ?? host.table!.rows.length - 1;
				addRow(row);
				focusCell(row + 1, host.at?.column ?? 0);
			}),
			button(words.addColumn, words.addColumn, () => {
				const data = read();
				const column = (host.at?.column ?? data.delimiters.length - 1) + 1;
				data.delimiters.splice(column, 0, '---');
				for (const row of data.rows) row.splice(column, 0, '');
				write(data);
				focusCell(host.at?.row ?? 0, column);
			}),
			button(words.removeRow, words.removeRow, () => {
				const data = read();
				const row = host.at?.row ?? data.rows.length - 1;
				// The header goes only with the table.
				if (row === 0 || data.rows.length <= 1) return;
				data.rows.splice(row, 1);
				write(data);
				focusCell(Math.min(row, data.rows.length - 1), host.at?.column ?? 0);
			}),
			button(words.removeColumn, words.removeColumn, () => {
				const data = read();
				const column = host.at?.column ?? data.delimiters.length - 1;
				if (data.delimiters.length <= 1) return;
				data.delimiters.splice(column, 1);
				for (const row of data.rows) row.splice(column, 1);
				write(data);
				focusCell(host.at?.row ?? 0, Math.min(column, data.delimiters.length - 1));
			}),
			button(words.removeTable, words.removeTable, () => {
				const here = range();
				if (!here) return;
				view.focus();
				view.dispatch({
					changes: { from: here.from, to: here.to },
					selection: { anchor: here.from },
					userEvent: 'delete.table'
				});
			})
		);
		host.append(scroll, tools);
		if (focused) queueMicrotask(() => focusCell(host.at?.row ?? 0, host.at?.column ?? 0));
	}
}
