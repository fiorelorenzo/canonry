/** LOR-2090: how a rules page is cut: the units a search cites and the chunks it indexes. */
import { describe, expect, it } from 'vitest';
import { chunkRulesPage, rulesBlocks } from './rules-text.js';

const BODY = [
	'# Trade',
	'Everything is paid in silver. No credit is given.',
	'',
	'## Weapons',
	'| Weapon | Cost |',
	'| :--- | ---: |',
	'| Longsword | 15 gp |',
	'| Glaive | 20 gp |',
	'',
	'- A night at the inn: 5 sp',
	'- A pint: 2 cp',
	''
].join('\n');

describe('rulesBlocks', () => {
	it('cites one row, one list item or one sentence, each as written at its span', () => {
		const units = rulesBlocks(BODY).flatMap((block) => block.units);

		expect(units.map((unit) => unit.text)).toEqual([
			'Everything is paid in silver.',
			'No credit is given.',
			'Longsword | 15 gp',
			'Glaive | 20 gp',
			'A night at the inn: 5 sp',
			'A pint: 2 cp'
		]);
		for (const unit of units) expect(BODY.slice(unit.start, unit.end)).toBe(unit.text);
		expect(rulesBlocks(BODY)[1]).toMatchObject({
			headings: ['Trade', 'Weapons'],
			header: '| Weapon | Cost |'
		});
	});
});

describe('rulesBlocks over plain lines', () => {
	it('cites a short unpunctuated list line by line, and not wrapped prose', () => {
		const list = 'Weapons:\nLongsword 15 gp\nGlaive 20 gp';
		const prose = 'A traveller pays 2 cp for the\nferry and 3 cp for a horse.';

		expect(rulesBlocks(list).flatMap((b) => b.units.map((u) => u.text))).toEqual([
			'Weapons:',
			'Longsword 15 gp',
			'Glaive 20 gp'
		]);
		expect(rulesBlocks(prose).flatMap((b) => b.units)).toHaveLength(1);
	});

	it('cuts a unit longer than a chunk at its lines, then at its words', () => {
		const lines = Array.from({ length: 120 }, (_, i) => `ware number ${i} at ${i} gp,`);
		const word = Array.from({ length: 600 }, (_, i) => `word${i}`).join(' ');

		for (const body of [lines.join('\n'), word]) {
			const units = rulesBlocks(body).flatMap((b) => b.units);
			expect(units.length).toBeGreaterThan(1);
			for (const unit of units) {
				expect(unit.text.length).toBeLessThanOrEqual(1600);
				expect(body.slice(unit.start, unit.end)).toBe(unit.text);
			}
			expect(units.map((u) => u.text).join(' ')).toBe(body.replaceAll('\n', ' '));
		}
		expect(rulesBlocks(lines.join('\n')).flatMap((b) => b.units)).toHaveLength(120);
		expect(chunkRulesPage('Wares', word).length).toBeGreaterThan(1);
	});
});

describe('chunkRulesPage', () => {
	it('keeps a table with its header on every chunk that carries rows of it', () => {
		const rows = Array.from({ length: 60 }, (_, i) => `| Item number ${i} | ${i} gp |`);
		const body = ['| Item | Cost |', '| --- | --- |', ...rows].join('\n');

		const chunks = chunkRulesPage('Prices', body, 100);

		expect(chunks.length).toBeGreaterThan(2);
		for (const chunk of chunks) expect(chunk.text.startsWith('| Item | Cost |\n')).toBe(true);
		const written = chunks.flatMap((chunk) => chunk.text.split('\n').slice(1));
		expect(written).toEqual(rows.map((row) => row.slice(2, -2)));
	});

	it('names the headings a chunk stands under, and keeps the title of a page with no text', () => {
		expect(chunkRulesPage('Prices', BODY).map((chunk) => chunk.breadcrumb)).toEqual([
			'Prices > Trade',
			'Prices > Trade > Weapons'
		]);
		expect(chunkRulesPage('Prices', '')).toEqual([
			{ index: 0, breadcrumb: 'Prices', text: 'Prices', start: 0, end: 0 }
		]);
	});
});
