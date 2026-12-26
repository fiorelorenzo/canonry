import { describe, expect, it } from 'vitest';
import { checkLabels, labelsSchema } from './labels.js';
import { htmlToText } from './pages.js';

const pages = [{ id: 'p1', text: 'Ada Neri works for the guild.\nShe was exiled.' }];
const label = { status: 'draft', by: 'x' };

function problems(over: Record<string, unknown>) {
	const labels = labelsSchema.parse({
		version: 1,
		corpus: 'c',
		entries: [
			{ name: 'Ada Neri', kinds: ['character'], pages: ['p1'], need: 'must', ...label },
			{ name: 'Guild', kinds: ['faction'], pages: ['p1'], need: 'must', ...label }
		],
		...over
	});
	return checkLabels(labels, pages);
}

const relation = {
	subject: 'Ada Neri',
	predicate: 'member_of',
	object: 'Guild',
	page: 'p1',
	quote: 'works for  the guild',
	need: 'must',
	...label
};

describe('checkLabels', () => {
	it('accepts a relation quoted from its page, whatever the spacing', () => {
		expect(problems({ relations: [relation] })).toEqual([]);
	});

	it.each([
		['a predicate that does not exist', { predicate: 'loves' }, /no predicate/],
		['a name that resolves to nothing', { object: 'Navy' }, /no entry named "Navy"/],
		['a quote that is not on the page', { quote: 'leads the guild' }, /not on page/],
		['a page that does not exist', { page: 'p9' }, /no page "p9"/],
		['ends the predicate does not admit', { subject: 'Guild', object: 'Ada Neri' }, /no kind/]
	])('refuses %s', (_, change, expected) => {
		expect(problems({ relations: [{ ...relation, ...change }] }).join('\n')).toMatch(expected);
	});

	it('refuses a copy whose seeded text holds no stale sentence, or a target under an alias', () => {
		const edit = {
			id: 'e',
			entry: 'Ada Neri',
			find: 'She was exiled.',
			replace: 'She came home.',
			touch: ['The Guild'],
			copies: ['Guild'],
			...label
		};
		const found = problems({
			entries: [
				{ name: 'Ada Neri', kinds: ['character'], pages: ['p1'], need: 'must', ...label },
				{
					name: 'Guild',
					aliases: ['The Guild'],
					kinds: ['faction'],
					pages: ['p1'],
					need: 'must',
					...label
				}
			],
			edits: [edit]
		});
		expect(found).toEqual([
			'edit e: Guild is a copy and also in touch or notTouch',
			'edit e: Guild is a copy and its seeded text holds no stale sentence'
		]);
	});

	it('refuses two entries under one name, and an unanswerable question with facts', () => {
		const found = problems({
			entries: [
				{ name: 'Ada Neri', kinds: ['character'], pages: ['p1'], need: 'must', ...label },
				{ name: 'Bo', aliases: ['ada neri'], kinds: ['item'], pages: ['p1'], need: 'may', ...label }
			],
			questions: [
				{
					id: 'q',
					language: 'en',
					question: '?',
					facts: ['x'],
					unanswerable: true,
					...label
				}
			]
		});
		expect(found).toHaveLength(2);
	});
});

describe('htmlToText', () => {
	it('keeps a block per line and reads the entities', () => {
		expect(htmlToText('<p>Citt&agrave; &amp; porto</p><p>  due <b>righe</b></p>')).toBe(
			'Città & porto\ndue righe'
		);
	});
});
