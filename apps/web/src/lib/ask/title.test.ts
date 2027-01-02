import { describe, expect, it } from 'vitest';
import { conversationNames, conversationTitle } from './title.ts';

describe('what a conversation is called', () => {
	it('is the entries its first question names, as they are called', () => {
		expect(
			conversationTitle('Chi tiene il Faro Spento?', [
				'Faro Spento',
				'Mother Sennah',
				'Corvin Ashe'
			])
		).toBe('Faro Spento');
		expect(
			conversationTitle('Cosa sa aldric vane di Mother Sennah?', ['Mother Sennah', 'Aldric Vane'])
		).toBe('Mother Sennah, Aldric Vane');
		expect(conversationTitle('Chi sta alla casa dei mercanti?', ['La Casa dei Mercanti'])).toBe(
			'La Casa dei Mercanti'
		);
	});

	it('never takes a filler word for a name', () => {
		expect(conversationTitle('Chi è il capo della guardia?', ['La Torre della Notte'])).toBe(
			'Chi è il capo della guardia'
		);
		expect(conversationTitle('Who drinks with him?', ['The Man with No Face'])).toBe(
			'Who drinks with him'
		);
	});

	// An entry only the GM sees is cited like any other: its name is never completed for them.
	it('puts in a title no word of a name that was not typed', () => {
		expect(conversationTitle('Cosa sa di Sennah?', ['Sennah la Traditrice'])).toBe(
			'Cosa sa di Sennah'
		);
	});

	it('names no more than two, and each once', () => {
		expect(
			conversationTitle('Aldric, Corvin e Sennah', ['Aldric', 'Aldric', 'Corvin', 'Sennah'])
		).toBe('Aldric, Corvin');
	});

	it('is the question itself, without its mark, when it names none', () => {
		// Cited entries the question does not name would title it by chance.
		expect(conversationTitle('cosa manca?', ['Faro Spento'])).toBe('Cosa manca');
		expect(conversationTitle('Idee per la sessione 4.', [])).toBe('Idee per la sessione 4');
		expect(conversationTitle('Chi è il capitano della guardia?', ['La Casa dei Mercanti'])).toBe(
			'Chi è il capitano della guardia'
		);
	});
});

describe('two conversations that would be called the same', () => {
	const head = (conversationId: string, day: number, firstQuestion: string, title = null) => ({
		conversationId,
		startedAt: new Date(2027, 0, day),
		title: title as string | null,
		firstQuestion,
		cited: ['Aldric Vane']
	});

	it('the older keeps the name, the later ones add what they asked about it', () => {
		const names = conversationNames([
			head('later', 3, 'Aldric Vane ha debiti?'),
			head('first', 1, 'Chi è Aldric Vane?'),
			head('second', 2, 'Cosa manca su Aldric Vane?'),
			head('english', 4, 'What do we know about Aldric Vane?')
		]);
		expect(Object.fromEntries(names)).toEqual({
			first: 'Aldric Vane',
			second: 'Aldric Vane, cosa manca',
			later: 'Aldric Vane, ha debiti',
			english: 'Aldric Vane, what do we know'
		});
	});

	it('a given name counts as taken, and a question with nothing else stays bare', () => {
		const names = conversationNames([
			{ ...head('given', 2, 'Chi?'), title: 'Aldric Vane' },
			head('bare', 1, 'Aldric Vane?')
		]);
		expect(names.get('bare')).toBe('Aldric Vane');
		expect(names.get('given')).toBe('Aldric Vane');
	});
});
