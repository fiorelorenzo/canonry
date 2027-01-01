/** What a tap on the dock's reveal of the place does: it asks first where players know part of
 * the place, where it would show what may give the plot away (LOR-2085), or where another name of
 * the place stays the GM's (LOR-2263). `confirmed` is the GM's yes to giving the rest of an entry
 * known in part, and to nothing else. */
export const revealTap = (partial: boolean, plot: readonly string[], namesHeld: number) => ({
	asks: partial || plot.length > 0 || namesHeld > 0,
	confirmed: partial
});
