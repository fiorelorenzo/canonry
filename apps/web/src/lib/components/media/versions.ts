/** The row of an entry's pictures (LOR-2265): each picture followed by what was made from it. */
export function versionRow<T extends { id: string; parentId: string | null }>(
	all: readonly T[]
): T[] {
	const ids = new Set(all.map((version) => version.id));
	const children = new Map<string | null, T[]>();
	for (const version of all) {
		const parent = version.parentId && ids.has(version.parentId) ? version.parentId : null;
		const siblings = children.get(parent);
		if (siblings) siblings.push(version);
		else children.set(parent, [version]);
	}
	const row: T[] = [];
	const walk = (parent: string | null) => {
		for (const version of children.get(parent) ?? []) {
			row.push(version);
			walk(version.id);
		}
	};
	walk(null);
	return row;
}
