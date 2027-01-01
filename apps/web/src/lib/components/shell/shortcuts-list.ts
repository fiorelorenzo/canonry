/**
 * What `ShortcutHelp.svelte` lists: every shortcut the product binds, by where it works.
 * A chord is read from `SHORTCUTS`; a bare key is the one the page listens for.
 */
import type { Messages } from '#lib/i18n/messages.ts';
import { formatShortcut, SHORTCUTS, type Platform } from '#lib/keys.ts';

export type ShortcutsMessages = Messages['shell']['shortcuts'];

export interface ShortcutGroup {
	title: string;
	rows: { keys: string[]; label: string }[];
}

export function shortcutGroups(t: ShortcutsMessages, platform: Platform): ShortcutGroup[] {
	const chord = (id: string) =>
		formatShortcut(
			SHORTCUTS.find((shortcut) => shortcut.id === id)!,
			platform
		);
	return [
		{
			title: t.anywhere,
			rows: [
				{ keys: [chord('palette'), chord('ask')], label: t.palette },
				{ keys: [chord('rail')], label: t.rail },
				{ keys: ['?'], label: t.help }
			]
		},
		{
			title: t.writing,
			rows: [
				{ keys: [chord('save')], label: t.save },
				{ keys: [chord('name')], label: t.name }
			]
		},
		{
			title: t.entries,
			rows: [
				{ keys: ['N'], label: t.newEntry },
				{ keys: ['J', 'K'], label: t.move },
				{ keys: ['Enter'], label: t.open }
			]
		},
		{
			title: t.decide,
			rows: [
				{ keys: ['A'], label: t.accept },
				{ keys: ['S'], label: t.reject },
				{ keys: ['U'], label: t.undo },
				{ keys: ['J', 'K'], label: t.move }
			]
		}
	];
}
