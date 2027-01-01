import { describe, expect, it } from 'vitest';
import { pastedMarkdown, type HtmlNode } from './paste.ts';

const text = (value: string): HtmlNode => ({
	nodeType: 3,
	nodeName: '#text',
	textContent: value,
	childNodes: []
});

function el(
	name: string,
	attributes: Record<string, string>,
	...children: (HtmlNode | string)[]
): HtmlNode {
	const childNodes = children.map((child) => (typeof child === 'string' ? text(child) : child));
	return {
		nodeType: 1,
		nodeName: name.toUpperCase(),
		textContent: childNodes.map((child) => child.textContent ?? '').join(''),
		childNodes,
		getAttribute: (key) => attributes[key] ?? null
	};
}

const paste = (body: HtmlNode, plain = 'plain') => pastedMarkdown('<html>', plain, () => body);

describe('a table whose rows are longer than its first', () => {
	it('keeps every cell', () => {
		const row = (...cells: string[]) => el('tr', {}, ...cells.map((cell) => el('td', {}, cell)));
		const body = el('body', {}, el('table', {}, row('Merce'), row('Corda', '3', 'umida')));
		expect(paste(body)).toBe('| Merce |  |  |\n| --- | --- | --- |\n| Corda | 3 | umida |');
	});
});

describe('a paste from a word processor', () => {
	it('keeps headings, emphasis, lists and tables as Markdown', () => {
		const body = el(
			'body',
			{},
			el('h1', {}, 'Il porto'),
			el(
				'p',
				{},
				'Il ',
				el('b', {}, 'molo nuovo '),
				'paga un ',
				el('span', { style: 'font-style:italic' }, 'pedaggio'),
				'.'
			),
			el(
				'ul',
				{},
				el('li', {}, 'reti'),
				el('li', {}, 'sale', el('ul', {}, el('li', {}, 'grosso')))
			),
			el(
				'table',
				{},
				el(
					'tbody',
					{},
					el('tr', {}, el('td', {}, 'Merce'), el('td', {}, 'Prezzo')),
					el('tr', {}, el('td', {}, el('p', {}, 'Lanterna')), el('td', {}, '7'))
				)
			)
		);
		expect(paste(body)).toBe(
			'## Il porto\n\nIl **molo nuovo** paga un *pedaggio*.\n\n- reti\n- sale\n  - grosso\n\n| Merce | Prezzo |\n| --- | --- |\n| Lanterna | 7 |'
		);
	});

	it("reads Word's lists without its own bullets, and Google Docs' weightless wrapper", () => {
		const item = (words: string) =>
			el('p', { class: 'MsoListParagraph' }, el('span', { style: 'mso-list:Ignore' }, '· '), words);
		expect(paste(el('body', {}, item('one'), item('two')))).toBe('- one\n- two');
		const docs = el('b', { style: 'font-weight:normal' }, el('p', {}, 'Plain words.'));
		expect(paste(el('body', {}, docs))).toBe('Plain words.');
	});

	it('leaves Markdown and code as they come', () => {
		const body = el('body', {}, el('p', {}, 'x'));
		expect(paste(body, 'See [[Aldric Vane]].')).toBeNull();
		expect(paste(body, '## Title\ntext')).toBeNull();
		expect(pastedMarkdown('<div style="font-family: monospace">', 'x', () => body)).toBeNull();
		expect(pastedMarkdown('', 'x', () => body)).toBeNull();
	});
});
