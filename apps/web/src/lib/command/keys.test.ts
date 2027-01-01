import { describe, expect, it } from 'vitest';
import { listStep, runsAfterWait } from './keys.ts';

const key = (name: string, over: Partial<Parameters<typeof listStep>[0]> = {}) => ({
	key: name,
	shiftKey: false,
	metaKey: false,
	ctrlKey: false,
	altKey: false,
	isComposing: false,
	...over
});

const line = { value: 'mara', selectionStart: 2, selectionEnd: 2, wrapped: false };
const wrapped = { value: 'a long question', selectionStart: 4, selectionEnd: 4, wrapped: true };

describe('which keys move the highlighted line', () => {
	it('is the arrows, on a text of one line wherever the caret is', () => {
		expect(listStep(key('ArrowDown'), line)).toBe(1);
		expect(listStep(key('ArrowUp'), line)).toBe(-1);
	});

	it('leaves Tab to the focus', () => {
		expect(listStep(key('Tab'), line)).toBe(0);
		expect(listStep(key('Tab', { shiftKey: true }), line)).toBe(0);
	});

	it('leaves an arrow held with another key to the text', () => {
		for (const held of ['shiftKey', 'metaKey', 'ctrlKey', 'altKey', 'isComposing'] as const) {
			expect(listStep(key('ArrowDown', { [held]: true }), line)).toBe(0);
		}
	});

	it('leaves the caret its way through a text on more lines, until its end', () => {
		expect(listStep(key('ArrowUp'), wrapped)).toBe(0);
		expect(listStep(key('ArrowDown'), wrapped)).toBe(0);
		expect(listStep(key('ArrowUp'), { ...wrapped, selectionStart: 0, selectionEnd: 0 })).toBe(-1);
		expect(listStep(key('ArrowDown'), { ...wrapped, selectionStart: 15, selectionEnd: 15 })).toBe(
			1
		);
	});
});

describe('an Enter that had to wait for the names', () => {
	const open = { open: true, sameText: true };

	it('runs a line that costs nothing', () => {
		for (const kind of ['open', 'command', 'create', 'rules'] as const) {
			expect(runsAfterWait({ kind }, open)).toBe(true);
		}
	});

	it('never asks: that is a second Enter, on the line the GM can see', () => {
		expect(runsAfterWait({ kind: 'ask' }, open)).toBe(false);
	});

	it('does nothing once the field is folded or the words have changed', () => {
		expect(runsAfterWait({ kind: 'open' }, { ...open, open: false })).toBe(false);
		expect(runsAfterWait({ kind: 'open' }, { ...open, sameText: false })).toBe(false);
		expect(runsAfterWait(null, open)).toBe(false);
	});
});
