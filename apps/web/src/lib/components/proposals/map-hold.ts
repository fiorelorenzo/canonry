/**
 * What the map beside the card shows, and when (LV6): the next card's picture waits while the
 * map answers a decision, and only while that card is still the one to show.
 */

/** How long the answer to a decision stays on the map. */
export const HELD_MS = 1100;

export class MapHold<Drawn extends { id: string }> {
	#drawn: Drawn | null = null;
	#timer: ReturnType<typeof setTimeout> | undefined;
	#show: (drawn: Drawn | null) => void;

	constructor(show: (drawn: Drawn | null) => void) {
		this.#show = show;
	}

	#set(next: Drawn | null): void {
		this.#drawn = next;
		this.#show(next);
	}

	/** The card in view is `id`, with `next` to draw for it; `answers` when the card drawn has
	 * just been decided and its line is worth seeing. */
	view(id: string, next: Drawn | null, answers: (drawn: Drawn) => boolean): void {
		// Whatever was on its way is for a card that may not be in view any more.
		clearTimeout(this.#timer);
		const shown = this.#drawn;
		if (shown?.id === id) {
			if (next) this.#set(next);
		} else if (shown && answers(shown)) {
			this.#timer = setTimeout(() => this.#set(next), HELD_MS);
		} else this.#set(next);
	}

	stop(): void {
		clearTimeout(this.#timer);
	}
}
