/** Which keys move the highlighted line: plain arrows, and only where the text has no use for
 * them. Tab is the focus's. */
export function listStep(
	event: {
		key: string;
		shiftKey: boolean;
		metaKey: boolean;
		ctrlKey: boolean;
		altKey: boolean;
		isComposing: boolean;
	},
	field: {
		value: string;
		selectionStart: number;
		selectionEnd: number;
		/** The text stands on more than one line. */
		wrapped: boolean;
	}
): -1 | 0 | 1 {
	if (event.shiftKey || event.metaKey || event.ctrlKey || event.altKey || event.isComposing) {
		return 0;
	}
	if (event.key === 'ArrowUp') return !field.wrapped || field.selectionEnd === 0 ? -1 : 0;
	if (event.key === 'ArrowDown') {
		return !field.wrapped || field.selectionStart === field.value.length ? 1 : 0;
	}
	return 0;
}

/** Whether the line is still run by an Enter pressed before the list was ready. Only what costs
 * nothing is: a question waits for an Enter on the line the GM can see. */
export function runsAfterWait(
	line: { kind: string } | null,
	now: { open: boolean; sameText: boolean }
): boolean {
	return line !== null && line.kind !== 'ask' && now.open && now.sameText;
}
