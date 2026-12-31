/** What every page carries: the header, the footer and the skip link. */
import type { Locale } from '#lib/i18n.ts';

const en = {
	skipToContent: 'Skip to content',
	navLabel: 'Site',
	pricing: 'Pricing',
	export: 'Export',
	sample: 'A world to read',
	privacy: 'Privacy',
	terms: 'Terms',
	signIn: 'Sign in',
	signUp: 'Create your world',
	lightMode: 'Light mode',
	darkMode: 'Dark mode',
	menu: 'Menu',
	company:
		'Rebase S.r.l. · Via Podgora 11, 20122 Milano · VAT number and tax code 14971460960 · REA MI-2819107 · Share capital €10,000'
};

const it: typeof en = {
	skipToContent: 'Vai al contenuto',
	navLabel: 'Sito',
	pricing: 'Prezzi',
	export: 'Esportazione',
	sample: 'Un mondo da leggere',
	privacy: 'Privacy',
	terms: 'Termini',
	signIn: 'Accedi',
	signUp: 'Crea il tuo mondo',
	lightMode: 'Modalità chiara',
	darkMode: 'Modalità scura',
	menu: 'Menu',
	company:
		'Rebase S.r.l. · Via Podgora 11, 20122 Milano · P.IVA e C.F. 14971460960 · REA MI-2819107 · Capitale sociale 10.000 €'
};

export const CHROME: Record<Locale, typeof en> = { en, it };
