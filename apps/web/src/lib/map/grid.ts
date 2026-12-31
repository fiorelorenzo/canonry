/** A square grid over points, so only what is close is compared. */
export type Buckets = Map<number, number[]>;

const key = (column: number, row: number) => column * 100_003 + row;

export function buckets(points: ReadonlyArray<{ x: number; y: number }>, size: number): Buckets {
	const grid: Buckets = new Map();
	for (let i = 0; i < points.length; i++) {
		const at = key(Math.floor(points[i]!.x / size), Math.floor(points[i]!.y / size));
		const held = grid.get(at);
		if (held) held.push(i);
		else grid.set(at, [i]);
	}
	return grid;
}

/** Calls `each` with every point in a cell within `reach` of (x, y). */
export function near(
	grid: Buckets,
	size: number,
	x: number,
	y: number,
	reach: number,
	each: (index: number) => void
): void {
	const right = Math.floor((x + reach) / size);
	const bottom = Math.floor((y + reach) / size);
	for (let column = Math.floor((x - reach) / size); column <= right; column++) {
		for (let row = Math.floor((y - reach) / size); row <= bottom; row++) {
			const held = grid.get(key(column, row));
			if (held) for (const index of held) each(index);
		}
	}
}
