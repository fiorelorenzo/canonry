/** Whether leaving the new entry page asks first. Typed text is in that page and nowhere else, but
 * not asked on the way to the entry the page itself points to: the notice there says the text is
 * kept for coming back. */
export function asksBeforeLeaving(leave: {
	typed: boolean;
	saving: boolean;
	to: string | null;
	pointedTo: string | null;
}): boolean {
	return leave.typed && !leave.saving && (leave.to === null || leave.to !== leave.pointedTo);
}
