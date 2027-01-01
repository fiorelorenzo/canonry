/** The picture of a paste, unless what is being pasted is the text with it, into a field: a
 * selection copied from a document or a web page carries both (LOR-2265). */
export function pastedPicture(data: DataTransfer | null, target: EventTarget | null): File | null {
	const file = [...(data?.files ?? [])].find((each) => each.type.startsWith('image/'));
	if (!file) return null;
	const field = (target as Element | null)?.closest?.('input, textarea, [contenteditable]');
	return field && data!.types.includes('text/plain') ? null : file;
}
