/** Pricing: the plans and the credit prices of decision B897 (SPEC.md §15). The app charges from
 * its own price table, so a change there has to be made here too. */
import type { IconName } from '#lib/components/Icon.svelte';
import type { Locale } from '#lib/i18n.ts';

export interface PriceRow {
	what: string;
	badge: string;
	icon: IconName;
	tone: 'ok' | 'info' | 'warn' | 'plain';
	how: string;
}

export interface PriceTable {
	heading: string;
	rows: PriceRow[];
}

/** What each plan costs and gives, which the home page and the table below both print. */
export const PLANS = [
	{ name: 'Free', eur: 0, credits: 100, tablePrep: 50 },
	{ name: 'Plus', eur: 9, credits: 1200, tablePrep: 600 },
	{ name: 'Pro', eur: 19, credits: 2500, tablePrep: 2400 }
] as const;

/** A number as the page's language writes it, thousands grouped from four figures. */
export const figure = (locale: Locale, value: number) =>
	value.toLocaleString(locale, { useGrouping: 'always' });

/** What the pricing page says under each plan. */
function planLines(locale: Locale, gives: (credits: string, tablePrep: string) => string) {
	return PLANS.map(({ credits, tablePrep }) =>
		gives(figure(locale, credits), figure(locale, tablePrep))
	);
}

const en = {
	title: 'Pricing: Canonry',
	description:
		'Free, Plus and Pro: the credits each month, what each thing costs, and what never costs anything.',
	heading: 'Pricing',
	lead: 'You pay when something enters the world: a speech or an idea that stays in the conversation is free; an entry, a change, a picture, a sound and an import are paid in credits. Every plan has a fixed number of them each month, never “unlimited”.',
	plans: {
		heading: 'Plans',
		rows: planLines(
			'en',
			(credits, tablePrep) =>
				`${credits} credits a month, plus ${tablePrep} of their own for table prep.`
		)
	},
	plansNote:
		'The first 200 pages you import cost no credits, once per account. A long document counts as more than one page: one for every 10,000 characters, a scanned page counting as 2,500. Every account starts on Free. You can move to Plus or Pro, or cancel, from Billing in your settings. Prices include VAT.',
	costs: {
		heading: 'What things cost',
		rows: [
			{
				what: 'Reading',
				badge: 'Free',
				icon: 'check',
				tone: 'ok',
				how: 'Semantic search, mention suggestions and finding what an answer is built on never draw on your credits, even with generation off.'
			},
			{
				what: 'A question',
				badge: 'Free',
				icon: 'check',
				tone: 'ok',
				how: 'Asking is free: every answer from Ask, with its sources.'
			},
			{
				what: 'Saving an entry',
				badge: 'Free',
				icon: 'check',
				tone: 'ok',
				how: 'Canonry finds the entries the change affects and checks it for contradictions, at no credits.'
			},
			{
				what: 'An imported page',
				badge: '2 credits',
				icon: 'coins',
				tone: 'info',
				how: 'A note, article or file of your export is one page, or one for every 10,000 characters if it is longer, a scanned page counting as 2,500. You see the total before the import starts, and one that has not changed is not read again.'
			},
			{
				what: 'A completed entry',
				badge: '2 credits',
				icon: 'coins',
				tone: 'info',
				how: 'The Loremaster drafts the entry, and you decide what goes in.'
			},
			{
				what: 'A drafted update',
				badge: '1 credit',
				icon: 'coins',
				tone: 'info',
				how: 'One for each update you ask to have drafted.'
			},
			{
				what: 'A picture',
				badge: '3 credits',
				icon: 'coins',
				tone: 'info',
				how: 'A portrait, an object or a wide view of a place, or a retouch of a picture you have.'
			},
			{
				what: 'A sound for a place',
				badge: '12 credits a sound',
				icon: 'coins',
				tone: 'info',
				how: 'Made from the table, up to 3 sounds for a place. One already made is reused for free.'
			}
		]
	} as PriceTable,
	signUp: 'Create your world',
	free: 'The account is free.'
};

const it: typeof en = {
	title: 'Prezzi: Canonry',
	description:
		'Free, Plus e Pro: i crediti di ogni mese, quanto costa ogni cosa e cosa non costa mai nulla.',
	heading: 'Prezzi',
	lead: 'Paghi quando qualcosa entra nel mondo: un discorso o un’idea che resta nella conversazione è gratis; una voce, una modifica, un’immagine, un suono e un’importazione si pagano in crediti. Ogni piano ne ha un numero fisso al mese, mai “illimitato”.',
	plans: {
		heading: 'Piani',
		rows: planLines(
			'it',
			(credits, tablePrep) =>
				`${credits} crediti al mese, più ${tablePrep} a parte per la preparazione al tavolo.`
		)
	},
	plansNote:
		'Le prime 200 pagine che importi non costano crediti, una volta per account. Un documento lungo conta più di una pagina: una ogni 10.000 caratteri, e una pagina scansionata ne vale 2.500. Ogni account parte da Free. Puoi passare a Plus o Pro, o disdire, da Fatturazione, nelle impostazioni. I prezzi includono l’IVA.',
	costs: {
		heading: 'Quanto costano le cose',
		rows: [
			{
				what: 'Leggere',
				badge: 'Gratis',
				icon: 'check',
				tone: 'ok',
				how: 'La ricerca semantica, i suggerimenti di menzione e il trovare le frasi di una risposta non consumano mai crediti, anche a generazione spenta.'
			},
			{
				what: 'Una domanda',
				badge: 'Gratis',
				icon: 'check',
				tone: 'ok',
				how: 'Chiedere è gratis: ogni risposta di Chiedi, con le sue fonti.'
			},
			{
				what: 'Salvare una voce',
				badge: 'Gratis',
				icon: 'check',
				tone: 'ok',
				how: 'Canonry trova le voci che la modifica tocca e controlla se contraddice qualcosa, senza crediti.'
			},
			{
				what: 'Una pagina importata',
				badge: '2 crediti',
				icon: 'coins',
				tone: 'info',
				how: 'Una nota, un articolo o un file della tua esportazione è una pagina, o una ogni 10.000 caratteri se è più lungo, e una pagina scansionata ne vale 2.500. Vedi il totale prima che l’import parta, e quello che non è cambiato non viene riletto.'
			},
			{
				what: 'Una voce completata',
				badge: '2 crediti',
				icon: 'coins',
				tone: 'info',
				how: 'Il Loremaster scrive la bozza della voce e tu decidi cosa entra.'
			},
			{
				what: 'La bozza di un aggiornamento',
				badge: '1 credito',
				icon: 'coins',
				tone: 'info',
				how: 'Uno per ogni aggiornamento di cui chiedi la bozza.'
			},
			{
				what: 'Un’immagine',
				badge: '3 crediti',
				icon: 'coins',
				tone: 'info',
				how: 'Un ritratto, un oggetto o la veduta di un luogo, oppure il ritocco di un’immagine che hai.'
			},
			{
				what: 'Il suono di un luogo',
				badge: '12 crediti a suono',
				icon: 'coins',
				tone: 'info',
				how: 'Si crea dal tavolo, fino a 3 suoni per luogo. Uno già creato si riusa gratis.'
			}
		]
	},
	signUp: 'Crea il tuo mondo',
	free: 'L’account è gratuito.'
};

export const PRICING: Record<Locale, typeof en> = { en, it };
