/**
 * What "the reading is wrong" answered, for the panel's button (LOR-1306). The action either
 * succeeds (the flag is answered and goes) or fails with the server's own words (a flag that was
 * already answered, a claim that is not a reading): the button must come out of "Correcting..." in
 * both cases and, on a failure, show what the server said. Kept apart from the component so the
 * rule is a function a test can call.
 */
export function readingRefusal(
	result: { type: string; data?: unknown },
	fallback: string
): string | null {
	if (result.type !== 'failure') return null;
	const error = (result.data as { error?: unknown } | undefined)?.error;
	return typeof error === 'string' && error.trim() !== '' ? error : fallback;
}
