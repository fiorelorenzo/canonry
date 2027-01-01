/**
 * The list of shortcuts (LOR-2266): opened by `?` anywhere a field does not take the
 * character, and from the account menu.
 */
export const shortcutHelp = $state({ open: false });

export function isHelpKey(
	event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'target'>
): boolean {
	if (event.key !== '?' || event.ctrlKey || event.metaKey || event.altKey) return false;
	const target = event.target as (EventTarget & Partial<HTMLElement>) | null;
	if (!target) return true;
	return !(target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName ?? ''));
}
