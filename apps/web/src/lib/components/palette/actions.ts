/**
 * Issue #149 (A3 = C): the palette's "run an action" result kind - "the nav
 * destinations, New entry, New universe, the settings panes" (the issue's own list).
 * Pure data assembly, kept out of `CommandPalette.svelte` so the mode-conditional
 * wiring is readable and testable on its own.
 *
 * Deep-links to the account-wide settings panes are offered in both modes: a GM
 * mid-universe reaching for "language" or "billing" should not have to leave first,
 * and none of these destinations depend on universe context. `ACCOUNT_NAV_ITEMS`'
 * own generic "Settings" entry is skipped in account mode - the six finer panes below
 * already cover the same destination (`/settings/appearance`) under a real label, and
 * showing both would put two rows on the same href.
 */
import type { Component } from 'svelte';
import CoinsIcon from '@lucide/svelte/icons/coins';
import DownloadIcon from '@lucide/svelte/icons/download';
import GlobeIcon from '@lucide/svelte/icons/globe';
import KeyRoundIcon from '@lucide/svelte/icons/key-round';
import LanguagesIcon from '@lucide/svelte/icons/languages';
import PlusIcon from '@lucide/svelte/icons/plus';
import SunMoonIcon from '@lucide/svelte/icons/sun-moon';
import UserIcon from '@lucide/svelte/icons/user';
import { resolve } from '$app/paths';
import { messages, type Locale } from '#lib/i18n/index.ts';
import {
	ACCOUNT_NAV_ITEMS,
	IMPORT_ITEM,
	NAV_GROUPS,
	SETTINGS_ITEM
} from '#lib/components/shell/nav.ts';
import { ACCOUNT_NAV_ICONS, NAV_ICONS } from '#lib/components/shell/nav-icons.ts';

export interface PaletteAction {
	id: string;
	label: string;
	href: string;
	/** `act` does something, `go` opens a place. */
	group: 'act' | 'go';
	icon: Component;
}

export function paletteActions(
	mode: 'universe' | 'account',
	universeSlug: string | null,
	locale: Locale
): PaletteAction[] {
	const t = messages(locale);
	const actions: PaletteAction[] = [];

	if (mode === 'universe' && universeSlug) {
		const places = [...NAV_GROUPS.flatMap((group) => group.items), SETTINGS_ITEM, IMPORT_ITEM];
		for (const item of places) {
			actions.push({
				id: `nav-${item.id}`,
				label: t.universe.nav[item.id],
				href: resolve(item.href(universeSlug)),
				group: item.id === 'import' ? 'act' : 'go',
				icon: NAV_ICONS[item.id]
			});
		}
		actions.push({
			id: 'new-entry',
			label: t.universe.index.newEntryAction,
			href: resolve(`w/${universeSlug}/entries/new`),
			group: 'act',
			icon: PlusIcon
		});
	}

	if (mode === 'account') {
		for (const item of ACCOUNT_NAV_ITEMS) {
			if (item.id === 'settings') continue;
			actions.push({
				id: `account-nav-${item.id}`,
				label: t.shell.sidebar.accountNav[item.id],
				href: resolve(item.href),
				group: 'go',
				icon: ACCOUNT_NAV_ICONS[item.id]
			});
		}
	}

	actions.push({
		id: 'new-universe',
		label: t.universe.switcher.newUniverse,
		href: resolve('onboarding'),
		group: 'act',
		icon: GlobeIcon
	});
	actions.push({
		id: 'settings-account',
		label: t.shell.palette.accountSettingsAction,
		href: resolve('settings/account'),
		group: 'go',
		icon: UserIcon
	});
	actions.push({
		id: 'settings-appearance',
		label: t.settings.appearance.title,
		href: resolve('settings/appearance'),
		group: 'go',
		icon: SunMoonIcon
	});
	actions.push({
		id: 'settings-language',
		label: t.settings.language.title,
		href: resolve('settings/language'),
		group: 'go',
		icon: LanguagesIcon
	});
	actions.push({
		id: 'settings-keys',
		label: t.settings.keys.title,
		href: resolve('settings/keys'),
		group: 'go',
		icon: KeyRoundIcon
	});
	actions.push({
		id: 'settings-billing',
		label: t.settings.billing.title,
		href: resolve('settings/billing'),
		group: 'go',
		icon: CoinsIcon
	});
	actions.push({
		id: 'settings-export',
		label: t.settings.export.title,
		href: resolve('settings/export'),
		group: 'go',
		icon: DownloadIcon
	});

	return actions;
}

/** Case-insensitive substring match against an action's label - no fuzzy scoring, the
 * same discipline `searchEntitiesByNameOrAlias` applies server side: a cheap,
 * deterministic filter over a small, static list. */
export function filterActions(actions: PaletteAction[], query: string): PaletteAction[] {
	const q = query.trim().toLowerCase();
	if (!q) return actions;
	return actions.filter((action) => action.label.toLowerCase().includes(q));
}
