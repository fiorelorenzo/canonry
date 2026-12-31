/** Names on the map never pile up: the one asked for first keeps its place. */
export interface Box {
	x0: number;
	y0: number;
	x1: number;
	y1: number;
}

const CELL = 96;

export interface Occupancy {
	add(box: Box): void;
	/** Whether nothing is there yet. */
	free(box: Box): boolean;
	/** Takes the room if it is free; answers whether it was. */
	claim(box: Box): boolean;
}

export function occupancy(): Occupancy {
	const cells = new Map<number, Box[]>();
	const over = (box: Box, each: (key: number) => boolean | void): boolean => {
		for (let column = Math.floor(box.x0 / CELL); column <= Math.floor(box.x1 / CELL); column++) {
			for (let row = Math.floor(box.y0 / CELL); row <= Math.floor(box.y1 / CELL); row++) {
				if (each(column * 100_003 + row)) return true;
			}
		}
		return false;
	};
	const add = (box: Box) => {
		over(box, (key) => {
			const held = cells.get(key);
			if (held) held.push(box);
			else cells.set(key, [box]);
		});
	};
	const free = (box: Box) =>
		!over(box, (key) =>
			cells.get(key)?.some((o) => o.x0 < box.x1 && o.x1 > box.x0 && o.y0 < box.y1 && o.y1 > box.y0)
		);
	return {
		add,
		free,
		claim(box) {
			const clear = free(box);
			if (clear) add(box);
			return clear;
		}
	};
}
