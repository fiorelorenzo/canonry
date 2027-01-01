/** Whether going to `pathname` leaves a running evening for a page that shows secrets: one
 * outside the table screen and its views, while an evening runs. */
export function leavesTable(pathname: string, tablePath: string, evening: boolean): boolean {
	return evening && pathname !== tablePath && !pathname.startsWith(`${tablePath}/`);
}
