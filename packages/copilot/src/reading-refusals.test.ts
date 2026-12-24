import { describe, expect, it } from 'vitest';
import { isNoNewName, isStateValue, placeWritten, withoutTitle } from './reading-refusals.js';

describe('isStateValue (LOR-1299)', () => {
	it.each([
		['missing', 'Ana has been missing since the harvest.'],
		['in ruins', 'The keep is in ruins.'],
		['imprisoned', 'She is imprisoned under the mill.'],
		['in ruins', 'In ruins since the war.'],
		['scomparsa', 'La nave è scomparsa da un mese.'],
		['prisoner', 'He is a prisoner of the duke.'],
		['un prigioniero', 'È un prigioniero.'],
		['ruined', 'It is a ruined keep.'],
		['Taken at dawn', 'Taken at dawn? Nobody knows.'],
		['Lost in the fog', 'Lost in the fog.'],
		['Dead', 'Dead of the wasting fever.'],
		['Abbandonata da tutti', 'Abbandonata da tutti.'],
		['dead', 'She is not missing but dead.'],
		['morta', 'Non è scomparsa ma morta.'],
		['morte', 'È condannato a morte.'],
		['sunken', 'It is a sunken temple.'],
		['broken', 'There is a broken bell in it.'],
		['dead', 'He is a dead man.'],
		['un disperso', 'È un disperso.'],
		['fuggitivo', 'È un fuggitivo.'],
		['evaso', 'È un evaso.'],
		['sotto assedio', 'Sotto assedio, e nessuno entra.']
	])('takes "%s" as a state in "%s"', (value, sentence) => {
		expect(isStateValue(value, sentence, null)).toBe(true);
	});

	it.each([
		['queen of the north', 'She is the queen of the north.', 'what it is, after an article'],
		['keeper', 'He is a keeper of bees.', 'a role after an article'],
		['fornaia', 'È la fornaia del paese.', 'a role after an Italian article'],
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
		expect(isStateValue(value, sentence, null)).toBe(false);
	});
});

describe('isNoNewName (LOR-1299)', () => {
	const entries = [
		{ name: 'The Harbour Guard', aliases: [], kind: 'faction' },
		{ name: 'I Custodi del Faro', aliases: [], kind: 'faction' },
		{ name: 'Ana Ruiz', aliases: [], kind: 'character' }
	];
	const asked = (name: string, sentence: string, people: string[] = []) =>
		isNoNewName(name, sentence, entries, people, null);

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
		expect(asked('Ranger', 'She saw a Ranger by the wall.')).toBe(true);
		expect(asked('Custode', 'Ha visto un Custode.')).toBe(true);
		expect(asked('Ruiz', 'Ruiz sails at dawn.')).toBe(true);
	});

	it('reads the Italian "a" as a preposition, so a name after it is one', () => {
		expect(asked('Sarnico', 'Abita a Sarnico.')).toBe(false);
		expect(asked('Bruno Vela', 'La barca è di proprietà di un tale, intestata a Bruno Vela.')).toBe(
			false
		);
		expect(
			withoutTitle('Bruno Vela, Console del sale', 'Scrive a Bruno Vela, Console del sale.', null)
		).toBe('Bruno Vela, Console del sale');
	});

	it('asks about a name that is also a determiner', () => {
		expect(asked('Nell', 'She trusts Nell.')).toBe(false);
		expect(asked('Al', 'It was made by Al.')).toBe(false);
		expect(asked('Del', 'He drinks with Del.')).toBe(false);
	});

	it('asks about a place a name of an entry ends with', () => {
		const rowan = [{ name: 'Rowan of Ashford', aliases: [], kind: 'character' }];
		expect(isNoNewName('Ashford', 'They march on Ashford.', rowan, [], null)).toBe(false);
		const lucia = [{ name: 'Lucia di Sarnico', aliases: [], kind: 'character' }];
		expect(isNoNewName('Sarnico', 'Tornano al Sarnico.', lucia, [], null)).toBe(false);
	});

	it('does not take a name in a list for a title', () => {
		expect(
			asked('Lantern', 'They serve the Lantern, Ana Ruiz and the council.', ['Ana Ruiz'])
		).toBe(false);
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
			withoutTitle(
				'Warden of the Gate, Ana Ruiz',
				'He serves the Warden of the Gate, Ana Ruiz.',
				null
			)
		).toBe('Ana Ruiz');
		expect(
			withoutTitle(
				'Guardiano del Ponte, Ana Ruiz',
				'Risponde al Guardiano del Ponte, Ana Ruiz.',
				null
			)
		).toBe('Ana Ruiz');
		expect(withoutTitle('Ruiz, Ana', 'Ruiz, Ana. Born in the hills.', null)).toBe('Ruiz, Ana');
		expect(withoutTitle('Ana Ruiz', 'He serves Ana Ruiz.', null)).toBe('Ana Ruiz');
	});
});

describe('the entry’s language decides what "a" is (LOR-1299)', () => {
	// English names in an Italian sentence, which the words alone would take for English.
	it.each([
		['Ferran', 'Appartiene a Ferran, Master of the Watch.'],
		['Vellmar', 'Vive a Vellmar in The Tower of the Moon.'],
		['Ferro', 'Si è unito a Ferro, one of the Wardens.']
	])('asks about %s in "%s" where the entry is Italian', (name, sentence) => {
		expect(isNoNewName(name, sentence, [], [], 'it')).toBe(false);
	});

	it('takes "a" for an article in an English entry, however short the sentence', () => {
		expect(isNoNewName('Ranger', 'A Ranger.', [], [], 'en')).toBe(true);
		expect(isStateValue('widow', 'A widow.', 'en')).toBe(false);
	});
});

describe('placeWritten (LOR-1299)', () => {
	const keep = (sentence: string) => placeWritten(sentence, ['Vellmar Keep'], 'en');
	const rocca = (sentence: string) => placeWritten(sentence, ['La Rocca di Vellmar'], 'it');

	it('reads the part of the entry’s name a sentence puts somebody in', () => {
		expect(keep('She was born in Vellmar.')).toBe('Vellmar');
		expect(rocca('È nata a Vellmar.')).toBe('Vellmar');
	});

	it.each([
		['The prisoner is held in the Keep, far from Vellmar.', keep],
		['She came from Vellmar and now lives here.', keep],
		['Born in Vellmar, she has lived here ever since.', keep],
		['Il prigioniero è tenuto nella Rocca, lontano da Vellmar.', rocca],
		['È venuta da Vellmar e ora vive qui.', rocca],
		['Nata a Vellmar, da allora vive qua.', rocca],
		['She went to Vellmar last spring.', keep],
		['È andata a Vellmar in primavera.', rocca]
	])('leaves "%s" to the entry', (sentence, placed) => {
		expect(placed(sentence)).toBeNull();
	});
});
