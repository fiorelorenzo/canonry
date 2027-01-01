import { describe, expect, it } from 'vitest';
import { Answers } from './answers.ts';

const here = { world: 'w', onTable: false, text: 'nebbia' };

describe('what the text answered', () => {
	it('is kept for the words and the place it was asked for', () => {
		const answers = new Answers<string>();
		answers.keep(answers.ask(here), ['a']);
		expect(answers.get(here)).toEqual(['a']);
		expect(answers.get({ ...here, text: 'nebbi' })).toBeNull();
	});

	it('drops an answer a newer search replaced', () => {
		const answers = new Answers<string>();
		const older = answers.ask({ ...here, text: 'neb' });
		const newer = answers.ask(here);
		answers.keep(newer, ['new']);
		answers.keep(older, ['old']);
		expect(answers.get(here)).toEqual(['new']);
	});

	it('never shows at the table, or in another world, what was read elsewhere', () => {
		const answers = new Answers<string>();
		answers.keep(answers.ask(here), ['the GM’s sentence']);
		expect(answers.get({ ...here, onTable: true })).toBeNull();
		expect(answers.get({ ...here, world: 'other' })).toBeNull();
	});
});
