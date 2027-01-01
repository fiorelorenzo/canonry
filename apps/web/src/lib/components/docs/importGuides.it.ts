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
		summary: 'Uno zip del vault; i wikilink diventano legami',
		sections: [
			{
				heading: 'Cosa caricare',
				blocks: [
					p(
						'Uno zip della cartella del vault, quella che contiene la cartella .obsidian. Non serve esportare niente.'
					)
				]
			},
			{
				heading: 'Come lo riconosce',
				blocks: [
					p(
						'Dalla cartella .obsidian. Canonry mostra quante note ha contato e chiede di confermare Obsidian. Senza, uno zip di soli file Markdown viene comunque proposto come Obsidian; se dici di no scegli un altro formato.'
					)
				]
			},
			{
				heading: 'Cosa legge',
				blocks: [
					p(
						'Ogni [[wikilink]] diventa un legame proposto, compresi alias, collegamenti a titoli e blocchi e inserimenti. I campi Dataview scritti come Chiave:: valore sono letti come fatti.'
					)
				]
			}
		]
	},
	{
		slug: 'kanka',
		label: 'Kanka',
		summary: 'Export della campagna, anche gratis, una volta al giorno',
		sections: [
			{
				heading: 'Cosa caricare',
				blocks: [
					p(
						'L’export della campagna dal tuo account Kanka: apri la campagna, avvia l’export e scarica lo zip. Le immagini sono incluse. Il piano gratuito ne consente uno al giorno.'
					)
				]
			},
			{
				heading: 'Perché non l’API',
				blocks: [
					p(
						'I termini di Kanka limitano l’uso commerciale dell’API per tuo conto, quindi Canonry legge l’export che scarichi tu.'
					)
				]
			},
			{
				heading: 'Come lo riconosce',
				blocks: [p('Canonry riconosce un export Kanka e chiede conferma prima di leggerlo.')]
			},
			{
				heading: 'Cosa controllare a mano',
				blocks: [
					p(
						'Ciò che Kanka nasconde ai giocatori resta nascosto, con un’eccezione: l’export non dice quali appartenenze a una famiglia sono private, quindi i giocatori le vedono. Gli export recenti segnano morto, distrutto e simili con numeri di stato non spiegati, che non vengono letti.'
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
				heading: 'Cosa caricare',
				blocks: [p('Lo zip del Full World Export, che World Anvil dà ai membri di una gilda.')]
			},
			{
				heading: 'Se sei sul piano gratuito',
				blocks: [
					warn(
						'Gli account World Anvil gratuiti non hanno un export completo: serve l’iscrizione a una gilda, e l’API richiede l’abbonamento Grandmaster e una chiave approvata a mano. Esporta quello che puoi in PDF o DOCX e importalo.'
					)
				]
			},
			{
				heading: 'Come lo riconosce',
				blocks: [
					p(
						'I modelli degli articoli (persona, insediamento, organizzazione, oggetto e così via) diventano tipi di voce, i titoli sezioni e i collegamenti tra articoli legami proposti.'
					)
				]
			}
		]
	},
	{
		slug: 'onenote',
		label: 'OneNote',
		summary: 'Un blocco appunti o una sezione nel formato di OneNote, dall’app desktop',
		sections: [
			{
				heading: 'Cosa caricare',
				blocks: [
					p(
						'Nell’app desktop di OneNote usa File > Esporta (File > Export): salva una sezione come Sezione di OneNote (.one) o un blocco appunti come Pacchetto di OneNote (.onepkg). Carica il file, anche in uno zip. Solo questo export conserva la posizione delle pagine, così le pagine secondarie restano tali.'
					),
					warn(
						'File > Esporta è nell’app desktop di Microsoft 365 (OneNote 2016). L’app OneNote più nuova di Windows esporta solo in PDF: con quella esporta una sezione alla volta come indicato sotto. OneNote sul web esporta in .onepkg solo per account Microsoft personali.'
					),
					p(
						'Altrimenti esporta una sezione alla volta come Pagina Web in file unico (.mht) e carica ogni file, anche in uno zip. Ogni pagina diventa una voce, ma la gerarchia si perde.'
					),
					warn(
						'Se esporti un intero blocco appunti come .mht, PDF o DOCX, OneNote lascia fuori delle pagine dal file, e niente dice quali. Esporta una sezione alla volta. L’export .onepkg non ha questo problema.'
					),
					p(
						'Una cartella di pagine esportate una per una conserva la stessa gerarchia del .one. OneNote non ha una voce di menu: serve uno script come meichthys/onenote-html-export. Comprimi la cartella in uno zip e carica quello.'
					),
					p(
						'Come ultima scelta, stampa una sezione alla volta in PDF o esportala in DOCX. Diventa un unico documento e le pagine secondarie diventano titoli. Canonry ti avvisa se un PDF è stampato da OneNote o copre più di una sezione.'
					),
					p(
						'Il formato XPS (.xps) è rifiutato prima che l’importazione parta, anche se rinominato. Usa il PDF.'
					)
				]
			},
			{
				heading: 'Come lo riconosce',
				blocks: [
					p(
						'Da una pagina esportata da OneNote, o da un albero di pagine HTML con cartelle di allegati chiamate come la pagina più _files. Canonry mostra quante pagine ha contato e chiede conferma.'
					)
				]
			},
			{
				heading: 'Cosa legge',
				blocks: [
					p(
						'Ogni pagina diventa una voce con il suo titolo. I collegamenti ad altre pagine esportate diventano legami proposti e le immagini restano nella loro voce.'
					),
					p(
						'In un albero di pagine, una pagina in una cartella col nome di un’altra viene proposta come sua pagina secondaria, con la cartella come prova.'
					)
				]
			},
			{
				heading: 'Limiti da conoscere',
				blocks: [
					warn(
						'Un export .mht non ha gerarchia: niente nomi di sezione né pagine secondarie. Per conservarli usa .one o .onepkg.'
					),
					warn(
						'Un file .mht non dice se contiene una sezione o un intero blocco appunti, quindi esporta una sezione alla volta. I .one e .onepkg nominano le loro sezioni.'
					),
					warn(
						'L’app OneNote più nuova di Windows non ha File > Esporta, solo il PDF. Puoi installare accanto l’app desktop classica: apre gli stessi blocchi appunti.'
					),
					warn(
						'OneNote su Mac esporta solo la pagina che stai guardando. Sincronizza il blocco appunti ed esportalo da Windows o da OneNote sul web, oppure esporta in PDF pagina per pagina.'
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
				heading: 'Cosa caricare',
				blocks: [p('Qualsiasi PDF. Tutto ciò che si può stampare in PDF si può importare così.')]
			},
			{
				heading: 'Come viene letto',
				blocks: [
					p(
						'Il testo è letto come testo. Una pagina scansionata va come immagine al fornitore di IA, che la legge. Non c’è un servizio OCR separato.'
					)
				]
			}
		]
	},
	{
		slug: 'docx',
		label: 'DOCX',
		summary: 'Documento Word: resta la struttura, si perde lo stile',
		sections: [
			{ heading: 'Cosa caricare', blocks: [p('Un documento Word (.docx).')] },
			{
				heading: 'Cosa resta',
				blocks: [p('Titoli, paragrafi ed elenchi. Font, colori e impaginazione si perdono.')]
			}
		]
	},
	{
		slug: 'generic',
		label: 'Altro',
		summary: 'Altri file',
		sections: [
			{
				heading: 'Cosa caricare',
				blocks: [
					p(
						'Un file, o uno zip di una cartella di file misti. Se Canonry non riconosce la fonte, li legge come file qualsiasi.'
					),
					p(
						'Canonry legge un file dal contenuto, non dall’estensione. Se la finestra non te lo lascia scegliere, mostra tutti i file o comprimilo in uno zip.'
					)
				]
			},
			{
				heading: 'Cosa conta come documento',
				blocks: [
					p(
						'Ogni file leggibile come testo è un documento, con il suo costo nella stima: testo, Markdown, HTML, RTF, CSV, JSON, PDF e Word.'
					),
					p(
						'Vengono saltati audio, video, archivi e altri file non testuali; file e cartelle che iniziano con un punto; file vuoti; PDF scansionati dentro una cartella. Carica un PDF scansionato da solo.'
					),
					warn('Se niente si legge come testo, Canonry lo dice prima che tu spenda.')
				]
			},
			{
				heading: 'Cosa aspettarsi',
				blocks: [
					p(
						'Canonry propone voci dal testo che trova. Un’immagine PNG, JPEG o WebP mostrata da un file va alla sua voce quando la accetti; il risultato nomina ogni immagine non tenuta. HTML, RTF e CSV sono letti così come sono, marcatori compresi.'
					),
					p(
						'È più lento e meno preciso di una fonte nota. Se la tua è in elenco, segui la sua guida o sceglila nella schermata di conferma.'
					)
				]
			}
		]
	}
];
