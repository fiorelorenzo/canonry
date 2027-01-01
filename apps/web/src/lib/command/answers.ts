/**
 * The last answer of the text search, for the words and the world it was asked for. An answer a
 * newer search replaced is dropped.
 */
export interface Asked {
	world: string;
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
		return kept?.world === asked.world && kept.text === asked.text ? this.#kept!.hits : null;
	}
}
