/**
 * The privacy page, held to `migrations/0001` to `0003`, `#lib/consent.ts` and
 * `#lib/server/waitlist.ts`: if one of those changes, this changes with it.
 */
import type { Locale } from '#lib/i18n.ts';

const en = {
	title: 'Privacy: Canonry',
	description: 'What we keep when you subscribe, who sees it, and how to have it removed.',
	heading: 'Privacy',
	lead: 'This site asks you for one thing: the email address you give when you subscribe to the newsletter. This is exactly what happens to it.',
	tocLabel: 'On this page',
	stored: {
		heading: 'What we keep',
		intro: 'Your address, plus four things about the moment you gave it, in the same database row:',
		items: [
			'the exact sentence you saw next to the button, in the language you saw it',
			'which of the two languages it was',
			'what you agreed to, at the moment you told us',
			'the moment you clicked the confirmation link, empty until you do'
		],
		older:
			'Rows collected under the earlier, narrower promise (one email, when Canonry launched) hold two more things: the moment that email was sent, so it cannot go out twice, and the moment you accepted the newsletter from it, if you did. The sending is recorded on the row, not on your address, and deletion removes everything together.'
	},
	who: {
		heading: 'Who sees it',
		before: 'Your subscription and the confirmation link go through Resend, on our verified ',
		domain: 'canonry.io',
		after:
			' domain, with a key used by this site only, not by the product. Resend is the only third party that sees your address.'
	},
	use: {
		heading: 'What it is for',
		paragraphs: [
			'Occasional emails about what is new in Canonry: that is the whole promise next to the button today, and it is what we record as the scope of your consent.',
			'This form used to promise something narrower: a single email, at launch. If you subscribed before that changed, your row was not silently rewritten to say you agreed to more. The only thing that changes it is you, subscribing again, and at that point you first see the current text of this page.'
		]
	},
	removal: {
		heading: 'How to be removed',
		before: 'Write to ',
		after:
			' from the address you subscribed with and we delete the row. There is no automatic unsubscribe link on this site yet: an email is the whole process, and it removes address, consent and confirmation state together, because they are the same row.'
	},
	product: {
		before:
			'That is all this site asks of you. For accounts, campaign content and AI providers there is ',
		link: 'the product’s privacy page',
		after: ': it covers what happens once you have an account.'
	}
};

const it: typeof en = {
	title: 'Privacy: Canonry',
	description: 'Cosa conserviamo quando ti iscrivi, chi lo vede, e come farti cancellare.',
	heading: 'Privacy',
	lead: 'Questo sito ti chiede una cosa sola: l’indirizzo email che dai iscrivendoti alla newsletter. Ecco esattamente cosa gli succede.',
	tocLabel: 'In questa pagina',
	stored: {
		heading: 'Cosa conserviamo',
		intro:
			'Il tuo indirizzo, più quattro cose sul momento in cui l’hai dato, nella stessa riga del database:',
		items: [
			'la frase esatta che hai visto accanto al pulsante, nella lingua in cui l’hai vista',
			'quale delle due lingue fosse',
			'a cosa hai aderito, nel momento in cui ce l’hai detto',
			'il momento in cui hai cliccato il link di conferma, vuoto finché non lo fai'
		],
		older:
			'Le righe raccolte con la promessa precedente, più stretta (una sola email, al lancio di Canonry), hanno due cose in più: il momento in cui quella email è stata inviata, così non può partire due volte, e il momento in cui hai accettato la newsletter da lì, se l’hai fatto. L’invio è registrato sulla riga, non sul tuo indirizzo, e la cancellazione cancella tutto insieme.'
	},
	who: {
		heading: 'Chi lo vede',
		before: 'La tua iscrizione e il link di conferma passano da Resend, sul nostro dominio ',
		domain: 'canonry.io',
		after:
			' verificato, con una chiave dedicata solo a questo sito, non al prodotto. Resend è l’unico terzo che vede il tuo indirizzo.'
	},
	use: {
		heading: 'A cosa serve',
		paragraphs: [
			'Email occasionali sulle novità di Canonry: è tutta la promessa accanto al pulsante oggi, ed è quello che registriamo come ambito del consenso.',
			'Questo modulo prometteva prima una cosa più stretta: una sola email, al lancio. Se ti sei iscritto prima, la tua riga non è stata riscritta in silenzio per dire che hai accettato di più. L’unica cosa che la cambia sei tu, iscrivendoti di nuovo, e a quel punto vedi prima il testo attuale di questa pagina.'
		]
	},
	removal: {
		heading: 'Come farti cancellare',
		before: 'Scrivi a ',
		after:
			' con l’indirizzo con cui ti sei iscritto e cancelliamo la riga. Non c’è ancora un link di cancellazione automatica su questo sito: una email è tutto il processo, e rimuove indirizzo, consenso e stato di conferma insieme, perché sono la stessa riga.'
	},
	product: {
		before:
			'È tutto quello che questo sito ti chiede. Per account, contenuto delle campagne e provider AI c’è ',
		link: 'la pagina privacy del prodotto',
		after: ': copre quello che succede dopo che hai un account.'
	}
};

export const PRIVACY: Record<Locale, typeof en> = { en, it };
