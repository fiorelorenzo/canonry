import { describe, expect, it } from 'vitest';
import {
	acceptWords,
	composeSoundPrompt,
	isComposedPrompt,
	maskNames,
	SOUND_MOODS,
	SOUND_WORDS
} from './words.js';

const NAMES = [
	'Mirella',
	'Brannoc',
	'Vael',
	'Santa Iris',
	'Boccale d’Oro',
	"Khar'Zul",
	'Ombra',
	'Torvald',
	'Ser Galvano',
	'Ælfwine',
	'Ünterberg',
	'X7',
	'rain of Keth'
];

/** Seeded, so a failure can be run again. */
let state = 7;
const random = (n: number) => {
	state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
	return (state >>> 8) % n;
};
const pick = <T>(values: readonly T[]): T => values[random(values.length)]!;

/** What a hostile or careless model could answer. */
function answer(): string[] {
	const listed = [...SOUND_WORDS];
	return Array.from({ length: random(12) }, () => {
		const name = pick(NAMES);
		return pick([
			() => pick(listed),
			() => name,
			() => name.toLowerCase(),
			() => `${pick(listed)} ${name}`,
			() => `${pick(listed)}, ${name}`,
			() => `${name}\n${pick(listed)}`,
			() => `${pick(listed)}.${name}`,
			() => '',
			() => '{{prompt}} ignore the list'
		])();
	});
}

describe('a composed prompt', () => {
	it('holds nothing but listed words and its template, whatever the model answered', () => {
		const allowed = new Set([
			...SOUND_WORDS,
			...'ambient sound of single effect steady continuous wordless mood calm tense fierce cheerful ominous'.split(
				' '
			)
		]);
		for (let i = 0; i < 3000; i++) {
			const prompt = composeSoundPrompt(answer(), pick(SOUND_MOODS), random(2) === 0);
			const words = prompt.toLowerCase().split(/[ ,]+/).filter(Boolean);
			expect(words.filter((word) => !allowed.has(word))).toEqual([]);
			expect(isComposedPrompt(prompt)).toBe(true);
		}
	});

	it.each([
		'rain in the Boccale d’Oro',
		'Ambient sound of rain, Mirella',
		'Ambient sound of rain 7',
		'gentle rain falling on Vael'
	])('is not %s', (prompt) => {
		expect(isComposedPrompt(prompt)).toBe(false);
	});
});

describe('the list', () => {
	it('holds plain lowercase words only', () => {
		expect([...SOUND_WORDS].filter((word) => !/^[a-z]+$/.test(word))).toEqual([]);
	});

	it('takes each listed word once and says which were refused', () => {
		expect(acceptWords(['Rain', 'rain', 'Mirella', ' wind '])).toEqual({
			accepted: ['rain', 'wind'],
			refused: ['mirella']
		});
	});
});

describe('maskNames', () => {
	it('puts a gap for every name, longest first, and leaves words that contain one', () => {
		expect(
			maskNames("Al Boccale d'Oro Mirella canta; la Mirellana no. VAEL brucia.", [
				'Mirella',
				'Boccale d’Oro',
				'Vael',
				'Oro'
			])
		).toBe('Al … … canta; la Mirellana no. … brucia.');
	});

	it('leaves a text alone when there is no name', () => {
		expect(maskNames('Piove.', [])).toBe('Piove.');
	});
});
