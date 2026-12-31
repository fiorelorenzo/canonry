/**
 * LOR-2234: when the list beside the map is on screen. It is closed until there is something
 * to read, and it comes up by itself only where the map is wide enough to stay in view beside
 * it: narrower, it is a sheet over the map and waits to be asked for.
 */

/** From this width of the map, in pixels, the list stands beside it. */
export const WIDE_MAP = 900;

export type PanelEvent =
	/** The page arrived; `asked` when the address names an entry. */
	| { type: 'arrive'; asked: boolean }
	/** An entry was pressed on the map. */
	| { type: 'press' }
	/** The session slider was let go; `changed` when links differ from the session before. */
	| { type: 'settle'; changed: boolean }
	/** Asked for: a line pressed, the count of changes, the keyboard reaching it. */
	| { type: 'show' }
	| { type: 'toggle' }
	/** The close button, Escape, or letting the entry go. */
	| { type: 'dismiss' };

/** Whether the list is open after `event`, on a map `width` pixels wide. */
export function panelOpen(open: boolean, event: PanelEvent, width: number): boolean {
	const wide = width >= WIDE_MAP;
	switch (event.type) {
		case 'arrive':
			return wide && event.asked;
		case 'press':
			return open || wide;
		case 'settle':
			return open || (wide && event.changed);
		case 'show':
			return true;
		case 'toggle':
			return !open;
		case 'dismiss':
			return false;
	}
}
