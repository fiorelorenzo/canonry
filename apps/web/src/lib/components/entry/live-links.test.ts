import { resolveMentionName, type MentionTarget } from '@canonry/lang';
import { describe, expect, it } from 'vitest';
import {
	buildNameIndex,
	linkableAt,
	linksAt,
	nameMarks,
	pausedAt,
	settleLinks,
	shiftOffsets
} from './live-links.ts';

const entry = (name: string, ...aliases: string[]): MentionTarget => ({
	name,
	slug: name.toLowerCase().replaceAll(' ', '-'),
	aliases: aliases.map((text) => ({ text, language: null }))
});

const targets = [
	entry('The Gilded Rat', 'Il Ratto Dorato'),
	entry('Aldric'),
	entry('Aldric Vane'),
	entry('Ordine del Sole'),
	entry('Ordine'),
	entry('Città Alta'),
	entry("L'Aquila"),
	entry('Rose'),
	entry('Mira', 'The Warden'),
	entry('Gate', 'The Warden'),
	entry('Vale', 'Rose Hollow')
];
const index = buildNameIndex(targets);

/** What the editor would link while `text` is typed, one character at a time, as the words. */
const typed = (text: string, self?: string) => typedWith(index, text, self);

function typedWith(names: typeof index, text: string, self?: string): string[] {
	const links: string[] = [];
	let source = '';
	for (const char of text) {
		source += char;
		let caret = source.length;
		for (const link of linksAt(source, caret, names, self).reverse()) {
			const words = source.slice(link.start, link.end);
			links.push(words);
			source = `${source.slice(0, link.start)}[[${words}]]${source.slice(link.end)}`;
			caret += 4;
		}
	}
	return links;
}

const marks = (text: string) =>
	nameMarks(text, index).map((mark) => `${mark.kind}:${text.slice(mark.start, mark.end)}`);

describe('marking names in a table', () => {
	it('takes a column name and a word that opens a cell for no name', () => {
		const table = '| Risorsa | Custode Del Tesoro |\n|---|---|\n| Monete | Il tesoro di Zanna |';
		expect(marks(table)).toEqual(['unknown:Zanna']);
	});
});

describe('linking a name as it is typed (LOR-1254)', () => {
	it('links a known alias of another language on the keystroke that ends it', () => {
		expect(typed('They met at Il Ratto Dorato')).toEqual([]);
		expect(typed('They met at Il Ratto Dorato.')).toEqual(['Il Ratto Dorato']);
		expect(typed('Met at il Ratto Dorato ')).toEqual(['il Ratto Dorato']);
	});

	it('keeps the words as typed, and each link resolves to its entry', () => {
		const [words] = typed('Over the CITTÀ ALTA.');
		expect(words).toBe('CITTÀ ALTA');
		expect(resolveMentionName(words!, targets)?.name).toBe('Città Alta');
	});

	it('waits while a longer name could still follow, and takes the longest', () => {
		expect(typed('I saw Aldric Vane today.')).toEqual(['Aldric Vane']);
		expect(typed('I saw Aldric there.')).toEqual(['Aldric']);
		expect(typed('I saw Aldric, then left.')).toEqual(['Aldric']);
		expect(typed('I saw Aldric.')).toEqual(['Aldric']);
		expect(typed('Aldric\nand on')).toEqual(['Aldric']);
		expect(typed('Aldric Vane Aldric ')).toEqual(['Aldric Vane']);
	});

	it('leaves a name alone while a longer one around it is still being written', () => {
		const watch = buildNameIndex([
			entry('Valdoria'),
			entry('The Valdoria Watch'),
			entry('La Casa di Valdoria Vecchia')
		]);
		const linked = (text: string) => typedWith(watch, text);
		expect(linked('Paid to The Valdoria ')).toEqual([]);
		expect(linked('Paid to The Valdoria Watch.')).toEqual(['The Valdoria Watch']);
		// The longer name gives up, now or later: the one inside it is linked then.
		expect(linked('The Valdoria walls ')).toEqual(['Valdoria']);
		expect(linked('La Casa di Valdoria nuova ')).toEqual(['Valdoria']);
		expect(linked('Paid to The Valdoria.')).toEqual(['Valdoria']);
	});

	it('reads elisions, accents however they are composed, and either apostrophe', () => {
		expect(typed("Il cavaliere dell'Ordine del Sole parte.")).toEqual(['Ordine del Sole']);
		expect(typed("Il cavaliere dell'Ordine parte.")).toEqual(['Ordine']);
		expect(typed('Da L’Aquila in poi')).toEqual(['L’Aquila']);
		expect(typed('La Citta\u0300 Alta brucia')).toEqual(['Citta\u0300 Alta']);
		expect(resolveMentionName('L’Aquila', targets)?.name).toBe("L'Aquila");
	});

	it('wants the capitals the name has, so a common word is left alone', () => {
		expect(typed('the price rose again ')).toEqual([]);
		expect(typed('a gate of aldric ')).toEqual([]);
		expect(typed('He gave Rose a ring ')).toEqual(['Rose']);
	});

	it('never guesses between two entries, and never links an entry to itself', () => {
		expect(typed('Ask The Warden first.')).toEqual([]);
		expect(marks('Ask The Warden first.')).toEqual(['ambiguous:The Warden']);
		expect(typed('Aldric came.', 'aldric')).toEqual([]);
		expect(typed('Aldric Vane came.', 'aldric')).toEqual(['Aldric Vane']);
	});

	it.each([
		['a secret', ':::secret\nAldric lies.\n'],
		['a GM note still open', 'Text\n:::gmnote\nAldric '],
		['a code span', 'run `Aldric '],
		['fenced code', '```\nAldric '],
		['indented code', '    Aldric '],
		['a mention being written', 'see [[Aldric '],
		['a link', 'see [the Aldric '],
		['an address', 'at https://x.test/Aldric '],
		['a mail address', 'mail Aldric@x '],
		['a hyphenated word', 'the Anti-Aldric ']
	])('links nothing inside %s', (_, text) => {
		expect(typed(text)).toEqual([]);
	});

	it('reads an indented list item as a list item, not as code', () => {
		expect(typed('- the watch\n    - led by Aldric.')).toEqual(['Aldric']);
		expect(typed('1. the watch\n\n    Then came Aldric.')).toEqual(['Aldric']);
		expect(typed('- the watch\n\nProse.\n\n    Aldric came.')).toEqual([]);
		expect(typed('Prose that goes\n    on to Aldric.')).toEqual(['Aldric']);
		expect(marks('- ports:\n\t- we saw Borin Stonehand.')).toEqual(['unknown:Borin Stonehand']);
	});

	it('links again once the block it was in has closed', () => {
		expect(typed(':::secret\nhidden\n:::\nAldric came.')).toEqual(['Aldric']);
	});
});

describe('marking names (LOR-1254)', () => {
	it('marks a capitalised run no entry goes by, and not a sentence opener or a known name', () => {
		expect(
			marks("Yesterday we left. We met Borin Stonehand near Aldric in the Torre dell'Alba.")
		).toEqual(['unknown:Borin Stonehand', "unknown:Torre dell'Alba"]);
		expect(marks('# The Long Road\n- Something happened.\n> And then I slept.')).toEqual([]);
		expect(marks('see [[Borin]] and `Borin` and http://Borin.test')).toEqual([]);
	});
});

describe('keeping track of the links made', () => {
	const link = { start: 4, words: 'Aldric', caret: 7 };

	it('forgets one whose brackets were removed by hand, and moves no caret, then or later', () => {
		const removed = settleLinks([link], 'see Aldric now', false);
		expect(removed).toEqual({ made: [], refused: [4], caret: null });
		// The next undo, of anything, is not about that link.
		expect(settleLinks(removed.made, 'see Aldric', true).caret).toBeNull();
	});

	it('forgets one with a bracket missing', () => {
		expect(settleLinks([link], 'see [Aldric]] now', false)).toMatchObject({
			made: [],
			refused: [4]
		});
	});

	it('puts the caret back only when this undo took the brackets', () => {
		expect(settleLinks([link], 'see [[Aldric]] ', true)).toEqual({
			made: [link],
			refused: [],
			caret: null
		});
		expect(settleLinks([link], 'see Aldric ', true)).toEqual({
			made: [],
			refused: [4],
			caret: 11
		});
	});

	it('refuses nothing where the whole name went with the brackets', () => {
		expect(settleLinks([link], 'see ', false)).toEqual({ made: [], refused: [], caret: null });
	});
});

describe('what the GM paused on (LOR-1317)', () => {
	const paused = (source: string, caret = source.length) =>
		pausedAt(source, caret, index, nameMarks(source, index));

	it('is the paragraph the caret is in, its new names with their sentences, and who it names', () => {
		const source =
			'Old news.\n\nWe met Borin at Il Ratto Dorato. Aldric Vane was there.\n\nLater, nothing.';
		expect(paused(source, source.indexOf('was there'))).toEqual({
			text: 'We met Borin at Il Ratto Dorato. Aldric Vane was there.',
			open: 'We met Borin at Il Ratto Dorato. Aldric Vane was there.',
			names: [{ name: 'Borin', sentence: 'We met Borin at Il Ratto Dorato.' }],
			entries: ['the-gilded-rat', 'aldric-vane']
		});
	});

	// What a model is sent, and what a name may be made from, is judged on the whole text: a
	// paragraph cut out of a hidden block shows no fence of its own (guardrail 6).
	it('keeps what a hidden block holds out of what is sent and offered', () => {
		const inside = 'Open.\n\n:::secret\nFirst.\n\nWe met Borin with Aldric Vane.\n:::';
		expect(paused(inside, inside.indexOf('Borin'))).toMatchObject({
			open: '',
			names: [],
			entries: ['aldric-vane']
		});
		const partly = 'We met Corvin at the gate.\n:::gmnote\nWe met Borin too.\n:::';
		expect(paused(partly, 3)).toMatchObject({
			open: 'We met Corvin at the gate.',
			names: [{ name: 'Corvin', sentence: 'We met Corvin at the gate.' }]
		});
	});

	it('is nothing on an empty line', () => {
		expect(paused('Some text.\n\n')).toBeNull();
	});

	it('finds where a new name can take its link, past one that cannot', () => {
		const source = 'See `Borin`. We met Borin, not Borinson.';
		expect(linkableAt(source, 'Borin', 'We met Borin, not Borinson.')).toBe(
			source.indexOf('Borin,')
		);
		expect(linkableAt('[[Borin]] again', 'Borin', 'x')).toBeNull();
	});
});

describe('following an offset through an edit', () => {
	it('moves what is after the edit and leaves what is before', () => {
		const shift = shiftOffsets('one two', 'one and two');
		expect([shift(0), shift(4)]).toEqual([0, 8]);
	});
});
