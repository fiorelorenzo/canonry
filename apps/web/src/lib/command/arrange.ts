/**
 * Where what the entries' and pages' text says goes among the lines, and the line Enter does.
 * The text answers a moment after the names, and no line shown may move for it. So where Enter
 * would create, Create and Ask wait for it and it stands above them, chosen: a thing already
 * written is not created twice. Everywhere else it comes after what is shown.
 */
export function arrange<T extends { key: string; kind: string }>(input: {
	/** The names, commands, Create and Ask, as the words call for them. */
	lines: readonly T[];
	selected: T | null;
	found: readonly T[];
	/** The text has answered for these words, or is not searched for them. */
	searched: boolean;
}): { lines: T[]; selected: T | null } {
	const { lines, selected, found, searched } = input;
	if (selected?.kind !== 'create') return { lines: [...lines, ...found], selected };
	const at = lines.findIndex((line) => line.kind === 'create' || line.kind === 'ask');
	if (!searched) return { lines: lines.slice(0, at), selected: null };
	return {
		lines: [...lines.slice(0, at), ...found, ...lines.slice(at)],
		selected: found[0] ?? selected
	};
}
