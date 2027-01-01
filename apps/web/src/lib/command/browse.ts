/** What the field offers with nothing typed: the entries changed last and the commands marked
 * for it. At the table no entry is named: players read the screen, and some are the GM's alone. */

const RECENT = 3;

export function browsed(input: {
	entries: readonly { id: string; updatedAt: Date | string }[];
	commands: readonly { id: string; browse?: boolean }[];
	onTable: boolean;
}): { entries: string[]; commands: string[] } {
	const entries = input.onTable
		? []
		: [...input.entries]
				.sort((a, b) => Date.parse(String(b.updatedAt)) - Date.parse(String(a.updatedAt)))
				.slice(0, RECENT)
				.map((entry) => entry.id);
	return {
		entries,
		commands: input.commands.filter((command) => command.browse).map((command) => command.id)
	};
}
