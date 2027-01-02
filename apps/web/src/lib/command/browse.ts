/** What the field offers with nothing typed: the entries changed last and the commands marked
 * for it. */

const RECENT = 3;

export function browsed(input: {
	entries: readonly { id: string; updatedAt: Date | string }[];
	commands: readonly { id: string; browse?: boolean }[];
}): { entries: string[]; commands: string[] } {
	const entries = [...input.entries]
		.sort((a, b) => Date.parse(String(b.updatedAt)) - Date.parse(String(a.updatedAt)))
		.slice(0, RECENT)
		.map((entry) => entry.id);
	return {
		entries,
		commands: input.commands.filter((command) => command.browse).map((command) => command.id)
	};
}
