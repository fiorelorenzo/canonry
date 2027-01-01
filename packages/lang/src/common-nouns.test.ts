import { describe, expect, it } from 'vitest';
import { isNotAName, wordsOfLongerNames, writtenRuns } from './common-nouns.js';

describe('what is no name to propose (LOR-2260)', () => {
	const held = wordsOfLongerNames([
		'La Casa dei Mercanti',
		'The Guild of Lamps',
		...writtenRuns('Nella Torre Nera non entra nessuno. They drink at the Harbour Inn.')
	]);

	it.each(['Casa', 'la Casa', 'Torre', 'the Guild', 'Inn'])(
		'a common noun a longer name holds: %s',
		(name) => expect(isNotAName(name, held)).toBe(true)
	);

	it.each([
		'Regina',
		'Gilda',
		'Il Capitano',
		'The Keep',
		'La Casa dei Mercanti',
		'Serpieri',
		"Baldur's Gate",
		"The Smugglers' Ledger"
	])('a name that stands for nothing longer: %s', (name) =>
		expect(isNotAName(name, held)).toBe(false)
	);

	it.each(['La Torre', 'The Tower'])('a name alone where nothing longer is written: %s', (name) =>
		expect(isNotAName(name, new Set())).toBe(false)
	);

	it.each(["Lantern Quarter's debt", 'Corvin’s ledger', "the Guild's charter"])(
		'what belongs to somebody: %s',
		(name) => expect(isNotAName(name, new Set())).toBe(true)
	);
});
