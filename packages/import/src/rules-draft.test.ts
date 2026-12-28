/** LOR-2091: a document as the rules page it would be kept as, from each kind of file. */
import { describe, expect, it } from 'vitest';
import { htmlToMarkdown, recogniseRulesPage, rulesDraft } from './rules-draft.js';
import { InMemorySourceReader } from './sources.js';

const read = async (files: Record<string, string>, path: string) => {
	const sources = new InMemorySourceReader({ files });
	return rulesDraft(sources, path, (await sources.read(path)).content);
};

describe('htmlToMarkdown', () => {
	it('keeps headings, lists and tables, and reads a layout table as paragraphs', () => {
		const html =
			'<html><head><title>Arms &amp; armour</title><style>p{}</style></head><body>' +
			'<h2>Weapons</h2><p>Paid in\n silver.</p><ul><li>Whet often</li><li>Oil it</li></ul>' +
			'<table><tr><th><p>Weapon</p></th><th>Cost</th></tr><tr><td><p>Sword</p></td><td>15&nbsp;gp</td></tr></table>' +
			'<table><tr><td><p>A note in a frame.</p></td></tr></table></body></html>';

		expect(htmlToMarkdown(html)).toEqual({
			title: 'Arms & armour',
			body: '## Weapons\n\nPaid in silver.\n\n- Whet often\n- Oil it\n\n| Weapon | Cost |\n| --- | --- |\n| Sword | 15 gp |\n\nA note in a frame.'
		});
	});

	const body = (html: string) => htmlToMarkdown(html).body;

	it('keeps what a cell says before a table inside it', () => {
		expect(
			body(
				'<table><tr><td><p>The ferry town.</p>Old Mira keeps it.' +
					'<table><tr><td>Ware</td><td>Cost</td></tr><tr><td>Rope</td><td>1 gp</td></tr></table>' +
					'After the prices.</td></tr></table>'
			)
		).toBe(
			'The ferry town. Old Mira keeps it.\n\n| Ware | Cost |\n| --- | --- |\n| Rope | 1 gp |\n\nAfter the prices.'
		);
	});

	it('keeps every column under its own heading where cells span', () => {
		expect(
			body(
				'<table><tr><th colspan="3">Arms</th></tr>' +
					'<tr><th>Group</th><th>Ware</th><th>Cost</th></tr>' +
					'<tr><td rowspan="2">Blades</td><td>Knife</td><td>2 gp</td></tr>' +
					'<tr><td>Sword</td><td>15 gp</td></tr>' +
					'<tr><td colspan="2">Sling</td><td>1 sp</td></tr></table>'
			)
		).toBe(
			'Arms\n\n| Group | Ware | Cost |\n| --- | --- | --- |\n| Blades | Knife | 2 gp |\n| Blades | Sword | 15 gp |\n| Sling |  | 1 sp |'
		);
	});

	it('counts a row with no text against the cells that cover it', () => {
		expect(
			body(
				'<table><tr><th>Ware</th><th>Size</th><th>Cost</th></tr>' +
					'<tr><td rowspan="3">Rope</td><td>Short</td><td>1 gp</td></tr>' +
					'<tr><td></td><td></td></tr>' +
					'<tr><td>Long</td><td>2 gp</td></tr>' +
					'<tr><td>Net</td><td>Wide</td><td>5 gp</td></tr>' +
					'<tr><td>Oar</td><td rowspan="2">Ash</td><td>3 gp</td></tr>' +
					'<tr></tr>' +
					'<tr><td>Mast</td><td>Pine</td><td>9 gp</td></tr></table>'
			)
		).toBe(
			'| Ware | Size | Cost |\n| --- | --- | --- |\n| Rope | Short | 1 gp |\n| Rope | Long | 2 gp |\n| Net | Wide | 5 gp |\n| Oar | Ash | 3 gp |\n| Mast | Pine | 9 gp |'
		);
	});

	it('keeps a caption, and the cells of rows that close none of their tags', () => {
		expect(
			body('<table><caption>Tolls</caption><tr><td>Cart<td>2 cp</tr><tr><td>Horse<td>1 cp</table>')
		).toBe('Tolls\n\n| Cart | 2 cp |\n| --- | --- |\n| Horse | 1 cp |');
	});

	it('reads no comment', () => {
		expect(body('<p>One<!-- <p>not this</p> --> two.</p>')).toBe('One two.');
	});
});

describe('rulesDraft', () => {
	it('keeps what a Kanka record hides from players', async () => {
		const sources = {
			kanka: () => ({
				document: () => ({ name: 'Tolls', gmText: 'The bridge master skims 1 cp.' })
			})
		} as unknown as InMemorySourceReader;

		expect(await rulesDraft(sources, 'items/tolls.json', 'A cart pays 2 cp.')).toMatchObject({
			title: 'Tolls',
			body: 'A cart pays 2 cp.\n\nThe bridge master skims 1 cp.'
		});
	});

	it('makes tables of the bare rows a Word file is read as', async () => {
		expect(
			await read(
				{ 'a.docx': 'Tolls\n\n| Who | Toll |\n| Cart | 2 cp |\n| Horse |\n\nEnd.' },
				'a.docx'
			)
		).toMatchObject({
			body: 'Tolls\n\n| Who | Toll |\n| --- | --- |\n| Cart | 2 cp |\n| Horse | |\n\nEnd.'
		});
	});

	it('keeps a note as written, titled by its single heading or its file', async () => {
		expect(await read({ 'a/prices.md': '# Market\n\n| a |\n' }, 'a/prices.md')).toMatchObject({
			title: 'Market',
			body: '| a |\n'
		});
		expect(await read({ 'a/prices.md': '# One\n\n# Two\n' }, 'a/prices.md')).toMatchObject({
			title: 'prices',
			body: '# One\n\n# Two\n'
		});
	});

	it('takes a Canonry export of a rules page for one, whatever it says', async () => {
		const exported =
			'---\ncanonry: "rules_page"\nname: "Rest: \\"long\\""\n---\n\n# Rest\n\nA night.';
		const sources = new InMemorySourceReader({ files: { 'rules/rest.md': exported } });

		expect(await recogniseRulesPage(sources, 'rules/rest.md', exported)).toEqual({
			tier: 'sure',
			title: 'Rest: "long"',
			body: '# Rest\n\nA night.'
		});
	});

	it('reads a World Anvil article from its title and the page beside it', async () => {
		const files = {
			'json/fees.json': '{"title":"Guild fees","template":"article"}',
			'html/fees.html': '<p>Entry 5 gp.</p>'
		};

		expect(await read(files, 'json/fees.json')).toMatchObject({
			title: 'Guild fees',
			body: 'Entry 5 gp.'
		});
	});
});
