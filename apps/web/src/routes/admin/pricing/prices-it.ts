/**
 * LOR-1725: the price table's labels and notes are rows of `operation_price`, written in English
 * by the migrations that add them. The staff page says them in Italian from here; an operation
 * with no entry yet shows the row's own words.
 */
export const PRICES_IT: Record<string, { label: string; note: string }> = {
	'ask.answer': {
		label: 'Risposta generata del Loremaster',
		note: 'Chiedere è gratis (LOR-2285), con un limite silenzioso per account.'
	},
	'ask.retrieval': {
		label: 'Ricerca dietro una risposta',
		note: 'Leggere è gratis: trovare le frasi di una risposta è una ricerca.'
	},
	'audio.layer': {
		label: 'Suono d’ambiente, per livello',
		note: 'Un pacchetto d’ambiente costa 12 crediti per ogni livello generato.'
	},
	'audio.layers_parse': {
		label: 'Scomposizione in livelli d’ambiente',
		note: 'Gratis per chi usa il prodotto: si paga solo la generazione di ogni livello. È una generazione perché un modello scrive qualcosa, anche se non è ciò che si addebita.'
	},
	'audio.listen': {
		label: 'Controllo di un suono creato',
		note: 'Gratis: il prodotto ascolta quello che ha creato, per scartare le parole, prima che lo senta qualcuno.'
	},
	'audio.oneshot': {
		label: 'Effetto creato sul nostro server (proposta)',
		note: 'Proposta, non ancora addebitata.'
	},
	'audio.bed': {
		label: 'Ambiente di un minuto creato sul nostro server (proposta)',
		note: 'Proposta, non ancora addebitata.'
	},
	'audio.music': {
		label: 'Musica a tre strati creata sul nostro server (proposta)',
		note: 'Proposta, non ancora addebitata.'
	},
	'audit.flag': {
		label: 'Segnalazione di una contraddizione',
		note: 'Gratis (LOR-2285): cercare contraddizioni in una modifica salvata è solo lettura.'
	},
	'entry.complete': {
		label: 'Voce redatta',
		note: '2 crediti, come una risposta generata: entrambe sono un passo intero.'
	},
	'image.picture': {
		label: 'Immagine, nuova o ritoccata',
		note: 'Un solo prezzo per ogni immagine e ogni ritocco: 3 crediti.'
	},
	'import.document': {
		label: 'Estrazione in importazione, per pagina',
		note: 'Una pagina importata. Un documento dell’esportazione (pagina, nota, articolo o file) ne conta una ogni 10.000 caratteri di testo, anche incompleti, e una pagina PDF senza testo ne vale 2.500. Le prime 200 di un account non si pagano.'
	},
	'import.match.embed': {
		label: 'Confronto in importazione',
		note: 'Leggere è gratis. Una nuova importazione deve distinguere un aggiornamento da un doppione prima di scrivere, confrontando nome e contesto con ciò che il mondo ha già.'
	},
	'index.embed': {
		label: 'Indicizzazione di una voce salvata',
		note: 'Leggere è gratis: senza indice non c’è ricerca, e farlo pagare sarebbe una tassa sul salvare.'
	},
	'index.wiki.embed': {
		label: 'Indicizzazione di una wiki a blocchi',
		note: 'Leggere è gratis, per lo stesso motivo di una singola voce salvata.'
	},
	'index.wiki.extract': {
		label: 'Metadati dei blocchi di una wiki',
		note: 'Leggere è gratis: una chiamata economica per blocco ne ricava riassunto, domande a cui risponde e parole chiave, registrata al costo reale.'
	},
	'media.similarity_check': {
		label: 'Controllo di un’immagine già fatta',
		note: 'Leggere è gratis: cercare un doppione prima di generare è ciò che evita di pagare due volte.'
	},
	'mention.suggest': {
		label: 'Suggerimento di menzione o legame',
		note: 'Leggere è gratis: legge il grafo che c’è e non redige nulla.'
	},
	'propagate.diff': {
		label: 'Modifica proposta, per voce',
		note: '1 credito per ogni modifica redatta.'
	},
	'propagate.plan': {
		label: 'Piano di propagazione',
		note: 'Gratis (LOR-2285): capire cosa tocca una modifica salvata è solo lettura.'
	},
	'reading.extract': {
		label: 'Lettura di una voce salvata',
		note: 'Leggere è gratis: non scrive prosa, solo il grafo dietro le frasi del GM.'
	},
	'search.rerank': {
		label: 'Riordino dei risultati di una ricerca',
		note: 'Fa parte della ricerca, e cercare nel proprio canone è gratis.'
	},
	'search.semantic': {
		label: 'Ricerca per significato',
		note: 'Leggere è gratis: far pagare la ricerca renderebbe caro cercare nel proprio canone.'
	},
	'session.recap': {
		label: 'Riassunto di una sessione registrata, per ora iniziata',
		note: 'Provvisorio, in attesa di una decisione (LOR-1322): 45 crediti l’ora con la trascrizione.'
	},
	'session.transcribe': {
		label: 'Trascrizione di una sessione registrata, per ora iniziata',
		note: 'Provvisorio, in attesa di una decisione (LOR-1322): 45 crediti l’ora con il riassunto.'
	},
	'warm.brief': {
		label: 'Scheda di scena pronta',
		note: '1 credito, una breve scheda calcolata in anticipo.'
	},
	'warm.npc_draft': {
		label: 'Bozza di PNG pronta',
		note: '1 credito, come la scheda di scena: è materiale preparato in anticipo.'
	}
};
