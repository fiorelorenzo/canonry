/**
 * What the palette's dialog offers for the words typed, and which row Enter runs. The rows
 * for the typed words are always there to be run by a quick Enter, so which of them exist,
 * and when, is decided here rather than left to whatever the list highlights first.
 */
export const ASK_ROW = 'typed:ask';
export const CREATE_ROW = 'typed:create';

export function entryRowValue(id: string): string {
	return `entry:${id}`;
}

export function rulesRowValue(id: string): string {
	return `rules:${id}`;
}

export function actionRowValue(id: string): string {
	return `action:${id}`;
}

export interface TypedRows {
	create: boolean;
	ask: boolean;
}

export function typedRows(input: {
	mode: 'universe' | 'account';
	query: string;
	isQuestion: boolean;
	/** The entries matching these words are not in yet. */
	pending: boolean;
	/** There is a Loremaster on this page to take a question. */
	canAsk: boolean;
}): TypedRows {
	const offered = input.mode === 'universe' && input.query !== '';
	// A question is one whatever the search finds; anything else waits for the search, so a
	// quick Enter cannot create a second entry under a name that already exists.
	const settled = input.isQuestion || !input.pending;
	return {
		create: offered && !input.isQuestion && !input.pending,
		ask: offered && settled && input.canAsk
	};
}

/** The row the list highlights for these results: `''` when there is none to choose. */
export function selectedRow(input: {
	rows: TypedRows;
	isQuestion: boolean;
	hits: readonly { id: string }[];
	/** The rules pages found by the words. */
	rules: readonly { id: string }[];
	/** The commands the words match, in the order the list shows them. */
	actions: readonly { id: string }[];
}): string {
	if (input.isQuestion && input.rows.ask) return ASK_ROW;
	const [first] = input.hits;
	if (first) return entryRowValue(first.id);
	// A command typed for beats an entry by that name that does not exist yet.
	const [command] = input.actions;
	if (command) return actionRowValue(command.id);
	const [page] = input.rules;
	if (page) return rulesRowValue(page.id);
	if (input.rows.create) return CREATE_ROW;
	return input.rows.ask ? ASK_ROW : '';
}

/** What the ask row says it costs: nothing with the world's writing off, where it only searches
 * (LOR-2268). Read from the universe's layout data. */
export function askRowPrice(data: {
	askCredits?: number;
	loremaster?: { aiEnabled: boolean };
}): number | undefined {
	return data.loremaster?.aiEnabled ? data.askCredits : undefined;
}
