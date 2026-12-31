import { describe, expect, it, vi } from 'vitest';
import {
	swallowHeldDecision,
	inView,
	startsAbove,
	swallowEarlyClick,
	swallowRepeatClick
} from './decision-keys.js';

const onButton = { closest: () => ({}) } as unknown as EventTarget;
const onText = { closest: () => null } as unknown as EventTarget;

function press(key: string, repeat: boolean, target: EventTarget = onText) {
	const preventDefault = vi.fn();
	const swallowed = swallowHeldDecision({ key, repeat, target, preventDefault });
	return { swallowed, cancelled: preventDefault.mock.calls.length > 0 };
}

describe('a held decision key', () => {
	it('lets the first press through and swallows its repeats', () => {
		for (const key of ['a', 'r', 's', 'u', 'A']) {
			expect(press(key, false)).toEqual({ swallowed: false, cancelled: false });
			expect(press(key, true)).toEqual({ swallowed: true, cancelled: true });
		}
	});

	it('swallows Enter and Space held on a button, where each repeat would press it again', () => {
		expect(press('Enter', true, onButton)).toEqual({ swallowed: true, cancelled: true });
		expect(press(' ', true, onButton)).toEqual({ swallowed: true, cancelled: true });
		expect(press('Enter', false, onButton)).toEqual({ swallowed: false, cancelled: false });
	});

	it('leaves moving and scrolling to repeat', () => {
		for (const key of ['j', 'k', ' ', 'ArrowDown']) {
			expect(press(key, true)).toEqual({ swallowed: false, cancelled: false });
		}
	});
});

describe('swallowRepeatClick', () => {
	const click = (detail: number) => ({
		detail,
		preventDefault: vi.fn(),
		stopPropagation: vi.fn()
	});

	it('lets one press through and stops the second of a double click or tap', () => {
		for (const detail of [0, 1]) {
			const event = click(detail);
			swallowRepeatClick(event);
			expect(event.stopPropagation).not.toHaveBeenCalled();
		}
		const second = click(2);
		swallowRepeatClick(second);
		expect(second.stopPropagation).toHaveBeenCalled();
		expect(second.preventDefault).toHaveBeenCalled();
	});
});

describe('a press on a card that has only just appeared', () => {
	const press = () => ({ detail: 1, preventDefault: vi.fn(), stopPropagation: vi.fn() });

	it('never reaches a button, and does once the card has settled', () => {
		const early = press();
		swallowEarlyClick(early, false);
		expect(early.stopPropagation).toHaveBeenCalled();
		const later = press();
		swallowEarlyClick(later, true);
		expect(later.stopPropagation).not.toHaveBeenCalled();
	});
});

describe('a card a key may decide', () => {
	it('is one that is on screen to be read', () => {
		expect(inView({ top: 100, bottom: 500 }, 800)).toBe(true);
		// Taller than the window, read down to its buttons.
		expect(inView({ top: -600, bottom: 500 }, 800)).toBe(true);
		// Scrolled away to the list under it.
		expect(inView({ top: -500, bottom: 40 }, 800)).toBe(false);
		expect(inView({ top: 900, bottom: 1300 }, 800)).toBe(false);
	});
});

describe('startsAbove', () => {
	it('is true once the first line is under what covers the top, and not at rest there', () => {
		expect(startsAbove({ top: -300 }, 0)).toBe(true);
		expect(startsAbove({ top: 40 }, 72)).toBe(true);
		expect(startsAbove({ top: 72 }, 72)).toBe(false);
		expect(startsAbove({ top: 71.5 }, 72)).toBe(false);
	});
});
