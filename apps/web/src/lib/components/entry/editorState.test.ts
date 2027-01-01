import { describe, expect, it } from 'vitest';
import { findActiveTrigger, insertImage, matchTargets, mentionMenuKeyAction } from './editorState';
import type { MentionTarget } from '../../markdown';

const TARGETS: MentionTarget[] = [
	{ name: 'The Ashen Ledger', slug: 'the-ashen-ledger', aliases: [] },
	{
		name: 'The Gilded Rat',
		slug: 'the-gilded-rat',
		aliases: [
			{ text: 'Gilded Rat Tavern', language: 'en' },
			{ text: 'Il Ratto Dorato', language: 'it' }
		]
	},
	{ name: 'Aldric Vane', slug: 'aldric-vane', aliases: [{ text: 'Captain Vane', language: 'en' }] }
];

describe('insertImage', () => {
	it('writes the image markdown with a default alt when the selection is empty', () => {
		const result = insertImage('See the tavern.', 8, 8, '/w/w1/e/rat/media/a1');
		expect(result.source).toBe('See the ![image](/w/w1/e/rat/media/a1)tavern.');
	});

	it('uses a non-empty selection as the alt text', () => {
		const result = insertImage('See the Rat.', 8, 11, '/w/w1/e/rat/media/a1');
		expect(result.source).toBe('See the ![Rat](/w/w1/e/rat/media/a1).');
	});

	it('collapses the caret to just past the inserted markdown', () => {
		const result = insertImage('See the Rat.', 8, 11, '/w/w1/e/rat/media/a1');
		const inserted = '![Rat](/w/w1/e/rat/media/a1)';
		expect(result.selectionStart).toBe(result.selectionEnd);
		expect(result.selectionStart).toBe(8 + inserted.length);
		expect(result.source.slice(0, result.selectionStart)).toBe(`See the ${inserted}`);
	});

	// R9 (#384): the width lives in the body, written by the same insert as the rest of
	// the token rather than as a second write somewhere else.
	it.each([
		[33, '=33%'],
		[67, '=67%'],
		[100, '=100%']
	] as const)('writes a chosen width of %d%% as the body suffix', (widthPercent, suffix) => {
		const result = insertImage('See the Rat.', 8, 11, '/w/w1/e/rat/media/a1', widthPercent);
		expect(result.source).toBe(`See the ![Rat](/w/w1/e/rat/media/a1 ${suffix}).`);
	});

	it('writes no suffix at all when no width is chosen, exactly like before this existed', () => {
		const result = insertImage('See the Rat.', 8, 11, '/w/w1/e/rat/media/a1', null);
		expect(result.source).toBe('See the ![Rat](/w/w1/e/rat/media/a1).');
	});

	it('collapses the caret past a width suffix too', () => {
		const result = insertImage('See the Rat.', 8, 11, '/w/w1/e/rat/media/a1', 67);
		const inserted = '![Rat](/w/w1/e/rat/media/a1 =67%)';
		expect(result.selectionStart).toBe(result.selectionEnd);
		expect(result.selectionStart).toBe(8 + inserted.length);
	});
});

describe('findActiveTrigger', () => {
	it('finds an open [[ trigger with its query', () => {
		const source = 'He answers to [[Ashen';
		const trigger = findActiveTrigger(source, source.length);
		expect(trigger).toEqual({ kind: '[[', start: 14, query: 'Ashen' });
	});

	it('finds an open @ trigger with its query', () => {
		const source = 'He answers to @Ashen';
		const trigger = findActiveTrigger(source, source.length);
		expect(trigger).toEqual({ kind: '@', start: 14, query: 'Ashen' });
	});

	it('returns null once the [[ mention is already closed', () => {
		const source = 'He answers to [[The Ashen Ledger]] now';
		expect(findActiveTrigger(source, source.length)).toBeNull();
	});

	it('returns null once an @ trigger hits whitespace', () => {
		const source = 'He answers to @Ashen Ledger now';
		expect(findActiveTrigger(source, source.length)).toBeNull();
	});

	it('returns null with no trigger in the text', () => {
		expect(findActiveTrigger('Plain prose only.', 10)).toBeNull();
	});
});

describe('matchTargets', () => {
	it('ranks a name that starts with the query above one that merely contains it', () => {
		const results = matchTargets(TARGETS, 'ash');
		expect(results[0]?.name).toBe('The Ashen Ledger');
	});

	it('matches on alias as well as canonical name', () => {
		const results = matchTargets(TARGETS, 'dorato');
		expect(results.map((t) => t.slug)).toEqual(['the-gilded-rat']);
	});

	it('finds an entry by the start of an alias in either language and ranks it above a mid-word hit', () => {
		expect(matchTargets(TARGETS, 'il ratto').map((t) => t.slug)).toEqual(['the-gilded-rat']);
		expect(matchTargets(TARGETS, 'gilded rat t').map((t) => t.slug)).toEqual(['the-gilded-rat']);
		const hay: MentionTarget[] = [
			{ name: 'Harbour Rats', slug: 'harbour-rats', aliases: [] },
			{
				name: 'The Gilded Rat',
				slug: 'the-gilded-rat',
				aliases: [{ text: 'Ratto', language: 'it' }]
			}
		];
		expect(matchTargets(hay, 'ratto').map((t) => t.slug)).toEqual(['the-gilded-rat']);
		// An alias that starts with the query outranks a name that only contains it.
		expect(matchTargets(hay, 'rat').map((t) => t.slug)).toEqual(['the-gilded-rat', 'harbour-rats']);
	});

	it('returns every target for an empty query', () => {
		expect(matchTargets(TARGETS, '')).toHaveLength(TARGETS.length);
	});
});

describe('mentionMenuKeyAction', () => {
	it('ArrowDown moves the highlight forward', () => {
		expect(mentionMenuKeyAction('ArrowDown', 0, 3)).toEqual({ type: 'move', index: 1 });
	});

	it('ArrowDown wraps from the last row back to the first', () => {
		expect(mentionMenuKeyAction('ArrowDown', 2, 3)).toEqual({ type: 'move', index: 0 });
	});

	it('ArrowUp moves the highlight backward', () => {
		expect(mentionMenuKeyAction('ArrowUp', 2, 3)).toEqual({ type: 'move', index: 1 });
	});

	it('ArrowUp wraps from the first row back to the last', () => {
		expect(mentionMenuKeyAction('ArrowUp', 0, 3)).toEqual({ type: 'move', index: 2 });
	});

	it('Enter accepts the highlighted row', () => {
		expect(mentionMenuKeyAction('Enter', 1, 3)).toEqual({ type: 'accept', index: 1 });
	});

	it('Tab accepts the highlighted row, same as Enter', () => {
		expect(mentionMenuKeyAction('Tab', 1, 3)).toEqual({ type: 'accept', index: 1 });
	});

	it('Escape closes the menu regardless of how many rows it holds', () => {
		expect(mentionMenuKeyAction('Escape', 1, 3)).toEqual({ type: 'close' });
		expect(mentionMenuKeyAction('Escape', 0, 0)).toEqual({ type: 'close' });
	});

	it('ignores navigation and accept keys when there is nothing to act on', () => {
		expect(mentionMenuKeyAction('ArrowDown', 0, 0)).toEqual({ type: 'ignore' });
		expect(mentionMenuKeyAction('Enter', 0, 0)).toEqual({ type: 'ignore' });
	});
});
