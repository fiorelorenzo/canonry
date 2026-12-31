/**
 * The still picture of the opening's map: the engine's own layout, worked out once on the
 * server, for a page with no script or with reduced motion, and for the moment before the
 * living map arrives.
 */
import { MapEngine } from '@canonry/map';
import { linksMap } from '#lib/demo/map-data.ts';
import { OPENING, OPENING_NARROW, OPENING_SESSION } from '#lib/demo/world.ts';
import type { Locale } from '#lib/i18n.ts';

function picture(locale: Locale, ids: readonly string[], area: { width: number; height: number }) {
	const { nodes, links } = linksMap(locale, ids, OPENING_SESSION);
	const engine = new MapEngine({ still: true, ambient: false });
	engine.setData(nodes, links, {
		layout: true,
		area,
		label: (name) => ({ w: name.length * 7 + 6, h: 16 }),
		size: 1,
		centre: null,
		enter: false
	});
	const round = Math.round;
	return {
		tokens: engine.tokens.map((token) => ({
			name: token.name,
			kind: token.kind,
			x: round(token.hx),
			y: round(token.hy),
			r: round(token.r)
		})),
		links: links.map(({ a, b }) => [a, b] as const)
	};
}

export type MapPictureData = ReturnType<typeof picture>;

const make = (locale: Locale) => ({
	wide: picture(locale, OPENING, { width: 760, height: 660 }),
	narrow: picture(locale, OPENING_NARROW, { width: 440, height: 400 })
});

const made = new Map<Locale, ReturnType<typeof make>>();

export function openingPicture(locale: Locale) {
	let kept = made.get(locale);
	if (!kept) made.set(locale, (kept = make(locale)));
	return kept;
}
