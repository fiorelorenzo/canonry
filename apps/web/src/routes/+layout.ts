import { loadMessages } from '#lib/i18n/index.ts';
import { isPublicReaderPath } from '#lib/publicSurface.ts';
import type { LayoutLoad } from './$types';

/**
 * What the root layout needs before it draws (LOR-2282): the catalogue of the reader's language,
 * which changes without a reload, and the app's shell, which only a signed-in member's pages
 * carry. A visitor, a players' wiki and the account's own doors are sent none of its code.
 */
export const load: LayoutLoad = async ({ data, route }) => {
	const id = route.id ?? '';
	const shelled = Boolean(data.user) && !isPublicReaderPath(id) && !id.startsWith('/auth/');
	const [shell, sign] = await Promise.all([
		shelled ? import('#lib/components/shell/AppShell.svelte') : undefined,
		// A recording goes on wherever its GM goes, so its sign comes with the account.
		data.user ? import('#lib/components/recording/RecordingSign.svelte') : undefined,
		loadMessages(data.locale)
	]);
	return { ...data, Shell: shell?.default ?? null, Sign: sign?.default ?? null };
};
