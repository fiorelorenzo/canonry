/**
 * Guardrail 1 on a held key: one press decides at most one proposal. An auto-repeat would reach
 * the next card before anybody has read it.
 */
const DECIDES = ['a', 'r', 's', 'u'];

/** Whether a key pressed there is text being typed or chosen. A tick box takes Space alone, so
 * the card's keys still work from it (LOR-2259). */
export function typingIn(target: EventTarget | null): boolean {
	const element = target as Partial<HTMLInputElement> | null;
	if (element?.tagName === 'INPUT') return element.type !== 'checkbox';
	return element?.tagName === 'TEXTAREA' || element?.tagName === 'SELECT';
}

/** True, and the event cancelled, for the auto-repeat of a decision key, or of Enter or Space on
 * a button or link, which would press whatever the focus is on again. Holding `j` or `k` still
 * moves through the cards. */
export function swallowHeldDecision(
	event: Pick<KeyboardEvent, 'repeat' | 'key' | 'target' | 'preventDefault'>
): boolean {
	if (!event.repeat) return false;
	const presses =
		(event.key === 'Enter' || event.key === ' ') &&
		Boolean((event.target as Partial<Element> | null)?.closest?.('button, a'));
	if (!presses && !DECIDES.includes(event.key.toLowerCase())) return false;
	event.preventDefault();
	return true;
}

/** A press that comes before the card has settled was meant for the one before it: stopped,
 * as the second press of a double click is. */
export function swallowEarlyClick(
	event: Pick<MouseEvent, 'detail' | 'preventDefault' | 'stopPropagation'>,
	settled: boolean
): void {
	if (settled) return swallowRepeatClick(event);
	event.preventDefault();
	event.stopPropagation();
}

/** True when enough of a card is on screen for a key to decide it: half of it, or half of the
 * window where the card is taller than that. */
export function inView(rect: { top: number; bottom: number }, windowHeight: number): boolean {
	const seen = Math.min(rect.bottom, windowHeight) - Math.max(rect.top, 0);
	return seen > 0 && seen >= Math.min(rect.bottom - rect.top, windowHeight) / 2;
}

/** The same for a pointer: the second press of a double click or double tap lands on the card
 * that has just taken the first one's place, so it is stopped before it reaches a button. */
export function swallowRepeatClick(
	event: Pick<MouseEvent, 'detail' | 'preventDefault' | 'stopPropagation'>
): void {
	if (event.detail <= 1) return;
	event.preventDefault();
	event.stopPropagation();
}
