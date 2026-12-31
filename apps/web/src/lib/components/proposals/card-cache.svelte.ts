/**
 * The cards the queue has read. A card is filed only under the row it is the card of, so what
 * is on screen is always the thing a key or a button decides (guardrail 1).
 */
import { SvelteMap } from 'svelte/reactivity';
import type { ShownCard } from './DecisionCard.svelte';

export interface CardRow {
	id: string;
	/** A draft changes what a row's card is. */
	card?: string;
	outcome: string;
}

export function cardId(card: ShownCard): string {
	if (card.type === 'change') return card.candidate.id;
	return card.type === 'flag' ? card.flag.id : card.name.id;
}

const keyOf = (row: CardRow) => `${row.id}:${row.card}`;

/** What only the browser knows of a card (a refused pair of ends) survives reading it again. */
function carried(old: ShownCard | undefined, fresh: ShownCard): ShownCard {
	if (old?.type !== 'change' || fresh.type !== 'change' || !old.candidate.notAdmitted) return fresh;
	return {
		...fresh,
		candidate: { ...fresh.candidate, notAdmitted: old.candidate.notAdmitted }
	};
}

export class CardCache {
	#cards = new SvelteMap<string, ShownCard>();
	#read: (id: string) => Promise<ShownCard>;
	/** Cards being read, so one asked for twice is read once. */
	#loading = new SvelteMap<string, Promise<void>>();
	/** How often the cards were all dropped: a reading started before the last time is stale. */
	#dropped = 0;

	constructor(read: (id: string) => Promise<ShownCard>) {
		this.#read = read;
	}

	get(row: CardRow): ShownCard | null {
		return this.#cards.get(keyOf(row)) ?? null;
	}

	has(row: CardRow): boolean {
		return this.#cards.has(keyOf(row));
	}

	put(row: CardRow, card: ShownCard): void {
		if (cardId(card) !== row.id) return;
		this.#cards.set(keyOf(row), card);
	}

	/** Changes a change card in place: what a refused accept said about it. */
	patch(
		id: string,
		change: (
			candidate: Extract<ShownCard, { type: 'change' }>['candidate']
		) => Extract<ShownCard, { type: 'change' }>['candidate']
	): void {
		for (const [key, card] of this.#cards) {
			if (card.type === 'change' && card.candidate.id === id) {
				this.#cards.set(key, { ...card, candidate: change(card.candidate) });
			}
		}
	}

	async load(row: CardRow): Promise<void> {
		if (this.has(row)) return;
		const key = keyOf(row);
		let loading = this.#loading.get(key);
		if (!loading) {
			loading = this.#load(row).finally(() => this.#loading.delete(key));
			this.#loading.set(key, loading);
		}
		return loading;
	}

	async #load(row: CardRow): Promise<void> {
		let card: ShownCard;
		let asked: number;
		do {
			asked = this.#dropped;
			card = await this.#read(row.id);
		} while (asked !== this.#dropped);
		this.put(row, card);
	}

	/** Every card may say something else now, the one in view too: none is shown or decided
	 * until it has been read again (guardrail 1). */
	clear(): void {
		this.#dropped += 1;
		this.#cards.clear();
	}

	/**
	 * A reload may have changed any card. The others are read again when they come into view;
	 * the one in view stays where it is until its new reading arrives, so nothing the GM is on
	 * goes away under them. `page` is the card the reload itself brought, whosever it is.
	 */
	async reload(current: CardRow | null, page: ShownCard | null): Promise<void> {
		// A reading still on its way was asked before this: it is read again.
		this.#dropped += 1;
		const kept = current ? keyOf(current) : null;
		for (const key of [...this.#cards.keys()]) if (key !== kept) this.#cards.delete(key);
		if (!current) return;
		const shown = this.get(current);
		if (page && cardId(page) === current.id) {
			this.put(current, carried(shown ?? undefined, page));
		} else if (shown && current.outcome === 'pending') {
			this.put(current, carried(shown, await this.#read(current.id)));
		}
	}
}
