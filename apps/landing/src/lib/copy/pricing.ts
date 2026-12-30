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
	columns: string[];
	rows: PriceRow[];
}

const en = {
	title: 'Pricing: Canonry',
	description:
		'Free, Plus and Pro: the credits each month, what each thing costs, and what never costs anything.',
	heading: 'Pricing',
	lead: 'Reading is free, generating is paid in credits. Every plan has a fixed number of them each month, never “unlimited”.',
	plans: {
		heading: 'Plans',
		columns: ['Plan', 'Price', 'What you get'],
		rows: [
			{
				what: 'Free',
				badge: '€0',
				icon: 'check',
				tone: 'ok',
				how: '100 credits a month, plus 50 of their own for table prep.'
			},
			{
				what: 'Plus',
				badge: '€9 a month',
				icon: 'coins',
				tone: 'info',
				how: '1,200 credits a month, plus 600 of their own for table prep.'
			},
			{
				what: 'Pro',
				badge: '€19 a month',
				icon: 'coins',
				tone: 'info',
				how: '2,500 credits a month, plus 2,400 of their own for table prep.'
			}
		]
	} as PriceTable,
	plansNote:
		'The first 200 pages you import cost no credits, once per account. A long document counts as more than one page: one for every 10,000 characters, a scanned page counting as 2,500. Every account starts on Free. You can move to Plus or Pro, or cancel, from Billing in your settings. Prices include VAT.',
	costs: {
		heading: 'What things cost',
		columns: ['What', 'How much', 'How it works'],
		rows: [
			{
				what: 'Reading',
				badge: 'Free',
				icon: 'check',
				tone: 'ok',
				how: 'Semantic search, mention suggestions and finding what an answer is built on never draw on your credits, even with generation off.'
			},
			{
				what: 'An imported page',
				badge: '2 credits',
				icon: 'coins',
				tone: 'info',
				how: 'A note, article or file of your export is one page, or one for every 10,000 characters if it is longer, a scanned page counting as 2,500. You see the total before the import starts, and one that has not changed is not read again.'
			},
			{
				what: 'A question',
				badge: '2 credits',
				icon: 'coins',
				tone: 'info',
				how: 'One answer from Ask.'
			},
			{
				what: 'A completed entry',
				badge: '2 credits',
				icon: 'coins',
				tone: 'info',
				how: 'The Loremaster drafts the entry, and you decide what goes in.'
			},
			{
				what: 'Saving an entry',
				badge: 'up to 6 credits',
				icon: 'coins',
				tone: 'info',
				how: 'One to find the entries the change affects, and one for each pair of sentences checked for a contradiction, five at most. The button tells you the ceiling before you save. With generation off it costs nothing.'
			},
			{
				what: 'A drafted update',
				badge: '1 credit',
				icon: 'coins',
				tone: 'info',
				how: 'One for each update you ask to have drafted.'
			},
			{
				what: 'A portrait',
				badge: '3 credits',
				icon: 'coins',
				tone: 'info',
				how: 'One portrait of an entry. Four alternatives to choose from cost 4.'
			},
			{
				what: 'A scene image',
				badge: '6 credits',
				icon: 'coins',
				tone: 'info',
				how: 'One large, wide picture for an entry.'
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
	signUp: 'Create your account',
	free: 'The account is free.'
};

const it: typeof en = {
	title: 'Prezzi: Canonry',
	description:
		'Free, Plus e Pro: i crediti di ogni mese, quanto costa ogni cosa e cosa non costa mai nulla.',
	heading: 'Prezzi',
	lead: 'Leggere è gratis, generare si paga in crediti. Ogni piano ne ha un numero fisso al mese, mai “illimitato”.',
	plans: {
		heading: 'Piani',
		columns: ['Piano', 'Prezzo', 'Cosa hai'],
		rows: [
			{
				what: 'Free',
				badge: '0 €',
				icon: 'check',
				tone: 'ok',
				how: '100 crediti al mese, più 50 a parte per la preparazione al tavolo.'
			},
			{
				what: 'Plus',
				badge: '9 € al mese',
				icon: 'coins',
				tone: 'info',
				how: '1.200 crediti al mese, più 600 a parte per la preparazione al tavolo.'
			},
			{
				what: 'Pro',
				badge: '19 € al mese',
				icon: 'coins',
				tone: 'info',
				how: '2.500 crediti al mese, più 2.400 a parte per la preparazione al tavolo.'
			}
		]
	},
	plansNote:
		'Le prime 200 pagine che importi non costano crediti, una volta per account. Un documento lungo conta più di una pagina: una ogni 10.000 caratteri, e una pagina scansionata ne vale 2.500. Ogni account parte da Free. Puoi passare a Plus o Pro, o disdire, da Fatturazione, nelle impostazioni. I prezzi includono l’IVA.',
	costs: {
		heading: 'Quanto costano le cose',
		columns: ['Cosa', 'Quanto', 'Come funziona'],
		rows: [
			{
				what: 'Leggere',
				badge: 'Gratis',
				icon: 'check',
				tone: 'ok',
				how: 'La ricerca semantica, i suggerimenti di menzione e il trovare le frasi di una risposta non consumano mai crediti, anche a generazione spenta.'
			},
			{
				what: 'Una pagina importata',
				badge: '2 crediti',
				icon: 'coins',
				tone: 'info',
				how: 'Una nota, un articolo o un file della tua esportazione è una pagina, o una ogni 10.000 caratteri se è più lungo, e una pagina scansionata ne vale 2.500. Vedi il totale prima che l’import parta, e quello che non è cambiato non viene riletto.'
			},
			{
				what: 'Una domanda',
				badge: '2 crediti',
				icon: 'coins',
				tone: 'info',
				how: 'Una risposta di Chiedi.'
			},
			{
				what: 'Una voce completata',
				badge: '2 crediti',
				icon: 'coins',
				tone: 'info',
				how: 'Il Loremaster scrive la bozza della voce e tu decidi cosa entra.'
			},
			{
				what: 'Salvare una voce',
				badge: 'fino a 6 crediti',
				icon: 'coins',
				tone: 'info',
				how: 'Uno per trovare le voci toccate dalla modifica, e uno per ogni coppia di frasi controllata in cerca di un contrasto, cinque al massimo. Il pulsante ti dice il tetto prima di salvare. A generazione spenta non costa niente.'
			},
			{
				what: 'La bozza di un aggiornamento',
				badge: '1 credito',
				icon: 'coins',
				tone: 'info',
				how: 'Uno per ogni aggiornamento di cui chiedi la bozza.'
			},
			{
				what: 'Un ritratto',
				badge: '3 crediti',
				icon: 'coins',
				tone: 'info',
				how: 'Il ritratto di una voce. Quattro alternative tra cui scegliere ne costano 4.'
			},
			{
				what: 'Un’immagine di scena',
				badge: '6 crediti',
				icon: 'coins',
				tone: 'info',
				how: 'Un’immagine grande e larga per una voce.'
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
	signUp: 'Crea il tuo account',
	free: 'L’account è gratuito.'
};

export const PRICING: Record<Locale, typeof en> = { en, it };
