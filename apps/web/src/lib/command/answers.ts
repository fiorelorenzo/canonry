/**
 * The last answer of the text search, for the words and the place it was asked for: a world, on
 * or off the table. What was read off the table holds the GM's sentences, so it is never given
 * to the table screen, and an answer a newer search replaced is dropped.
 */
export interface Asked {
	world: string;
	onTable: boolean;
	text: string;
}

export class Answers<T> {
	#latest = 0;
	#kept: { asked: Asked; hits: T[] } | null = null;

	/** A search starting: what to hand back with its answer. */
	ask(asked: Asked): { asked: Asked; turn: number } {
		return { asked, turn: ++this.#latest };
	}

	/** `false` when the answer came too late to be kept. */
	keep(ticket: { asked: Asked; turn: number }, hits: T[]): boolean {
		if (ticket.turn !== this.#latest) return false;
		this.#kept = { asked: ticket.asked, hits };
		return true;
	}

	get(asked: Asked): T[] | null {
		const kept = this.#kept?.asked;
		return kept?.world === asked.world && kept.onTable === asked.onTable && kept.text === asked.text
			? this.#kept!.hits
			: null;
	}
}
