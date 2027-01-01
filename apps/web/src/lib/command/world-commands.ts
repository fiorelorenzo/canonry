/**
 * The commands of the app, as the one field takes them: where each goes, and the words that
 * call it besides its name. Another set (a table's dashboard) is another list like this one.
 */
import type { Component } from 'svelte';
import CalendarPlusIcon from '@lucide/svelte/icons/calendar-plus';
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
	SETTINGS_ITEM,
	type NavId
} from '#lib/components/shell/nav.ts';
import { ACCOUNT_NAV_ICONS, NAV_ICONS } from '#lib/components/shell/nav-icons.ts';
import type { Command } from './choose.ts';

export interface PlaceCommand extends Command {
	/** Where it goes; one without an address does `run`. */
	href?: string;
	run?: () => void;
	/** `act` does something, `go` opens a place. */
	group: 'act' | 'go';
	icon: Component;
}

/** Words that call a command besides its name, in the two languages whatever the page's is. */
const ALSO: Record<string, readonly string[]> = {
	'nav-decide': [
		'da decidere',
		'cose da decidere',
		'cose da fare',
		'proposte',
		'decidi',
		'to decide',
		'proposals',
		'decide'
	],
	'nav-home': ['home', 'inizio', 'overview'],
	'nav-entries': ['tutte le voci', 'elenco voci', 'all entries', 'entry list'],
	'nav-map': ['map', 'mappa', 'legami', 'links'],
	'nav-table': ['gioca', 'tavolo', 'inizia a giocare', 'play', 'table', 'start playing'],
	'nav-campaign': ['sessioni', 'sessions'],
	'nav-players': ['giocatori', 'gestione giocatori', 'players'],
	'nav-settings': ['preferenze', 'preferences'],
	'nav-import': [
		'importa',
		'importazione',
		'importa appunti',
		'importa note',
		'carica',
		'carica appunti',
		'obsidian',
		'world anvil',
		'kanka',
		'importa da obsidian',
		'importa da world anvil',
		'importa da kanka',
		'import notes',
		'upload',
		'import from obsidian',
		'import from world anvil',
		'import from kanka'
	],
	'new-entry': [
		'nuova voce',
		'aggiungi voce',
		'nuovo personaggio',
		'nuovo luogo',
		'new entry',
		'add entry',
		'new character',
		'new place'
	],
	'new-session': ['nuova sessione', 'new session'],
	'new-universe': ['nuovo mondo', 'new world'],
	'settings-account': ['account', 'profilo', 'mio account', 'profile', 'my account'],
	'settings-appearance': [
		'tema',
		'aspetto',
		'scuro',
		'chiaro',
		'tema scuro',
		'tema chiaro',
		'modalità scura',
		'modalità chiara',
		'theme',
		'dark',
		'light',
		'dark mode',
		'light mode'
	],
	'settings-language': ['lingua', 'language'],
	'settings-keys': ['chiavi', 'chiavi api', 'keys', 'api keys'],
	'settings-billing': [
		'fatturazione',
		'fatture',
		'abbonamento',
		'piano',
		'piani',
		'pagamento',
		'pagamenti',
		'crediti',
		'billing',
		'invoices',
		'subscription',
		'plan',
		'plans',
		'payment',
		'credits'
	],
	'settings-export': [
		'esporta',
		'esporta il mondo',
		'esportazione',
		'backup',
		'scarica',
		'export',
		'export world',
		'download'
	]
};

/** What the field offers in a world with nothing typed. */
const BROWSED = new Set(['new-entry', 'new-session', 'nav-map', 'nav-import']);

/** A command is called by its name in either language. */
function alsoNames(id: string): string[] {
	const nav = id.startsWith('nav-') ? (id.slice(4) as NavId) : null;
	const names = nav
		? (['it', 'en'] as const).map((locale) => messages(locale).universe.nav[nav])
		: [];
	return [...names, ...(ALSO[id] ?? [])];
}

/** The account's panes, the same in a world and out of one. */
const ACCOUNT_PANES = [
	['settings-account', 'settings/account', UserIcon],
	['settings-appearance', 'settings/appearance', SunMoonIcon],
	['settings-language', 'settings/language', LanguagesIcon],
	['settings-keys', 'settings/keys', KeyRoundIcon],
	['settings-billing', 'settings/billing', CoinsIcon],
	['settings-export', 'settings/export', DownloadIcon]
] as const;

export function appCommands(universeSlug: string | null, locale: Locale): PlaceCommand[] {
	const t = messages(locale);
	const command = (
		id: string,
		label: string,
		href: string,
		group: 'act' | 'go',
		icon: Component
	): PlaceCommand => ({
		id,
		label,
		href,
		group,
		icon,
		keywords: alsoNames(id),
		browse: BROWSED.has(id)
	});
	const commands: PlaceCommand[] = [];

	if (universeSlug) {
		for (const item of [
			...NAV_GROUPS.flatMap((group) => group.items),
			SETTINGS_ITEM,
			IMPORT_ITEM
		]) {
			commands.push(
				command(
					`nav-${item.id}`,
					t.universe.nav[item.id],
					resolve(item.href(universeSlug)),
					item.id === 'import' ? 'act' : 'go',
					NAV_ICONS[item.id]
				)
			);
		}
		commands.push(
			command(
				'new-entry',
				t.universe.index.newEntryAction,
				resolve(`w/${universeSlug}/entries/new`),
				'act',
				PlusIcon
			),
			command(
				'new-session',
				t.shell.command.newSession,
				`${resolve(`w/${universeSlug}/entries/new`)}?kind=session`,
				'act',
				CalendarPlusIcon
			)
		);
	} else {
		// `Account` is the pane of the same address below.
		for (const item of ACCOUNT_NAV_ITEMS) {
			if (item.id === 'account') continue;
			commands.push(
				command(
					`account-nav-${item.id}`,
					t.shell.sidebar.accountNav[item.id],
					resolve(item.href),
					'go',
					ACCOUNT_NAV_ICONS[item.id]
				)
			);
		}
	}

	commands.push(
		command(
			'new-universe',
			t.universe.switcher.newUniverse,
			resolve('onboarding'),
			'act',
			GlobeIcon
		)
	);
	const titles = {
		'settings-account': t.shell.command.account,
		'settings-appearance': t.settings.appearance.title,
		'settings-language': t.settings.language.title,
		'settings-keys': t.settings.keys.title,
		'settings-billing': t.settings.billing.title,
		'settings-export': t.settings.export.title
	};
	for (const [id, path, icon] of ACCOUNT_PANES) {
		commands.push(command(id, titles[id], resolve(path), 'go', icon));
	}
	return commands;
}
