import { describe, expect, it } from 'vitest';
import { semanticDiff } from './diff.js';

describe('semanticDiff', () => {
	it('reports no changes when the body is untouched', () => {
		const body = 'Aldric works for the Ledger. He drinks at the Rat.';
		expect(semanticDiff(body, body)).toEqual([]);
	});

	it('reports a pure addition as added, in reading order', () => {
		const oldBody = 'Aldric works for the Ledger.';
		const newBody = 'Aldric works for the Ledger. Iselde is reviewing his appointment.';
		expect(semanticDiff(oldBody, newBody)).toEqual([
			{ kind: 'added', statement: 'Iselde is reviewing his appointment.' }
		]);
	});

	it('reports a pure removal as removed', () => {
		const oldBody = 'Aldric works for the Ledger. He drinks at the Rat.';
		const newBody = 'Aldric works for the Ledger.';
		expect(semanticDiff(oldBody, newBody)).toEqual([
			{ kind: 'removed', statement: 'He drinks at the Rat.' }
		]);
	});

	it('pairs a reworded sentence as changed rather than remove-plus-add', () => {
		const oldBody = 'Aldric was dismissed from the watch in the thaw.';
		const newBody = 'Aldric was dismissed from the watch after the freeze broke.';
		const result = semanticDiff(oldBody, newBody);
		expect(result).toEqual([
			{
				kind: 'changed',
				statement: 'Aldric was dismissed from the watch after the freeze broke.',
				previousStatement: 'Aldric was dismissed from the watch in the thaw.'
			}
		]);
	});

	it('does not pair an unrelated remove and add into a false "changed"', () => {
		const oldBody = 'Aldric drinks at the Gilded Rat.';
		const newBody = 'A merchant caravan arrived from the coast this week.';
		const result = semanticDiff(oldBody, newBody);
		expect(result).toContainEqual({
			kind: 'removed',
			statement: 'Aldric drinks at the Gilded Rat.'
		});
		expect(result).toContainEqual({
			kind: 'added',
			statement: 'A merchant caravan arrived from the coast this week.'
		});
		expect(result.every((c) => c.kind !== 'changed')).toBe(true);
	});

	it('handles a heading addition and an appended paragraph together', () => {
		const oldBody = 'Aldric works for the Ledger.';
		const newBody =
			'Aldric works for the Ledger.\n\n## Standing in the city\n\nForty sworn still trust him.';
		const result = semanticDiff(oldBody, newBody);
		expect(result).toEqual([
			{ kind: 'added', statement: '## Standing in the city' },
			{ kind: 'added', statement: 'Forty sworn still trust him.' }
		]);
	});

	// LOR-1979: a writer of open text is given only the changes not marked.
	it('keeps the changes of a secret apart, and a sentence moved into one is only a secret', () => {
		const before = 'He drinks. He owes the Ledger.';
		const after = 'He drinks. He limps.\n\n:::secret\nHe owes the Ledger.\n:::';
		expect(semanticDiff(before, after)).toEqual([
			{ kind: 'added', statement: 'He limps.' },
			{ kind: 'added', statement: 'He owes the Ledger.', hidden: true }
		]);
	});
});
