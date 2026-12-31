/**
 * What the map beside a card draws (LV6): the links round its entries, with the card's own link
 * as its outcome leaves it. Never a link the decision does not make.
 */
import type { EngineLink } from '@canonry/map';
import type { CardSurroundings } from '#lib/server/decision-card.ts';

export interface CardMap {
	links: EngineLink[];
	/** The two ends of the card's link, by their place in the entries; null when it has none
	 * to show. */
	pair: { from: number; to: number } | null;
}

export function cardMap(
	around: CardSurroundings,
	outcome: string | undefined,
	byModel: boolean
): CardMap {
	const at = new Map(around.entries.map((entry, index) => [entry.id, index]));
	const links: EngineLink[] = around.links.map(({ a, b, style, byModel, read, words }) => ({
		a,
		b,
		style,
		byModel,
		read,
		words
	}));
	const proposed = around.proposed;
	const from = proposed ? at.get(proposed.from) : undefined;
	const to = proposed ? at.get(proposed.to) : undefined;
	if (!proposed || from === undefined || to === undefined) return { links, pair: null };
	const pair = { from, to };
	const same = (link: CardSurroundings['links'][number]) =>
		link.predicate === proposed.predicate && link.a === from && link.b === to;

	if (proposed.ends) {
		// The tie is there until the GM accepts its end.
		return outcome === 'accepted'
			? { links: links.filter((_, index) => !same(around.links[index]!)), pair }
			: { links, pair };
	}
	const style = outcome === 'pending' ? 'proposed' : outcome === 'accepted' ? 'written' : null;
	if (style === null) return { links, pair: null };
	// A card read again after the accept already has the link.
	if (around.links.some(same)) return { links, pair };
	return { links: [...links, { a: from, b: to, style, byModel, read: false, words: '' }], pair };
}
