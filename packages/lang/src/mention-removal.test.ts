import { describe, expect, it } from 'vitest';
import { mentionSentences, removeMentionSentences, unlinkMentions } from './mention-removal.js';

const vey = (name: string): boolean => name.toLowerCase() === 'vey';

function removed(body: string): string {
	return removeMentionSentences(body, vey, new Set(mentionSentences(body, vey)));
}

describe('mentions of a deleted entry', () => {
	it('keeps the name as plain text and leaves other mentions linked', () => {
		expect(unlinkMentions('[[Vey]] trades with [[Orrin]]. [[vey]] is wet.', vey)).toBe(
			'Vey trades with [[Orrin]]. vey is wet.'
		);
	});

	it('removes only the sentences that mention it, wherever they sit', () => {
		expect(removed('One. [[Vey]] is a port. Three.')).toBe('One. Three.');
		expect(removed('[[Vey]] is a port. Two.')).toBe('Two.');
		expect(removed('One. It lies at [[Vey]].')).toBe('One.');
		expect(removed('One\ncontinues at [[Vey]]\nhere. Two.')).toBe('Two.');
	});

	it('takes one list item and leaves its neighbours and their markers', () => {
		const body = '- [[Vey]] runs the inn\n- Orrin keeps the books\n- the road to [[Vey]]';
		expect(removed(body)).toBe('- Orrin keeps the books');
		expect(removed('- He left [[Vey]]. He is old.\n- Stays')).toBe('- He is old.\n- Stays');
	});

	it('removes a whole paragraph or heading without leaving a hole', () => {
		expect(removed('Intro.\n\nOff to [[Vey]].\n\nOutro.')).toBe('Intro.\n\nOutro.');
		expect(removed('## The fall of [[Vey]]\n\nRain.')).toBe('Rain.');
		expect(removed('Rain.\n\nOff to [[Vey]].')).toBe('Rain.');
	});

	it('leaves fences in place', () => {
		const body = ':::secret\nThe [[Vey]] toll is a lie.\n:::\n\nRain.';
		expect(removed(body)).toBe(':::secret\n:::\n\nRain.');
	});

	it('does not split a name that holds a full stop', () => {
		const stj = (name: string): boolean => name === 'St. Vey';
		const body = 'We walk to [[St. Vey]] today. Rain.';
		expect(mentionSentences(body, stj)).toEqual(['We walk to [[St. Vey]] today.']);
		expect(removeMentionSentences(body, stj, new Set(mentionSentences(body, stj)))).toBe('Rain.');
	});

	it('takes a run of sentences as one span, and never what follows it', () => {
		const body = 'One. [[Vey]] a.  [[Vey]] b.\n:::secret\nThe key.\n:::';
		expect(removed(body)).toBe('One.\n:::secret\nThe key.\n:::');
	});

	it('removes a sentence wrapped over two quoted lines whole', () => {
		expect(removed('> Rain. They sail\n> to [[Vey]] at dawn.\n> Fog.')).toBe('> Rain. Fog.');
	});

	it('empties a table cell and keeps the table', () => {
		const table = '| [[Vey]] | Docks |\n| --- | --- |\n| Toll. Paid at [[Vey]]. | Two |';
		expect(removed(table)).toBe('|  | Docks |\n| --- | --- |\n| Toll. | Two |');
	});

	it('lists a sentence written twice as often as it would remove it', () => {
		expect(mentionSentences('At [[Vey]]. Rain. At [[Vey]].', vey)).toEqual([
			'At [[Vey]].',
			'At [[Vey]].'
		]);
	});

	it('never removes a sentence that was not listed', () => {
		const shown = new Set(['[[Vey]] is a port.']);
		expect(removeMentionSentences('[[Vey]] is a port. [[Vey]] floods.', vey, shown)).toBe(
			'[[Vey]] floods.'
		);
	});
});
