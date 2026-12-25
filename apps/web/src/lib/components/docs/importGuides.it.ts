/**
 * The Italian of `importGuides.ts`, section by section and sentence by sentence: the same
 * sources, in the same order, making the same claims. A change to one file is a change to
 * the other. The menus of OneNote are named as Italian Office names them, with the English
 * name beside them.
 */
import { p, warn, type ImportGuide } from './importGuides.ts';

export const IMPORT_GUIDES_IT: readonly ImportGuide[] = [
	{
		slug: 'obsidian',
		label: 'Obsidian',
		summary: 'Uno zip del tuo vault, con i wikilink letti come relazioni',
		sections: [
			{
				heading: 'Cosa consegnare a Canonry',
				blocks: [
					p(
						'Uno zip della cartella del tuo vault. Obsidian tiene già tutto in file semplici, ' +
							'quindi non c’è niente da esportare: comprimi la cartella che contiene la ' +
							'cartella .obsidian e caricala. Il riquadro accetta un file, non una cartella, ' +
							'ed è per questo che si passa dallo zip; la cartella .obsidian al suo interno è ' +
							'quello che Canonry cerca.'
					)
				]
			},
			{
				heading: 'Come lo riconosce',
				blocks: [
					p(
						'Canonry cerca una cartella .obsidian per distinguere il tuo vault da qualsiasi ' +
							'altra cartella di file di testo; se la trova, ti dice quante note ha contato ' +
							'prima di chiederti di confermare il playbook Obsidian. Se non c’è ma tutti i ' +
							'file caricati sono Markdown, pensa comunque a Obsidian, senza darlo per certo: ' +
							'se dici di no, in un caso o nell’altro, ti propone un elenco breve di altri ' +
							'playbook.'
					)
				]
			},
			{
				heading: 'Cosa legge',
				blocks: [
					p(
						'Ogni [[wikilink]] diventa una relazione candidata, il grafo di partenza e non ' +
							'un ornamento. Valgono anche gli alias, i collegamenti a titoli e blocchi e gli ' +
							'inserimenti. I campi inline di Dataview scritti come Chiave:: valore sono letti ' +
							'come fatti strutturati e non come semplice testo.'
					)
				]
			}
		]
	},
	{
		slug: 'kanka',
		label: 'Kanka',
		summary: 'Export della campagna, anche nel piano gratuito, una volta al giorno',
		sections: [
			{
				heading: 'Cosa consegnare a Canonry',
				blocks: [
					p(
						'L’export della campagna dal tuo account Kanka. Apri la campagna, avvia l’export ' +
							'e scarica il file zip che produce. Le immagini sono al suo interno, quindi ' +
							'non c’è altro da raccogliere a parte. L’export è disponibile nel piano gratuito ' +
							'di Kanka, una volta al giorno.'
					)
				]
			},
			{
				heading: 'Perché non l’API',
				blocks: [
					p(
						'L’API di Kanka è pulita e ben documentata, ma i suoi termini limitano l’uso ' +
							'commerciale per conto di un cliente, e un prodotto a pagamento che la chiama ' +
							'per te sul tuo account è esattamente ciò che viene limitato. Usare l’export che ' +
							'già scarichi dal tuo account evita del tutto la questione, e rende questa fonte ' +
							'uguale a tutte le altre: un file tuo, che ci consegni.'
					)
				]
			},
			{
				heading: 'Come lo riconosce',
				blocks: [
					p(
						'Canonry distingue un export di Kanka dagli altri JSON per la sua forma, e chiede ' +
							'conferma del playbook Kanka prima di eseguirlo, come per ogni altra fonte.'
					)
				]
			},
			{
				heading: 'Cosa controllare a mano',
				blocks: [
					p(
						'Ciò che Kanka nasconde ai giocatori resta nascosto in Canonry, con un’eccezione: ' +
							'l’export non dice quali appartenenze a una famiglia sono private, che quindi ' +
							'arrivano come legami visibili ai giocatori. Gli export più recenti segnano ' +
							'inoltre morto, distrutto e simili con un numero di stato che non spiegano, ' +
							'perciò non vengono letti.'
					)
				]
			}
		]
	},
	{
		slug: 'world-anvil',
		label: 'World Anvil',
		summary: 'Full World Export, solo per i membri di una gilda',
		sections: [
			{
				heading: 'Cosa consegnare a Canonry',
				blocks: [
					p(
						'Il Full World Export: uno zip strutturato di JSON e HTML che World Anvil produce ' +
							'per i membri di una gilda. Richiedi a World Anvil il Full World Export del tuo ' +
							'mondo e carica lo zip che ti dà. L’analisi, l’estrazione delle entità e ' +
							'l’inferenza delle relazioni le fa Canonry, dalla nostra parte, una volta che ce ' +
							'lo consegni.'
					)
				]
			},
			{
				heading: 'Se sei sul piano gratuito',
				blocks: [
					warn(
						'Per un account gratuito di World Anvil non esiste una via d’ingresso pulita, e ' +
							'non stiamo costruendo un ripiego. Il Full World Export richiede l’iscrizione a ' +
							'una gilda. L’API è un passo ancora più in là: un abbonamento Grandmaster, più ' +
							'una chiave dell’app concessa dopo una revisione umana, circa quindici giorni. ' +
							'Nessuna delle due porte è aperta sotto l’iscrizione a una gilda. Esporta quello ' +
							'che puoi in PDF o DOCX e portalo dentro con quelle guide, oppure usa Altro se ' +
							'nessuna delle due si adatta ai tuoi appunti.'
					)
				]
			},
			{
				heading: 'Come lo riconosce',
				blocks: [
					p(
						'Il modello di ogni articolo (persona, insediamento, organizzazione, oggetto e ' +
							'così via) diventa un tipo di entità; i titoli diventano sezioni; i ' +
							'collegamenti tra articoli diventano relazioni candidate.'
					)
				]
			}
		]
	},
	{
		slug: 'onenote',
		label: 'OneNote',
		summary: 'Il blocco appunti o una sezione nel formato di OneNote, dall’app desktop',
		sections: [
			{
				heading: 'Cosa consegnare a Canonry',
				blocks: [
					p(
						'Usa File > Esporta (File > Export) nell’app desktop di OneNote: scegli Sezione ' +
							'e salvala come Sezione di OneNote (.one), oppure scegli Blocco appunti e ' +
							'salvalo come Pacchetto di OneNote (.onepkg). Consegna a Canonry il file, da ' +
							'solo o compresso in uno zip. È il formato che OneNote stesso rilegge, ed è ' +
							'l’unico export che registra dove sta ogni pagina nel blocco appunti, così una ' +
							'pagina secondaria viene proposta come secondaria e non come una pagina in più.'
					),
					warn(
						'Quale OneNote hai decide se quel menu esiste. File > Esporta sta nell’app ' +
							'desktop, quella venduta con Microsoft 365 e nota come OneNote 2016, ed è da lì ' +
							'che vengono .one e .onepkg. L’app OneNote più nuova, fornita con Windows, ' +
							'quella che ha sostituito OneNote per Windows 10, esporta in PDF e in nient’altro. ' +
							'Se è quello il OneNote che hai, nessuna delle opzioni di questo paragrafo è nei ' +
							'tuoi menu e la strada da prendere è quella qui sotto, una sezione alla volta. ' +
							'Anche OneNote sul web può esportare un blocco appunti come .onepkg, ma solo per ' +
							'un account Microsoft o OneDrive personale, non per uno di lavoro, scuola o ' +
							'SharePoint.'
					),
					p(
						'In mancanza di questo, esporta una sezione alla volta come Pagina Web in file ' +
							'unico (.mht) dall’app desktop, e consegna a Canonry ogni file, da solo o ' +
							'compresso in uno zip. È l’export di OneNote stesso, non richiede altri ' +
							'strumenti, e ogni pagina al suo interno diventa una voce a sé e non un unico ' +
							'lungo documento. Quello che non porta con sé è la gerarchia.'
					),
					warn(
						'Se esporti un intero blocco appunti in una volta sola come .mht, PDF o DOCX, ' +
							'OneNote lascia fuori delle pagine dal file che scrive. Il file è ben formato, ' +
							'si importa senza un lamento, e le pagine che non ce l’hanno fatta semplicemente ' +
							'non ci sono per essere importate. Niente nel file dice quali fossero, quindi ' +
							'Canonry non può rimetterle né dirti cosa manca. Esportando una sezione alla ' +
							'volta non si perdono, ed è per questo che l’istruzione qui sopra è quella. Una ' +
							'sezione è anche l’unità adatta a un import: torna con una stima che puoi ' +
							'leggere prima di spendere qualcosa. L’export .onepkg è l’eccezione e non si ' +
							'comporta così, ed è per questo che è la prima cosa di questa pagina.'
					),
					p(
						'Un albero di cartelle con pagine esportate una per una, un file per pagina, ' +
							'porta la stessa gerarchia di .one e .onepkg e viene letto allo stesso modo. ' +
							'Esiste perché un tempo era l’unico modo di ottenerla, e OneNote non ha una voce ' +
							'di menu per farlo: produrlo significa eseguire uno script contro le chiamate di ' +
							'automazione GetHierarchy e Publish che l’app desktop espone, per esempio ' +
							'meichthys/onenote-html-export, uno strumento libero e open source fatto ' +
							'proprio per questo. Comprimi in uno zip la cartella che produce e carica ' +
							'quello, perché il riquadro accetta un file e non una cartella. Se File > ' +
							'Esporta è a tua disposizione, è meno lavoro per lo stesso risultato.'
					),
					p(
						'In mancanza di tutto questo, stampa una sezione alla volta in PDF, oppure ' +
							'esportala in DOCX, e consegna quello a Canonry. Viene letto con la guida del ' +
							'PDF o del DOCX, come qualsiasi altro PDF o DOCX, e perde la struttura propria ' +
							'del blocco appunti: tutte le pagine diventano un unico lungo documento e una ' +
							'pagina secondaria diventa solo un altro titolo. Anche qui l’ambito di un ' +
							'intero blocco appunti lascia fuori delle pagine. Canonry capisce che un PDF è ' +
							'uscito dalla stampante di OneNote, e capisce dai piè di pagina quando una ' +
							'stampa copre più di una sezione, quindi ti dice entrambe le cose nella ' +
							'schermata di conferma invece di lasciarti credere che sia arrivato tutto.'
					),
					p(
						'Una cosa che il menu di esportazione offre viene rifiutata, e rifiutata prima ' +
							'che l’import parta e non a metà, così non ci spendi nulla: XPS (.xps). È lo ' +
							'stesso blocco appunti stampato che sarebbe un PDF, e il PDF lo leggiamo già. ' +
							'Canonry capisce che cos’è un file dai suoi byte, non dal nome, quindi ' +
							'rinominarlo non lo fa passare.'
					)
				]
			},
			{
				heading: 'Come lo riconosce',
				blocks: [
					p(
						'Due cose, e ne basta una. Una pagina esportata da OneNote lo dice nella propria ' +
							'intestazione, e Canonry la legge, quindi un .mht o un albero di pagine viene ' +
							'riconosciuto qualunque altra cosa contenga. E un albero di pagine HTML in cui ' +
							'almeno una pagina ha accanto la propria cartella di allegati incorporati, con ' +
							'il nome della pagina seguito da _files, è la forma che solo un albero di pagine ' +
							'esportato produce. In entrambi i casi Canonry ti dice quante pagine ha contato ' +
							'prima di chiederti di confermare il playbook OneNote; se dici di no, ti propone ' +
							'un elenco breve di altri playbook.'
					)
				]
			},
			{
				heading: 'Cosa legge',
				blocks: [
					p(
						'Ogni pagina diventa una voce a sé, con il titolo della pagina come nome e solo ' +
							'il testo di quella pagina come contenuto. Ogni collegamento a un’altra pagina ' +
							'dello stesso export diventa una relazione candidata, e ogni immagine ' +
							'incorporata arriva come allegato dell’entità di quella pagina.'
					),
					p(
						'L’albero delle pagine porta una cosa in più: una pagina che sta in una cartella ' +
							'con il nome di un’altra pagina viene proposta come sua pagina secondaria, con ' +
							'l’albero delle cartelle come prova, perché l’ha prodotto l’export di OneNote e ' +
							'non qualcosa scritto nella pagina.'
					)
				]
			},
			{
				heading: 'Limiti da conoscere',
				blocks: [
					warn(
						'Un export .mht non porta nessuna gerarchia, e Canonry non ne inventa una. Un ' +
							'blocco appunti esportato così è le pagine delle sue sezioni una dopo l’altra, ' +
							'senza niente in mezzo: nessun nome di sezione, nessun confine, e niente che ' +
							'dica sotto quale pagina stava una pagina secondaria. Quindi ogni pagina arriva ' +
							'come voce a sé e nessuna viene proposta come secondaria. Se la struttura del ' +
							'tuo blocco appunti porta un significato che vuoi conservare, l’export che lo ' +
							'conserva è .one o .onepkg.'
					),
					warn(
						'Un .mht non dice nemmeno che cosa copre, quindi guardando il file Canonry non ' +
							'può distinguere una sezione da un intero blocco appunti, e la schermata di ' +
							'conferma lo dice invece di sceglierne una. Per questo l’istruzione è una ' +
							'sezione alla volta: è l’unico ambito di cui puoi essere sicuro che abbia ' +
							'tenuto tutto, e sei l’unico a sapere quale hai scelto. Un .one o un .onepkg ' +
							'nomina le proprie sezioni, quindi per loro la domanda non si pone.'
					),
					warn(
						'L’app OneNote più nuova, fornita con Windows, non ha affatto File > Esporta: il ' +
							'PDF è il suo unico export, ed è una stampa, quindi non porta nessuna gerarchia. ' +
							'L’app desktop classica si può installare accanto e apre gli stessi blocchi ' +
							'appunti, ed è la via più breve a un .one o a un .onepkg se l’app che hai non ne ' +
							'può produrre.'
					),
					warn(
						'Nemmeno OneNote su Mac ha File > Esporta, e il suo export copre solo la pagina ' +
							'che stai guardando, non l’intero blocco appunti. Se il tuo mondo vive in ' +
							'OneNote su un Mac, esportare in PDF pagina per pagina è l’unica possibilità ' +
							'che quell’app ti dà, e sincronizzare il blocco appunti ed esportarlo da un ' +
							'computer Windows o da OneNote sul web è il modo di ottenere qualcosa di meglio.'
					)
				]
			}
		]
	},
	{
		slug: 'pdf',
		label: 'PDF',
		summary: 'Qualsiasi PDF, le pagine scansionate lette come immagini',
		sections: [
			{
				heading: 'Cosa consegnare a Canonry',
				blocks: [
					p(
						'Qualsiasi file PDF, caricato direttamente. Se il tuo mondo vive in un posto che ' +
							'può stampare o esportare in PDF, è una via d’ingresso valida anche quando ' +
							'nient’altro in questo elenco va bene.'
					)
				]
			},
			{
				heading: 'Come viene letto',
				blocks: [
					p(
						'Il testo sulla pagina è letto come testo. Una pagina scansionata senza livello ' +
							'di testo viene resa come immagine, e il modello la guarda direttamente, la ' +
							'stessa pagina che vedrebbe una persona. In quel passaggio non c’è un servizio ' +
							'di OCR separato e non interviene nessuna terza parte.'
					)
				]
			}
		]
	},
	{
		slug: 'docx',
		label: 'DOCX',
		summary: 'Documento Word, la struttura resta, lo stile si perde',
		sections: [
			{
				heading: 'Cosa consegnare a Canonry',
				blocks: [p('Un documento Word (.docx), caricato direttamente.')]
			},
			{
				heading: 'Cosa resta',
				blocks: [
					p(
						'La struttura resta: titoli, paragrafi, elenchi. Lo stile visivo, i font, i ' +
							'colori, l’impaginazione a mano no, perché a Canonry interessa che cosa dice il ' +
							'documento, non che aspetto ha sulla pagina.'
					)
				]
			}
		]
	},
	{
		slug: 'generic',
		label: 'Altro',
		summary: 'Tutto il resto, letto dal playbook generico',
		sections: [
			{
				heading: 'Cosa consegnare a Canonry',
				blocks: [
					p(
						'Qualunque cosa il tuo strumento sappia esportare: un file, oppure uno zip di una ' +
							'cartella di file misti, annidati quanto vuoi. Se Canonry non riconosce la forma ' +
							'di quello che carichi come una delle fonti qui sopra, esegue automaticamente il ' +
							'playbook generico invece di fermarsi.'
					),
					p(
						'Il riquadro di caricamento suggerisce le estensioni che le guide chiedono, ed è ' +
							'un suggerimento e non una regola: Canonry capisce che cos’è un file dai suoi ' +
							'byte, quindi un file con un’estensione insolita o senza estensione viene ' +
							'comunque letto come testo se è quello che contiene. Se il tuo gestore di file ' +
							'non te lo lascia scegliere, passa la finestra a tutti i file, oppure ' +
							'comprimilo in uno zip.'
					)
				]
			},
			{
				heading: 'Cosa conta come documento',
				blocks: [
					p(
						'Ogni file che Canonry riesce a leggere come testo diventa un documento, con la ' +
							'sua riga nella stima e il suo costo: testo semplice, Markdown, HTML, RTF, CSV, ' +
							'JSON, e un PDF o un documento Word che sta nella cartella insieme al resto. Non ' +
							'c’è un elenco di estensioni ammesse, quindi un file a cui il tuo strumento ha ' +
							'dato un nome insolito, o nessuna estensione, conta comunque, purché il suo ' +
							'contenuto sia testo.'
					),
					p(
						'Quattro tipi di file vengono invece saltati, e il numero di documenti nella ' +
							'schermata della stima è il posto in cui lo vedi. Un’immagine, un file audio o ' +
							'video, un archivio, o qualsiasi altra cosa i cui byte non siano testo: passarli ' +
							'a un modello come se fossero testo è peggio che lasciarli fuori. Tutto ciò che ' +
							'è nascosto, cioè un file o una cartella il cui nome inizia con un punto, che è ' +
							'dove un’applicazione tiene la propria contabilità e non i tuoi appunti. Un file ' +
							'vuoto. E un PDF scansionato senza livello di testo, perché in una cartella ' +
							'mista non c’è niente da leggerne: carica quel PDF da solo e Canonry lo ' +
							'riconosce come PDF, e guarda ogni pagina come un’immagine.'
					),
					warn(
						'Se niente di quello che carichi si legge come testo, Canonry lo dice prima che ' +
							'tu spenda qualcosa. Il passaggio della stima rifiuta con “Questo playbook non ' +
							'ha riconosciuto nessun documento nel file caricato” invece di avviare un import ' +
							'che non proporrebbe nulla.'
					)
				]
			},
			{
				heading: 'Cosa aspettarsi',
				blocks: [
					p(
						'Il playbook generico legge quello che può e propone entità dal testo e dalle ' +
							'immagini che trova. Un’immagine non è mai un documento a sé, ma il playbook può ' +
							'salvarne una che trova richiamata da un documento che sta leggendo e allegarla ' +
							'a ciò che propone. HTML, RTF e CSV vengono passati come il loro stesso testo, ' +
							'marcatori e virgole compresi, invece di essere prima convertiti in qualcosa di ' +
							'più pulito.'
					),
					p(
						'È più lento e più approssimativo di un playbook costruito per una fonte, perché ' +
							'non presume una struttura particolare, ma è un risultato legittimo, non un ' +
							'ripiego andato male. Se la tua fonte è una di quelle nominate, usa piuttosto ' +
							'la sua guida: un playbook nominato ne capisce la struttura e ne ricava ' +
							'candidati migliori. Puoi anche scegliere tu un playbook nominato nella ' +
							'schermata di conferma quando Canonry ha indovinato generico e tu ne sai di più.'
					)
				]
			}
		]
	}
];
