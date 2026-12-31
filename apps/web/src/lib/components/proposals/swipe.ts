/**
 * A swipe over the card on a phone (LV6): right accepts, left rejects, and dragging back cancels.
 */
import type { Side } from './decisions.svelte.ts';

export interface Swipeable {
	accept: boolean;
	reject: boolean;
}

/** Which decisions this card offers: a swipe does nothing a button of the card would not. */
export function swipeable(
	row: { card?: string; outcome: string; settled?: boolean },
	change: {
		waitingOnEntries: readonly string[];
		currentText: string | null;
		mention?: { linked: boolean } | null;
	} | null
): Swipeable {
	if (row.settled || row.outcome !== 'pending' || row.card === 'undrafted') {
		return { accept: false, reject: false };
	}
	if (row.card === 'flag') return { accept: false, reject: true };
	if (row.card === 'name') return { accept: true, reject: true };
	if (!change) return { accept: false, reject: false };
	const accept = change.mention
		? change.mention.linked
		: change.waitingOnEntries.length === 0 && change.currentText === null;
	return { accept, reject: true };
}

/** How far a card has to be dragged before letting go decides it. */
export const swipeThreshold = (width: number): number => Math.min(120, width * 0.3);

/** A drag starts past this, and only when it goes more sideways than down. */
const SLOP = 10;

/**
 * One finger on one card. It belongs to the card it began on: a card that takes its place
 * under the finger is neither dragged nor decided.
 */
export class Swipe {
	#start: { card: string; pointer: number; x: number; y: number } | null = null;
	#dragging = false;

	down(card: string, pointer: number, x: number, y: number): void {
		this.#start = { card, pointer, x, y };
		this.#dragging = false;
	}

	/** How far the card is dragged, null while this is not a swipe; `began` on its first. */
	move(card: string, pointer: number, x: number, y: number) {
		const start = this.#start;
		if (!start || start.card !== card || start.pointer !== pointer) return null;
		const dx = x - start.x;
		if (this.#dragging) return { dx, began: false };
		const dy = y - start.y;
		if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return null;
		if (Math.abs(dy) >= Math.abs(dx)) {
			this.#start = null;
			return null;
		}
		this.#dragging = true;
		return { dx, began: true };
	}

	/** What lifting the finger decides, or nothing. */
	up(card: string, pointer: number, x: number, width: number, can: Swipeable): Side | null {
		const start = this.#start;
		if (!start || start.pointer !== pointer) return null;
		this.#start = null;
		if (start.card !== card || !this.#dragging) return null;
		return swipeSide(x - start.x, width, can);
	}

	cancel(): void {
		this.#start = null;
	}
}

/** What letting go at `dx` decides, or nothing. */
export function swipeSide(dx: number, width: number, can: Swipeable): Side | null {
	const far = swipeThreshold(width);
	if (dx >= far && can.accept) return 'right';
	if (dx <= -far && can.reject) return 'left';
	return null;
}
