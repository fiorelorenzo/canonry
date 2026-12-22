import { describe, expect, it, vi } from 'vitest';
import { swallowHeldDecision, swallowRepeatClick } from './decision-keys.js';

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
