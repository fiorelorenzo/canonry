/**
 * LOR-2091: an uploaded document as a rules page would hold it: its title and its text as
 * written, in Markdown, with tables kept as tables. Whatever format it came in, the detector reads
 * this and a kept page stores it.
 */
import { replaceClosed } from './markup.js';
import { rulesTier, type RulesTier } from './rules-detect.js';
import type { SourceReader } from './sources.js';

/** The most text one rules page takes: far more than any page a GM writes, about the length of a
 * small rulebook. A longer document is not offered as one. */
export const MAX_RULES_PAGE_CHARS = 200_000;

export interface RulesDraft {
	title: string;
	body: string;
}

const ENTITIES: Record<string, string> = {
	amp: '&',
	lt: '<',
	gt: '>',
	quot: '"',
	apos: "'",
	nbsp: ' '
};

const decodeEntities = (text: string): string =>
	text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
		if (name[0] !== '#') return ENTITIES[name.toLowerCase()] ?? whole;
		const code =
			name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
		return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
	});

const BLOCK_TAGS: Record<string, true> = {
	p: true,
	div: true,
	section: true,
	article: true,
	blockquote: true,
	ul: true,
	ol: true,
	dl: true,
	dt: true,
	dd: true,
	pre: true,
	hr: true
};

interface Cell {
	text: string;
	columns: number;
	rows: number;
}

/** A table being read: its rows, the row being read and the cell open in it. */
interface Table {
	rows: Cell[][];
	row: Cell[] | null;
	cell: Omit<Cell, 'text'> | null;
}

/** A table wider than this is not one anybody reads: its cells are kept one per line. */
const MAX_COLUMNS = 64;
/** The most text a page's cells that cover several rows repeat in the rows below, so that no
 * file grows without bound. */
const MAX_REPEATED_CHARS = MAX_RULES_PAGE_CHARS;

const COLUMN_SPAN = /\scolspan\s{0,3}=\s{0,3}["']?(\d{1,4})/i;
const ROW_SPAN = /\srowspan\s{0,3}=\s{0,3}["']?(\d{1,4})/i;

const spanOf = (tag: string, pattern: RegExp): number =>
	Math.max(1, Number(pattern.exec(tag)?.[1] ?? 1));

/** The rows as a grid: a cell over several columns leaves the others empty, one over several
 * rows is said in each. A row with no text of its own counts against those and is left out.
 * Null for a table too wide to be one. */
function gridOf(rows: Cell[][], budget: { repeated: number }): string[][] | null {
	const held: ({ text: string; rows: number } | undefined)[] = [];
	const grid: string[][] = [];
	for (const row of rows) {
		const line: string[] = [];
		const budgetBefore = budget.repeated;
		const takeHeld = (): void => {
			for (let slot = held[line.length]; slot && slot.rows > 0; slot = held[line.length]) {
				slot.rows -= 1;
				const repeat = slot.text.length <= budget.repeated;
				if (repeat) budget.repeated -= slot.text.length;
				line.push(repeat ? slot.text : '');
			}
		};
		for (const cell of row) {
			takeHeld();
			if (line.length + cell.columns > MAX_COLUMNS) return null;
			for (let i = 0; i < cell.columns; i += 1) {
				const text = i === 0 ? cell.text : '';
				if (cell.rows > 1) held[line.length] = { text, rows: cell.rows - 1 };
				line.push(text);
			}
		}
		takeHeld();
		// A column held further along than this row's own cells reach is still its.
		while (line.length < held.length) {
			const reached = line.length;
			takeHeld();
			if (line.length === reached) line.push('');
		}
		if (row.some((cell) => cell.text)) grid.push(line);
		else budget.repeated = budgetBefore;
	}
	return grid;
}

/** An HTML page as Markdown: its headings, lists, paragraphs and tables, and nothing else of it.
 * A table of one column is layout and reads as paragraphs. It reads the page in one pass. */
export function htmlToMarkdown(html: string): { title: string | null; body: string } {
	const source = replaceClosed(html, /<!--[\s\S]*?-->/g, '', '-->');
	const out: string[] = [];
	let title: string | null = null;
	let text = '';
	/** The open tables, innermost last. */
	const tables: Table[] = [];
	const budget = { repeated: MAX_REPEATED_CHARS };
	let skipped: string | null = null;
	let at = 0;

	const takeText = (): string => {
		const taken = decodeEntities(text).replace(/\s+/g, ' ').trim();
		text = '';
		return taken;
	};
	const flush = (lead = ''): void => {
		// Inside a cell every break is a space: a row is one line.
		if (tables.at(-1)?.cell) {
			text += ' ';
			return;
		}
		const taken = takeText();
		if (taken) out.push(`${lead}${taken}`);
	};
	/** Ends the open cell. Text outside every cell is kept as a paragraph. */
	const endCell = (table: Table): void => {
		const taken = takeText();
		if (table.cell) table.row!.push({ ...table.cell, text: taken });
		else if (taken) out.push(taken);
		table.cell = null;
	};
	const endRow = (table: Table): void => {
		endCell(table);
		// A row with no text still counts against the cells that cover it.
		if (table.row) table.rows.push(table.row);
		table.row = null;
	};
	/** Writes the rows read so far, and forgets them. */
	const writeRows = (table: Table): void => {
		const rows = table.rows.splice(0);
		if (rows.length === 0) return;
		const grid = gridOf(rows, budget);
		const columns = grid?.reduce((most, row) => Math.max(most, row.length), 0) ?? 0;
		let lines: string[];
		if (!grid || columns < 2) {
			lines = rows.flatMap((row) => row.flatMap((cell) => (cell.text ? [cell.text] : [])));
		} else {
			// A first row that is one cell across the table is its title, not its header.
			const first = rows[0]!;
			if (grid.length > 1 && first.length === 1 && first[0]!.text && first[0]!.columns >= columns) {
				out.push(grid.shift()![0]!);
			}
			lines = grid.map((row) => {
				const cells = Array.from({ length: columns }, (_, i) =>
					(row[i] ?? '').replaceAll('|', '/')
				);
				return `| ${cells.join(' | ')} |`;
			});
			lines.splice(1, 0, `|${' --- |'.repeat(columns)}`);
		}
		if (lines.length > 0) out.push(lines.join('\n'));
	};
	const closeTable = (): void => {
		const table = tables.pop();
		if (!table) return;
		endRow(table);
		writeRows(table);
	};
	/** A table inside a table: what the outer one holds so far is written first, in its order. */
	const openTable = (): void => {
		const outer = tables.at(-1);
		if (!outer) flush();
		else {
			const { cell } = outer;
			endRow(outer);
			writeRows(outer);
			if (cell) {
				outer.row = [];
				outer.cell = { columns: cell.columns, rows: 1 };
			}
		}
		tables.push({ rows: [], row: null, cell: null });
	};

	const tags = /<(\/?)([a-zA-Z][\w:-]*)(?:\s[^<>]*)?\/?>|<![^<>]*>/g;
	for (let tag = tags.exec(source); tag; tag = tags.exec(source)) {
		const between = source.slice(at, tag.index);
		at = tags.lastIndex;
		const closing = tag[1] === '/';
		const name = tag[2]?.toLowerCase();
		if (skipped) {
			if (closing && name === skipped) {
				if (name === 'title') title = decodeEntities(between).trim() || null;
				skipped = null;
			}
			continue;
		}
		text += between;
		if (!name) continue;
		if (!closing && (name === 'title' || name === 'script' || name === 'style')) {
			flush();
			skipped = name;
			continue;
		}
		const table = tables.at(-1);
		const heading = /^h([1-6])$/.exec(name);
		if (heading) {
			flush(closing ? `${'#'.repeat(Number(heading[1]))} ` : '');
		} else if (name === 'li') {
			flush(closing ? '- ' : '');
		} else if (name === 'br' || Object.hasOwn(BLOCK_TAGS, name)) {
			flush();
		} else if (name === 'table') {
			if (closing) closeTable();
			else openTable();
		} else if (table && name === 'caption') {
			flush();
		} else if (table && name === 'tr') {
			endRow(table);
			if (!closing) table.row = [];
		} else if (table && (name === 'td' || name === 'th')) {
			endCell(table);
			if (!closing) {
				table.row ??= [];
				table.cell = { columns: spanOf(tag[0], COLUMN_SPAN), rows: spanOf(tag[0], ROW_SPAN) };
			}
		}
	}
	text += source.slice(at);
	while (tables.length > 0) closeTable();
	flush();
	return { title, body: out.join('\n\n').replace(/(^- .*)\n\n(?=- )/gm, '$1\n') };
}

/** A Word file is read with its tables as bare rows (`docx.ts`): each gets the columns and the
 * separator a Markdown table needs. */
function withSeparators(body: string): string {
	const lines = body.split('\n');
	const out: string[] = [];
	for (let start = 0; start < lines.length;) {
		if (!lines[start]!.startsWith('|')) {
			out.push(lines[start]!);
			start += 1;
			continue;
		}
		let end = start;
		const widths: number[] = [];
		while (lines[end]?.startsWith('|')) {
			widths.push(lines[end]!.split('|').length - 2);
			end += 1;
		}
		const columns = widths.reduce((most, width) => Math.max(most, width), 0);
		const table = columns >= 2 && columns <= MAX_COLUMNS;
		for (let i = start; i < end; i += 1) {
			out.push(table ? lines[i]! + ' |'.repeat(columns - widths[i - start]!) : lines[i]!);
			if (table && i === start) out.push(`|${' --- |'.repeat(columns)}`);
		}
		start = end;
	}
	return out.join('\n');
}

const FRONTMATTER = /^---\n([\s\S]*?)\n---(\n\n?|$)/;

/** A frontmatter value as the Canonry export and Obsidian write one. */
function frontmatterValue(block: string, key: string): string | null {
	const value = new RegExp(`^${key}:[ \\t]*(.+)$`, 'm').exec(block)?.[1]?.trim();
	if (!value) return null;
	if (!value.startsWith('"')) return value.replace(/^'(.*)'$/, '$1');
	try {
		return String(JSON.parse(value));
	} catch {
		return value;
	}
}

const fileStem = (path: string): string =>
	path
		.split('/')
		.pop()!
		.replace(/\.[A-Za-z][A-Za-z0-9]{0,7}$/, '');

/** A Markdown or plain-text note: the frontmatter out, and a single heading at the top as the
 * title. */
function fromMarkdown(path: string, content: string): RulesDraft & { declared: boolean } {
	const whole = content.replace(/\r\n?/g, '\n');
	const front = FRONTMATTER.exec(whole);
	const block = front?.[1] ?? '';
	let body = front ? whole.slice(front[0].length) : whole;
	// A Canonry export says which of its files are rules pages.
	const declared = frontmatterValue(block, 'canonry') === 'rules_page';
	let title = frontmatterValue(block, 'name') ?? frontmatterValue(block, 'title');
	const heading = /^\s*#[ \t]+(.+)\n?/.exec(body);
	if (!declared && heading && !/^#[ \t]/m.test(body.slice(heading[0].length))) {
		title ??= heading[1]!.trim();
		body = body.slice(heading[0].length).replace(/^\n+/, '');
	}
	return { title: title?.trim() || fileStem(path), body, declared };
}

/** World Anvil keeps an article's title in its JSON and its text in the HTML file beside it. */
async function fromWorldAnvil(sources: SourceReader, path: string): Promise<RulesDraft | null> {
	let title: unknown;
	try {
		const parsed: unknown = JSON.parse((await sources.read(path)).content);
		title = parsed && typeof parsed === 'object' && 'title' in parsed ? parsed.title : undefined;
	} catch {
		return null;
	}
	if (typeof title !== 'string' || !title.trim()) return null;
	const html = await sources.read(besideArticle(path)).then(
		({ content }) => content,
		() => ''
	);
	return { title: title.trim(), body: htmlToMarkdown(html).body };
}

/** The document at `path`, whose read text is `content`, as a rules page, and whether it says of
 * itself that it is one. Null for a file that holds no page. */
export async function rulesDraft(
	sources: SourceReader,
	path: string,
	content: string
): Promise<(RulesDraft & { declared: boolean }) | null> {
	const lower = path.toLowerCase();
	const kanka = sources.kanka?.()?.document(path);
	// A rules page is the GM's alone, so it holds what the record hides from players too.
	if (kanka) {
		const body = [content, kanka.gmText].filter(Boolean).join('\n\n');
		return { title: kanka.name, body, declared: false };
	}
	if (lower.endsWith('.json')) {
		const page = await fromWorldAnvil(sources, path);
		return page && { ...page, declared: false };
	}
	if (lower.endsWith('.htm') || lower.endsWith('.html')) {
		const { title, body } = htmlToMarkdown(content);
		return { title: title ?? fileStem(path), body, declared: false };
	}
	// PDF and Word text is read as it comes: it has no frontmatter.
	const draft = fromMarkdown(path, content);
	if (lower.endsWith('.docx')) draft.body = withSeparators(draft.body);
	return draft;
}

/** The HTML file that holds the text of the World Anvil article at `path`. */
const besideArticle = (path: string) =>
	path.replace(/^json\//i, 'html/').replace(/\.json$/i, '.html');

/** The files a document's text is in: its own, and for a World Anvil article the page beside. */
export const filesOfDocument = (path: string): string[] =>
	/^json\/.*\.json$/i.test(path) ? [path, besideArticle(path)] : [path];

/** The page a document is recognised as, and how surely, or null: one that says it is a rules
 * page is one, and otherwise the detector says. */
export async function recogniseRulesPage(
	sources: SourceReader,
	path: string,
	content: string
): Promise<(RulesDraft & { tier: RulesTier }) | null> {
	const draft = await rulesDraft(sources, path, content);
	if (!draft || !draft.body.trim()) return null;
	const { declared, ...page } = draft;
	const tier = declared ? 'sure' : rulesTier(page.body, page.title);
	return tier ? { ...page, tier } : null;
}
