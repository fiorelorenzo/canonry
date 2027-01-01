/**
 * What a paste from Word, Google Docs, Notion or a web page becomes in the editor (LOR-2264): the
 * same text as Markdown, with its headings, lists, tables, links and emphasis. A clipboard that
 * already holds Markdown (Obsidian, Notion's own copy) is taken as it is.
 */

/** The slice of a DOM node this reads. */
export interface HtmlNode {
	nodeType: number;
	nodeName: string;
	textContent: string | null;
	childNodes: ArrayLike<HtmlNode>;
	getAttribute?(name: string): string | null;
}

const ELEMENT = 1;
const TEXT = 3;

const MARKDOWN =
	/(^|\n)[ \t]{0,3}(#{1,6} |:::|[-*] \[[ x]\] )|\[\[[^\]\n]+\]\]|\*\*\S|\n[ \t]*\|?[ \t]*:?-{3,}:?[ \t]*\|/;

/** The Markdown to put in place of a paste, or `null` to leave the plain text as it comes. */
export function pastedMarkdown(
	html: string,
	plain: string,
	parse: (html: string) => HtmlNode
): string | null {
	// A code editor copies its colours as HTML; the text is what was meant.
	if (!html || MARKDOWN.test(plain) || /data-vscode|font-family:[^;"]*mono/i.test(html)) {
		return null;
	}
	const markdown = markdownFromHtml(parse(html));
	return markdown === '' ? null : markdown;
}

const children = (node: HtmlNode): HtmlNode[] => Array.from(node.childNodes);
const attribute = (node: HtmlNode, name: string) => node.getAttribute?.(name) ?? '';
const tag = (node: HtmlNode) => node.nodeName.toLowerCase();

const SKIPPED: Record<string, true> = {
	style: true,
	script: true,
	head: true,
	meta: true,
	title: true,
	link: true,
	img: true,
	'#comment': true
};

/** Wraps the text in a marker, leaving the spaces round it outside. */
function wrapped(text: string, marker: string): string {
	const [, before = '', words = '', after = ''] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text) ?? [];
	return words ? `${before}${marker}${words}${marker}${after}` : text;
}

/** One run of text, its emphasis and links included. Never holds a line break of the source. */
function inline(node: HtmlNode): string {
	if (node.nodeType === TEXT) return (node.textContent ?? '').replace(/[ \t\r\n\u00a0]+/g, ' ');
	const name = tag(node);
	if (SKIPPED[name] || node.nodeType !== ELEMENT) return '';
	if (name === 'br') return '\n';
	const style = attribute(node, 'style').toLowerCase();
	// Word numbers and bullets its lists with text of its own.
	if (style.includes('mso-list:ignore')) return '';
	let text = children(node).map(inline).join('');
	if (name === 'code') return wrapped(text, '`');
	const weightless = /font-weight:\s*(normal|400)/.test(style);
	if (
		(!weightless && (name === 'strong' || name === 'b')) ||
		/font-weight:\s*(bold|[6-9]00)/.test(style)
	) {
		if (!/^h[1-6]$/.test(name)) text = wrapped(text, '**');
	}
	if (name === 'em' || name === 'i' || /font-style:\s*italic/.test(style))
		text = wrapped(text, '*');
	if (name === 'a') {
		const href = attribute(node, 'href');
		if (/^(https?|mailto):/i.test(href) && text.trim()) {
			return `[${text.trim()}](${href.replace(/[\s()]/g, encodeURI)})`;
		}
	}
	return text;
}

const BLOCKS = /^(p|div|h[1-6]|ul|ol|li|table|blockquote|pre|hr|section|article|body|html)$/;
const holdsBlocks = (node: HtmlNode): boolean =>
	children(node).some((child) => BLOCKS.test(tag(child)) || holdsBlocks(child));

function cells(table: HtmlNode): string[][] {
	const rows: string[][] = [];
	const walk = (node: HtmlNode) => {
		for (const child of children(node)) {
			if (tag(child) !== 'tr') {
				walk(child);
				continue;
			}
			rows.push(
				children(child)
					.filter((cell) => tag(cell) === 'td' || tag(cell) === 'th')
					.map((cell) => inline(cell).replace(/\s+/g, ' ').trim().replace(/\|/g, '\\|'))
			);
		}
	};
	walk(table);
	return rows;
}

function list(node: HtmlNode, depth: number): string {
	const ordered = tag(node) === 'ol';
	let number = Number(attribute(node, 'start') || 1);
	const lines: string[] = [];
	for (const child of children(node)) {
		const name = tag(child);
		if (name === 'ul' || name === 'ol') lines.push(list(child, depth + 1));
		if (name !== 'li') continue;
		const nested = children(child).filter((part) => /^(ul|ol)$/.test(tag(part)));
		const own = children(child)
			.filter((part) => !nested.includes(part))
			.map(inline)
			.join('')
			.replace(/\s*\n\s*/g, ' ')
			.trim();
		const marker = ordered ? `${number++}.` : '-';
		if (own) lines.push(`${'  '.repeat(depth)}${marker} ${own}`);
		for (const inner of nested) lines.push(list(inner, depth + 1));
	}
	return lines.filter(Boolean).join('\n');
}

/** The blocks under a node, in order. */
function blocks(node: HtmlNode, out: string[]): void {
	let run = '';
	const flush = () => {
		const text = run.replace(/[ \t]*\n[ \t]*/g, '\n').trim();
		if (text) out.push(text);
		run = '';
	};
	for (const child of children(node)) {
		const name = tag(child);
		if (SKIPPED[name]) continue;
		if (child.nodeType !== ELEMENT || (!BLOCKS.test(name) && !holdsBlocks(child))) {
			run += inline(child);
			continue;
		}
		flush();
		const heading = /^h([1-6])$/.exec(name);
		if (heading) {
			const text = inline(child).replace(/\s+/g, ' ').trim();
			if (text) out.push(`${'#'.repeat(Math.max(2, Number(heading[1])))} ${text}`);
		} else if (name === 'ul' || name === 'ol') {
			out.push(list(child, 0));
		} else if (name === 'table') {
			const [head, ...body] = cells(child);
			if (!head) continue;
			// As wide as the longest row, so that none of its cells is lost.
			const columns = Array.from({ length: Math.max(head.length, ...body.map((r) => r.length)) });
			const row = (line: string[]) => `| ${columns.map((_, i) => line[i] ?? '').join(' | ')} |`;
			out.push([row(head), row(columns.map(() => '---')), ...body.map(row)].join('\n'));
		} else if (name === 'blockquote') {
			const inner: string[] = [];
			blocks(child, inner);
			out.push(
				inner
					.join('\n\n')
					.split('\n')
					.map((line) => `> ${line}`)
					.join('\n')
			);
		} else if (name === 'pre') {
			out.push(`\`\`\`\n${(child.textContent ?? '').replace(/\n$/, '')}\n\`\`\``);
		} else if (name === 'hr') {
			out.push('---');
		} else if (/MsoListParagraph/i.test(attribute(child, 'class'))) {
			const text = inline(child)
				.replace(/^\s*[·•o§]\s+/, '')
				.trim();
			if (!text) continue;
			// Word's list is a run of paragraphs, which here is one list.
			const item = `- ${text}`;
			if (out.at(-1)?.startsWith('- ')) out[out.length - 1] += `\n${item}`;
			else out.push(item);
		} else {
			blocks(child, out);
		}
	}
	flush();
}

export function markdownFromHtml(root: HtmlNode): string {
	const out: string[] = [];
	blocks(root, out);
	return out.filter(Boolean).join('\n\n');
}
