import { describe, expect, it } from 'vitest';
import { arrange } from './arrange.ts';

const line = (key: string, kind: string) => ({ key, kind });
const named = line('open:aldric', 'open');
const create = line('create', 'create');
const ask = line('ask', 'ask');
const found = [
	{ ...line('text:mara', 'text'), starts: true },
	{ ...line('text:porto', 'text'), starts: true }
];
const keys = (result: ReturnType<typeof arrange>) => ({
	lines: result.lines.map((each) => each.key),
	selected: result.selected?.key ?? null
});

describe('where what the text says goes, and what Enter then does', () => {
	it('holds Create and Ask back until the text is searched, when Enter would create', () => {
		expect(
			keys(arrange({ lines: [create, ask], selected: create, found: [], searched: false }))
		).toEqual({ lines: [], selected: null });
	});

	it('never preselects Create when the words are found in the text', () => {
		expect(
			keys(arrange({ lines: [create, ask], selected: create, found, searched: true }))
		).toEqual({ lines: ['text:mara', 'text:porto', 'create', 'ask'], selected: 'text:mara' });
	});

	it('leaves Create chosen over a match in the middle of a word', () => {
		// "Tor" is inside "storia": found, and nothing Enter opens by itself.
		const inside = { ...line('text:storia', 'text'), starts: false };
		expect(
			keys(arrange({ lines: [create, ask], selected: create, found: [inside], searched: true }))
		).toEqual({ lines: ['create', 'ask', 'text:storia'], selected: 'create' });
		expect(
			keys(
				arrange({
					lines: [create, ask],
					selected: create,
					found: [inside, found[0]!],
					searched: true
				})
			)
		).toEqual({ lines: ['text:mara', 'create', 'ask', 'text:storia'], selected: 'text:mara' });
	});

	it('creates when the text says nothing of the words', () => {
		expect(
			keys(arrange({ lines: [create, ask], selected: create, found: [], searched: true }))
		).toEqual({ lines: ['create', 'ask'], selected: 'create' });
	});

	it('puts the text after what is already shown otherwise, so that no line moves', () => {
		const lines = [named, create, ask];
		expect(keys(arrange({ lines, selected: ask, found: [], searched: false }))).toEqual({
			lines: ['open:aldric', 'create', 'ask'],
			selected: 'ask'
		});
		expect(keys(arrange({ lines, selected: ask, found, searched: true }))).toEqual({
			lines: ['open:aldric', 'create', 'ask', 'text:mara', 'text:porto'],
			selected: 'ask'
		});
	});
});
