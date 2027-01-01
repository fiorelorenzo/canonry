import { splitSecretBlocks, stripSecretsForPlayers } from '@canonry/lang';
import { describe, expect, it } from 'vitest';
import {
	continueBlock,
	formatTable,
	guardHidden,
	linkEdit,
	parseTable,
	tableEdit,
	tableRanges,
	toggleBlock,
	toggleHidden,
	toggleInline,
	type Change,
	type Edit
} from './editor-doc.ts';

function apply(doc: string, changes: readonly Change[]): string {
	return [...changes]
		.sort((a, b) => b.from - a.from)
		.reduce((text, { from, to, insert }) => text.slice(0, from) + insert + text.slice(to), doc);
}

/** The editor's own way with an edit: the guard first, then the change. */
function edit(doc: string, from: number, to: number, insert = ''): string {
	const change = { from, to, insert };
	return apply(doc, guardHidden(doc, [change]) ?? [change]);
}

const DOC = 'A bank.\n\n:::secret\nIt pays the watch.\n:::\n\nRain.';
const at = (words: string) => DOC.indexOf(words);

describe('an edit around a hidden block', () => {
	it.each([
		['from the open text into the block', at('bank'), at('pays')],
		['from the block into the open text', at('watch'), at('Rain') + 2],
		['the opening fence alone', at(':::secret'), at('It pays')],
		['the closing fence alone', at('\n:::\n'), at('\n:::\n') + 4],
		['the line break under the opening fence', at('It pays') - 1, at('It pays')],
		['the line break over the block', at(':::secret') - 2, at(':::secret')]
	])('keeps what was hidden hidden: %s', (_name, from, to) => {
		const after = edit(DOC, from, to);
		const seen = stripSecretsForPlayers(after);
		for (const word of ['It', 'pays', 'watch']) expect(seen).not.toContain(word);
		expect(splitSecretBlocks(after).some((segment) => segment.kind === 'secret')).toBe(true);
	});

	it('lets the whole block go', () => {
		const after = edit(DOC, at(':::secret'), at('\n\nRain'));
		expect(after).toBe('A bank.\n\n\n\nRain.');
	});

	it('lets the whole text be written over', () => {
		expect(edit(DOC, 0, DOC.length, 'New.')).toBe('New.');
	});

	it('types beside a fence, never on it', () => {
		expect(edit(DOC, at(':::secret') + 3, at(':::secret') + 3, 'x')).toBe(
			'A bank.\n\n:::secret\nx\nIt pays the watch.\n:::\n\nRain.'
		);
		expect(edit(DOC, at(':::secret'), at(':::secret'), 'x')).toBe(
			'A bank.\n\nx\n:::secret\nIt pays the watch.\n:::\n\nRain.'
		);
	});

	it('leaves ordinary edits alone', () => {
		expect(guardHidden(DOC, [{ from: 0, to: 1, insert: 'The' }])).toBeNull();
		expect(guardHidden(DOC, [{ from: at('pays'), to: at('watch'), insert: '' }])).toBeNull();
	});
});

const run = (doc: string, made: Edit) => apply(doc, made.changes);

describe('hiding a passage', () => {
	it('fences the selected lines and gives them back', () => {
		const doc = 'One.\nTwo.\nThree.';
		const hidden = run(doc, toggleHidden(doc, 5, 9));
		expect(hidden).toBe('One.\n:::secret\nTwo.\n:::\nThree.');
		const inside = hidden.indexOf('Two');
		expect(run(hidden, toggleHidden(hidden, inside, inside))).toBe(doc);
	});

	it('leaves a line after a block at the end, to write on in the open', () => {
		expect(run('Two.', toggleHidden('Two.', 0, 0))).toBe(':::secret\nTwo.\n:::\n');
	});

	it('opens an empty block with the caret in it', () => {
		const made = toggleHidden('', 0, 0);
		expect(run('', made)).toBe(':::secret\n\n:::\n');
		expect(made.anchor).toBe(':::secret\n'.length);
	});

	it('takes a block it reaches into whole, with one pair of fences', () => {
		const made = run(DOC, toggleHidden(DOC, 0, at('pays')));
		expect(made).toBe(':::secret\nA bank.\n\nIt pays the watch.\n:::\n\nRain.');
		expect(stripSecretsForPlayers(made)).toBe('Rain.');
	});

	it('steps out of a block with Enter on its empty last line', () => {
		const doc = ':::secret\nHid.\n\n:::';
		const made = continueBlock(doc, doc.indexOf('\n\n') + 1)!;
		expect(run(doc, made)).toBe(':::secret\nHid.\n:::\n');
		expect(made.anchor).toBe(run(doc, made).length);
	});
});

describe('lines and words', () => {
	it('continues a list, counts on, and ends it on an empty item', () => {
		expect(run('- one', continueBlock('- one', 5)!)).toBe('- one\n- ');
		expect(run('2. two', continueBlock('2. two', 6)!)).toBe('2. two\n3. ');
		expect(run('- ', continueBlock('- ', 2)!)).toBe('');
		expect(continueBlock('plain', 5)).toBeNull();
	});

	it('toggles headings, lists, bold and italic', () => {
		expect(run('Name', toggleBlock('Name', 0, 0, 'heading'))).toBe('## Name');
		expect(run('### Name', toggleBlock('### Name', 4, 4, 'heading'))).toBe('Name');
		expect(run('a\nb', toggleBlock('a\nb', 0, 3, 'list'))).toBe('- a\n- b');
		expect(run('a word', toggleInline('a word', 2, 6, '**'))).toBe('a **word**');
		expect(run('a **word**', toggleInline('a **word**', 4, 8, '**'))).toBe('a word');
		expect(run('a **word**', toggleInline('a **word**', 4, 8, '*'))).toBe('a ***word***');
	});

	it('links an entry by its name and anything else as an address', () => {
		const names = new Map([['aldric vane', 'Aldric Vane']]);
		expect(run('', linkEdit('', 0, 0, '', 'aldric vane', names))).toBe('[[Aldric Vane]]');
		expect(run('', linkEdit('', 0, 0, 'il capitano', 'Aldric Vane', names))).toBe(
			'il capitano [[Aldric Vane]]'
		);
		expect(run('', linkEdit('', 0, 0, 'the map', 'example.com/a (1)', names))).toBe(
			'[the map](https://example.com/a%20%281%29)'
		);
	});
});

describe('tables', () => {
	it('reads one and writes it back with its alignment and its pipes', () => {
		const source = '| Merce | Prezzo |\n| --- | ---: |\n| Lanterne \\| vetro | 7 |\n| Corda |';
		const table = parseTable(source);
		expect(table.rows).toEqual([
			['Merce', 'Prezzo'],
			['Lanterne | vetro', '7'],
			['Corda', '']
		]);
		expect(formatTable(table)).toBe(
			'| Merce | Prezzo |\n| --- | ---: |\n| Lanterne \\| vetro | 7 |\n| Corda |  |'
		);
	});

	it('keeps every cell of a row longer than the header', () => {
		const table = parseTable('| Merce |\n| --- |\n| Corda | 3 | umida |');
		expect(formatTable(table)).toBe('| Merce |  |  |\n| --- | --- | --- |\n| Corda | 3 | umida |');
	});

	it('puts a new one on lines of its own, with a blank line on each side', () => {
		for (const [doc, caret] of [
			['Prezzi:', 7],
			['Prezzi:\nDopo.', 7],
			['Prezzi:\n\nDopo.', 8],
			['', 0]
		] as const) {
			const made = tableEdit(doc, caret, ['Merce', 'Prezzo']);
			const after = run(doc, made);
			const [table] = tableRanges(after);
			expect(table!.from).toBe(made.at);
			expect(parseTable(after.slice(table!.from, table!.to)).rows).toHaveLength(3);
			if (table!.from > 0) expect(after.slice(table!.from - 2, table!.from)).toBe('\n\n');
			if (after.length > table!.to + 1) expect(after.slice(table!.to, table!.to + 2)).toBe('\n\n');
		}
	});
});
