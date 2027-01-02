<script lang="ts">
	import { RERANKER, SEARCH_HOST } from '#lib/ask/recipients.ts';
	import { resolve } from '$app/paths';
	/** LOR-1695: whether this deployment uses saved text keys. */
	let { ownTextKeys }: { ownTextKeys: boolean } = $props();
</script>

<!--
	The Italian of `routes/privacy/+page.svelte`, paragraph by paragraph and sentence by
	sentence: the same claims, none added and none left out. A change to what one promises is
	a change to both.
-->
<p>
	Canonry usa l’AI in alcuni punti: rispondere alle domande sul tuo canone, leggere quello che
	salvi, preparare aggiornamenti quando qualcosa cambia, generare immagini, generare suoni
	d’ambiente e leggere i tuoi file durante un’importazione. Questa pagina dice chiaramente quale
	azienda vede i contenuti della tua campagna per ciascuna di queste cose, che cosa non promettiamo
	ancora e che cosa a quei contenuti non succede mai. Risponde anche all’altra domanda di privacy
	che questo prodotto solleva, che non ha niente a che fare con un modello: che cosa il prodotto
	stesso mostra a persone che non sono te.
</p>

<h2>Chi risponde dei tuoi dati</h2>
<p>
	Rebase S.r.l., Via Podgora 11, 20122 Milano, P.IVA 14971460960, risponde, come titolare del
	trattamento, dei dati personali descritti in questa pagina. Scrivi a <a
		href="mailto:privacy@canonry.io"
	>
		privacy@canonry.io
	</a>.
</p>
<p>
	Il GDPR ti dà il diritto di vedere i dati che abbiamo su di te, correggerli, cancellarli e
	riceverne una copia, di opporti a come li usiamo e di revocare un consenso che hai dato: per farlo
	scrivi allo stesso indirizzo. Puoi anche presentare un reclamo all’autorità italiana, il Garante
	per la protezione dei dati personali (<a href="https://www.garanteprivacy.it" rel="external">
		garanteprivacy.it
	</a>).
</p>

<h2>Testo</h2>
<p>
	Ogni chiamata di testo, il Loremaster che risponde a una domanda, un diff di propagazione, una
	voce in bozza, la lettura di una voce che hai salvato, un documento letto durante un’importazione,
	esce attraverso
	<strong>Vercel AI Gateway</strong>, che la instrada al fornitore di modelli configurato per quel
	tipo di lavoro: oggi Google (Gemini) per leggere le voci che salvi e smistare, Anthropic (Claude)
	per leggere i documenti che importi, e OpenAI (GPT) per le risposte e le bozze, scelti lavoro per
	lavoro dal nostro database. Vercel è lo strato di instradamento che trasporta la richiesta e si
	occupa di log e conteggio dei costi; il fornitore del modello dall’altra parte è l’azienda che
	effettivamente legge ed elabora il tuo testo. Un modello economico legge quello che salvi e
	smista, un altro legge i documenti che importi, uno più forte scrive le risposte e le bozze e si
	occupa di ciò che un playbook di importazione segna come difficile, e un modello multimodale
	guarda una pagina solo quando una pagina va davvero guardata. Quell’instradamento può cambiare da
	un pannello di amministrazione senza un rilascio, quindi questa pagina nomina entrambi gli strati,
	il gateway e il fornitore a cui punta al momento, invece di fissare qui il nome di un’azienda:
	quale fornitore stia dietro a ogni tipo di chiamata è una riga nel nostro database, non una
	promessa fissata in questo paragrafo. Quella tabella la vede solo il nostro staff; l’app non
	mostra i nomi dei modelli.
</p>
<p>
	Con la scrittura accesa per un mondo, salvare una voce manda fuori del testo senza che tu chieda
	niente. La voce e le voci collegate vanno al modello economico, che ricava che cosa tocca la tua
	modifica e cerca che cosa non torna, e le frasi della voce che niente ha ancora letto vanno a lui
	per leggerne le relazioni e i fatti che affermano. Niente di questo cambia il testo di una voce.
	Con la scrittura spenta non viene mandato niente di tutto questo; la ricerca sì, come descritto
	più sotto.
</p>

<h2>Immagini</h2>
<p>
	Generare un’immagine manda il nome e il testo di quella voce, senza i passaggi nascosti, e lo
	stile del tuo mondo al modello di immagini di Meta, Muse Image 2, attraverso <strong>
		Vercel AI Gateway
	</strong>. La descrizione di un’immagine nuova va anche, attraverso il gateway, al fornitore che
	calcola i vettori di ricerca, per cercare un’immagine già creata. Il ritocco manda allo stesso
	modo l’immagine che hai scelto e le parole che hai scritto. Se il gateway dice che il modello di
	Meta non è disponibile, le stesse cose vanno invece a Seedream 5.5 di ByteDance; una richiesta che
	il modello di Meta rifiuta non viene mai mandata a un altro. Per i modelli di immagini chiediamo
	al gateway di usare solo fornitori che non addestrano su quello che ricevono. Vercel dichiara che
	il suo gateway non conserva richieste né risposte e non ci addestra sopra. Per quanto tempo Meta o
	ByteDance conservano quello che ricevono lo stabiliscono le loro condizioni.
</p>
<p>
	Un’immagine nasce privata per te: non finisce mai automaticamente nella wiki dei giocatori, resta
	segnata in modo visibile come generata, e la generazione di immagini si può spegnere del tutto per
	un mondo.
</p>

<h2>Suoni</h2>
<p>
	Il suono d’ambiente viene creato solo quando premi il suo pulsante nella schermata del tavolo. Il
	nome del luogo e il testo della sua voce, senza i segreti, vanno al modello di testo per scegliere
	i suoni, e una breve descrizione di ogni suono va direttamente a <strong>ElevenLabs</strong>, per
	la ragione che il gateway di Vercel non ha una strada per la generazione di suoni di ElevenLabs.
	Anche quella connessione passa dal nostro account, o dal tuo se hai salvato una chiave ElevenLabs.
	La stessa descrizione va anche, attraverso il gateway, al fornitore di embedding, per cercare un
	suono già creato: per descrizioni abbastanza simili viene riusato, quindi lo stesso luogo non
	significa per forza una nuova chiamata a ElevenLabs. Con la generazione spenta per un mondo non si
	creano suoni nuovi, e quelli che ha già si possono ancora riprodurre.
</p>

<h2>Assistenti collegati</h2>
<p>
	Un assistente AI che colleghi a Canonry tramite MCP vede solo i mondi e i permessi che spunti
	nella pagina di consenso. Quello che legge va al fornitore di quell’assistente, alle condizioni
	che tu hai con lui. Quando cerca nel tuo canone, la sua domanda viene trasformata in embedding, e
	la domanda e i passaggi trovati vengono messi in ordine, dagli stessi fornitori che servono le tue
	ricerche (vedi sotto). Può solo proporre. Tutto ciò che deposita aspetta nella tua coda di
	revisione, segnato con il nome dell’assistente, finché non lo accetti. Per ogni chiamata a uno
	strumento che fa, compresa una rifiutata come non valida, Canonry registra quale strumento, quale
	mondo se ne ha raggiunto uno, quando, quanto è durata e com’è finita, per limitare la velocità a
	cui una connessione può chiamare e per vedere come vengono usate le connessioni; il registro non
	contiene niente del testo che ha letto o inviato. Una chiamata respinta perché troppo ravvicinata
	lascia solo una riga nel log del server, e il collegamento o l’elenco degli strumenti non vengono
	registrati. Una registrazione viene cancellata 90 giorni dopo la chiamata; i backup notturni del
	database ne tengono una copia per altri 15 giorni circa.
</p>
<p>
	Gli assistenti collegati sono spenti in ogni mondo finché il suo proprietario non li accende nelle
	Impostazioni del mondo, in Assistenti collegati, e questo vale anche per gli assistenti collegati
	prima che l’interruttore esistesse. Finché è spento, ogni chiamata su quel mondo viene rifiutata.
	La stessa pagina elenca chi è collegato, con che cosa ciascuno può fare e quando ha chiamato
	l’ultima volta, e ne scollega uno. Spegnere e scollegare hanno effetto entrambi dalla richiesta
	successiva dell’assistente. Nessuno dei due si riprende quello che ha già letto. <a
		href={resolve('docs/assistants')}
	>
		Come collegare Claude o ChatGPT, e come fermarlo
	</a>.
</p>

<h2>Posta</h2>
<p>
	La reimpostazione di una password, la conferma di eliminazione di un account e in futuro una
	verifica dell’email, un invito a un mondo condiviso o un avviso di importazione terminata vengono
	inviati tramite <strong>Resend</strong>, sul nostro dominio verificato
	<code>canonry.io</code>. Resend vede l’indirizzo con cui ti registri e la posta che gli chiediamo
	di consegnare per nostro conto - mai i contenuti del tuo canone, che da questa connessione non
	passano affatto. La chiave che teniamo per Resend può solo inviare posta su quel dominio; non può
	leggere il tuo account, la tua casella o la posta di chiunque altro. Se un invio fallisce,
	registriamo che è fallito e te lo diciamo, invece di mostrare un messaggio che non è andato da
	nessuna parte.
</p>

<h2>Pagamenti</h2>
<p>
	Un piano a pagamento si compra da <strong>Stripe</strong>, con il nome Link, che è il venditore.
	Riceve l’indirizzo con cui ti registri e ciò che scrivi nella sua pagina: la carta, il nome, il
	paese di fatturazione e, per un’azienda, la partita IVA. Il numero della carta non lo vediamo mai.
	A Stripe non va nessun contenuto del tuo canone. Se chiedi a Link di cancellare i tuoi dati,
	finisce anche l’abbonamento.
</p>

<h2>Che cosa rende pubblico un profilo pubblico</h2>
<p>
	Puoi prendere un handle, e un handle ti dà una pagina all’indirizzo <code>/u/&lt;handle&gt;</code>
	che chiunque su internet può leggere senza un account. Quella pagina mostra tre cose e nessun’altra:
	il nome visualizzato del tuo account, l’handle stesso e i mondi che hai pubblicato, ciascuno con il
	collegamento alla propria wiki dei giocatori. Non mostra mai il tuo indirizzo email. Non mostra mai
	un mondo che hai scritto ma non pubblicato, né il nome né l’indirizzo. Per un mondo che elenca, mostra
	due conteggi che stanno già sulla pagina pubblica di quel mondo, quante voci un lettore può aprire e
	quando la più recente è diventata leggibile, e nient’altro.
</p>
<p>
	Niente ti chiede un handle. La registrazione non lo chiede, e nessuna schermata ti spinge a
	prenderne uno: finché non vai nelle impostazioni dell’account e non ne scegli uno, la pagina non
	esiste e a quell’indirizzo non c’è niente che qualcuno possa trovare. Togliere l’handle fa sparire
	di nuovo la pagina e libera l’indirizzo. Cambiarlo sposta la pagina, e niente reindirizza, quindi
	un handle che hai già condiviso smette di funzionare nel momento in cui lo cambi.
</p>
<p>
	Un mondo arriva su quella pagina nello stesso modo in cui arriva sulla wiki dei giocatori, e non
	c’è una seconda strada: le voci diventano pubbliche quando vengono rivelate al tavolo, una alla
	volta, da te. Non c’è un pulsante per pubblicare un mondo intero e non ci sarà, perché una pagina
	che un estraneo può leggere è esattamente la pagina su cui non deve mai comparire niente di non
	rivisto.
</p>

<h2>La lettura resta attiva quando la scrittura è spenta</h2>
<p>
	L’interruttore per mondo ferma la generazione: testo, immagini, suoni, proposte in bozza,
	preriscaldamento, qualsiasi cosa scriva un modello. Non ferma la lettura. La ricerca nel tuo
	canone e i suggerimenti di menzione continuano a funzionare con la scrittura spenta, perché niente
	di questo ti costa qualcosa e una wiki che non sa cercare dentro se stessa non è una buona wiki.
	Il costo onesto di quella scelta: la ricerca continua a mandare fuori le parti pertinenti del tuo
	canone per costruire e interrogare il suo indice, che la scrittura sia accesa o no. Spento spegne
	la generazione. Non significa che non esce niente.
</p>
<p>
	Lo nominiamo con precisione, perché è la parte di questa pagina che più probabilmente leggerà
	qualcuno che sta decidendo se affidarci una campagna: il modello di embedding è
	<strong>Qwen3-Embedding-4B</strong>, pesi aperti pubblicati da Alibaba con licenza Apache-2.0, e
	il gateway di Vercel al momento lo instrada verso <strong>{SEARCH_HOST}</strong>, che esegue il
	modello e quindi vede il testo che viene indicizzato. Alibaba pubblica i pesi; non li serve per
	noi e non vede niente. Abbiamo scelto un modello aperto al posto di quello proprietario con cui
	eravamo partiti per una ragione che riguarda anche te: siccome i pesi sono pubblici, lo stesso
	modello può essere eseguito da un’altra azienda, o da noi sul nostro hardware, senza rileggere il
	tuo canone per ricostruire l’indice. È questo che rende possibile lasciare un fornitore.
</p>
<p>
	Una seconda azienda ne vede una parte. Quando fai una domanda al Loremaster, o un assistente
	collegato fa una ricerca, ciò che è stato trovato viene messo in ordine prima di essere letto: la
	domanda (se prosegue una conversazione, insieme a quella che hai fatto prima) e fino a 48 passaggi
	trovati dalla ricerca vanno, attraverso il gateway di Vercel, al modello <strong>
		rerank-2.5
	</strong>
	di <strong>{RERANKER}</strong>, che li confronta con la domanda e non riceve il resto del tuo
	canone. La ricerca del tavolo fa lo stesso quando nessun nome corrisponde a ciò che scrivi: le
	parole che hai scritto e fino a 15 dei passaggi più vicini vanno lì, e vengono mostrate solo le
	voci e le pagine che rispondono. Le condizioni di Voyage permettono di addestrarsi su ciò che
	riceve, a meno che non venga rifiutato; il gateway dichiara che i suoi modelli non lo fanno, in
	base all’accordo di Vercel con loro, e noi lo chiediamo a ogni chiamata: se smettesse di essere
	vero, la chiamata fallirebbe invece di passare. Voyage non offre lì la conservazione a zero: non
	possiamo prometterti che il testo sia cancellato quando la richiesta si conclude.
</p>

<h2>Importazioni</h2>
<p>
	L’unica connessione in uscita di un’importazione è Vercel AI Gateway. Qualsiasi documento tu le
	consegni, da qualsiasi fonte, è letto da un modello scelto come per tutto il resto: oggi Claude
	Haiku di Anthropic per l’estrazione, un modello più forte per ciò che il playbook segna come
	difficile, multimodale solo dove una pagina scansionata va davvero guardata. Ogni richiesta che
	estrae da un documento sul nostro account rifiuta un fornitore che si addestrerebbe su quel
	documento. Niente nel processo di importazione parla direttamente con World Anvil, Kanka,
	ElevenLabs. Legge soltanto il file che hai esportato e gli hai consegnato tu.
</p>

<h2>Che cosa non facciamo</h2>
<p>
	Non eseguiamo importazioni o generazioni di produzione su un abbonamento consumer condiviso; una
	comodità del genere resta in sviluppo, mai per un lavoro vero. I nostri log non registrano mai che
	cosa c’era nei tuoi file, solo che una chiamata è avvenuta: quale lavoro, quale agente, quanti
	token. Mai il contenuto, mai una credenziale. Quello che ancora non facciamo è garantire che il
	fornitore del modello dietro a ogni chiamata che scrive testo non si addestri sui tuoi prompt: fra
	queste, lo chiedono solo quelle che estraggono da un documento importato - vedi qui sotto “La
	conservazione, detta onestamente” per che cosa sia esattamente quel vuoto e come si chiude.
</p>

<h2>La conservazione, detta onestamente</h2>
<p>
	Questo è l’unico punto in cui “non lo sappiamo ancora” ha cambiato forma invece di sparire. Quale
	fornitore e quale piano trasportano testo ed embedding ormai è deciso: Vercel AI Gateway, che
	instrada verso il fornitore di modelli nominato da un lavoro (vedi “Testo” sopra). Quindi la
	domanda aperta non è più chi, è quali protezioni attiviamo su quella connessione. Oggi chiedono di
	non addestrarsi la chiamata a Voyage che riordina e quelle che estraggono da un documento
	importato; per le altre chiamate che scrivono testo, per l’indice di ricerca e per gli embedding
	che confrontano ciò che un’importazione propone con le voci che hai già, non è attiva nessuna
	delle due protezioni.{#if ownTextKeys}
		&#32;Con una chiave tua, decide il tuo accordo con quel fornitore.{/if}
</p>
<p>
	Per quelle chiamate, Vercel AI Gateway offre due controlli che non abbiamo acceso: <strong>
		Zero Data Retention
	</strong>, che cancella un prompt e la sua risposta quando la richiesta si conclude e, come
	effetto collaterale, impedisce anche al fornitore di addestrarsi su di essi; e un’impostazione più
	stretta e gratuita di <strong>no-training</strong>, che ferma l’addestramento senza cancellare il
	log della richiesta. Attivare Zero Data Retention restringerebbe anche i fornitori di modelli che
	un lavoro può effettivamente raggiungere, perché un fornitore che non ha firmato le condizioni di
	Vercel a conservazione zero viene escluso in silenzio dall’instradamento, invece di comparire come
	scelta - quindi è un vero compromesso, non un miglioramento gratuito, e non sta a noi attivarlo in
	silenzio. Finché uno di quegli interruttori non è acceso, il presupposto onesto è quello che
	Vercel stessa dichiara per una richiesta non configurata: se la posizione di un fornitore
	sull’addestramento non è già coperta da uno di questi accordi, presumi che si addestri.
</p>
<p>
	Ciò che non è in discussione, a prescindere da quell’interruttore: le tue voci vivono nel nostro
	database sotto il tuo account, e ogni immagine o suono che generi o importi è un file sul nostro
	server, non un collegamento. Nel database c’è anche ogni domanda che fai al Loremaster e la
	risposta che dà, ora conservate automaticamente, raggruppate per conversazione, finché non le
	elimini - le conversazioni con il Loremaster di un mondo sono l’archivio, con la sua ricerca,
	nella pagina Conversazioni di quel mondo, all’indirizzo <code>/w/&lt;mondo&gt;/ask</code>, con un
	comando per eliminare ogni conversazione lì. È un appunto nel nostro database esattamente come una
	voce, mai inviato altrove se non attraverso la stessa chiamata al gateway che ha risposto alla
	domanda. ElevenLabs, chiamato direttamente per i suoni, sta del tutto fuori da questo controllo
	del gateway - per ora non abbiamo da lui una garanzia dichiarata di non addestramento, e questa
	pagina lo dirà chiaramente il giorno in cui ci sarà, invece di presumerla.
</p>

<h2>Usare la tua chiave</h2>
{#if ownTextKeys}
	<p>
		Dalle Impostazioni puoi salvare una tua chiave di OpenAI, Anthropic, Google, Groq, Mistral, xAI,
		Alibaba o ElevenLabs. Finché una chiave è attiva, il lavoro che mandiamo a quel fornitore per te
		(risposte, bozze, letture, controlli, importazioni e suoni) parte con quella: il testo passa da
		Vercel AI Gateway, che riceve la tua chiave a ogni richiesta e la inoltra, mentre i suoni vanno
		direttamente a ElevenLabs. Queste chiamate non consumano crediti, e il fornitore le riceve come
		richieste del tuo account, quindi sono le sue condizioni con te a decidere che cosa ne fa. Una
		chiave viene usata solo quando instradiamo un lavoro verso il suo fornitore (vedi “Testo” qui
		sopra): quella di un fornitore che oggi non usiamo resta inutilizzata.
	</p>
	<p>
		La chiave segue il tuo account. Quello che avvii nel mondo di qualcun altro parte con la tua
		chiave, e quello che un altro membro avvia nel tuo parte con la sua, se ne ha una, altrimenti
		con la nostra. Il lavoro che finisce dopo che hai lasciato la pagina, come la lettura di una
		voce che hai salvato o un’importazione, usa la chiave di chi l’ha avviato. L’indicizzazione e la
		ricerca nel tuo canone partono sempre con le nostre credenziali e non ti costano crediti, e così
		ogni lavoro mandato a un fornitore per cui non hai salvato una chiave.
	</p>
	<p>
		Se una chiamata sulla tua chiave non riesce, ti viene detto e non ti viene addebitata, e non
		scegliamo mai di eseguirla con la nostra al suo posto. Il gateway di Vercel può però riprovare
		una chiave di testo fallita con l’account di Canonry, presso lo stesso fornitore, e lo dice solo
		dopo. Per questo controlliamo ogni nuova chiave di testo con una piccola chiamata quando la
		salvi, e finché una chiamata su una chiave non è confermata ne mandiamo una alla volta e
		tratteniamo la risposta finché il gateway non dice quale chiave l’ha servita. Una chiave
		rifiutata, o che il gateway ha sostituito con la nostra, non viene più usata finché non la
		sostituisci o la provi, e tre chiamate così in un giorno mettono in pausa le tue chiavi di
		testo. Se il gateway non dice quale chiave ha servito una chiamata, non ricevi risposta, il tuo
		fornitore potrebbe averla fatturata e la chiave aspetta quindici minuti. In questi casi il tuo
		testo può essere arrivato al fornitore con il nostro account e non con il tuo, e l’eventuale
		costo è nostro. Una volta confermata la chiave, le risposte compaiono mentre vengono scritte,
		quindi una chiave che smette di funzionare può lasciarti arrivare le risposte già in corso prima
		che la fermiamo. Per i suoni non esiste un secondo tentativo di questo tipo. Una chiave
		Replicate salvata prima non viene più usata.
	</p>
	<p>
		Conserviamo la chiave cifrata e ne mostriamo solo gli ultimi quattro caratteri, insieme a se è
		attiva, a quando l’hai aggiunta, a quando è stata usata e confermata l’ultima volta e, dopo un
		errore, all’ora e allo stato HTTP. Conserviamo anche l’ora e il fornitore di ogni chiamata
		rifiutata, per contarle. La chiave non finisce mai nei nostri log né in un messaggio di errore.
		Eliminarla dalla pagina Chiavi API cancella la chiave e ciò che avevamo salvato su di lei; il
		conteggio delle chiamate rifiutate resta sul tuo account.
	</p>
{:else}
	<p>
		Dalle Impostazioni puoi salvare una tua chiave di OpenAI, Anthropic, Google, Groq, Mistral, xAI
		o Alibaba. Canonry non la usa ancora: ogni chiamata di testo parte ancora con le nostre
		credenziali e attinge alla tua quota, che la chiave sia attivata o no.
	</p>
	<p>
		Puoi salvare anche una chiave ElevenLabs, e quella viene usata: finché è attiva, i suoni che
		generiamo per te partono direttamente con quella, non consumano crediti e il fornitore li tratta
		secondo le sue condizioni con te. Se non funziona, la richiesta fallisce, ti viene detto e non
		ti viene addebitato nulla. Una chiave Replicate salvata prima non viene più usata.
	</p>
	<p>
		Una chiave salvata è conservata cifrata, se ne mostrano di nuovo solo gli ultimi quattro
		caratteri e puoi eliminarla.
	</p>
{/if}

<h2>Dove si va</h2>
<p>
	Vercel AI Gateway ed ElevenLabs sono l’assetto di oggi, non quello finale. Quando Spole uscirà,
	un’importazione potrà girare sulla tua macchina con il tuo agente invece che con il nostro:
	nessuna nostra credenziale nel giro, niente di tuo che lascia il tuo portatile per quel lavoro.
	Non è la promessa di una data. È la direzione in cui punta già ogni decisione sulle credenziali in
	questo prodotto.
</p>
