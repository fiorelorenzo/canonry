/** LOR-2269: what is left of the map with some kinds taken off it. */
import type { MapData, MapKind } from '@canonry/map';

export function withoutKinds(
	map: MapData,
	hidden: ReadonlySet<MapKind>,
	/** The entry in hand stays, whatever its kind. */
	selected: number | null,
	holds: { link: (index: number) => boolean; node: (index: number) => boolean }
): { link: (index: number) => boolean; node: (index: number) => boolean } {
	if (hidden.size === 0) return holds;
	const seen = (index: number) => index === selected || !hidden.has(map.nodes[index]!.kind);
	return {
		link: (i) => holds.link(i) && seen(map.links[i]!.a) && seen(map.links[i]!.b),
		node: (i) => holds.node(i) && seen(i)
	};
}
