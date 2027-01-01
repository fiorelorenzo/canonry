/**
 * LOR-1796: what is opened from the table stays at the table. The view is carried by its
 * address, so a reload or a shared link keeps it, and these say what that address is.
 */

/** An entry in its table view. */
export function tableEntryPath(universeSlug: string, entrySlug: string): `w/${string}` {
	return `w/${universeSlug}/table/e/${entrySlug}`;
}

/** One of the GM's rules pages in its table view (LOR-2092). */
export function tableRulesPath(universeSlug: string, pageId: string): `w/${string}` {
	return `w/${universeSlug}/table/rules/${pageId}`;
}

/** Whether going to `pathname` leaves a running evening for a page that shows secrets: one
 * outside the table screen and its views, while an evening runs. */
export function leavesTable(pathname: string, tablePath: string, evening: boolean): boolean {
	return evening && pathname !== tablePath && !pathname.startsWith(`${tablePath}/`);
}
