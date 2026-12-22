/** What every page carries: the header, the footer and the skip link. */
import type { Locale } from '#lib/i18n.ts';

const en = {
	skipToContent: 'Skip to content',
	navLabel: 'Site',
	pricing: 'Pricing',
	export: 'Export',
	privacy: 'Privacy',
	signIn: 'Sign in',
	signUp: 'Create your account',
	lightMode: 'Light mode',
	darkMode: 'Dark mode',
	menu: 'Menu'
};

const it: typeof en = {
	skipToContent: 'Vai al contenuto',
	navLabel: 'Sito',
	pricing: 'Prezzi',
	export: 'Esportazione',
	privacy: 'Privacy',
	signIn: 'Accedi',
	signUp: 'Crea il tuo account',
	lightMode: 'Modalità chiara',
	darkMode: 'Modalità scura',
	menu: 'Menu'
};

export const CHROME: Record<Locale, typeof en> = { en, it };
