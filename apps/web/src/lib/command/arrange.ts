/**
 * Where what the entries' and pages' text says goes among the lines, and the line Enter does.
 * The text answers a moment after the names, and no line shown may move for it. So where Enter
 * would create, Create and Ask wait for it; a text that says the words from a word's start
 * stands above them, chosen, as a thing already written is not created twice. Everything else
 * it says comes after what is shown.
 */
export function arrange<T extends { key: string; kind: string; starts?: boolean }>(input: {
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
	const begun = found.filter((line) => line.starts);
	return {
		lines: [
			...lines.slice(0, at),
			...begun,
			...lines.slice(at),
			...found.filter((line) => !line.starts)
		],
		selected: begun[0] ?? selected
	};
}
