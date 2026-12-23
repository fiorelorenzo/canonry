import { describe, expect, it } from 'vitest';
import { isNoNewName, isStateValue, withoutTitle } from './reading-refusals.js';

describe('isStateValue (LOR-1299)', () => {
	it.each([
		['missing', 'Ana has been missing since the harvest.'],
		['in ruins', 'The keep is in ruins.'],
		['imprisoned', 'She is imprisoned under the mill.'],
		['in ruins', 'In ruins since the war.'],
		['scomparsa', 'La nave è scomparsa da un mese.'],
		['sotto assedio', 'Sotto assedio, e nessuno entra.']
	])('takes "%s" as a state in "%s"', (value, sentence) => {
		expect(isStateValue(value, sentence)).toBe(true);
	});

	it.each([
		['queen of the north', 'She is the queen of the north.', 'what it is, after an article'],
		['ferryman', 'A ferryman on the grey river.', 'a fragment opening with an article'],
		['Ship chandler', 'Ship chandler.', 'a fragment of two words'],
		['Custode', 'Custode del faro, da sempre.', 'a noun and its complement'],
		['la regina', 'È la regina del porto.', 'a value opening with an article'],
		['repaired', 'The bell has not been repaired.', 'a negation before it'],
		[
			'been seen',
			"Nobody has seen it, it hasn't been seen.",
			'a negation in the sentence before it'
		],
		['not repaired', 'It is not repaired.', 'a negation inside it'],
		['a long way past mending', 'It is a long way past mending.', 'a description, not a state']
	])('refuses "%s" in "%s": %s', (value, sentence) => {
		expect(isStateValue(value, sentence)).toBe(false);
	});
});

describe('isNoNewName (LOR-1299)', () => {
	const entries = [
		{ name: 'The Harbour Guard', aliases: [], kind: 'faction' },
		{ name: 'I Custodi del Faro', aliases: [], kind: 'faction' },
		{ name: 'Ana Ruiz', aliases: [], kind: 'character' }
	];
	const asked = (name: string, sentence: string, people: string[] = []) =>
		isNoNewName(name, sentence, entries, people);

	it('refuses a pronoun, a bare article and a short way of saying an entry', () => {
		expect(asked('She', 'She sails at dawn.')).toBe(true);
		expect(asked('Loro', 'Loro non tornano.')).toBe(true);
		expect(asked('The', 'The end.')).toBe(true);
		expect(asked('Guard', 'Ana pays the Guard.')).toBe(true);
		expect(asked('the Guard', 'Ana pays the Guard.')).toBe(true);
		expect(asked('Custodi', 'Passa sotto il naso dei Custodi.')).toBe(true);
	});

	it('refuses an article and a common noun', () => {
		expect(asked('The ferrymen', 'The ferrymen cross at dawn.')).toBe(true);
		expect(asked("L'oste", "L'oste chiude tardi.")).toBe(true);
	});

	it('refuses one of many, and a surname of a person the world has', () => {
		expect(asked('Ranger', 'A wolf took a Ranger.')).toBe(true);
		expect(asked('Custode', 'Ha visto un Custode.')).toBe(true);
		expect(asked('Ruiz', 'Ruiz sails at dawn.')).toBe(true);
	});

	it('refuses a title that stands before the name of a person', () => {
		expect(
			asked('Warden of the Gate', 'He serves the Warden of the Gate, Ana Ruiz.', ['Ana Ruiz'])
		).toBe(true);
	});

	it('asks about a name that stands for nothing else', () => {
		// One word after an article, but no entry's name starts or ends with it.
		expect(asked('Ravens', 'She leads the Ravens.')).toBe(false);
		// The same word as an entry's, without an article in front: a name of its own.
		expect(asked('Harbour', 'He was born in Harbour.')).toBe(false);
		// Followed by a person who owns it, not by the person who bears it.
		expect(asked('Grey Ferry', "They board the Grey Ferry, Ana Ruiz's boat.", ['Ana Ruiz'])).toBe(
			false
		);
		expect(asked('Obren', 'He serves Obren.', ['Obren'])).toBe(false);
	});
});

describe('withoutTitle (LOR-1299)', () => {
	it('keeps the name where a title came with it, and nothing else', () => {
		expect(
			withoutTitle('Warden of the Gate, Ana Ruiz', 'He serves the Warden of the Gate, Ana Ruiz.')
		).toBe('Ana Ruiz');
		expect(
			withoutTitle('Guardiano del Ponte, Ana Ruiz', 'Risponde al Guardiano del Ponte, Ana Ruiz.')
		).toBe('Ana Ruiz');
		expect(withoutTitle('Ruiz, Ana', 'Ruiz, Ana. Born in the hills.')).toBe('Ruiz, Ana');
		expect(withoutTitle('Ana Ruiz', 'He serves Ana Ruiz.')).toBe('Ana Ruiz');
	});
});
