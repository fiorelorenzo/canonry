/**
 * Whether leaving the new entry page needs no question (LOR-1597). The text lives in the page
 * until it is saved: the browser's Back brings it back (the page's snapshot), closing or
 * reloading the tab does not. Going to the entry the page itself offers in place of a
 * duplicate asks nothing, since its notice says where the text stays.
 */
export function mayLeave(leaving: {
	unsaved: boolean;
	saving: boolean;
	willUnload: boolean;
	to: string | null;
	offered: string | null;
}): boolean {
	if (leaving.saving || !leaving.unsaved) return true;
	return !leaving.willUnload && leaving.offered !== null && leaving.to === leaving.offered;
}
