import { resolveMentionName, type MentionTarget } from '@canonry/lang';
import { describe, expect, it } from 'vitest';
import { buildNameIndex, linkableAt, linksAt, nameMarks, pressableNames } from './live-links.ts';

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

describe('the names that answer a press while writing', () => {
	const pressed = (source: string, refused: string[] = []) =>
		pressableNames(source, index, nameMarks(source, index), {
			ended: new Set(['aldric-vane']),
			refused: new Set(refused),
			resolve: (name) => (name === 'Aldric Vane' ? 'aldric-vane' : undefined)
		}).map(({ kind, name, sentence }) => ({ kind, name, sentence }));

	it('are the new ones with their sentence and the entries that are over, linked or plain', () => {
		expect(pressed('We met Borin. [[Aldric Vane]] was there.')).toEqual([
			{ kind: 'unknown', name: 'Borin', sentence: 'We met Borin.' },
			{ kind: 'ended', name: 'Aldric Vane', sentence: '[[Aldric Vane]] was there.' }
		]);
		expect(pressed('Then Aldric Vane left.')).toEqual([
			{ kind: 'ended', name: 'Aldric Vane', sentence: 'Then Aldric Vane left.' }
		]);
	});

	it('leave out a name the GM said is no entry', () => {
		expect(pressed('We met Borin.', ['borin'])).toEqual([]);
	});

	it('finds where a new name can take its link, past one that cannot', () => {
		const source = 'See `Borin`. We met Borin, not Borinson.';
		expect(linkableAt(source, 'Borin', 'We met Borin, not Borinson.')).toBe(
			source.indexOf('Borin,')
		);
		expect(linkableAt('[[Borin]] again', 'Borin', 'x')).toBeNull();
	});
});

describe('a name that opens with the word of a kind', () => {
	const names = buildNameIndex([entry('Taverna della Foca Zoppa'), entry('Porto')]);

	it('links where the sentence writes that word small, by its other capitals', () => {
		expect(typedWith(names, 'Dorme qui: la taverna della Foca Zoppa. ')).toEqual([
			'taverna della Foca Zoppa'
		]);
	});

	it('still asks a name of that word alone to be written as a name', () => {
		expect(typedWith(names, 'Lo aspetta al porto. ')).toEqual([]);
	});
});
