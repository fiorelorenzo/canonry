import type { ActionResult } from '@sveltejs/kit';

/**
 * The words to show over what is already on screen when an answer is a refusal that applying
 * would cost the GM their upload (LOR-1702): the request guard's own (too large, too slow, too
 * busy), and an action that was too busy to read the stored file and so has no preview to give
 * back. Null when the answer is one to apply.
 */
export function refusalToKeep(result: ActionResult): string | null {
	if (result.type === 'error') {
		return [408, 413, 429].includes(result.status ?? 0) ? String(result.error.message) : null;
	}
	if (result.type === 'failure' && result.status === 429 && !result.data?.tempId) {
		return String(result.data?.error);
	}
	return null;
}
