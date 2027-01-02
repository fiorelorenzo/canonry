/**
 * The privacy page, held to `migrations/0001` to `0003`, `#lib/consent.ts`,
 * `#lib/server/waitlist.ts`, `newsletter-optin.ts`, the theme cookie of
 * `routes/theme/+server.ts` and the retention of `scripts/deploy/backup-postgres.sh`: if one
 * of those changes, this changes with it.
 */
import type { Locale } from '#lib/i18n.ts';

const en = {
	title: 'Privacy: Canonry',
	description: 'What we keep when you subscribe, who sees it, and how to have it removed.',
	heading: 'Privacy',
	lead: 'This site asks you for one thing: the email address you give when you subscribe to the newsletter. This is exactly what happens to it.',
	tocLabel: 'On this page',
	controller: {
		heading: 'Who is responsible',
		who: 'Rebase S.r.l., Via Podgora 11, 20122 Milano, VAT number 14971460960, is responsible, as the data controller, for the personal data described on this page. Write to ',
		rights:
			'Under the GDPR you can ask to see the data we hold about you, correct it, delete it or receive a copy of it, object to how we use it, and withdraw a consent you gave, by writing to the same address. You can also complain to the Italian data protection authority, the Garante per la protezione dei dati personali (',
		garante: 'garanteprivacy.it'
	},
	stored: {
		heading: 'What we keep',
		intro: 'Your address, and with it, in the same database row:',
		items: [
			'the date you subscribed',
			'the exact sentence you saw next to the button, in the language you saw it',
			'which of the two languages it was',
			'what you agreed to, at the moment you told us',
			'the random code your confirmation link carries',
			'the moment you clicked that link, empty until you do'
		],
		older:
			'Rows collected under the earlier, narrower promise (one email, when Canonry launched) can hold more: the moment that email was sent, or why it was not, with a record of the attempt, so that it cannot go out twice, and the moment you accepted the newsletter from it, if you did. Deleting the row removes all of it.'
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
			'Subscribing again with an address that is already confirmed changes nothing and sends nothing. If the address is still waiting for its confirmation, its row takes the sentence you have just seen and we send the link again.',
			'This form used to promise something narrower: a single email, at launch. Rows collected then were not silently rewritten to say they agreed to more, and typing the address here again does not change them. What moves one to the newsletter is following the newsletter link in the launch email.'
		]
	},
	removal: {
		heading: 'How to be removed',
		before: 'Write to ',
		after:
			' from the address you subscribed with and we delete the row. There is no automatic unsubscribe link on this site yet: an email is the whole process, and it removes address, consent and confirmation state together, because they are the same row. The nightly backups of the database keep a copy for about 14 days, then it is gone from those too.'
	},
	cookie: {
		heading: 'The one cookie',
		before: 'This site sets a cookie only if you press the light or dark button: ',
		name: 'canonry_theme',
		after: ' remembers that choice for a year. There is no analytics and no advertising cookie.'
	},
	models: {
		heading: 'AI models',
		paragraphs: [
			'Every request to a model goes through Vercel and asks for a provider that does not train on the content and does not keep it. A provider may hold repeated text in a temporary cache for up to a day, so as not to read it twice.',
			'Some cannot be asked not to keep it: DeepInfra, which indexes your text for search, and Voyage AI, which puts results in order. They too are asked not to train on it.',
			'On a key of your own, your agreement with that provider decides.',
			'ElevenLabs, which makes sounds, gets the description of a sound directly from us and keeps it under its own terms. We no longer send Replicate anything.',
			'Your conversations with a world’s Loremaster open from their name, above the field or on the world’s page that gathers them: there you search, rename and delete them. The name you give a conversation is kept with it and deleted with it.'
		]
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
	controller: {
		heading: 'Chi risponde dei tuoi dati',
		who: 'Rebase S.r.l., Via Podgora 11, 20122 Milano, P.IVA 14971460960, risponde, come titolare del trattamento, dei dati personali descritti in questa pagina. Scrivi a ',
		rights:
			'Il GDPR ti dà il diritto di vedere i dati che abbiamo su di te, correggerli, cancellarli e riceverne una copia, di opporti a come li usiamo e di revocare un consenso che hai dato: per farlo scrivi allo stesso indirizzo. Puoi anche presentare un reclamo all’autorità italiana, il Garante per la protezione dei dati personali (',
		garante: 'garanteprivacy.it'
	},
	stored: {
		heading: 'Cosa conserviamo',
		intro: 'Il tuo indirizzo e, insieme, nella stessa riga del database:',
		items: [
			'la data in cui ti sei iscritto',
			'la frase esatta che hai visto accanto al pulsante, nella lingua in cui l’hai vista',
			'quale delle due lingue fosse',
			'a cosa hai aderito, nel momento in cui ce l’hai detto',
			'il codice casuale che porta il tuo link di conferma',
			'il momento in cui hai cliccato quel link, vuoto finché non lo fai'
		],
		older:
			'Le righe raccolte con la promessa precedente, più stretta (una sola email, al lancio di Canonry), possono avere altro: il momento in cui quella email è stata inviata, o perché non lo è stata, con la traccia del tentativo, così non può partire due volte, e il momento in cui hai accettato la newsletter da lì, se l’hai fatto. Cancellare la riga toglie tutto questo.'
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
			'Iscriverti di nuovo con un indirizzo già confermato non cambia niente e non invia niente. Se l’indirizzo aspetta ancora la conferma, la sua riga prende la frase che hai appena visto e ti rimandiamo il link.',
			'Questo modulo prometteva prima una cosa più stretta: una sola email, al lancio. Le righe raccolte allora non sono state riscritte in silenzio per dire che hanno accettato di più, e riscrivere qui l’indirizzo non le cambia. A portarne una nella newsletter è il link alla newsletter nella email del lancio, se lo segui.'
		]
	},
	removal: {
		heading: 'Come farti cancellare',
		before: 'Scrivi a ',
		after:
			' con l’indirizzo con cui ti sei iscritto e cancelliamo la riga. Non c’è ancora un link di cancellazione automatica su questo sito: una email è tutto il processo, e rimuove indirizzo, consenso e stato di conferma insieme, perché sono la stessa riga. I backup notturni del database ne tengono una copia per circa 14 giorni, poi sparisce anche da lì.'
	},
	cookie: {
		heading: 'L’unico cookie',
		before: 'Questo sito mette un cookie solo se premi il pulsante del tema chiaro o scuro: ',
		name: 'canonry_theme',
		after: ' ricorda la scelta per un anno. Non ci sono cookie di statistiche né di pubblicità.'
	},
	models: {
		heading: 'I modelli di AI',
		paragraphs: [
			'Ogni richiesta a un modello passa da Vercel e chiede un fornitore che non usi il contenuto per addestrare modelli e non lo conservi. Un fornitore può tenere per un massimo di un giorno una copia temporanea del testo ripetuto, per non rileggerlo.',
			'Ad alcuni non si può chiedere di non conservarlo: DeepInfra, che indicizza il testo per la ricerca, e Voyage AI, che mette in ordine i risultati. Anche a loro chiediamo di non addestrarsi.',
			'Con una tua chiave decide il tuo accordo con quel fornitore.',
			'ElevenLabs, che crea i suoni, riceve direttamente da noi la descrizione del suono e la conserva secondo le sue condizioni. A Replicate non inviamo più niente.',
			'Le conversazioni con il Loremaster di un mondo si aprono dal loro nome, sopra il campo o alla pagina del mondo che le raccoglie: lì le cerchi, le rinomini e le elimini. Il nome che dai a una conversazione è conservato con lei e cancellato con lei.'
		]
	},
	product: {
		before:
			'È tutto quello che questo sito ti chiede. Per account, contenuto delle campagne e provider AI c’è ',
		link: 'la pagina privacy del prodotto',
		after: ': copre quello che succede dopo che hai un account.'
	}
};

export const PRIVACY: Record<Locale, typeof en> = { en, it };
