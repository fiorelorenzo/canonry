/** Pricing: the shape that is decided, and no number that is not (SPEC.md §15). */
import type { IconName } from '#lib/components/Icon.svelte';
import type { Locale } from '#lib/i18n.ts';

export interface PriceRow {
	what: string;
	badge: string;
	icon: IconName;
	tone: 'ok' | 'info' | 'warn' | 'plain';
	how: string;
}

const en = {
	title: 'Pricing: Canonry',
	description: "What costs credits, what doesn't, and why there is no number on this page yet.",
	heading: 'Pricing',
	lead: 'Reading is free, generating is paid. The shape is decided; the real number is not, so you find no made-up placeholder here.',
	columns: ['What', 'How much', 'How it works'],
	rows: [
		{
			what: 'Reading',
			badge: 'Free',
			icon: 'check',
			tone: 'ok',
			how: 'Embeddings, semantic search, mention suggestions and the retrieval behind Ask’s answers do not draw on your quota, even with generation off. Searching your own canon should never feel expensive.'
		},
		{
			what: 'Generating',
			badge: 'In credits',
			icon: 'coins',
			tone: 'info',
			how: 'A drafted entry, a propagation proposal, an answer from Ask, an image, the extraction of an import. A call that costs zero is still recorded in full.'
		},
		{
			what: 'Ceiling of the included plan',
			badge: 'Not decided yet',
			icon: 'clock',
			tone: 'warn',
			how: 'A fixed number of credits a month, real and published, never “unlimited” and never a limit that slows you down without telling you. We will publish it before asking you to pay, in plain figures.'
		},
		{
			what: 'The price of every operation',
			badge: 'One table',
			icon: 'table',
			tone: 'plain',
			how: 'It lives in one place that an administrator can edit. A price of zero makes an operation free; an operation without a price fails loudly instead of charging zero in silence.'
		}
	] as PriceRow[],
	signUp: 'Create your account',
	free: 'The account is free.'
};

const it: typeof en = {
	title: 'Prezzi: Canonry',
	description: 'Cosa costa in crediti, cosa no, e perché qui non trovi ancora un numero.',
	heading: 'Prezzi',
	lead: 'Leggere è gratis, generare si paga. La struttura è decisa; il numero vero no, quindi qui non trovi un segnaposto inventato.',
	columns: ['Cosa', 'Quanto', 'Come funziona'],
	rows: [
		{
			what: 'Leggere',
			badge: 'Gratis',
			icon: 'check',
			tone: 'ok',
			how: 'Embedding, ricerca semantica, suggerimenti di menzione e il recupero dietro le risposte di Chiedi non intaccano la quota, anche a generazione spenta. Cercare nel proprio canone non deve mai sembrare costoso.'
		},
		{
			what: 'Generare',
			badge: 'In crediti',
			icon: 'coins',
			tone: 'info',
			how: 'Una voce redatta, una proposta di propagazione, una risposta di Chiedi, un’immagine, l’estrazione di un’importazione. Una chiamata a costo zero viene comunque registrata per intero.'
		},
		{
			what: 'Tetto del piano incluso',
			badge: 'Non ancora deciso',
			icon: 'clock',
			tone: 'warn',
			how: 'Un numero fisso di crediti al mese, vero e pubblicato, mai “illimitato” e mai un limite che ti rallenta senza dirtelo. Lo pubblicheremo prima di chiederti di pagare, in cifre chiare.'
		},
		{
			what: 'Il prezzo di ogni operazione',
			badge: 'Una tabella sola',
			icon: 'table',
			tone: 'plain',
			how: 'Vive in un unico posto, modificabile da un amministratore. Un prezzo a zero rende gratuita un’operazione; un’operazione senza prezzo fallisce in modo rumoroso, invece di addebitare zero in silenzio.'
		}
	],
	signUp: 'Crea il tuo account',
	free: 'L’account è gratuito.'
};

export const PRICING: Record<Locale, typeof en> = { en, it };
