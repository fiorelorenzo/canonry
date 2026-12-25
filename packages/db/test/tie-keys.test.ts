import { describe, expect, it } from 'vitest';
import { tieKeys } from '../src/queries/import.js';

describe('tieKeys (LOR-1965)', () => {
	const commands = { id: 'b-commands', inverseOf: 'a-serves' };
	const serves = { id: 'a-serves', inverseOf: 'b-commands' };
	const allies = { id: 'c', inverseOf: 'c' };
	const plain = { id: 'd', inverseOf: null };

	it('says a predicate and its inverse, read from the other end, once', () => {
		expect(tieKeys(commands, ['mira'], ['aldo'])).toEqual(tieKeys(serves, ['aldo'], ['mira']));
		expect(tieKeys(commands, ['mira'], ['aldo'])).not.toEqual(tieKeys(serves, ['mira'], ['aldo']));
	});

	it('reads a symmetric predicate from either end, and only that one', () => {
		expect(tieKeys(allies, ['mira'], ['aldo'])).toEqual(tieKeys(allies, ['aldo'], ['mira']));
		expect(tieKeys(plain, ['mira'], ['aldo'])).not.toEqual(tieKeys(plain, ['aldo'], ['mira']));
	});

	it('knows an end by every id it has', () => {
		const card = tieKeys(plain, ['mira', 'mira-card'], ['aldo']);
		expect(card).toContain(tieKeys(plain, ['mira-card'], ['aldo'])[0]);
		expect(card).toContain(tieKeys(plain, ['mira'], ['aldo'])[0]);
	});
});
