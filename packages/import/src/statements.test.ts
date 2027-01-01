import { describe, expect, it } from 'vitest';
import {
	inParts,
	PAGE_PARTS,
	pageSentences,
	pageText,
	PART_CHARS,
	unsaidSentences
} from './statements.js';

const shown = { whole: false, open: null };

describe('LOR-2011: the words of a page', () => {
	it('reads an HTML page without its markup, and a World Anvil article as its body alone', () => {
		expect(pageText('a/Vito.htm', '<p><b>Vito</b> sails.</p><p>He is old.</p>')).toBe(
			'Vito sails.\n\nHe is old.'
		);
		const article = JSON.stringify({
			id: 'a1',
			content: '[b]@[Vito](person:x1)[/b] sails.',
			secrets: ['Vito killed the harbour master.']
		});
		expect(pageText('articles/vito.json', article)).toBe(' Vito  sails.');
		expect(pageText('notes/vito.md', '**Vito** sails.')).toBe('**Vito** sails.');
	});

	it('takes a sentence the page both shows and hides as hidden', () => {
		const sentences = pageSentences('He sails. He kills.\n\nHe kills.', {
			whole: false,
			open: 'He sails. He kills.'
		});
		expect(sentences.map((one) => [one.text, one.hidden])).toEqual([
			['He sails.', false],
			['He kills.', true],
			['He kills.', true]
		]);
	});

	it('parts a long page, and cuts it past the last part', () => {
		const sentence = { text: 'x'.repeat(PART_CHARS), hidden: false, start: 0, end: 0 };
		const fits = inParts(Array.from({ length: PAGE_PARTS }, () => sentence));
		expect([fits.parts.length, fits.cut]).toEqual([PAGE_PARTS, false]);
		const over = inParts(Array.from({ length: PAGE_PARTS + 1 }, () => sentence));
		expect([over.parts.length, over.cut]).toEqual([PAGE_PARTS, true]);
	});
});

describe('LOR-2259: what a card says already', () => {
	const aldric = { name: 'Aldric Vane', aliases: ['Captain Vane'] };
	const card =
		'A former captain.\n\n:::gmnote\nIselde Wrenn appointed him and later broke him.\n:::';
	const unsaid = (...texts: string[]) =>
		unsaidSentences(
			texts.map((text) => ({ text, hidden: true, start: 0, end: 0 })),
			aldric,
			card
		);

	it('drops a sentence retold with the name for a pronoun', () => {
		expect(unsaid('Iselde Wrenn appointed Aldric, then broke him.')).toEqual([]);
	});

	it('keeps one that denies it, or says it the other way round', () => {
		expect(
			unsaid(
				'Iselde Wrenn never appointed Aldric, nor broke him.',
				'Aldric broke Iselde Wrenn, who appointed him.'
			)
		).toEqual([0, 1]);
	});
});

describe('LOR-2259: a sentence is dropped only when one known sentence tells it', () => {
	const vex = { name: 'Vex', aliases: [] };
	const kept = (said: string, known: string) =>
		unsaidSentences([{ text: said, hidden: false, start: 0, end: 0 }], vex, known).length === 1;

	it.each([
		['Vex trusts the harbour guard.', 'Vex no longer trusts the harbour guard.'],
		['Vex can swim the deep channel.', 'Vex cannot swim the deep channel.'],
		['Vex si fida della guardia del porto.', 'Vex non si fida più della guardia del porto.'],
		['Vex ha pagato la guardia del porto.', 'Vex non ha mai pagato la guardia del porto.'],
		['Vex leaves the city with gold.', 'Vex leaves the city without gold.']
	])('keeps "%s" beside a sentence that denies it', (said, known) => {
		expect(kept(said, known)).toBe(true);
	});

	it.each([
		[
			'The warden sold old ships.',
			'Vex paid the warden to guard the north harbour while her brother sold old ships.'
		],
		[
			'Il custode vendeva vecchie navi.',
			'Vex pagò il custode per sorvegliare il porto mentre suo fratello vendeva vecchie navi.'
		]
	])('keeps "%s", whose words one sentence holds far apart', (said, known) => {
		expect(kept(said, known)).toBe(true);
	});

	it('still drops a retelling in either language', () => {
		expect(kept('Vex never paid the guard.', 'She never once paid the harbour guard.')).toBe(false);
		expect(kept('Vex non pagò la guardia.', 'Lei non pagò mica la guardia.')).toBe(false);
	});
});
