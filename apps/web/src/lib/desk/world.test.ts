/** LOR-2283: what of an entry the desk may show, and what may still come out. */
import { describe, expect, it } from 'vitest';
import { lineOf } from '#lib/components/desk/words.ts';
import { lastLines, toBring } from './prepare.ts';
import { hiddenSentences, indexWorld, openText, type DeskEntry } from './world.ts';

const entry = (id: string, body: string, more: Partial<DeskEntry> = {}): DeskEntry => ({
	id,
	slug: id,
	name: id,
	aliases: [],
	kind: 'character',
	type: 'character',
	onlyYou: false,
	body,
	coverId: null,
	players: 'none',
	playersName: null,
	playersText: null,
	ordinal: null,
	...more
});

const index = indexWorld({
	entries: [
		entry('Aldric', ':::secret\nHe poisoned the duke.\n:::\n\nA captain. He tore the page.', {
			players: 'part',
			playersName: 'Aldric',
			playersText: 'A captain.'
		}),
		entry('Mole', 'A spy.', { onlyYou: true }),
		entry('Rat', 'An inn.', { kind: 'place', type: 'place' }),
		entry('Night', 'Aldric waits at the Rat.', { kind: 'session', type: 'session' })
	],
	ties: [],
	rules: [],
	sounds: []
});
const aldric = index.byId.get('Aldric')!;

describe('what the desk shows of an entry', () => {
	it('lists the untold sentences, the secret ones after the open ones', () => {
		expect(hiddenSentences(aldric)).toEqual([
			{ sentence: 'He tore the page.', secret: false },
			{ sentence: 'He poisoned the duke.', secret: true }
		]);
		expect(hiddenSentences(index.byId.get('Mole')!)).toEqual([]);
	});

	it('puts no secret on a card, and on a covered screen only what players read', () => {
		expect(lineOf(aldric, false)).toBe('A captain. He tore the page.');
		expect(lineOf(aldric, true)).toBe('A captain.');
		expect(lineOf(index.byId.get('Mole')!, false)).toBe('');
	});

	it('counts a sentence written as a secret as hidden, even once they know the entry', () => {
		const body = 'SEGRETO: poisons the soldiers.\n\nKneads the bread.';
		const cook = (more: Partial<DeskEntry>) =>
			indexWorld({ entries: [entry('Cook', body, more)], ties: [], rules: [], sounds: [] })
				.entries[0]!;
		// The secret one is said as they would read it.
		expect(hiddenSentences(cook({}))).toEqual([
			{ sentence: 'Kneads the bread.', secret: false },
			{ sentence: 'Poisons the soldiers.', secret: true }
		]);
		expect(hiddenSentences(cook({ players: 'whole', playersText: 'Kneads the bread.' }))).toEqual([
			{ sentence: 'Poisons the soldiers.', secret: true }
		]);
		expect(lineOf(cook({}), false)).toBe('Kneads the bread.');
		expect(openText(body).trim()).toBe('Kneads the bread.');
	});

	it('brings who was there and who the next session names', () => {
		expect(toBring(index, null, null, 'Night').map((one) => one.id)).toEqual(['Aldric', 'Rat']);
	});

	it('says a recap kept as a list without its list mark', () => {
		const listed = indexWorld({
			entries: [{ ...index.world.entries[0]!, id: 'list', body: '## Recap\n\n- They left.' }],
			ties: [],
			rules: [],
			sounds: []
		});
		const last = { sessionId: 'list', placeId: null, actions: [] };
		const words = {
			sentenceOf: (n: string) => n,
			revealed: (n: string) => n,
			note: (n: string) => n
		};
		expect(lastLines(listed, last, words, false)).toEqual(['They left.']);
	});

	it('says where they stopped without the notes once covered', () => {
		const last = {
			sessionId: null,
			placeId: 'Rat',
			actions: [
				{ id: 'n', evening: 'e', at: '', kind: 'note' as const, text: 'He lies', aboutId: null },
				{ id: 's', evening: 'e', at: '', kind: 'stopped' as const, text: 'At the docks.' }
			]
		};
		const words = {
			sentenceOf: (n: string) => n,
			revealed: (n: string) => `Revealed ${n}`,
			note: (n: string) => `Note ${n}`
		};
		expect(lastLines(index, last, words, false)).toEqual(['At the docks.', 'Note He lies']);
		expect(lastLines(index, last, words, true)).toEqual([]);
	});
});
