/**
 * The home page's words. Every sentence states something the product does today: the drawing
 * approved for it is the source, and a sentence the product does not back is left out rather
 * than promised. The demo's own words are in `demo.ts`.
 */
import type { Locale } from '#lib/i18n.ts';

const en = {
	title: 'Canonry: a wiki with a copilot that never writes without you',
	description:
		'Change one entry and Canonry tells you which other entries that touches, drafts the updates you ask for, and waits for you to accept or throw them away, one by one.',

	hero: {
		heading: 'A copilot that never writes without you.',
		lead: 'Canonry is the wiki of your game world. Change one entry and it tells you which others that touches, drafts the updates you ask for and waits for you to accept each one or throw it away.',
		signUp: 'Create your account',
		sample: 'Read Valdoria Reach',
		note: 'The account is free. Valdoria Reach is a world of ours, published for its players: you can read it without signing up.'
	},

	rules: {
		heading: 'It only writes what you accept',
		lead: 'What the Loremaster writes arrives as a proposal, and none of it is canon until you accept it. What it reads in a sentence of yours is marked as read. There is no button that accepts everything.',
		solid: {
			name: 'Solid line',
			text: 'It is in the canon: you wrote it, you accepted it, or it was read from a sentence of yours.'
		},
		dashed: { name: 'Dashed', text: 'It is a proposal. It stays out until you decide.' },
		dotted: { name: 'Dotted', text: 'It follows from a rule, and you see the steps it rests on.' }
	},

	flag: {
		heading: 'What does not add up, it puts in front of you',
		first: 'Dismissed from the watch in the thaw after the Sable Winter.',
		firstFrom: 'from Aldric Vane',
		second: 'Captain Vane led the watch through the second frost, the winter after the thaw.',
		secondFrom: 'from Cairnmouth',
		badge: 'Two sentences in conflict',
		text: 'You see them together, quoted. Which of the two stands is your call.'
	},

	inout: {
		heading: 'Bring your notes in. Take them back out whenever you like.',
		haveHeading: 'What you already have',
		sources: [
			{ name: 'Obsidian', what: 'The zipped vault folder' },
			{ name: 'Kanka', what: 'The campaign export' },
			{ name: 'World Anvil', what: 'The Full World Export' },
			{ name: 'OneNote', what: 'The exported pages, an .mht or a PDF' },
			{ name: 'PDF, DOCX', what: 'The file as it is' },
			{ name: 'Other', what: 'A text file, or a zip of files' }
		],
		previewHeading: 'What you see before it starts',
		file: 'valdoria-reach.zip',
		detected: 'Detected: Obsidian',
		count: '214 documents.',
		shows: [
			'The format it recognised, which you can change',
			'How long it takes',
			'How many credits it costs'
		],
		start: 'Then you press “Start import”. Nothing runs before that click.',
		takeHeading: 'What you take with you',
		takeText:
			'One markdown file per entry, with its wikilinks, all in one zip. It opens in Obsidian or in any text editor.',
		takeLink: 'What is in the file'
	},

	players: {
		heading: 'Players see only what has surfaced at the table',
		lead: 'They have a wiki of their own, read only. Nothing reaches it unless you reveal it.',
		yours: 'as you see it',
		theirs: 'as they see it',
		sentences: ['An inn in the Lantern Quarter.', 'Mother Sennah runs it.'],
		secretLabel: 'Only you',
		secret: 'The ledger of debts is under the counter.',
		notRevealed: 'Not revealed',
		revealed: 'Revealed',
		reveal: 'Mark as revealed',
		undiscovered: 'Not discovered yet',
		link: 'Read Valdoria Reach as its players see it'
	},

	table: {
		heading: 'At the table it answers without making you wait',
		lead: 'You say where the players are and who is there is in front of you. You search for a name or a nickname. A note jotted on the fly becomes a proposal to review later: it does not enter the canon on its own.',
		npcNote:
			'“NPC here” drafts a character of the place. With the AI off it gives you an empty card to fill in.',
		place: 'The Gilded Rat',
		session: 'The players are here, session 7',
		whoLabel: 'Who is this?',
		whoPlaceholder: 'Type a name or an alias',
		people: [
			{ name: 'Mother Sennah', alias: 'the surgeon', what: 'runs the inn' },
			{ name: 'Aldric Vane', alias: 'the captain', what: 'drinks on credit' }
		],
		aka: (alias: string) => `alias: ${alias}`,
		found: (count: number) => (count === 1 ? '1 match' : `${count} matches`),
		nobody: 'No match.',
		actions: ['NPC here', 'New place', 'Note']
	},

	ai: {
		heading: 'Switch the AI off, the wiki stays',
		text: 'You switch it off world by world. Entries, relations, search, the players’ wiki and the export keep working.',
		onNote: 'With the AI on you also get drafts, proposals, images and Ask’s answers.',
		offNote: 'Drafts, proposals, images and Ask’s answers are now stopped.',
		switchLabel: 'Generation',
		onState: 'On',
		offState: 'The Loremaster sleeps'
	},

	language: {
		heading: 'Your language and the canon’s',
		text: 'Interface and Loremaster speak English or Italian. Each entry keeps the language you wrote it in, and names are not translated.',
		quote: 'Beve indisturbato perché la guardia è sua.',
		quoteLang: 'it',
		cite: 'The entry stays in Italian, the reason for the proposal is in English'
	},

	price: {
		heading: 'Reading is free, generating is paid',
		text: 'Reading and searching never draw on your quota. Saving with the AI on, drafts, answers, images and imports cost credits.',
		ceilingLabel: 'The free plan, each month',
		ceiling: '100 credits',
		link: 'Plans and prices'
	},

	closing: {
		heading: 'Start from your own world',
		lead: 'Or bring the notes you already have.',
		signUp: 'Create your account',
		sample: 'Read Valdoria Reach'
	}
};

const it: typeof en = {
	title: 'Canonry: una wiki con un copilota che non scrive mai senza di te',
	description:
		'Modifica una voce e Canonry ti dice quali altre voci ne risentono, prepara gli aggiornamenti che chiedi e aspetta che tu li accetti o li scarti, uno alla volta.',

	hero: {
		heading: 'Un copilota che non scrive mai senza di te.',
		lead: 'Canonry è la wiki del tuo mondo di gioco. Cambi una voce e ti dice quali altre ne risentono, prepara gli aggiornamenti che chiedi e aspetta che tu accetti o scarti ognuno.',
		signUp: 'Crea il tuo account',
		sample: 'Leggi Valdoria Reach',
		note: 'L’account è gratuito. Valdoria Reach è un mondo nostro, pubblicato per i suoi giocatori: si legge senza iscriversi.'
	},

	rules: {
		heading: 'Scrive solo quello che accetti',
		lead: 'Quello che il Loremaster scrive arriva come proposta, e niente di quel testo è canone finché non lo accetti. Quello che legge in una tua frase è segnato come letto. Non c’è un pulsante per accettare tutto.',
		solid: {
			name: 'Linea piena',
			text: 'È nel canone: l’hai scritto tu, l’hai accettato, o è stato letto in una tua frase.'
		},
		dashed: { name: 'Tratteggiata', text: 'È una proposta. Resta fuori finché non decidi.' },
		dotted: {
			name: 'Puntinata',
			text: 'È dedotta da una regola, e vedi i passaggi che la reggono.'
		}
	},

	flag: {
		heading: 'Quello che non torna te lo mette davanti',
		first: 'Congedato dalla guardia nel disgelo dopo il Sable Winter.',
		firstFrom: 'da Aldric Vane',
		second: 'Il capitano Vane guidò la guardia nella seconda gelata, l’inverno dopo il disgelo.',
		secondFrom: 'da Cairnmouth',
		badge: 'Due frasi in contrasto',
		text: 'Le vedi insieme, citate. Quale delle due vale lo decidi tu.'
	},

	inout: {
		heading: 'Porti dentro i tuoi appunti. Li riporti fuori quando vuoi.',
		haveHeading: 'Quello che hai già',
		sources: [
			{ name: 'Obsidian', what: 'Lo zip della cartella del vault' },
			{ name: 'Kanka', what: 'L’esportazione della campagna' },
			{ name: 'World Anvil', what: 'Il Full World Export' },
			{ name: 'OneNote', what: 'Le pagine esportate, un .mht o un PDF' },
			{ name: 'PDF, DOCX', what: 'Il file così com’è' },
			{ name: 'Altro', what: 'Un file di testo, o uno zip di file' }
		],
		previewHeading: 'Quello che vedi prima che parta',
		file: 'valdoria-reach.zip',
		detected: 'Rilevato: Obsidian',
		count: '214 documenti.',
		shows: [
			'Il formato riconosciuto, che puoi cambiare',
			'Quanto tempo serve',
			'Quanti crediti costa'
		],
		start: 'Poi premi “Avvia import”. Prima di quel clic non parte niente.',
		takeHeading: 'Quello che porti via',
		takeText:
			'Un file markdown per voce, con i wikilink, tutto in uno zip. Si apre in Obsidian o in qualsiasi editor di testo.',
		takeLink: 'Cosa contiene il file'
	},

	players: {
		heading: 'I giocatori vedono solo quello che è emerso al tavolo',
		lead: 'Hanno una loro wiki, di sola lettura. Niente ci arriva se non lo riveli tu.',
		yours: 'come la vedi tu',
		theirs: 'come la vedono loro',
		sentences: ['Una locanda nel quartiere della Lanterna.', 'La tiene Mother Sennah.'],
		secretLabel: 'Solo tu',
		secret: 'Sotto il bancone c’è il registro dei debiti.',
		notRevealed: 'Non rivelata',
		revealed: 'Rivelata',
		reveal: 'Segna come rivelata',
		undiscovered: 'Non ancora scoperta',
		link: 'Leggi Valdoria Reach come la vedono i suoi giocatori'
	},

	table: {
		heading: 'Al tavolo risponde senza aspettare',
		lead: 'Dici dove sono i giocatori e hai davanti chi c’è. Cerchi un nome o un soprannome. Una nota presa al volo diventa una proposta da rivedere dopo: nel canone non entra da sola.',
		npcNote:
			'“PNG qui” prepara la bozza di un personaggio del posto. Con l’AI spenta ti dà una scheda vuota da compilare.',
		place: 'The Gilded Rat',
		session: 'I giocatori sono qui, sessione 7',
		whoLabel: 'Chi è?',
		whoPlaceholder: 'Scrivi un nome o un alias',
		people: [
			{ name: 'Mother Sennah', alias: 'la chirurga', what: 'tiene la locanda' },
			{ name: 'Aldric Vane', alias: 'il capitano', what: 'beve a credito' }
		],
		aka: (alias: string) => `alias: ${alias}`,
		found: (count: number) => (count === 1 ? '1 risultato' : `${count} risultati`),
		nobody: 'Nessuna corrispondenza.',
		actions: ['PNG qui', 'Nuovo luogo', 'Nota']
	},

	ai: {
		heading: 'L’AI si spegne, la wiki resta',
		text: 'La spegni mondo per mondo. Voci, relazioni, ricerca, wiki dei giocatori ed esportazione continuano.',
		onNote: 'Con l’AI accesa hai anche bozze, proposte, immagini e le risposte di Chiedi.',
		offNote: 'Ora bozze, proposte, immagini e le risposte di Chiedi sono ferme.',
		switchLabel: 'Generazione',
		onState: 'Accesa',
		offState: 'Il Loremaster dorme'
	},

	language: {
		heading: 'La tua lingua e quella del canone',
		text: 'Interfaccia e Loremaster parlano italiano o inglese. Ogni voce tiene la lingua in cui l’hai scritta, e i nomi non si traducono.',
		quote: 'He drinks unbothered because the watch is his.',
		quoteLang: 'en',
		cite: 'La voce resta in inglese, il motivo della proposta è in italiano'
	},

	price: {
		heading: 'Leggere è gratis, generare si paga',
		text: 'Leggere e cercare non toccano mai la tua quota. Salvare con l’AI accesa, bozze, risposte, immagini e importazioni costano crediti.',
		ceilingLabel: 'Il piano gratuito, ogni mese',
		ceiling: '100 crediti',
		link: 'Piani e prezzi'
	},

	closing: {
		heading: 'Comincia dal tuo mondo',
		lead: 'O porta gli appunti che hai già.',
		signUp: 'Crea il tuo account',
		sample: 'Leggi Valdoria Reach'
	}
};

export type HomeCopy = typeof en;
export const HOME: Record<Locale, HomeCopy> = { en, it };
