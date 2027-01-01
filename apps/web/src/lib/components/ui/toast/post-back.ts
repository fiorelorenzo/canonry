/**
 * Takes a reversible act back by posting the form action that does it again, then reads the
 * page again. A toast's Undo outlives the form that acted, so it posts on its own, and says
 * so itself when it could not.
 */
import { deserialize } from '$app/forms';
import { invalidateAll } from '$app/navigation';
import { page } from '$app/state';
import { messages, type Locale } from '#lib/i18n/index.ts';
import { toast } from './toasts.svelte.ts';

export async function postBack(action: string, fields: Record<string, string>): Promise<boolean> {
	const body = new FormData();
	for (const [name, value] of Object.entries(fields)) body.set(name, value);
	let restored = false;
	try {
		const response = await fetch(action, {
			method: 'POST',
			body,
			headers: { 'x-sveltekit-action': 'true' }
		});
		restored = deserialize(await response.text()).type === 'success';
		await invalidateAll();
	} catch (err) {
		console.error('undo:', err);
	}
	if (!restored) toast(messages(page.data.locale as Locale).controls.notRestored);
	return restored;
}
