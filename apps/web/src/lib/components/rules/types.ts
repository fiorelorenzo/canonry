/** What a refused save of a rules page answers with. */
export interface RulesFormResult {
	/** What was typed, and the version it was typed over. */
	title: string;
	body: string;
	version: string;
	message?: string;
	/** The page was changed since it was opened: what it says now. */
	conflict?: { version: string; title: string; body: string };
	/** The page was deleted since it was opened. */
	gone?: boolean;
}
