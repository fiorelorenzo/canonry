import { describe, expect, it } from 'vitest';
import {
	ASK_ROW,
	CREATE_ROW,
	actionRowValue,
	entryRowValue,
	rulesRowValue,
	selectedRow,
	typedRows,
	askRowPrice
} from './rows.ts';

const typed = {
	mode: 'universe',
	query: 'Aldric',
	isQuestion: false,
	pending: false,
	canAsk: true
} as const;

const HIT = { id: 'e1' };

describe('what the palette offers for the words typed', () => {
	it('offers nothing to create while the entries are still being searched', () => {
		// Enter on a quick type or a paste must not make a second "Aldric".
		expect(typedRows({ ...typed, pending: true })).toEqual({ create: false, ask: false });
	});

	it('still offers a question to the Loremaster while the entries are searched', () => {
		expect(typedRows({ ...typed, isQuestion: true, pending: true })).toEqual({
			create: false,
			ask: true
		});
	});

	it('offers no question where there is no Loremaster to take it', () => {
		expect(typedRows({ ...typed, canAsk: false }).ask).toBe(false);
		expect(typedRows({ ...typed, canAsk: false, isQuestion: true }).ask).toBe(false);
	});

	it('offers neither with nothing typed or with no universe', () => {
		const none = { create: false, ask: false };
		expect(typedRows({ ...typed, query: '' })).toEqual(none);
		expect(typedRows({ ...typed, mode: 'account' })).toEqual(none);
	});
});

describe('which row Enter runs', () => {
	const rows = { create: true, ask: true };

	it('is the entry found, not the offer to create one by its name', () => {
		expect(
			selectedRow({
				rows,
				isQuestion: false,
				hits: [HIT, { id: 'e2' }],
				rules: [],
				actions: [{ id: 'nav-import' }]
			})
		).toBe(entryRowValue('e1'));
	});

	it('is the question for a question, whatever was found', () => {
		expect(selectedRow({ rows, isQuestion: true, hits: [HIT], rules: [], actions: [] })).toBe(
			ASK_ROW
		);
	});

	it('is the new entry only when nothing was found', () => {
		expect(selectedRow({ rows, isQuestion: false, hits: [], rules: [], actions: [] })).toBe(
			CREATE_ROW
		);
	});

	it('is nothing while there is nothing to run', () => {
		expect(
			selectedRow({
				rows: { create: false, ask: false },
				isQuestion: false,
				hits: [],
				rules: [],
				actions: []
			})
		).toBe('');
	});
});

describe('Enter with no entry found but a command that matches', () => {
	it('runs the command typed for, not a new entry of its name', () => {
		expect(
			selectedRow({
				rows: { create: true, ask: true },
				isQuestion: false,
				hits: [],
				rules: [],
				actions: [{ id: 'nav-import' }]
			})
		).toBe(actionRowValue('nav-import'));
	});
});

describe('Enter with a rules page found by the words', () => {
	const found = { rows: { create: true, ask: true }, isQuestion: false, rules: [{ id: 'r1' }] };

	it('opens it rather than offering a new entry, and leaves a command typed for first', () => {
		expect(selectedRow({ ...found, hits: [], actions: [] })).toBe(rulesRowValue('r1'));
		expect(selectedRow({ ...found, hits: [], actions: [{ id: 'nav-rules' }] })).toBe(
			actionRowValue('nav-rules')
		);
		expect(selectedRow({ ...found, hits: [HIT], actions: [] })).toBe(entryRowValue('e1'));
	});
});

describe('the ask row’s price', () => {
	it('is said only where asking is paid: not with writing off, not outside a world', () => {
		const askCredits = 2;
		expect(askRowPrice({ askCredits, loremaster: { aiEnabled: true } })).toBe(2);
		expect(askRowPrice({ askCredits, loremaster: { aiEnabled: false } })).toBeUndefined();
		expect(askRowPrice({})).toBeUndefined();
	});
});
