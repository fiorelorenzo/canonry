/** LOR-2234: what of a world holds at a session, for the lines and the tokens of the map. */
import type { MapData } from './types.ts';

export function atSession(map: MapData, session: number | null, keep: number | null = null) {
	return {
		/** A link holds from its first session to its last, both included; null is open. */
		link: (index: number) => {
			const { from, to } = map.links[index]!;
			return session === null || ((from ?? session) <= session && (to ?? session) >= session);
		},
		/** An entry is on the map from the first session anything says it, and the one in hand
		 * is always there. */
		node: (index: number) => {
			const { since } = map.nodes[index]!;
			return index === keep || session === null || since === null || since <= session;
		}
	};
}
