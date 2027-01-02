/** LOR-2287: "one more session to prepare", from "Nuovo" and the palette as from the page. */
import { deserialize } from '$app/forms';
import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { tell } from '#lib/components/ui/toast/index.ts';
import { messages, type Locale } from '#lib/i18n/index.ts';

/** What `?/prepare` answers. */
export type Added = {
	added: { name: string; slug: string };
};

/** The toast that names the session added, with the way to write it. */
export function sayAdded(universeSlug: string, locale: Locale, { added }: Added): void {
	const t = messages(locale).sessions;
	tell(t.added(added.name), t.open, () => void goto(resolve(`w/${universeSlug}/e/${added.slug}`)));
}

export async function prepareSession(universeSlug: string, locale: Locale): Promise<void> {
	const response = await fetch(`/w/${universeSlug}/sessions?/prepare`, {
		method: 'POST',
		headers: { 'x-sveltekit-action': 'true' },
		body: new FormData()
	}).catch(() => null);
	const result = response ? deserialize<Added, never>(await response.text()) : null;
	if (result?.type !== 'success' || !result.data) {
		tell(
			messages(locale).sessions.notAdded,
			messages(locale).sessions.title,
			() => void goto(resolve(`w/${universeSlug}/sessions`))
		);
		return;
	}
	await goto(resolve(`w/${universeSlug}/sessions`), { invalidateAll: true });
	sayAdded(universeSlug, locale, result.data);
}
