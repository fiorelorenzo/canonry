/**
 * LOR-2263: one of the entry page's form actions posted from a control that is no form (a menu
 * item, a chip, a row's cross), with the page's data read again when it changed something.
 */
import { deserialize } from '$app/forms';
import { refreshAll } from '$app/navigation';

export type Posted<T> =
	| { ok: true; data: T }
	/** `data` is what the action refused with; nothing when the request itself failed. */
	| { ok: false; data: Partial<T> | undefined };

export async function postAction<T>(
	action: string,
	fields: readonly (readonly [string, string])[],
	/** The page whose action it is, when it is not the one on screen. */
	page = ''
): Promise<Posted<T>> {
	try {
		const response = await fetch(`${page}?/${action}`, {
			method: 'POST',
			headers: { 'x-sveltekit-action': 'true' },
			body: new URLSearchParams(fields.map(([name, value]) => [name, value]))
		});
		const result = deserialize(await response.text());
		if (result.type === 'success') {
			await refreshAll();
			return { ok: true, data: result.data as T };
		}
		return { ok: false, data: result.type === 'failure' ? (result.data as Partial<T>) : undefined };
	} catch {
		return { ok: false, data: undefined };
	}
}
