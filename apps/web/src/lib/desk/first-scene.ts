/**
 * LOR-2288: what the first desk offers, and when. A session begun with nowhere and nobody keeps
 * asking while the GM does nothing but bring people and places; any screen with nowhere and
 * nobody asks.
 */
import type { Action } from './evening.ts';
import type { IndexedEntry, WorldIndex } from './world.ts';

const SETTING_UP: ReadonlySet<Action['kind']> = new Set(['start', 'place', 'here', 'made', 'gone']);

export function isFirstDesk(
	done: readonly Action[],
	scene: { placeId: string | null; people: number }
): boolean {
	if (!scene.placeId && !scene.people) return true;
	const start = done.find((one) => one.kind === 'start');
	return (
		!!start &&
		!start.placeId &&
		!start.present.length &&
		done.every((one) => SETTING_UP.has(one.kind))
	);
}

const PLACES = 8;
const PEOPLE = 12;

/** The world's places and people to offer: those of the last session first, then as the world
 * lists them, the latest written first. A covered screen offers only what players know. */
export function firstAsked(
	index: WorldIndex,
	{
		safe,
		present,
		recent
	}: { safe: boolean; present: readonly string[]; recent: readonly string[] }
): { places: IndexedEntry[]; people: IndexedEntry[] } {
	const rank = (id: string) => {
		const at = recent.indexOf(id);
		return at === -1 ? recent.length : at;
	};
	const of = (kind: string, most: number) =>
		index.entries
			.filter(
				(entry) =>
					entry.kind === kind && !present.includes(entry.id) && (!safe || entry.players !== 'none')
			)
			.sort((a, b) => rank(a.id) - rank(b.id))
			.slice(0, most);
	return { places: of('place', PLACES), people: of('character', PEOPLE) };
}
