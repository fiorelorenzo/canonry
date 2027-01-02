/**
 * The home page's words. Every sentence states something the product does today: a sentence
 * the product does not back is left out rather than promised. The words of the example
 * world are with it, in `#lib/demo/world.ts`.
 */
import type { Locale } from '#lib/i18n.ts';

const en = {
	title: 'Canonry: the wiki of your game world',
	description:
		'Change one entry: Canonry shows you which others it may affect, drafts the changes you ask for and writes only the ones you accept.',

	/** Said on everything on this page that is made up to show the product. */
	example: 'Example',

	opening: {
		heading: 'Every choice has consequences',
		lead: 'Canonry is the wiki of your game world. Change one entry and it shows you which others it may affect.',
		mapLabel: 'An example world: its entries, joined by their links',
		question: 'What happens?',
		searching: 'Looking for the entries it touches…',
		found: (count: number) => `It touches ${count} entries`,
		draft: (n: number) => `Draft ${n} changes`,
		drafting: 'The Loremaster drafts the changes…',
		pause: 'Pause the movement',
		resume: 'Resume the movement',
		step: (at: number, of: number) => `${at} of ${of}`,
		was: 'Now',
		becomes: 'Proposed',
		accept: 'Accept',
		discard: 'Discard',
		nothingWritten: 'Nothing is written until you accept it.',
		updated: (count: number) =>
			count === 0
				? 'Nothing changed'
				: count === 1
					? '1 entry updated'
					: `${count} entries updated`,
		again: 'Change something else',
		linked: (name: string, count: number) =>
			count === 1 ? `${name}: 1 linked entry` : `${name}: ${count} linked entries`
	},

	import: {
		heading: 'Bring your notes',
		lead: 'Canonry reads your files and finds people, places and links. You confirm.',
		formatsLabel: 'What it reads',
		formats: ['Obsidian', 'Kanka', 'World Anvil', 'OneNote', 'PDF', 'Word'],
		found: 'entries found'
	},

	players: {
		heading: 'Players read what you reveal',
		you: 'You',
		them: 'Players',
		place: 'The Gilded Rat',
		sentences: [
			'An inn in the Lantern Quarter.',
			'Mother Sennah runs it.',
			'The ledger of debts is under the counter.'
		],
		secret: 'Sennah poisons those who do not pay.',
		reveal: 'Reveal',
		revealed: 'Revealed',
		secretLabel: 'Secret',
		sample: 'Valdoria Reach is a world of ours: you can read it without an account.'
	},

	table: {
		heading: 'At the table, you know who is where',
		lead: 'Six sessions of one campaign.',
		play: 'Play the sessions',
		pause: 'Pause',
		session: (number: number) => `Session ${number}`,
		mapLabel: 'The places of the example world and who is in them',
		whereHeading: 'Who is where'
	},

	ai: {
		heading: 'The AI switches off',
		lead: 'One switch for each world. The wiki, search, the table and the export stay.',
		switchLabel: 'AI'
	},

	price: {
		heading: 'Asking is free',
		lead: 'Reading, asking and saving cost nothing. Drafts, images, sounds and imports use credits.',
		perMonth: 'a month',
		credits: (count: string) => `${count} credits a month`,
		vat: 'Prices include VAT.',
		link: 'Plans and prices'
	},

	closing: {
		heading: 'What world will you make?'
	},

	signUp: 'Create your world'
};

const it: typeof en = {
	title: 'Canonry: la wiki del tuo mondo di gioco',
	description:
		'Cambi una voce: Canonry ti mostra quali altre può toccare, prepara le modifiche che chiedi e scrive solo quelle che accetti.',

	example: 'Esempio',

	opening: {
		heading: 'Ogni scelta ha conseguenze',
		lead: 'Canonry è la wiki del tuo mondo di gioco. Cambi una voce e ti mostra quali altre può toccare.',
		mapLabel: 'Un mondo di esempio: le sue voci, unite dai loro legami',
		question: 'Che cosa succede?',
		searching: 'Ricerca delle voci coinvolte…',
		found: (count: number) => `Tocca ${count} voci`,
		draft: (n: number) => `Prepara ${n} modifiche`,
		drafting: 'Il Loremaster prepara le modifiche…',
		pause: 'Ferma il movimento',
		resume: 'Riprendi il movimento',
		step: (at: number, of: number) => `${at} di ${of}`,
		was: 'Ora',
		becomes: 'Proposta',
		accept: 'Accetta',
		discard: 'Scarta',
		nothingWritten: 'Niente viene scritto finché non accetti.',
		updated: (count: number) =>
			count === 0
				? 'Niente è cambiato'
				: count === 1
					? '1 voce aggiornata'
					: `${count} voci aggiornate`,
		again: 'Cambia un’altra cosa',
		linked: (name: string, count: number) =>
			count === 1 ? `${name}: 1 voce legata` : `${name}: ${count} voci legate`
	},

	import: {
		heading: 'Porta i tuoi appunti',
		lead: 'Canonry legge i tuoi file e trova persone, luoghi e legami. Confermi tu.',
		formatsLabel: 'Che cosa legge',
		formats: ['Obsidian', 'Kanka', 'World Anvil', 'OneNote', 'PDF', 'Word'],
		found: 'voci trovate'
	},

	players: {
		heading: 'I giocatori leggono quello che riveli',
		you: 'Tu',
		them: 'Giocatori',
		place: 'Il Ratto Dorato',
		sentences: [
			'Una locanda nel quartiere della Lanterna.',
			'La tiene Madre Sennah.',
			'Il libro dei debiti sta sotto il bancone.'
		],
		secret: 'Sennah avvelena chi non paga.',
		reveal: 'Rivela',
		revealed: 'Rivelata',
		secretLabel: 'Segreto',
		sample: 'Valdoria Reach è un mondo nostro: si legge senza iscriversi.'
	},

	table: {
		heading: 'Al tavolo sai chi è dove',
		lead: 'Sei sessioni di una campagna.',
		play: 'Avvia le sessioni',
		pause: 'Metti in pausa',
		session: (number: number) => `Sessione ${number}`,
		mapLabel: 'I luoghi del mondo di esempio e chi c’è',
		whereHeading: 'Chi è dove'
	},

	ai: {
		heading: 'L’AI si spegne',
		lead: 'Un interruttore per ogni mondo. La wiki, la ricerca, il tavolo e l’esportazione restano.',
		switchLabel: 'AI'
	},

	price: {
		heading: 'Chiedere è gratis',
		lead: 'Leggere, chiedere e salvare non costa nulla. Bozze, immagini, suoni e importazioni usano crediti.',
		perMonth: 'al mese',
		credits: (count: string) => `${count} crediti al mese`,
		vat: 'I prezzi includono l’IVA.',
		link: 'Piani e prezzi'
	},

	closing: {
		heading: 'Che mondo vuoi creare?'
	},

	signUp: 'Crea il tuo mondo'
};

export type HomeCopy = typeof en;
export const HOME: Record<Locale, HomeCopy> = { en, it };
