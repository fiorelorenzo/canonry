import { describe, expect, it } from 'vitest';
import { passagesOf } from './coverage.js';
import { checkedDocument, leftDocument } from './left-out.js';

describe('what a left passage is marked with (LOR-2093)', () => {
	it.each([
		['an Obsidian comment', 'The miller keeps a ledger %%of the duke’s debts%% under the floor.'],
		['an HTML comment', 'The miller keeps a ledger <!-- of the duke’s debts --> under the floor.']
	])('marks a sentence with %s inside it as kept from players', (_, page) => {
		const checked = checkedDocument(
			'note.md',
			`The old mill stands by the river bend.\n\n${page}`,
			passagesOf('note.md', `The old mill stands by the river bend.\n\n${page}`)!,
			undefined,
			false
		);

		expect(leftDocument(checked, checked.passages!)!.passages).toEqual([
			{ text: 'The old mill stands by the river bend.' },
			{ text: 'The miller keeps a ledger of the duke’s debts under the floor.', gm: true }
		]);
	});
});
