/**
 * LOR-2091: the detector and the page converter run on every uploaded document, in the web
 * process, so no text may cost more than one pass over it.
 */
import { describe, expect, it } from 'vitest';
import { rulesTier } from './rules-detect.js';
import { htmlToMarkdown, rulesDraft } from './rules-draft.js';
import { InMemorySourceReader } from './sources.js';

const SIZE = 200_000;
/** Far above what one pass takes on a loaded runner, far below what a quadratic one takes. */
const BOUND_MS = 2_000;

const fill = (unit: string) => unit.repeat(Math.ceil(SIZE / unit.length)).slice(0, SIZE);

const HOSTILE: [string, string][] = [
	['a separator row that never closes', `|${fill('-')}x`],
	['a stat term followed by spaces', `AC${fill(' ')}x`],
	['stat terms and spaces', fill('AC     ')],
	['comments opened and never closed', fill('<!--')],
	['tags never closed', fill('<a ')],
	['names never closed', `<${fill('a')}`],
	['tables opened and never closed', fill('<table><tr><td>x')],
	['rows of cells never closed', `<table>${fill('<tr><td>x')}`],
	['cells spanning far', `<table>${fill('<tr><td colspan=9999 rowspan=9999>x</td></tr>')}`],
	[
		'one very wide row over many',
		`<table><tr>${'<td>x</td>'.repeat(5_000)}</tr>${fill('<tr><td>y</td></tr>')}`
	],
	['list items', fill('<li>a</li>')],
	['digits', fill('1')],
	['digits and points', fill('1.')],
	['coins', fill('$ ')],
	['entities', fill('&#')],
	['a heading of spaces', `#${fill(' ')}`],
	['frontmatter keys of spaces', `---\nname:${fill(' ')}\n---\n`],
	['one long word', fill('ab')],
	['full stops and spaces', fill('. ')],
	['pipes', fill('|')],
	['line breaks', fill('\n')],
	['session markers', fill('# session ')],
	['items of a catalogue', fill('Cup (C: a b c d\n')],
	['brackets opened and never closed in names', fill(`C${'('.repeat(700)}: a b c d\n`)]
];

const timed = async (work: () => unknown) => {
	const start = performance.now();
	await work();
	return performance.now() - start;
};

describe('hostile text of 200,000 characters', () => {
	it.each(HOSTILE)('%s costs one pass', async (_, text) => {
		const sources = new InMemorySourceReader({ files: {} });

		expect(await timed(() => rulesTier(text))).toBeLessThan(BOUND_MS);
		expect(await timed(() => htmlToMarkdown(text))).toBeLessThan(BOUND_MS);
		for (const path of ['a.md', 'a.docx']) {
			expect(await timed(() => rulesDraft(sources, path, text))).toBeLessThan(BOUND_MS);
		}
	});
});
