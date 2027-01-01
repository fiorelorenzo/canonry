import { describe, expect, it } from 'vitest';
import { misspelt, replaceNames } from './names.js';
import { score, wordsInQuiet, type RefWord } from './score.js';
import type { Word } from './transcribe.js';

const said = (speaker: string, start: number, line: string): RefWord[] =>
	line.split(' ').map((text) => ({ text, speaker, start }));
const heard = (speaker: string, line: string): Word[] =>
	line.split(' ').map((text) => ({ text, speaker }));

const reference = [
	...said('GM', 0, 'Aldric è partito per Cairnmouth.'),
	...said('P1', 3, 'Sono quaranta corone?')
];

describe('score', () => {
	it('forgives case, accents, punctuation and numerals, and counts a lost name', () => {
		const result = score(
			reference,
			[...heard('a', 'aldric e partito per Cairn Mouth'), ...heard('b', 'sono 40 corone')],
			['Aldric', 'Cairnmouth'],
			[]
		);
		expect(result).toMatchObject({ names: 2, namesRight: 1, errors: 2, wrongSpeaker: 0 });
		expect(result.speakerErrors).toBe(2);
	});

	it('charges a word given to the other person, not the transcription', () => {
		const result = score(
			reference,
			heard('a', 'Aldric è partito per Cairnmouth sono quaranta corone'),
			[],
			[]
		);
		expect(result.errors).toBe(0);
		expect(result.wrongSpeaker).toBeCloseTo(3 / 8);
		expect(result.speakerErrors).toBe(6);
	});

	it('counts a known name written where something else was said', () => {
		const result = score(
			reference,
			heard('a', 'Aldric è partito per Corvin sono quaranta corone'),
			['Aldric', 'Corvin'],
			[]
		);
		expect(result.namesInvented).toBe(1);
	});

	it('gives no speaker measure to a transcript without speakers', () => {
		const result = score(reference, [{ text: 'Aldric' }], [], []);
		expect(result.speakerErrors).toBeNull();
		expect(result.errors).toBe(7);
	});
});

describe('the second pass on names', () => {
	it('keeps a misspelling and refuses to turn a new name into an old one', () => {
		expect(misspelt({ heard: 'Odo', name: 'Oddo Fell' })).toEqual({ heard: 'Odo', name: 'Oddo' });
		expect(misspelt({ heard: 'Corbin Ash', name: 'Corvin Ashe' })?.name).toBe('Corvin Ashe');
		expect(misspelt({ heard: 'Maud Kettering', name: 'Kestrel Moor' })).toBeUndefined();
		expect(misspelt({ heard: 'nail stairs', name: 'Il Molo Vecchio' })).toBeUndefined();
	});

	it('replaces whole words, keeping voice and time', () => {
		const words = [{ text: 'Cairn', start: 1, speaker: 'a' }, { text: 'mouth,' }, { text: 'oggi' }];
		expect(replaceNames(words, [{ heard: 'Cairn mouth', name: 'Cairnmouth' }])).toEqual([
			{ text: 'Cairnmouth', start: 1, speaker: 'a' },
			{ text: 'oggi' }
		]);
	});
});

describe('wordsInQuiet', () => {
	it('counts words well inside a silence, and nothing without times', () => {
		const quiet = [{ start: 10, end: 30 }];
		expect(
			wordsInQuiet(
				[
					{ text: 'grazie', start: 10.5 },
					{ text: 'grazie', start: 20 }
				],
				quiet
			)
		).toBe(1);
		expect(wordsInQuiet([{ text: 'grazie' }], quiet)).toBeNull();
	});
});
