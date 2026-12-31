import { RELATION_TYPE_CATALOGUE } from '@canonry/lang';
import { numberFormat, pluralRules } from './intl.js';
import type { Messages } from './messages.js';
import { capitalized, withArticle } from './italian.js';

// Written thinking in Italian, not translated word-for-word from en.ts (issue #121's own
// rule, honoured here even though the sweep itself is that issue's job): plain, specific
// copy, the product's own voice, not English syntax wearing Italian words.
// Condivisa fra le cinque etichette dei chip di `proposals.rejectChips` e
// `proposals.diffCard.rejectReasonLabel` (che ripropone il motivo salvato): l'oggetto
// letterale qui sotto non può riferirsi alle proprietà dei propri fratelli mentre è
// ancora in costruzione, quindi questa mappa vive fuori da esso.
const PROPOSAL_REJECT_REASON_LABELS_IT: Record<string, string> = {
	wrong: 'Sbagliata',
	'already true': 'Già vero',
	'not canon yet': 'Non ancora canone',
	'too much': 'Troppo',
	prose: 'Prosa'
};

// #196 (decisione L1) / #197: le dieci chiavi del catalogo di serie (#195, fisse,
// superficie API dal giorno del rilascio), ciascuna mappata sulla coppia da mostrare.
// Di proprietà di `packages/lang/src/relation-catalogue.ts`, non duplicata qui - il
// resolver (`resolveRelationType`, #197) ha bisogno delle stesse identiche stringhe per
// far corrispondere un'etichetta proposta in qualunque lingua, quindi esiste un solo
// letterale per lingua, non due. Un tipo proprio di un universo non ha una voce qui, di
// proposito - vedi il commento su `Messages.relationTypeLabel`.
const RELATION_TYPE_CATALOGUE_IT = RELATION_TYPE_CATALOGUE.it;

/** "2 frasi, 1 legame", leaving out what there is none of. */
function revealedThings(sentences: number, links: number, facts: number, headings: number): string {
	return [
		headings && `${headings} ${headings === 1 ? 'titolo' : 'titoli'}`,
		sentences && `${sentences} ${sentences === 1 ? 'frase' : 'frasi'}`,
		links && `${links} ${links === 1 ? 'legame' : 'legami'}`,
		facts && `${facts} ${facts === 1 ? 'fatto' : 'fatti'}`
	]
		.filter(Boolean)
		.join(', ');
}

export const it: Messages = {
	relationTypeLabel: (key) => RELATION_TYPE_CATALOGUE_IT[key],
	controls: {
		search: 'Cerca',
		noMatch: 'Nessun risultato',
		apply: 'Applica',
		modelRunning: {
			elapsed: (seconds) => `${seconds}s`,
			slow: 'Una stesura lunga può richiedere un minuto.'
		}
	},
	loremaster: {
		idle: 'Pronto.',
		listening: 'Ti ascolto.',
		reading: 'Sto leggendo il tuo canone.',
		readingSave: 'Sto leggendo cosa tocca il tuo salvataggio.',
		drafting: 'Sto scrivendo.',
		waiting: (count) => (count === 1 ? 'Una proposta in attesa.' : 'Proposte in attesa.'),
		done: 'Proposta accettata.',
		sorry: 'La richiesta non è riuscita.',
		asleep: 'In questo mondo la generazione è spenta.',
		table: 'Sto scrivendo per il tavolo.'
	},
	shell: {
		skipToContent: 'Vai al contenuto',
		routeLoading: 'Carico la pagina',
		signIn: 'Accedi',
		signOut: 'Esci',
		signingOut: 'Uscita in corso…',
		tagline:
			'Una wiki per il tuo mondo di gioco, dove un copilota IA lavora in ogni fase e non scrive mai nulla che tu non abbia accettato.',
		sidebar: {
			accountNavAriaLabel: 'Navigazione account',
			accountNav: {
				universes: 'Universi',
				account: 'Account',
				docs: 'Documentazione'
			},
			setupWarning: (count) =>
				count === 1
					? "Manca ancora un'impostazione da completare"
					: `Mancano ancora ${count} impostazioni da completare`
		},
		rail: {
			search: 'Cerca o crea',
			collapse: 'Riduci la barra',
			expand: 'Apri la barra'
		},
		quota: {
			includedHeading: 'Quota inclusa',
			// Issue #201: "Preparazione al tavolo" è l'etichetta, non la chiave -
			// `warm_budget_credits`, `warm_budget_spent`, `spendWarmBudget` e
			// `warmBudgetRemaining` mantengono il loro nome ovunque nel codice.
			warmHeading: 'Preparazione al tavolo',
			// Stesso idioma di `settings.billing.creditsCount`: cifre raggruppate,
			// nessun credito frazionario mostrato - lo stesso numero che quella
			// pagina mostra (`subscriptionCredits`/`warmBudgetRemaining`), formattato
			// allo stesso modo.
			ratio: (remaining, total) => {
				const fmt = numberFormat('it', { maximumFractionDigits: 0, useGrouping: 'always' });
				return `${fmt.format(remaining)} / ${fmt.format(total)}`;
			},
			includedPopoverBody:
				"Paga le voci redatte, i piani di propagazione e i diff, le risposte di Ask, le immagini e l'estrazione di un'importazione. Leggere è gratis: la ricerca, i suggerimenti di menzione e il recupero dietro un Ask non toccano mai questa barra.",
			warmPopoverBody:
				"Le bozze che Canonry prepara prima di una sessione, così la modalità tavolo risponde all'istante. Canonry la spende da sé, senza che nessuno la richieda: per questo ha un limite proprio e non intacca mai la quota inclusa.",
			nearlySpent: (heading, ratio) => `${heading}: quasi finita, restano ${ratio}`
		},
		door: {
			createAccount: 'Crea un account',
			exportNote:
				'Markdown in entrata, markdown in uscita. Il tuo canone si esporta come file semplici su qualunque piano.'
		},
		accountMenu: {
			account: 'Account',
			language: 'Lingua',
			appearance: 'Aspetto',
			modelKeys: 'Chiavi modello',
			planAndCredits: 'Piano e crediti',
			export: 'Esportazione'
		},
		// Issue #148 (I10 = B): il selettore del drawer nella barra superiore del
		// telefono, l'icona della palette e l'avatar dell'account, più la barra di
		// tab in basso in stile E4 che la modalità universo riceve sotto `md`.
		// "Entries"/"Proposals" si leggono da `universe.nav` nel punto di chiamata,
		// non ripetuti qui.
		phoneNav: {
			openNavLabel: 'Navigazione e account',
			openNavDescription: 'Gli altri luoghi, il cambio di mondo e il tuo account.',
			closeNavLabel: 'Chiudi',
			paletteTriggerLabel: 'Apri la palette dei comandi',
			askLabel: 'Chiedi al Loremaster',
			tabsAriaLabel: 'Sezioni principali',
			decide: 'Decidi',
			write: 'Scrivi una voce',
			more: 'Altro',
			worldSettings: 'Impostazioni del mondo'
		},
		palette: {
			dialogTitle: 'Palette dei comandi',
			dialogDescription: 'Vai a una voce, esegui un comando o fai una domanda.',
			closeLabel: 'Chiudi la palette dei comandi',
			placeholder: 'Vai a una voce, esegui un comando o fai una domanda…',
			askPlaceholder: 'Chiedi di questo universo…',
			sendLabel: 'Invia',
			entriesHeading: 'Voci',
			noEntryMatches: (query) => `Nessuna voce corrisponde a "${query}".`,
			loadingMessage: 'Ricerca in corso…',
			akaHint: (alias) => `alias ${alias}`,
			universesHeading: 'Universi',
			noUniverseMatches: (query) => `Nessun universo corrisponde a "${query}".`,
			actionsHeading: 'Azioni',
			emptyMessage: 'Nulla qui. Prova un altro nome, un\u2019azione o una domanda diversa.',
			accountSettingsAction: 'Account',
			footerMove: 'Sposta',
			footerOpen: 'Apri',
			footerClose: 'Chiudi',
			typedHeading: 'Con quello che hai scritto',
			createEntry: 'Crea la voce',
			askAbout: 'Chiedi al Loremaster di',
			askQuestion: 'Chiedi al Loremaster:',
			rulesHeading: 'Regole',
			goHeading: 'Vai a',
			close: 'Chiudi'
		},
		// Issue #285 (decisione O3): la cornice non porta il colore del copilota, quindi il
		// nome e il glifo sono le sole cose che dicono che questo è il copilota. "Loremaster"
		// è un nome di prodotto e resta invariato, come "Canonry".
		quickAsk: {
			name: 'Loremaster',
			openLabel: 'Apri il Loremaster',
			closeLabel: 'Chiudi il Loremaster',
			launcherHint: 'Chiedi cosa dice già il tuo canone.',
			context: (pageName) => `${withArticle('su', pageName)}`,
			disclosure:
				'A ogni domanda qui viene data una risposta, conservata automaticamente come una tua nota raggruppata in una conversazione: non entra a fare parte di una voce senza una proposta che accetti, i giocatori non la vedono, e resta finché non elimini la conversazione. ',
			disclosureLabel: 'Come vengono gestite le tue domande',
			openInAsk: 'Apri a tutta larghezza',
			// R6 (round tredici, #381): tre suggerimenti deterministici, mai da un modello.
			// `connects` legge il tipo di entità (sei valori), lo stesso schema a una
			// funzione per catalogo di `entityTypeLabel` più sotto, invece di una chiave
			// per tipo.
			suggestions: {
				entry: {
					summary: (entityName) => `Cosa sappiamo ${withArticle('su', entityName)}?`,
					connects: (entityType, entityName) => {
						const templates: Record<string, string> = {
							character: `Chi conosce ${entityName}?`,
							place: `Cosa è successo ${withArticle('a', entityName)}?`,
							faction: `Chi è alleato con ${entityName}?`,
							item: `Dove è comparso ${entityName}?`,
							event: `Chi c'era quando è successo ${entityName}?`,
							session: `Cosa è successo durante ${entityName}?`
						};
						return templates[entityType] ?? `Cosa si collega ${withArticle('a', entityName)}?`;
					},
					gaps: (entityName) => `Cosa manca ancora ${withArticle('su', entityName)}?`
				},
				world: {
					shape: 'Qual è la forma di questo mondo finora?',
					recent: 'Cosa è stato aggiunto di recente?',
					gaps: 'Dove sono le lacune?'
				},
				proposals: {
					pending: 'Cosa aspetta una revisione?',
					oldest: 'Qual è la proposta in attesa più vecchia?',
					conflicts: "C'è qualcosa che rischia di entrare in conflitto?"
				}
			}
		}
	},

	settings: {
		subNavAriaLabel: 'Sezioni delle impostazioni',
		heading: 'Account',
		subtitle: (email) => `Per ${email}, in tutti i mondi.`,
		sections: {
			profile: 'Profilo e accesso',
			delete: 'Elimina account',
			docs: 'Guida',
			privacy: 'Privacy'
		},

		appearance: {
			title: 'Aspetto',
			description:
				'Chiaro o scuro per tutto il prodotto, tranne il tavolo, che parte scuro e ha il suo interruttore. Non cambia la dimensione del testo, la densità o altro.',
			light: 'Chiaro',
			dark: 'Scuro',
			system: 'Segui il sistema',
			save: 'Salva',
			saving: 'Salvataggio…',
			error: 'Scegli chiaro, scuro o segui il sistema.'
		},

		language: {
			title: 'Lingua',
			description:
				"La lingua in cui l'interfaccia e il Loremaster ti parlano. È una preferenza legata al tuo account, quindi ti segue anche sul telefono al tavolo - non è la lingua in cui è scritto il tuo canone, che resta quella di ogni singola voce.",
			signInPrompt: 'Accedi per salvare una lingua preferita sul tuo account.',
			signInLink: 'Accedi',
			save: 'Salva',
			saved: 'Salvato.',
			error: 'Scegli una lingua dall\u2019elenco.',
			learnMorePrompt: 'Ti stai chiedendo cosa viene tradotto e cosa no?'
		},

		billing: {
			title: 'Fatturazione',
			description:
				'Quota inclusa con instradamento tra modelli economici e premium. Nessun credito opaco, e nessun piano qui è mai chiamato "illimitato": ogni piano indica un tetto reale.',
			signInPrompt: 'Accedi per vedere il tuo piano e il saldo.',
			signInLink: 'Accedi',
			preparation: {
				heading: 'Preparazione al tavolo',
				body: 'Quando dici dove si trova il gruppo, e ogni notte per una settimana dopo che ci avete giocato, Canonry scrive brevi sintesi del luogo e di chi gli sta vicino, e abbozza un personaggio lì. Paga la preparazione al tavolo, mai la quota inclusa, e si ferma quando la sua linea è esaurita.',
				on: 'La preparazione è attiva.',
				off: 'La preparazione è spenta. Niente viene scritto prima di giocare.',
				turnOn: 'Attiva la preparazione',
				turnOff: 'Spegni la preparazione',
				spentHeading: 'Speso questo mese',
				nothingSpent: 'Niente speso questo mese.',
				deletedWorld: 'Un mondo eliminato',
				credits: (count) => `${numberFormat('it').format(count)} crediti`
			},
			checkoutCancelled: 'Il pagamento è stato annullato - il tuo piano non è cambiato.',
			currentPlan: (planName) => `Piano attuale: ${planName}`,
			renews: (date) => `Si rinnova il ${date}`,
			noRenewalDate: 'Nessuna data di rinnovo registrata.',
			freeRenews: 'I crediti inclusi ripartono il primo di ogni mese.',
			purchased: 'Acquistato (non scade)',
			freeImports: {
				heading: 'Pagine importate gratis',
				note: (total) =>
					`Quelle che restano delle prime ${total} pagine che un account importa, senza crediti. Un documento lungo conta una pagina ogni 10.000 caratteri, e una pagina scansionata ne vale 2.500.`
			},
			notOnSale: 'Plus e Pro non sono ancora in vendita.',
			creditsCount: (count) => {
				const n = numberFormat('it', { maximumFractionDigits: 0, useGrouping: 'always' }).format(
					count
				);
				const form = pluralRules('it').select(Math.round(count));
				return form === 'one' ? `${n} credito` : `${n} crediti`;
			},
			plansHeading: 'Piani',
			planCeiling: (free, credits, tablePrep) => {
				const n = (value: number) => value.toLocaleString('it', { useGrouping: 'always' });
				return free
					? `${n(credits)} crediti inclusi ogni mese, più ${n(tablePrep)} a parte per la preparazione al tavolo. Leggere, cercare e trovare le frasi di una risposta è sempre gratis.`
					: `${n(credits)} crediti inclusi ogni mese, più ${n(tablePrep)} a parte per la preparazione al tavolo. Finiti quelli, non si genera più fino al periodo dopo.`;
			},
			perMonth: '/mese',
			currentPlanBadge: 'Piano attuale',
			switchTo: (planName) => `Passa a ${planName}`,
			subscription: {
				endsOn: (planName, date) =>
					`Disdetto. Tieni ${planName} fino al ${date}; dopo, l'account è su Free e non paghi più.`,
				movesTo: (planName, date, price) =>
					`Il ${date} passi a ${planName}, a ${price} al mese. Fino ad allora non cambia niente.`,
				pastDue:
					"L'ultimo pagamento non è andato a buon fine, e Stripe ci riproverà. Controlla la carta in Carta e fatture. Finché non è pagato non arrivano nuovi crediti. Se tutti i tentativi falliscono, l'abbonamento viene disdetto, l'account torna a Free e puoi abbonarti di nuovo.",
				incomplete: 'Il primo pagamento non è ancora confermato.',
				confirming:
					'Stiamo aspettando la conferma del pagamento. Ricarica la pagina tra un minuto.',
				portal: 'Carta e fatture',
				portalNote: 'Apre Stripe, dove cambi la carta e scarichi le fatture.',
				cancel: "Disdici l'abbonamento",
				cancelNote: (planName, date) =>
					`Tieni ${planName} fino al ${date}, poi l'account passa a Free. Fino ad allora puoi ripensarci.`,
				cancelNow: 'Disdici subito',
				cancelNowNote:
					"Finisce subito. L'account passa a Free e non viene preso nessun altro pagamento.",
				resume: "Tieni l'abbonamento",
				resumeNote: (date, price) =>
					`Annulla la disdetta: il ${date} si rinnova, a ${price} al mese.`,
				checkoutNote: (price) =>
					`Apre Stripe per pagare. ${price} al mese, IVA inclusa, finché non disdici.`,
				upgradeTo: (planName) => `Sali a ${planName}`,
				upgradeNote: (now, credits, tablePrep, price, date) =>
					`Paghi ora circa ${now}, la differenza di prezzo per il resto di questo periodo. Ricevi subito altri ${credits} e ${numberFormat('it', { useGrouping: 'always' }).format(tablePrep)} in più per la preparazione al tavolo. Dal ${date} paghi ${price} al mese.`,
				downgradeTo: (planName) => `Scendi a ${planName}`,
				downgradeNote: (currentPlan, price, date) =>
					`Ora non paghi niente. Tieni ${currentPlan} fino al ${date}; da quel giorno paghi ${price} al mese, con i crediti di quel piano.`,
				keep: (planName) => `Resta su ${planName}`,
				keepNote: (pendingPlan, date) =>
					`Annulla il passaggio a ${pendingPlan} previsto per il ${date}. Ora non paghi niente.`,
				confirmUpgradeTitle: (planName) => `Salire a ${planName}?`,
				confirmUpgradeNow: (now, credits, tablePrep) =>
					`Paghi ora circa ${now}, la differenza di prezzo per il resto di questo periodo, e ricevi subito altri ${credits} e ${numberFormat('it', { useGrouping: 'always' }).format(tablePrep)} in più per la preparazione al tavolo.`,
				confirmUpgradeThen: (planName, price, date) =>
					`Dal ${date} ${planName} costa ${price} al mese.`,
				confirmCard: (brand, last4) =>
					`L'addebito va sulla carta ${brand} che finisce con ${last4}.`,
				confirmLink: "L'addebito va sul metodo salvato in Link.",
				pay: (now) => `Paga ora circa ${now}`,
				confirmDowngradeTitle: (planName) => `Scendere a ${planName}?`,
				confirmCancelTitle: "Disdire l'abbonamento?",
				confirmCancelBody: (planName, date) =>
					`Ora non paghi niente. Tieni ${planName} fino al ${date}; poi l'account passa a Free e non paghi più. Fino ad allora puoi ripensarci.`,
				confirmCancelNowTitle: 'Disdire subito?',
				back: 'Annulla',
				backFromCancel: 'Indietro',
				portalPlan: (stripePlan, plan, date) =>
					`Su Stripe compare già Canonry ${stripePlan}, il piano con cui si rinnova. Tieni ${plan} fino al ${date}.`,
				portalPlanCancelled: (stripePlan, plan, date) =>
					`Su Stripe compare Canonry ${stripePlan}, il piano a cui stavi passando. Tieni ${plan} fino al ${date} e non paghi più.`,
				paymentPending:
					'Il pagamento non è andato a buon fine, quindi il piano non è cambiato. Completalo su Stripe entro 23 ore, oppure cambia carta e riprova.',
				paymentLink: 'Completa il pagamento',
				seller:
					"Chi vende è Link, di Stripe: sull'estratto conto della carta compare LINK.COM* seguito dal nostro nome, e le ricevute arrivano da Link.",
				withdraw: 'Recedere dal contratto qui',
				confirmWithdraw: 'Conferma recesso',
				withdrawNote:
					'Entro 14 giorni dall’acquisto puoi recedere, senza dare un motivo, e riavere tutto quello che hai pagato.',
				confirmWithdrawTitle: 'Vuoi recedere dal contratto?',
				withdrawStatement: (name, planName, date) =>
					`Io, ${name}, recedo dal contratto per Canonry ${planName}, acquistato il ${date}.`,
				withdrawEffect: (email) =>
					`Il piano finisce subito e l’account passa a Free. Niente di quello che hai scritto viene eliminato. I soldi tornano sul metodo di pagamento che hai usato, e la conferma arriva a ${email}.`,
				withdrawNoRebuy:
					'Dopo, per 12 mesi, questo account non può acquistare un piano a pagamento. Free resta tuo.',
				buyAgainFrom: (date) =>
					`Hai receduto da un acquisto, quindi questo account può acquistare di nuovo un piano a pagamento dal ${date}. Scrivi a support@canonry.io se pensi che sia un errore.`,
				withdrawn: (email) =>
					`Abbiamo ricevuto il tuo recesso dal contratto. Il piano finisce adesso e riavrai i tuoi soldi. La conferma è in una email a ${email}.`,
				withdrawnNoMail:
					'Abbiamo ricevuto il tuo recesso dal contratto. Il piano finisce adesso e riavrai i tuoi soldi. L’email di conferma non è ancora partita: continuiamo a provare, e puoi scrivere a support@canonry.io.',
				withdrawing:
					'Abbiamo ricevuto il tuo recesso dal contratto. Chiudere il piano e restituirti i soldi sta richiedendo più del solito. Non devi fare altro.',
				errors: {
					signIn: 'Accedi per cambiare piano.',
					pickPlan: 'Scegli un piano in vendita.',
					already_subscribed:
						'Hai già un abbonamento. Cambia il suo piano da qui invece di comprarne un secondo.',
					no_subscription: "Su questo account non c'è nessun abbonamento.",
					payment_problem:
						'Il piano non si può cambiare mentre un pagamento sta fallendo o non è ancora confermato.',
					period_unpaid:
						"Il pagamento di questo periodo non è ancora confermato, quindi il piano non si può cambiare. Riprova tra un'ora.",
					cancelling: "Prima tieni l'abbonamento, poi cambia piano.",
					stale: 'Questa pagina non era aggiornata, quindi non è cambiato niente. Guarda di nuovo.',
					withdrawal_over:
						'I giorni per recedere da questo acquisto sono finiti. Puoi ancora disdire il piano. Scrivi a support@canonry.io se pensi che sia un errore.',
					withdrew_recently:
						'Hai receduto da un acquisto meno di 12 mesi fa, quindi questo account non può ancora acquistare un piano a pagamento.',
					notConfigured: 'Qui i pagamenti non sono configurati.',
					stripeFailed: 'Stripe non ha risposto come previsto. Riprova tra un minuto.'
				}
			},
			ownKeyNote:
				'Le chiamate che partono con una tua chiave non consumano crediti. Se la chiave non funziona, la chiamata non viene addebitata.',
			ownKeyNoteOff:
				'Le chiamate per immagini e suoni con una tua chiave Replicate o ElevenLabs non consumano crediti. Le chiamate di testo consumano crediti anche con una chiave salvata.',
			ownKeyLink: 'Chiavi API',
			redirecting: 'Reindirizzamento…'
		},

		export: {
			title: 'Esportazione',
			para1Before:
				"Ogni voce di un universo diventa un file markdown con frontmatter YAML, tutte insieme in un unico zip, più un README che indica l'universo e la data dell'esportazione. Le menzioni ",
			para1After:
				" restano scritte esattamente come sono, perché il markdown è il modo in cui Canonry conserva il canone: quello che esce da questo zip è quello che c'è nel database, senza riscritture per adattarlo a un altro formato.",
			para2Before:
				'Questo è un dump piatto, non una cartella tipizzata pronta per git: ogni file sta al livello più alto dello zip, con il nome dello slug della voce. Anche le voci riservate al GM sono incluse, con la propria ',
			para2After:
				' indicata nel frontmatter invece di essere nascosta o filtrata - questa è la copia del GM, non quello che vedrebbero i giocatori.',
			emptyState: 'Nessun universo ancora.',
			downloadButton: 'Scarica lo .zip'
		},

		keys: {
			title: 'Chiavi API',
			infoPara1Before: 'Salva una tua chiave per uno dei fornitori qui sotto. ',
			infoPara1Bold: 'Disattivata di default, per ogni provider, finché non ne aggiungi una',
			infoPara1After: '.',
			infoPara2Bold: 'Cosa cambia:',
			infoPara2After:
				' scrittura, lettura, immagini e suoni che mandiamo a un fornitore per cui hai salvato una chiave partono con quella e non consumano la quota inclusa né la preparazione al tavolo, e valgono i limiti di quel fornitore. La chiave di un fornitore che oggi non usiamo resta inutilizzata. Ricerca e indicizzazione restano sulla nostra e restano gratuite. Una chiave di testo viene controllata con una piccola chiamata quando la salvi. Se una chiamata sulla tua chiave non riesce, ti viene detto e non ti viene addebitata. Una chiave di testo rifiutata, o che il nostro gateway ha dovuto sostituire con la nostra, non viene più usata finché non la sostituisci o la provi, e tre chiamate così in un giorno mettono in pausa le tue chiavi di testo.',
			infoPara2Off:
				' immagini e suoni con una tua chiave Replicate o ElevenLabs partono con quella e non consumano la quota inclusa né la preparazione al tavolo. Canonry non usa ancora le chiavi di testo: le chiamate di testo partono con le nostre credenziali e attingono alla tua quota, che la chiave sia attivata o no.',
			infoPara3Bold: 'Cosa non cambia:',
			infoPara3After:
				' una chiave salvata non cambia il modello che scegliamo per un lavoro; le chiamate di testo passano comunque dal nostro gateway, che riceve la tua chiave a ogni richiesta (immagini e suoni vanno direttamente ai loro fornitori); e ciò che i giocatori possono vedere segue le stesse regole, chiunque abbia pagato. Il fornitore tratta le richieste fatte con la tua chiave secondo le condizioni del tuo account.',
			infoPara3Off:
				' ricerca, indicizzazione e tutte le chiamate di testo funzionano come prima. Una chiave salvata è conservata cifrata, se ne mostrano di nuovo solo gli ultimi quattro caratteri e puoi eliminarla.',
			infoPara3Link: 'Informativa completa',
			signInLink: 'Accedi',
			signInPrompt: 'per configurare una chiave.',
			activeBadge: 'Attiva',
			offBadge: 'Disattivata',
			keyEndingIn: (lastFour) => `Chiave che termina con ${lastFour}`,
			addedOn: (date) => `aggiunta il ${date}`,
			lastUsedOn: (date) => `usata l'ultima volta il ${date}`,
			neverUsedYet: 'mai usata',
			turnOff: 'Disattiva',
			turnOn: 'Attiva',
			turningOff: 'Disattivazione…',
			turningOn: 'Attivazione…',
			forgetKey: 'Dimentica questa chiave',
			forgetting: 'Rimozione…',
			replaceKeyLabel: 'Sostituisci chiave',
			addKeyLabel: 'Aggiungi chiave',
			apiKeyPlaceholder: (providerLabel) => `Chiave API ${providerLabel}`,
			replaceButton: 'Sostituisci',
			replacingKey: 'Sostituzione…',
			saveButton: 'Salva',
			savingKey: 'Salvataggio…',
			savedConfirmation: (lastFour) =>
				`Salvata - vengono mostrati di nuovo solo gli ultimi quattro caratteri (…${lastFour}).`,
			addSignInRequired: 'Accedi per aggiungere una chiave.',
			addPickProvider: "Scegli un provider dall'elenco.",
			addPasteKey: 'Incolla la chiave prima di salvare.',
			addSaveFailedFallback: 'Non è stato possibile salvare questa chiave.',
			toggleSignInRequired: 'Accedi per modificare una chiave.',
			removeSignInRequired: 'Accedi per rimuovere una chiave.',
			unknownProvider: 'Provider sconosciuto.',
			callFailed: (provider, reason, status) => {
				switch (reason) {
					case 'rejected':
						return `Una chiamata con la tua chiave ${provider} non è riuscita (HTTP ${status}). Non ti è stato addebitato nulla: controlla la chiave in Chiavi API.`;
					case 'ours':
						return `La tua chiave ${provider} non è stata accettata. Non ti è stato addebitato nulla: controllala in Chiavi API.`;
					case 'unconfirmed':
						return `Canonry non ha potuto confermare con quale chiave è stata eseguita la chiamata, e il tuo account ${provider} potrebbe averla fatturata. Non ti sono stati addebitati crediti. Disattiva la chiave in Chiavi API per usare i crediti.`;
					case 'quarantined':
						return `La tua chiave ${provider} non viene usata da quando una chiamata non è riuscita. Sostituiscila, provala o disattivala in Chiavi API.`;
					case 'held':
						return `Non è stato possibile confermare una chiamata sulla tua chiave ${provider}, quindi la chiave aspetta qualche minuto. Disattivala in Chiavi API per usare i crediti.`;
					case 'busy':
						return `Un'altra chiamata sta ancora controllando la tua chiave ${provider}. Riprova tra un momento.`;
					case 'paused':
						return `Nell'ultimo giorno sono state rifiutate troppe chiamate sulle tue chiavi, quindi le chiavi di testo sono in pausa. Disattiva la chiave ${provider} in Chiavi API per usare i crediti.`;
				}
			},
			failedOn: (date, status) =>
				status === null
					? `La chiamata del ${date} non è stata accettata con questa chiave. Non ti è stato addebitato nulla.`
					: `La chiamata del ${date} è fallita (HTTP ${status}). Non ti è stato addebitato nulla.`,
			failureNotice: (providers) => `L'ultima chiamata con la tua chiave ${providers} è fallita.`,
			failureNoticeLink: 'Controlla le chiavi',
			textKeyUnused:
				'Non ancora usata: le chiamate di testo partono con le nostre credenziali e attingono alla tua quota.',
			keyVerified: "Controllata: l'ultima chiamata confermata è passata da questa chiave.",
			keyUnverified:
				'Non ancora controllata: la prossima risposta aspetta che il gateway confermi che è passata da questa chiave.',
			keyHeld: (until) =>
				`Non è stato possibile confermare una chiamata, e il tuo fornitore potrebbe averla fatturata. Con questa chiave non parte nulla prima del ${until}. Disattivala per usare i crediti.`,
			keysPaused:
				"Nell'ultimo giorno sono state rifiutate tre chiamate, quindi le tue chiavi di testo sono in pausa. Disattiva una chiave per usare i crediti.",
			testKey: 'Prova la chiave',
			testing: 'Prova in corso…',
			checkResult: (check) => {
				switch (check) {
					case 'verified':
						return 'La chiave funziona.';
					case 'rejected':
					case 'ours':
						return 'La chiave non è stata accettata, quindi non viene usata finché non la sostituisci o la provi.';
					case 'unconfirmed':
						return 'Canonry non ha potuto confermare con quale chiave è stata eseguita la prova, e il tuo fornitore potrebbe averla fatturata. Disattiva la chiave per usare i crediti.';
					case 'paused':
						return "Nell'ultimo giorno sono state rifiutate troppe chiamate: la chiave non è stata provata.";
					case 'busy':
						return "Un'altra chiamata sta controllando questa chiave. Riprova tra un momento.";
					case 'unrouted':
						return 'Oggi non mandiamo nessun lavoro a questo fornitore, quindi la chiave resta salvata e non viene usata.';
					case 'failed':
						return 'La chiamata di prova non è riuscita per un motivo che non riguarda la chiave. Riprova più tardi.';
				}
			}
		},

		account: {
			signInPrompt: 'Accedi per vedere e modificare il tuo account.',
			signInLink: 'Accedi',
			nameLabel: 'Nome',
			nameSave: 'Salva nome',
			nameSaving: 'Salvataggio…',
			nameSaved: 'Salvato.',
			nameSaveFailedFallback: 'Non è stato possibile salvare questo nome.',
			nameRequired: 'Inserisci un nome.',
			emailLabel: 'Email',
			emailNote: "L'email non è ancora modificabile da questa pagina.",
			passwordHeading: 'Password',
			currentPasswordLabel: 'Password attuale',
			newPasswordLabel: 'Nuova password',
			passwordSave: 'Cambia password',
			passwordSaving: 'Modifica in corso…',
			passwordSaved: 'Password cambiata.',
			passwordSaveFailedFallback: 'Non è stato possibile cambiare la password.',
			passwordRequired: 'Inserisci la password attuale e quella nuova.',
			sessionsHeading: 'Sessioni',
			sessionsDescription:
				'Termina ogni sessione attiva per questo account, incluso questo dispositivo, quindi dovrai accedere di nuovo ovunque.',
			signOutEverywhereButton: 'Esci ovunque',
			signOutEverywhereInProgress: 'Uscita da ovunque in corso…',
			signOutEverywhereFailedFallback: 'Non è stato possibile terminare tutte le sessioni.',
			deleteIntro:
				"Questa azione chiude l'account in modo definitivo. Non c'è modo di tornare indietro una volta seguito il link di conferma.",
			deleteImpact: (impact) => {
				const universes = impact.universes === 1 ? '1 universo' : `${impact.universes} universi`;
				const entities = impact.entities === 1 ? '1 entit\u00e0' : `${impact.entities} entit\u00e0`;
				const revisions = impact.revisions === 1 ? '1 revisione' : `${impact.revisions} revisioni`;
				const proposals = impact.proposals === 1 ? '1 proposta' : `${impact.proposals} proposte`;
				const images = impact.images === 1 ? '1 immagine' : `${impact.images} immagini`;
				return `Eliminare questo account porta con s\u00e9 ${universes}, ${entities}, ${revisions}, ${proposals} e ${images}.`;
			},
			deleteExportPrompt:
				'Esporta ci\u00f2 che vale la pena conservare prima di chiedere il link di conferma.',
			deleteExportLink: "Vai all'esportazione",
			deletePasswordLabel: 'Password attuale',
			deleteButton: 'Inviami un link di conferma',
			deleteSending: 'Invio…',
			deletePasswordRequired: 'Inserisci la password attuale per richiedere il link di conferma.',
			deleteWrongPassword: 'Quella password non \u00e8 corretta.',
			deleteSendFailed:
				'La mail di conferma non \u00e8 stata inviata. Nulla \u00e8 stato eliminato; riprova.',
			deleteSubscription:
				"Eliminando l'account l'abbonamento viene disdetto subito, e il resto del periodo non è rimborsato.",
			deleteBillingFailed:
				"Stripe non ha confermato la disdetta dell'abbonamento, quindi l'account non è stato eliminato. Chiedi un nuovo link di conferma tra qualche minuto, e scrivi a privacy@canonry.io se succede ancora.",
			deleteWorldsInUse:
				'Il mondo di un’altra persona è costruito su uno dei tuoi, quindi l’account non è stato eliminato e non è cambiato niente. Scrivi a privacy@canonry.io e lo risolviamo insieme.',
			deleteRequested:
				"Controlla la posta in arrivo: il link in quella mail \u00e8 ci\u00f2 che elimina davvero l'account, e scade tra 24 ore.",
			profileHeading: 'Profilo pubblico',
			profileDescription:
				'Un handle apre per questo account una pagina su /u/ che chiunque pu\u00f2 leggere, con o senza account. Mostra il nome qui sopra, l\u2019handle stesso e i mondi che hai pubblicato, e nulla di pi\u00f9: non la tua email, non un mondo che hai scritto senza pubblicarlo, e di un mondo niente oltre a ci\u00f2 che i suoi giocatori possono gi\u00e0 leggere.',
			profileNone:
				'Non hai un handle, quindi la pagina non esiste e di te non \u00e8 pubblico nulla. Nessun\u2019altra schermata te ne chiede uno.',
			handleLabel: 'Handle',
			handleHint:
				'Da due a trenta caratteri: lettere, cifre e trattini singoli in mezzo. Le maiuscole restano come le scrivi, ma due handle non possono distinguersi solo per una maiuscola.',
			handleSave: 'Salva handle',
			handleSaving: 'Salvataggio\u2026',
			handleSaved: 'Salvato.',
			handleUrlLabel: 'Il tuo profilo',
			handleChangeNote:
				'Se lo cambi la pagina si sposta: il vecchio indirizzo non risponde pi\u00f9, e non c\u2019\u00e8 nessun reindirizzamento.',
			handleRemove: 'Rimuovi handle',
			handleRemoving: 'Rimozione\u2026',
			handleRemoved:
				'Handle rimosso. La pagina non c\u2019\u00e8 pi\u00f9 e l\u2019indirizzo torna libero.',
			handleError: (reason) => {
				switch (reason) {
					case 'empty':
						return 'Scrivi un handle.';
					case 'too-short':
						return 'Un handle ha almeno due caratteri.';
					case 'too-long':
						return 'Un handle ha al massimo trenta caratteri.';
					case 'format':
						return 'Solo lettere, cifre e trattini singoli in mezzo.';
					case 'reserved':
						return 'Questa parola serve al prodotto stesso. Scegline un\u2019altra.';
					case 'taken':
						return 'Questo handle \u00e8 gi\u00e0 di qualcun altro.';
				}
			},
			profilePrivacyPrompt: 'La pagina sulla privacy lo dice per esteso:',
			profilePrivacyLink: 'cosa rende pubblico un profilo'
		}
	},

	auth: {
		fields: {
			emailRequired: 'Inserisci il tuo indirizzo email.',
			emailInvalid: 'Inserisci un indirizzo email completo.',
			passwordRequired: 'Inserisci la password.',
			nameRequired: 'Inserisci il tuo nome.',
			passwordRule: (min) => `Almeno ${min} caratteri.`,
			passwordMissing: (count) => (count === 1 ? 'Ne manca 1.' : `Ne mancano ${count}.`),
			passwordMet: (min) => `Almeno ${min} caratteri: ci siamo`,
			passwordTooShort: (min) => `La password deve avere almeno ${min} caratteri.`,
			passwordTooLong: (max) => `La password può avere al massimo ${max} caratteri.`,
			tooManyAttempts: 'Troppi tentativi. Aspetta qualche minuto e riprova.'
		},
		signIn: {
			title: 'Accedi',
			subtitle: 'I tuoi mondi, il tuo account, di nessun altro.',
			emailLabel: 'Email',
			passwordLabel: 'Password',
			signInFailed: 'Non è stato possibile accedere. Controlla email e password.',
			submit: 'Accedi',
			submitting: 'Accesso in corso…',
			noAccount: 'Non hai ancora un account?',
			signUpLink: 'Crea il tuo account',
			orDivider: 'oppure',
			continueWith: (provider) => `Continua con ${provider}`,
			providerFailed: (provider) => `Non è stato possibile continuare con ${provider}. Riprova.`,
			forgotPasswordLink: 'Password dimenticata?'
		},
		signUp: {
			title: 'Crea il tuo account',
			subtitle: 'Un account, i tuoi mondi.',
			nameLabel: 'Nome',
			emailLabel: 'Email',
			passwordLabel: 'Password',
			emailTaken: 'C’è già un account con questa email.',
			signUpFailed: 'Non è stato possibile creare un account. Riprova.',
			submit: 'Crea il tuo account',
			submitting: 'Creazione account…',
			haveAccount: 'Hai già un account?',
			signInLink: 'Accedi'
		},
		forgotPassword: {
			title: 'Recupera la password',
			subtitle: 'Ti inviamo un link all’indirizzo del tuo account.',
			emailLabel: 'Email',
			submit: 'Invia link di recupero',
			submitting: 'Invio in corso…',
			sentTitle: 'Controlla la posta',
			success:
				'Se quell’indirizzo ha un account, il link di recupero è in arrivo. Scade tra un’ora.',
			notArriving: 'Non arriva? Guarda nella posta indesiderata, poi',
			askAgain: 'chiedine un altro',
			sendFailed: 'Non è stato possibile inviare il link. Riprova tra poco.',
			backToSignIn: 'Torna all’accesso'
		},
		resetPassword: {
			title: 'Imposta una nuova password',
			subtitle: 'Scegli una nuova password per il tuo account.',
			newPasswordLabel: 'Nuova password',
			confirmPasswordLabel: 'Conferma password',
			confirmRequired: 'Riscrivi la nuova password.',
			submit: 'Imposta nuova password',
			submitting: 'Impostazione in corso…',
			passwordMismatch: 'Le password non corrispondono.',
			failed: 'Non è stato possibile impostare la password. Riprova.',
			expiredTitle: 'Il link è scaduto',
			invalidToken: 'Questo link è scaduto o è già stato usato. La tua password non è cambiata.',
			requestNewLink: 'Richiedi un nuovo link',
			doneTitle: 'Password aggiornata',
			success: 'Accedi con la tua nuova password.',
			signInLink: 'Accedi'
		},
		signOut: {
			title: 'Uscita',
			heading: 'Uscita in corso…',
			body: 'Tra un attimo torni all’inizio.'
		},
		accountDeleted: {
			title: 'Account eliminato',
			body: 'L’account e tutto ciò che possedeva sono spariti, mondi inclusi. Accedere con quelle credenziali non funzionerà più.',
			homeLink: 'Torna a Canonry'
		},
		consent: {
			title: 'Collega un assistente',
			subtitle: 'Scegli cosa può raggiungere prima che si colleghi.',
			asks: (clientName) => `${clientName} chiede di collegarsi a Canonry.`,
			claim: (host) =>
				`Dichiara di essere un client servito da ${host}. Canonry non può verificare chi lo gestisce oltre a questo indirizzo.`,
			redirectNote: (target) => `Quando scegli, il browser torna a ${target}.`,
			scopesLegend: 'Cosa può fare',
			scopes: {
				'canon:read': {
					title: 'Leggere il canone',
					detail:
						'Tutto quello che c’è nei mondi che scegli: voci e legami, segreti e note del GM, voci solo GM, proposte che aspettano te e segnalazioni.'
				},
				'canon:propose': {
					title: 'Suggerire modifiche e voci nuove',
					detail: 'Restano proposte finché non le accetti.'
				},
				'session:submit': {
					title: 'Inviare trascrizioni di sessione',
					detail: 'Nessuno strumento lo usa ancora: consentirlo oggi non cambia nulla.'
				}
			},
			universesLegend: 'Quali mondi',
			universesHint: 'Non condividi nulla finché non ne selezioni almeno uno.',
			noUniverses:
				'Non hai ancora un mondo a cui collegare un assistente. Solo chi possiede un mondo può collegarne uno.',
			cannotHeading: 'Cosa non può fare',
			cannot: [
				'Scrivere nel tuo canone: quello che suggerisce aspetta che tu lo accetti.',
				'Raggiungere un mondo che non hai selezionato.'
			],
			disclosure:
				'Quello che l’assistente legge passa al suo fornitore, alle condizioni che hai con quel fornitore e non a quelle di Canonry.',
			privacyLink: 'Privacy',
			allow: 'Consenti',
			deny: 'Nega',
			expiredTitle: 'Richiesta scaduta',
			nothingTitle: 'Niente da approvare',
			problems: {
				expired:
					'Questa richiesta è scaduta o è stata modificata lungo il percorso. Torna al tuo assistente e collegalo di nuovo.',
				notMcp:
					'Questa richiesta non riguarda il server MCP di Canonry, quindi qui non c’è nulla da approvare.',
				noScopes:
					'Questa richiesta non chiede alcun permesso, quindi qui non c’è nulla da approvare.'
			},
			errors: {
				noUniverse: 'Seleziona almeno un mondo.',
				noScope: 'Seleziona almeno una cosa che può fare.',
				scopeNotAsked:
					'Questo permesso non faceva parte della richiesta. Torna al tuo assistente e collegalo di nuovo.',
				notYours: 'Puoi collegare un assistente solo a un mondo che possiedi.',
				assistantsOff:
					'In un mondo che hai selezionato gli assistenti sono spenti. Prima accendili nelle sue Impostazioni.'
			},
			assistantsOff:
				'In questo mondo gli assistenti sono spenti. Accendili nelle sue Impostazioni, in Assistenti collegati, poi ricollega l’assistente.',
			disconnectNote:
				'Puoi scollegarlo quando vuoi dalle Impostazioni del mondo, in Assistenti collegati.'
		},
		languageSwitcher: {
			label: 'Lingua dell’interfaccia'
		},
		accept: {
			before: 'Creando un account accetti i ',
			terms: 'termini di servizio',
			middle: '. Come trattiamo i tuoi dati è nella ',
			privacy: 'pagina sulla privacy',
			after: '.'
		},
		footer: {
			whatCanonryIs: 'Cos’è Canonry',
			docs: 'Documentazione',
			privacy: 'Privacy',
			terms: 'Termini',
			company:
				'Rebase S.r.l. · Via Podgora 11, 20122 Milano · P.IVA e C.F. 14971460960 · REA MI-2819107 · Capitale sociale 10.000 €'
		},
		picture: {
			label: 'Una voce e le voci a cui è legata, con un legame solo proposto.',
			canonCaption:
				'Cambia una voce: Canonry ti mostra quali altre ne risentono e aspetta che tu decida.',
			assistantCaption:
				'Un assistente collegato legge i mondi che scegli e può suggerire. Nel canone non scrive: le sue proposte aspettano te.',
			inCanon: 'Nel canone',
			proposed: 'Proposto'
		}
	},

	mail: {
		passwordReset: {
			subject: 'Reimposta la tua password Canonry',
			body: 'Qualcuno ha chiesto di reimpostare la password di questo account. Se sei stato tu, scegline una nuova qui sotto.',
			button: 'Reimposta password',
			linkFallback: 'Oppure incolla questo link nel browser:',
			expiryNotice: "Questo link scade tra un'ora.",
			ignoreNotice:
				'Se non hai fatto questa richiesta, ignora pure questa email: la tua password resterà invariata.'
		},
		deleteAccount: {
			subject: "Conferma l'eliminazione del tuo account Canonry",
			body: "Qualcuno ha chiesto di eliminare questo account. Cliccando sul link qui sotto elimini in modo permanente l'account e ogni universo, entit\u00e0, revisione, proposta e immagine che possiede. Non si pu\u00f2 annullare.",
			button: 'Elimina il mio account',
			linkFallback: 'Oppure incolla questo link nel browser:',
			expiryNotice: 'Questo link scade tra 24 ore.',
			ignoreNotice:
				"Se non hai fatto questa richiesta, ignora questa email: l'account rimarr\u00e0 esattamente com'\u00e8."
		},
		purchase: {
			subject: (planName) => `Il tuo piano Canonry ${planName}: le condizioni del tuo acquisto`,
			paragraphs: ({ plan, date, price, credits, tablePrep, termsUrl }) => [
				`Hai acquistato Canonry ${plan} il ${date}. Conserva questa email: contiene le condizioni del tuo acquisto.`,
				`Che cosa hai: ${credits} crediti al mese per usare l’AI in Canonry, più ${tablePrep} a parte per la preparazione al tavolo.`,
				`Quanto costa: ${price} al mese, IVA inclusa. Si rinnova ogni mese finché non disdici. Puoi disdire quando vuoi da Fatturazione, nelle impostazioni, e il piano resta fino alla fine del mese che hai pagato.`,
				'Chi lo fornisce: Rebase S.r.l., Via Podgora 11, 20122 Milano, P.IVA 14971460960, support@canonry.io. Link, di Stripe, incassa il pagamento e manda la ricevuta.',
				'Se cambi idea: come consumatore puoi recedere entro 14 giorni dall’acquisto, senza dare un motivo, e riavere tutto quello che hai pagato con lo stesso metodo di pagamento, entro 14 giorni. Premi "Recedere dal contratto qui" in Fatturazione, oppure scrivi a support@canonry.io. Dopo un recesso lo stesso account non può acquistare un piano a pagamento per 12 mesi.',
				`Puoi usare questo modulo, ma non sei obbligato: "A Rebase S.r.l., Via Podgora 11, 20122 Milano, support@canonry.io. Con la presente notifico il recesso dal mio contratto relativo al seguente servizio: Canonry ${plan}. Ordinato il: ${date}. Nome: ... Indirizzo: ... Data: ..."`,
				'Che cosa serve per usarlo: un indirizzo email, una connessione a internet e un browser aggiornato. La garanzia legale di conformità dei servizi digitali vale per intero.',
				'Se qualcosa non va, scrivi a support@canonry.io: ti risponde una persona. Se non lo risolviamo insieme, puoi rivolgerti a un organismo di risoluzione delle controversie dei consumatori o al giudice del luogo in cui vivi.',
				`I termini completi: ${termsUrl}`
			]
		},
		withdrawal: {
			subject: (planName) => `Hai receduto dal contratto per Canonry ${planName}`,
			paragraphs: ({ plan, name, email, bought, at, again }) => [
				`Abbiamo ricevuto il tuo recesso il ${at}. Questa email lo conferma: conservala.`,
				`Che cosa hai dichiarato: "Io, ${name} (${email}), recedo dal contratto per Canonry ${plan}, acquistato il ${bought}."`,
				'Il piano finisce adesso e il tuo account passa a Free. Niente di quello che hai scritto viene eliminato.',
				'Ti restituiamo tutto quello che hai pagato per questo acquisto, sul metodo di pagamento che hai usato. Arriva entro 14 giorni.',
				`Questo account può acquistare di nuovo un piano a pagamento dal ${again}.`,
				'Se qualcosa non torna, scrivi a support@canonry.io.'
			]
		}
	},

	players: {
		wikiLabel: 'Wiki dei giocatori',
		backToDiary: 'Torna al diario',
		notDiscovered: 'Non ancora scoperto',
		revealed: 'Rivelato',
		indexTitle: 'Il diario di campagna',
		indexSubtitle: 'Ogni sessione vissuta dal gruppo, dalla più recente, nelle parole del master.',
		emptyState: 'Il tavolo non si è ancora riunito.',
		learnedHeading: 'Cosa ha scoperto il gruppo',
		learnedEmpty: 'Nessuna scoperta registrata in questa sessione.',
		gapNoticeBefore: 'Hai sentito il nome. Nessuno al tavolo ha ancora scoperto abbastanza su',
		gapNoticeAfter: (type) => `perché questa pagina di tipo ${type} dica di più, per ora.`,
		factsHeading: 'Cosa si sa',
		relationsHeading: 'Relazioni note',
		media: {
			heading: 'Immagini'
		}
	},

	profile: {
		worldsHeading: 'Mondi pubblicati',
		worldMeta: (readableEntries, lastPublished) => {
			const n = numberFormat('it', { maximumFractionDigits: 0, useGrouping: 'always' }).format(
				readableEntries
			);
			const form = pluralRules('it').select(Math.round(readableEntries));
			const voci = form === 'one' ? `${n} voce da leggere` : `${n} voci da leggere`;
			return `${voci}, ultima pubblicazione il ${lastPublished}`;
		},
		emptyMessage: 'Qui non c\u2019\u00e8 ancora niente da leggere.',
		emptyExplanation:
			'Un mondo arriva su questa pagina quando chi lo scrive rivela le sue voci al tavolo, che in Canonry \u00e8 l\u2019unico modo in cui qualcosa diventa pubblico.'
	},

	plot: {
		mark: 'Potrebbe svelare la trama',
		note: (count) =>
			count === 1
				? 'Una frase segnata qui sopra potrebbe svelare la trama. È nel testo aperto, quindi rivelare la voce può mostrarla ai giocatori.'
				: `${count} frasi segnate qui sopra potrebbero svelare la trama. Sono nel testo aperto, quindi rivelare la voce può mostrarle ai giocatori.`,
		keep: (count) => (count === 1 ? 'Nascondila ai giocatori' : 'Nascondile ai giocatori'),
		show: (count) => (count === 1 ? 'Lasciala nel testo aperto' : 'Lasciale nel testo aperto'),
		reveal: (count) =>
			count === 1
				? 'Una frase segnata qui sotto potrebbe svelare la trama. Leggila prima di spuntarla o di rivelare tutta la voce.'
				: `${count} frasi segnate qui sotto potrebbero svelare la trama. Leggile prima di spuntarle o di rivelare tutta la voce.`,
		table: (count) =>
			count === 1
				? 'Ha una frase che potrebbe svelare la trama.'
				: `Ha ${count} frasi che potrebbero svelare la trama.`,
		see: 'Mostra cosa potrebbe svelarla'
	},
	reveal: {
		headTitle: (name) => `Rivela ${name}`,
		title: (name) => `Cosa scoprono ${withArticle('di', name)}`,
		intro:
			'Spunta frasi, legami e fatti. Un titolo si spunta con la prima frase che spunti sotto, e puoi toglierlo. Quello che lasci fuori per loro non esiste.',
		session: 'Sessione',
		noSession: 'Nessuna sessione',
		diaryName:
			'Nel diario dei giocatori entra il nome della sessione, non il suo testo. Il testo ci va solo se riveli la voce della sessione.',
		diaryKept:
			'La sessione \u00e8 solo tua: nel diario dei giocatori non ne compare niente, nemmeno il nome.',
		diaryText: 'Le frasi che riveli compaiono anche nel diario dei giocatori.',
		sentences: 'Frasi',
		noSentences: 'Questa voce non ha frasi da scegliere.',
		heading: 'Titolo',
		links: 'Legami',
		facts: 'Fatti',
		claimsNote:
			'Legami e fatti si scelgono a parte: i giocatori non ricevono la frase da cui sono stati letti.',
		known: (session) => (session ? `Lo sanno gi\u00e0 \u00b7 ${session}` : 'Lo sanno gi\u00e0'),
		secret: 'Segreto: non arriva ai giocatori. Toglilo dal blocco segreto se vuoi rivelarlo.',
		gmNotes: (count) =>
			count === 1
				? '1 nota del GM non compare qui: non va mai ai giocatori.'
				: `${count} note del GM non compaiono qui: non vanno mai ai giocatori.`,
		picture: 'Immagine',
		media: 'La copertina e le immagini non solo GM diventano visibili con le frasi.',
		stale:
			'Leggono queste frasi, che la voce non dice pi\u00f9. Rivelando altro spariscono dalla loro pagina:',
		kept: 'Tieni questa voce solo per te, quindi non puoi rivelarne nulla. Prima restituiscila ai giocatori dalla voce.',
		preview: 'Come lo leggono',
		previewWhere: 'Wiki dei giocatori',
		previewClaims: 'Scoprono anche:',
		count: (sentences, links, facts, headings) =>
			sentences + links + facts + headings === 0
				? 'Niente da rivelare.'
				: `${sentences + links + facts + headings === 1 ? 'Diventa visibile' : 'Diventano visibili'}: ${revealedThings(sentences, links, facts, headings)}.`,
		immediate: 'Vale subito per chiunque abbia l\u2019indirizzo della wiki.',
		reveal: 'Rivela al gruppo',
		revealWhole: 'Rivela tutta la voce',
		done: 'Rivelato.',
		see: 'Guarda come lo leggono',
		back: 'Torna ai giocatori',
		changed: 'Qualcosa \u00e8 cambiato mentre sceglievi. Ricontrolla cosa leggeranno.',
		failed: 'Non \u00e8 andata a buon fine. Riprova.',
		previewFailed: 'Non \u00e8 stato possibile mostrare l\u2019anteprima. Ricarica la pagina.',
		choose: 'Scegli cosa leggono',
		knownHeading: 'Voci che conoscono',
		whole: 'Intera',
		part: 'In parte',
		left: (sentences, links, facts, headings) =>
			sentences + links + facts + headings === 0
				? 'Non resta niente da dire'
				: `Restano da dire: ${revealedThings(sentences, links, facts, headings)}`,
		chooseShort: 'Scegli',
		chooseFor: (name) => `Scegli cosa scoprono ${withArticle('di', name)}`
	},

	mentionPreview: {
		gap: 'Se ne è sentito parlare, ma non è ancora stato scoperto.',
		empty: 'Nessuno ha ancora scritto questa pagina.'
	},

	docsLanguages: {
		title: 'Cosa traduciamo, e cosa no',
		intro:
			'Chi sta per affidarci un decennio di appunti di gioco merita una risposta diretta sulla lingua, non un elenco di funzionalità. Ecco cosa promette Canonry, e dove quella promessa si ferma.',
		interfaceHeading: 'L\u2019interfaccia e il Loremaster parlano la tua lingua',
		interfaceBody:
			'Menu, pulsanti, stati vuoti, messaggi di errore, date e i numeri nel pannello dei crediti seguono la lingua del tuo account - oggi inglese o italiano - ovunque tu sia collegato, telefono al tavolo incluso. Tutto ciò che il Loremaster ti dice segue la stessa preferenza: una risposta di Ask, il motivo di un piano di propagazione, la spiegazione di una segnalazione di controllo, sempre nella tua lingua, qualunque sia la lingua del canone sotto.',
		canonHeading: 'Il tuo canone mantiene la propria lingua',
		canonBody:
			'Questa è la regola che conta davvero, e va nella direzione opposta. La lingua di una voce viene rilevata da ciò che hai già scritto al suo interno, voce per voce, nel momento in cui la salvi - e puoi correggerla se il rilevatore sbaglia. Quando il Loremaster propone un paragrafo destinato a finire dentro una voce, lo scrive nella lingua di quella voce, non nella tua: un\u2019interfaccia in italiano non inizia a scrivere paragrafi in italiano dentro una voce in inglese solo perché sei tu a leggere lo schermo. Una proposta di propagazione può avere due lingue insieme, ed entrambe sono corrette: il testo proposto è nella lingua della voce di destinazione, il motivo per cui esiste è nella tua.',
		namesBody:
			'I nomi non vengono mai tradotti, né da un\u2019importazione né da una proposta. "The Gilded Rat" resta "The Gilded Rat" anche in una frase italiana, come il nome di una persona.',
		retrievalHeading: 'La ricerca attraversa il confine',
		retrievalBody:
			'Niente di tutto questo vale molto se la ricerca funziona solo dentro una lingua. Una domanda in italiano deve trovare la voce in inglese che le risponde - è questo che rende la scelta del modello di embedding una scelta multilingue e non un dettaglio, ed è per questo che "chi gestisce il Ratto Dorato" e "who runs the Gilded Rat Tavern" possono indicare la stessa locanda.',
		noRewriteHeading: 'Niente riscrive quello che hai scritto',
		noRewriteBody:
			'Il Loremaster propone; non riscrive la tua prosa di propria iniziativa, in nessuna lingua. Un paragrafo proposto resta nella tua casella come qualsiasi altra proposta finché non lo accetti - non esiste un lavoro in background che traduce il tuo mondo mentre non guardi.',
		limitsHeading: 'Cosa questo non include',
		limitsIntro:
			'Detto senza giri di parole, perché i limiti sono la parte che vale la pena di fidarsi:',
		limitLocales:
			'Due lingue, oggi. Inglese e italiano, nient\u2019altro, al lancio - una terza non è su questa pagina perché non è stata decisa, non perché sarebbe difficile.',
		limitNoBulkTranslation:
			'Nessuna traduzione in blocco di un mondo già esistente. Non esiste un pulsante che riscrive tutto quello che hai già scritto in un\u2019altra lingua. La tua prosa è tua, e una riscrittura di massa è un lavoro che Canonry non esegue: un paragrafo tradotto è una proposta come le altre, una voce alla volta, e va comunque accettato da te.',
		limitQuotations:
			'Le citazioni restano sempre nella lingua originale. Le prove dietro una proposta sono citate parola per parola dalla voce da cui provengono - tradotta, una citazione non è più la frase che si trova davvero nel tuo canone, e non puoi verificarla confrontandola con il testo. Una traduzione può comparire accanto a una citazione, segnata chiaramente come nostra, ma mai al suo posto.',
		limitCopilotDirection:
			'Quando il Loremaster parla con te, segue la lingua della tua interfaccia, non quella della voce. Chiedi al tuo account in italiano di una voce in inglese, e la risposta arriva in italiano - è l\u2019opposto della regola qui sopra, apposta: quella regola governa cosa finisce scritto nel tuo canone, questa governa cosa ti viene detto a riguardo.'
	},

	limits: {
		tooLong: (max) =>
			`Il testo è più lungo di quanto Canonry legga in una volta. Il limite è di ${numberFormat('it', { useGrouping: 'always' }).format(max)} caratteri.`,
		entryTooLong: (name, max) =>
			`${name} è rimasta senza bozza: il suo testo supera i ${numberFormat('it', { useGrouping: 'always' }).format(max)} caratteri che Canonry legge in una volta.`,
		tooFast: 'Troppe ricerche tutte insieme. Aspetta un minuto.',
		notEnoughCredits: 'Non bastano i crediti per scriverlo. Non è stato addebitato nulla.'
	},

	entry: {
		deletion: {
			link: 'Elimina voce',
			title: (name) => `Eliminare ${name}?`,
			goes: 'Insieme alla voce se ne vanno, senza ritorno:',
			history: 'il testo e la cronologia',
			claims: (count) => (count === 1 ? '1 relazione o fatto' : `${count} relazioni e fatti`),
			pictures: (count) => (count === 1 ? '1 immagine' : `${count} immagini`),
			players: 'quello che i giocatori ne hanno visto',
			scenes: (count) =>
				count === 1
					? 'il suo posto in 1 scena della campagna'
					: `il suo posto in ${count} scene della campagna`,
			session: (ordinal) =>
				`È la sessione ${ordinal} del tavolo. Relazioni e fatti che iniziano o finiscono lì tengono quel numero.`,
			latestSession: (ordinal) =>
				`È la sessione ${ordinal}, l\u2019ultima di cui i giocatori hanno saputo. Per loro il tempo resta lì: quello che a quel punto era già finito non ricompare.`,
			noMentions: 'Nessuna altra voce la cita.',
			mentions: (count) =>
				count === 1
					? '1 voce la cita. Troverai una domanda in Da decidere: tenere il nome come testo semplice o rimuovere la frase. Quella voce resta com\u2019è finché non rispondi.'
					: `${count} voci la citano. Per ognuna troverai una domanda in Da decidere: tenere il nome come testo semplice o rimuovere la frase. Quelle voci restano come sono finché non rispondi.`,
			copyFirst: 'Prima tienine una copia.',
			confirm: (name) => `Elimina ${name}`,
			deleting: 'Eliminazione in corso',
			cancel: 'Tienila',
			importRunning:
				'In questo mondo è in corso un\u2019importazione che potrebbe proporre modifiche a questa voce. Aspetta che finisca, oppure fermala, poi elimina.'
		},
		page: {
			aliasesLabel: (aliases) => `anche: ${aliases}`,
			write: 'Scrivi',
			cancel: 'Annulla',
			saved: 'Salvata',
			backToGm: 'Torna alla tua vista',
			discarded: 'Le modifiche sono state scartate.',
			undo: 'Annulla',
			unsaved: 'Testo non salvato',
			resume: 'Continua',
			discard: 'Scarta',
			changedElsewhere:
				'La voce \u00e8 cambiata dopo che hai iniziato a scrivere. Salvando il tuo testo va sopra; l\u2019altra versione resta nella Cronologia.',
			allLinks: (count) => (count === 1 ? '1 legame' : `Tutti i ${count} legami`),
			openInMap: 'Sulla mappa',
			otherNames: 'Altri nomi',
			players: 'Giocatori',
			seeAsPlayers: 'Vedi come loro',
			whatWasRead: 'Ho letto',
			toDecide: (count) => `${count} da decidere`
		},

		review: {
			regionLabel: 'Cosa tocca una modifica',
			reading: 'Sto leggendo cosa tocca la modifica',
			touches: (count) =>
				count === 1 ? 'La tua modifica tocca 1 voce' : `La tua modifica tocca ${count} voci`,
			hint: 'Togli quelle che non c\u2019entrano. Non scrivo nulla finch\u00e9 non lo chiedi.',
			draft: (count, credits) =>
				`Prepara ${count === 1 ? 'la modifica' : `${count} modifiche`} \u00b7 ${credits} ${credits === 1 ? 'credito' : 'crediti'}`,
			drafting: 'Preparo le modifiche',
			drop: (name) => `Togli ${name}`,
			sentenceChanged: (entryName) => `${withArticle('da', entryName)}, la frase che hai cambiato`,
			sentenceMentions: (entryName) => `${withArticle('da', entryName)}, dove se ne parla`,
			nothing: 'Per questa modifica non \u00e8 emersa nessun\u2019altra voce.',
			failed: 'Non sono riuscito a ricavare cosa tocca questa modifica.',
			stillReading:
				'Sta impiegando pi\u00f9 del solito. Ricarica la pagina pi\u00f9 tardi per vedere cosa \u00e8 emerso.',
			cannotDraft:
				'Non posso preparare le modifiche: il modello che le scrive non è disponibile. Non è stato addebitato nulla.',
			outOfCredits:
				'I crediti sono finiti a metà. Quelle preparate sono qui sotto; le altre restano in elenco.',
			noChange: (count) =>
				count === 1
					? '1 voce non aveva bisogno di modifiche.'
					: `${count} voci non avevano bisogno di modifiche.`,
			cannotDrop: 'Non è stato possibile toglierla: nel frattempo è cambiata.',
			newName: (name, kind) => `Creare una voce per ${name} (${kind})?`,
			createEntry: 'Crea la voce',
			notAnEntry: 'No',
			created: (name) => `${name} ora \u00e8 una voce.`,
			openIt: 'Aprila'
		},

		aliases: {
			editButton: 'Modifica gli alias',
			addButton: 'Aggiungi un alias',
			formLabel: 'Alias di questa voce',
			textLabel: 'Alias',
			languageLabel: 'Lingua',
			untaggedOption: 'nessuna lingua',
			removeButton: 'Rimuovi questo alias',
			save: 'Salva',
			cancel: 'Annulla',
			empty: 'Nessun alias per ora.',
			hint: 'Ogni alias collega una menzione, in qualsiasi lingua, a questa voce. Indica in che lingua \u00e8 un alias, oppure lascialo aperto.'
		},

		secrets: {
			hiddenBlock: 'Segreto \u00b7 resta nascosto anche quando riveli la voce',
			gmNoteBlock: 'Nota del GM \u00b7 mai mostrata ai giocatori'
		},

		visibility: {
			revealable: 'I giocatori non vedono nulla di questa voce finché non la riveli.',
			revealed: 'I giocatori possono leggere quello che ne hai rivelato.',
			kept: 'Questa voce la vedi solo tu. Non si può rivelare.',
			keptRevealed:
				'Questa voce la vedi solo tu: non è più nella wiki dei giocatori. Se la restituisci, rileggono subito ciò che leggevano prima, e nulla di più recente.',
			keep: 'Tienila solo per me',
			allow: 'Rendila rivelabile',
			giveBack: 'Restituiscila ai giocatori',
			failed: 'Non è stato possibile cambiarlo. Ricarica la pagina e riprova.'
		},
		older: {
			title: 'I giocatori leggono ancora una versione precedente di questa voce.',
			titleClaims:
				'I giocatori leggono ancora una versione precedente di ciò che hanno saputo su questa voce.',
			fenced:
				'Da allora hai nascosto del testo. Una frase riscritta prima di nasconderla può essere ancora in ciò che leggono i giocatori, finché non riveli questa versione.',
			see: 'Guarda cosa cambia',
			removed: 'Non leggeranno più',
			added: 'Leggeranno',
			whole: 'Tutto il testo che leggeranno',
			reveal: 'Rivela questa versione',
			changed: 'La voce è cambiata mentre la guardavi. Ricontrolla le differenze.',
			failed: 'Non è stato possibile rivelare questa versione. Ricarica la pagina e riprova.',
			link: (written, from, to) =>
				from === null
					? `Il collegamento “${written}” porterà a ${to}.`
					: to === null
						? `Il collegamento “${written}” non porterà più a ${from}.`
						: `Il collegamento “${written}”: ${from} \u2192 ${to}`,
			name: (from, to) => `Nome: ${from} \u2192 ${to}`,
			kind: (from, to) => `Tipo: ${from} \u2192 ${to}`,
			aliases: (from, to) => `Altri nomi: ${from || 'nessuno'} \u2192 ${to || 'nessuno'}`,
			pictures: (added, removed) => `Immagini: ${added} aggiunte, ${removed} tolte.`,
			cover: 'Cambia l’immagine di copertina.',
			sessions: (from, to) =>
				from === null
					? `fino alla sessione ${to}`
					: to === null
						? `dalla sessione ${from}`
						: `dalla sessione ${from} alla ${to}`
		},

		prose: {
			gmView: 'Vista GM',
			playersView: 'Vista giocatori',
			viewAriaLabel: 'Vista GM o giocatori',
			gmViewDescription: 'Vista GM: segreti e note del master visibili.',
			playerPreviewActive: 'Anteprima giocatori: quello che vede il tavolo.',
			noEntryNamed: (name) => `Nessuna voce si chiama ancora “${name}”`,
			playersViewNothing:
				'Il tavolo non vede nulla di questa voce: nella loro wiki non ha una pagina.',
			changeBarLabel: 'Una proposta \u00e8 in attesa su questo passaggio. Aprila per la revisione.'
		},

		language: {
			label: 'Lingua',
			autoDetect: 'Rilevamento automatico',
			unsure: 'Non sicuro / misto',
			detectedPrefix: (name) => `Rilevata: ${name}`,
			detectedUnknown: 'testo insufficiente per stabilirlo'
		},
		sessionOrdinal: {
			label: 'Numero della sessione',
			hint: 'Il posto di questa sessione nella linea del tempo del tavolo. Quando vale una relazione si legge rispetto a questo numero.',
			apply: 'Applica',
			saved: 'Salvato',
			blockersMore: (count) => `e altre ${count}`
		},

		cover: {
			placeholderAction: 'Aggiungi una copertina',
			placeholderHint: 'Carica un\u2019immagine, oppure generane una.',
			placeholderHintNoStyle:
				'Carica un\u2019immagine. Per generarne una serve uno stile immagine.',
			placeholderNoStyleLink: 'Imposta uno stile immagine nelle impostazioni'
		},

		complete: {
			button: 'Completa la voce',
			hint: (credits) =>
				`Una bozza completa per questa voce, ${credits} ${credits === 1 ? 'credito' : 'crediti'}.`,
			running: 'Il Loremaster sta scrivendo una bozza per questa voce',
			empty: 'Al momento non c\u2019è nulla da completare.',
			genericFailure: 'Non è stato possibile eseguire il completamento.',
			aiOff: 'La scrittura è disattivata per questo universo.',
			notReadYet: 'Non è ancora stata letta.'
		},

		sections: {
			ariaLabel: 'Dettagli della voce',
			relations: 'Relazioni',
			facts: 'Fatti',
			images: 'Immagini',
			history: 'Cronologia',
			audit: 'Verifica',
			// Issue #584: "Rivelato" agreed with the entry the panel renders on, which is a
			// place, a faction, a session or a character, and Italian gives each of those its
			// own gender ("luogo" against "fazione"). Worse, the same aside calls its subject
			// "la voce" throughout, so the two readings of the implied subject disagree about
			// which form is correct and no single participle can be right. Both lines are
			// noun-led instead, agreeing with "rivelazione", which the string supplies itself.
			// That is also the shape every sibling in this block already has ("Nessuna
			// relazione registrata finora", "Nessun fatto estratto finora").
			revealedIn: (sessionName, when) => `Rivelazione al gruppo: ${sessionName} \u00b7 ${when}`,
			revealedInPart: (sessionName, when) =>
				`Rivelazione parziale al gruppo: ${sessionName} \u00b7 ${when}`,
			notRevealed: 'Nessuna rivelazione al gruppo finora'
		},

		mark: {
			listHeading: 'Legami su cui nessuno ha deciso',
			listNote:
				'Sono nati prima di «Solo per te», senza una frase da cui giudicarli. Restano fuori dal tavolo finché non decidi.',
			keepAll: 'Solo per te, tutti questi',
			notSecretAll: 'Nessuno di questi è un segreto',
			keepAllFor: (entry) => `Solo per te, tutti quelli ${withArticle('di', entry)}`,
			notSecretAllFor: (entry) => `Non è un segreto, tutti quelli ${withArticle('di', entry)}`,
			keep: 'Solo per te',
			allow: 'Togli il segno',
			notSecret: 'Non è un segreto',
			unanswered: 'Nascosto al tavolo finché non decidi.',
			keepFor: (line) => `Solo per te: ${line}`,
			allowFor: (line) => `Togli il segno: ${line}`,
			notSecretFor: (line) => `Non è un segreto: ${line}`,
			failed: 'Non è stato possibile cambiarlo. Ricarica la pagina e riprova.'
		},
		relations: {
			empty: 'Nessuna relazione registrata finora.',
			explanation:
				'Una relazione compare quando viene accettata una proposta di propagazione o di importazione che la introduce.',
			intervalFrom: (ordinal) => `dalla sessione ${ordinal}`,
			intervalUntil: (ordinal) => `fino alla sessione ${ordinal}`,
			intervalFromUntil: (from, until) => `dalla sessione ${from} alla sessione ${until}`,
			intervalEdit: 'Quando',
			intervalEditFor: (relation) => `Quando vale: ${relation}`,
			intervalFormLabel: 'Quando vale questa relazione',
			intervalFromLabel: 'Dalla sessione',
			intervalUntilLabel: 'Fino alla sessione',
			intervalOpenOption: 'Nessun limite',
			intervalSessionOption: (ordinal, name) => `${ordinal}. ${name}`,
			intervalDateLabel: 'Data nel mondo',
			intervalDateHint: 'Come la dice il mondo. Nulla la ordina o la confronta.',
			intervalSave: 'Salva',
			intervalCancel: 'Annulla',
			intervalNoSessions:
				'Questo universo non ha ancora sessioni, quindi non c\u2019\u00e8 una sessione da cui farla iniziare o finire.',
			readBadge: 'letta',
			readNote: 'Letta dal testo di una voce. Non l\u2019hai impostata tu come relazione.',
			readToggle: 'Dal testo',
			readToggleFor: (relation) => `Dal testo: ${relation}`,
			derivedBadge: 'derivata',
			derivedNote:
				'Ricavata da altre relazioni, non scritta da nessuno. Vale solo dove valgono tutte le relazioni su cui si appoggia, e sparisce se una di esse sparisce.',
			chainToggle: 'Come ne deriva',
			chainToggleFor: (relation) => `Come ne deriva: ${relation}`,
			chainStated: (sourceKind) =>
				({
					gm: 'scritta da te',
					proposal: 'proposta accettata',
					import: 'importata',
					reading: 'letta dal testo',
					session: 'da una sessione',
					derived: 'derivata'
				})[sourceKind],
			chainRule: (rule) =>
				({
					inverse: 'la stessa relazione letta al contrario',
					symmetric: 'una relazione che vale in entrambi i sensi',
					transitive: 'una dopo l\u2019altra, quindi si concatenano'
				})[rule],
			chainFrom: (steps) => `da ${steps.join(' e ')}`
		},

		facts: {
			readBadge: 'letto',
			readNote: 'Letto dal testo di una voce. Non l\u2019hai impostato tu come fatto.',
			empty: 'Nessun fatto estratto finora.',
			explanation:
				"I fatti provengono dalla prosa della voce: per questa voce l'estrazione non è ancora stata eseguita."
		},

		history: {
			empty: 'Nessuna revisione finora.',
			explanation:
				'Una revisione compare quando una modifica a questa voce viene salvata e accettata.',
			revisionHuman: 'umano',
			revisionAiAccepted: 'IA \u00b7 accettata',
			proposalLink: 'Vedi la proposta',
			summary: (count, who, when) =>
				`${count === 1 ? '1 versione' : `${count} versioni`}, l\u2019ultima ${who ? `di ${who}` : 'da una proposta'}, ${when}.`,
			open: 'Apri la storia',
			title: (entryName) => `Storia ${withArticle('di', entryName)}`,
			back: 'Torna alla voce',
			versionsHeading: 'Versioni',
			version: (n) => `Versione ${n}`,
			current: 'attuale',
			restoredBy: (name) => `ripristinata da ${name}`,
			acceptedBy: (name) => `accettata da ${name}`,
			sameAs: (n) => `Stesso testo della versione ${n}`,
			compareHeading: 'Cosa cambia tra due versioni',
			from: 'Da',
			to: 'A',
			compare: 'Confronta',
			identical: 'Il testo \u00e8 uguale in entrambe.',
			renamed: (from, to) => `Nome: ${from}, poi ${to}.`,
			otherNames: (from, to) => `Altri nomi: ${from}, poi ${to}.`,
			none: 'nessuno',
			seeChanges: 'Vedi cosa cambia',
			seeChangesOf: (n) => `Vedi cosa cambia nella versione ${n}`,
			restore: 'Ripristina',
			restoreOf: (n) => `Ripristina la versione ${n}`,
			restoreFor: (credits) =>
				`Ripristina \u00b7 fino a ${credits} ${credits === 1 ? 'credito' : 'crediti'}`,
			opensSecret:
				'Ripristinandola torna in chiaro un testo che ora tieni segreto. Controllalo prima di rivelare la voce.',
			restoreNote:
				'Il ripristino scrive quel testo come nuova versione. Nessuna versione viene rimossa, la voce tiene il suo nome e i giocatori leggono quello che leggevano finch\u00e9 non lo riveli di nuovo.',
			restored: (version, as) => `La versione ${version} \u00e8 tornata, come versione ${as}.`,
			changed:
				'La voce \u00e8 cambiata mentre guardavi. Ricontrolla le versioni prima di ripristinare.'
		},

		audit: {
			title: (sides) => (sides === 2 ? 'Queste due frasi non tornano' : 'Queste frasi non tornano'),
			dismiss: 'Va bene cos\u00ec',
			left: 'Lasciata cos\u00ec',
			open: (entryName) => `Apri ${entryName}`,
			empty: 'Nessuna segnalazione su questa voce al momento.',
			disclaimer: 'Da controllare, non necessariamente sbagliato.',
			toCheck: (count) => (count === 1 ? '1 da controllare' : `${count} da controllare`),
			ruleKicker: 'Da una regola',
			ruleNote: 'Segnalata da una regola sulle affermazioni, senza alcun modello.',
			readingWrong: 'La lettura \u00e8 sbagliata',
			readingWrongHint: 'Toglie questa lettura e ricorda che era sbagliata.',
			mark: {
				entry: (name) => `Non torna con una frase ${withArticle('di', name)}. Guardale insieme.`,
				here: 'Non torna con un\u2019altra frase di questa voce. Guardale insieme.',
				record: (name) =>
					`Non torna con un dato registrato ${withArticle('su', name)}. Guardali insieme.`,
				itself: 'Due cose che questa frase dice non tornano. Guardale.',
				numbered: (label, n, total) => `${label} (${n} di ${total})`
			},
			readingCorrectionRefused: 'Questa affermazione non si pu\u00f2 correggere da qui.'
		},

		media: {
			aiOffBanner:
				'La generazione è disattivata per questo universo. Le immagini esistenti restano visibili qui sotto, ma non se ne possono generare di nuove finché non viene riattivata.',
			empty: 'Nessuna immagine finora.',
			explanation:
				'Le immagini si generano su richiesta, con un clic che chiede sempre conferma della spesa.',
			generatedBadge: 'Generata',
			generateButton: 'Genera immagine',
			noStyle: {
				notice: 'Questo universo non ha ancora uno stile immagine impostato.',
				link: 'Impostane uno nelle impostazioni'
			},
			candidatesSummary: (reusedFromCache, multiple) => {
				const lead = reusedFromCache
					? 'Recuperata dalla cache di similarità - nessun addebito.'
					: 'Generata:';
				return multiple ? `${lead} scegline una da inserire.` : lead;
			},
			insert: 'Inserisci',
			inserting: 'Inserimento in corso\u2026',
			discard: 'Scarta',
			styleOverrideLabel:
				'Stile personalizzato per questa voce (lascia vuoto per usare lo stile dell\u2019universo)',
			save: 'Salva',
			cancel: 'Annulla',
			genericGenerationFailedWithStatus: (status) => `Generazione non riuscita (${status})`,
			genericGenerationFailed: 'Generazione non riuscita',
			genericInsertFailedWithStatus: (status) => `Inserimento non riuscito (${status})`,
			genericInsertFailed: 'Inserimento non riuscito',
			styleSaveFailedWithStatus: (status) => `Salvataggio dello stile non riuscito (${status})`,
			genericStyleSaveFailed: 'Salvataggio dello stile non riuscito',
			dialogTitle: (entityName) => `Genera immagine: ${entityName}`,
			howManyAriaLabel: 'Quante immagini',
			styleLabel: (modifier) =>
				`Stile: ${modifier && modifier.length > 0 ? modifier : 'nessuno impostato'}`,
			editStyle: 'modifica',
			fourOptions: 'Quattro opzioni tra cui scegliere',
			oneImage: 'Un\u2019immagine',
			notConfigured: 'non configurato',
			suggestedForCharacter: '\u00b7 consigliato per un personaggio',
			creditsLabel: (count) => {
				const n = numberFormat('it', { maximumFractionDigits: 0, useGrouping: 'always' }).format(
					count
				);
				const form = pluralRules('it').select(Math.round(count));
				return form === 'one' ? `${n} credito` : `${n} crediti`;
			},
			privateHint:
				'Un candidato generato non appartiene a nessuno finché non lo inserisci qui - non raggiunge mai da solo la wiki dei giocatori.',
			generateAction: 'Genera',
			generating: 'Generazione in corso\u2026',
			upload: {
				button: 'Carica immagine',
				uploading: 'Caricamento in corso\u2026',
				uploadedBadge: 'Caricata',
				noFile: 'Scegli un file da caricare.',
				tooLarge: (maxMegabytes) => `L\u2019immagine supera il limite di ${maxMegabytes} MB.`,
				limit: (maxMegabytes) => `PNG, JPEG o WebP, fino a ${maxMegabytes} MB.`,
				unsupportedType: 'Puoi caricare solo immagini PNG, JPEG o WEBP.',
				typeMismatch: 'Il tipo dichiarato del file non corrisponde al suo contenuto.',
				genericUploadFailedWithStatus: (status) => `Caricamento non riuscito (${status})`,
				genericUploadFailed: 'Caricamento non riuscito'
			},
			inBody: {
				toolbarTitle: 'Inserisci un\u2019immagine nel testo',
				dialogTitle: 'Scegli un\u2019immagine',
				existingHeading: 'Le immagini di questa voce',
				emptyExisting:
					'Nessuna immagine collegata a questa voce - caricane o generane una qui sotto.',
				generateHeading: 'Generane una nuova',
				sceneCost: (credits) =>
					`Un\u2019immagine panoramica della scena di questa voce, ${credits} ${credits === 1 ? 'credito' : 'crediti'}.`,
				sceneNotConfigured: 'Nessun modello di immagini configurato per le scene.',
				generateButton: 'Genera',
				insertThisImage: 'Inserisci questa immagine',
				useThisOne: 'Usa questa',
				generateFailedWithStatus: (status) => `Generazione non riuscita (${status})`,
				generateFailed: 'Generazione non riuscita',
				attachFailedWithStatus: (status) =>
					`Collegamento dell\u2019immagine non riuscito (${status})`,
				attachFailed: 'Collegamento dell\u2019immagine non riuscito',
				width: {
					heading: 'Larghezza',
					ariaLabel: 'Larghezza dell\u2019immagine nel testo',
					third: 'Un terzo',
					twoThirds: 'Due terzi',
					full: 'Intera'
				}
			},
			/** Issue #255: affina un candidato con un'istruzione invece di un tiro nuovo. */
			regenerate: {
				trigger: "Affina con un'istruzione",
				dialogTitle: (entityName) => `Rigenera: ${entityName}`,
				hint: "Parte dall'immagine che stai guardando, non da un tiro nuovo: stessa entità e stesso stile, cambia solo quello che chiedi.",
				instructionLabel: 'Cosa non va?',
				instructionPlaceholder: "più vecchio, e senza l'elmo",
				action: 'Rigenera',
				regenerating: 'Rigenerazione in corso\u2026',
				instructionMustBeString: 'instruction deve essere una stringa',
				fromAssetIdMustBeString: 'fromAssetId deve essere una stringa',
				sourceHasNoPrompt: 'Quell\u2019immagine non ha un prompt salvato da cui rigenerare.'
			},
			// #382/#385, decisioni R7/R10: l'audience di un'immagine segue la sua voce, e
			// collegarla è l'accettazione - questo blocco si riduce all'unica eccezione che un
			// GM può ancora impostare, `gm_only`, più la frase sotto la griglia che spiega il
			// comportamento predefinito.
			publish: {
				gmOnlyBadge: 'Solo GM',
				label: 'Solo GM',
				ariaLabel: 'Chi può vedere questa immagine',
				explanation:
					'I giocatori vedono le immagini di una voce non appena la voce stessa viene rivelata. Segna un\u2019immagine come Solo GM per tenerla comunque nascosta.',
				gmOnlyMustBeBoolean: 'gmOnly deve essere un booleano',
				genericUpdateFailedWithStatus: (status) => `Aggiornamento non riuscito (${status})`,
				genericUpdateFailed: 'Aggiornamento non riuscito'
			},

			cover: {
				badge: 'Copertina',
				useLabel: 'Usa come copertina',
				removeLabel: 'Rimuovi da copertina',
				replaceLabel: 'Sostituisci copertina',
				saving: 'Salvataggio in corso\u2026',
				explanation:
					'La copertina compare sopra il titolo di questa voce. I giocatori la vedono quando la voce viene rivelata, a meno che non sia segnata come Solo GM - la stessa regola di ogni altra immagine qui.',
				mediaAssetIdMustBeStringOrNull: 'mediaAssetId deve essere una stringa oppure null',
				mustBeAnImage: 'Solo un\u2019immagine può essere una copertina',
				genericCoverFailedWithStatus: (status) =>
					`Impostazione della copertina non riuscita (${status})`,
				genericCoverFailed: 'Impostazione della copertina non riuscita'
			},
			delete: {
				label: 'Elimina',
				confirmLabel: 'Conferma eliminazione',
				deleting: 'Eliminazione in corso\u2026',
				refusedCover:
					'Questa immagine è la copertina di questa voce. Rimuovila da copertina prima di eliminarla.',
				refusedInBody:
					'Questa immagine è usata nel testo di questa voce. Rimuovila dal testo prima di eliminarla.',
				genericDeleteFailedWithStatus: (status) => `Eliminazione non riuscita (${status})`,
				genericDeleteFailed: 'Eliminazione non riuscita'
			},
			gallery: {
				dialogTitle: (entityName) => `Immagini: ${entityName}`,
				closeLabel: 'Chiudi',
				openLabel: 'Apri la galleria',
				count: (n) => (n === 1 ? '1 immagine' : `${n} immagini`)
			}
		},

		pause: {
			heading: 'Su quello che hai appena scritto',
			newName: (name) => `${name}: una voce nuova?`,
			kind: 'Tipo',
			ended: (name, status, session) => `${name}: ${status}, dalla sessione ${session}.`,
			quoted: 'Dove il canone lo dice',
			unquoted: 'Registrato senza una frase.',
			wouldRead: 'Salvando verrebbe letto',
			announce: (names) => `Accanto al testo: ${names}`,
			failed: 'Non ha funzionato. Riprova.'
		},
		editor: {
			save: 'Salva',
			saving: 'Salvataggio…',
			saveFor: (credits) =>
				`Salva \u00b7 fino a ${credits} ${credits === 1 ? 'credito' : 'crediti'}`,
			bodyAriaLabel: 'Corpo della voce, markdown',
			names: {
				linkAsYouType: 'Collega i nomi mentre scrivi',
				linked: (name) => `Collegamento ${withArticle('a', name)}. Annulla per toglierlo.`,
				sample: 'Nome',
				unknown: 'Nessuna voce ha ancora questo nome.',
				ambiguous: 'Due voci hanno questo nome: scegli con [[.'
			},
			view: {
				ariaLabel: 'Vista editor',
				write: 'Scrivi',
				preview: 'Anteprima',
				previewAriaLabel: 'Anteprima della voce, come la mostra la pagina',
				previewEmpty: 'Non c\u2019\u00e8 ancora niente da vedere in anteprima.'
			},
			imageWidth: {
				ariaLabel: 'Cambia la larghezza di questa immagine',
				third: 'Un terzo',
				twoThirds: 'Due terzi',
				full: 'Intera'
			}
		},

		toolbar: {
			ariaLabel: 'Formattazione',
			bold: 'Grassetto',
			italic: 'Corsivo',
			heading: 'Titolo',
			list: 'Elenco puntato',
			quote: 'Citazione',
			link: 'Link',
			mention: 'Menzione'
		},

		mentionMenu: {
			ariaLabel: 'Suggerimenti di menzione',
			matching: (query) => `Corrispondenze per "${query}"`,
			noExactMatch: 'Nessuna corrispondenza esatta',
			noMatchBefore: (query) => `Nessuna voce di nome "${query}" ancora. Chiudila con`,
			noMatchAfter: 'per lasciare una menzione non risolta.',
			aliasLabel: (aliases) => `alias: ${aliases}`
		},

		errors: {
			universeNotFound: (slug) => `Nessun universo chiamato "${slug}"`,
			entryNotFound: (slug, universeName) =>
				`Nessuna voce chiamata "${slug}" ${withArticle('in', universeName)}`,
			viewerGmSide: 'Può farlo solo chi gestisce il mondo. Leggilo dalla pagina dei giocatori.',
			missingBody: 'Corpo mancante',
			missingLanguageChoice: 'Scelta della lingua mancante',
			unknownLanguage: (choice) => `Lingua sconosciuta "${choice}"`,
			aliasesInvalid: 'Non \u00e8 stato possibile leggere gli alias',
			aliasLanguageUnknown: (language) => `Lingua sconosciuta "${language}"`,
			missingClaims: 'Relazione mancante',
			intervalInvalid: 'Una relazione non pu\u00f2 finire prima di iniziare',
			intervalNotOrdinal: 'Una sessione \u00e8 un numero intero da 1 in su',
			intervalLabelTooLong: 'La data nel mondo pu\u00f2 avere al massimo 200 caratteri',
			intervalSessionMissing: (ordinals) => `Questo universo non ha la sessione ${ordinals}`,
			intervalDerived:
				'Una relazione derivata non ha date proprie: modifica le relazioni su cui si appoggia',
			intervalDuplicate:
				'Un\u2019altra relazione della stessa fonte dice gi\u00e0 questo per quell\u2019intervallo',
			claimNotFound: 'Questa relazione non esiste pi\u00f9',
			ordinalInvalid: 'Il numero di una sessione \u00e8 un intero da 1 in su',
			ordinalNotASession: 'Solo una sessione ha un numero',
			ordinalTaken: (ordinal, sessionName) =>
				`${sessionName} \u00e8 gi\u00e0 la sessione ${ordinal}`,
			ordinalCrossesClaims: (from, to, count) =>
				`Spostare questa sessione da ${from} a ${to} cambierebbe il significato di ${count} relazion${count === 1 ? 'e' : 'i'}: ${count === 1 ? 'il suo' : 'il loro'} intervallo inizia o finisce nel mezzo. Modifica prima quelle.`,
			completeCannotRun: (message) => `Impossibile eseguire il completamento: ${message}`,
			modifierMustBeString: 'modifier deve essere una stringa',
			featureInvalid: 'feature deve essere "portrait", "variants" o "scene"',
			generationOff: 'La generazione è disattivata per questo universo.',
			notEnoughCredits: 'Crediti insufficienti per generare questa immagine.',
			mediaAssetIdMustBeString: 'mediaAssetId deve essere una stringa',
			noSuchGeneratedImage: 'Nessuna immagine generata di questo tipo in questo universo',
			alreadyAttached: 'Quell\u2019immagine è già allegata a una voce, oppure non esiste.',
			noSuchImage: 'Nessuna immagine di questo tipo in questo universo'
		}
	},

	proposals: {
		title: 'Da decidere',

		provenance: (trigger, entityName) => {
			// Una chiamata di strumento legge il trigger prima del nome della voce, come Chiedi
			// (LOR-1313): una proposta su Aldric da un assistente non è una modifica del GM.
			if (trigger === 'tool') {
				return entityName
					? `una chiamata di strumento ${withArticle('su', entityName)}`
					: 'una chiamata di strumento';
			}
			// "Chiedi" è il nome della modalità nell'interfaccia, quindi la provenienza la
			// chiama così (issue #270): una proposta nata da una domanda su Cairnmouth non è
			// una modifica di Cairnmouth.
			if (trigger === 'ask') {
				return entityName
					? `una domanda al Loremaster ${withArticle('su', entityName)}`
					: 'una domanda al Loremaster';
			}
			if (entityName) return `una modifica ${withArticle('di', entityName)}`;
			const labels: Record<string, string> = {
				save: 'una modifica',
				complete: 'un completamento',
				audit: 'un controllo',
				import: "un'importazione",
				table: 'la modalità tavolo',
				manual: 'un tipo di legame che hai scritto'
			};
			return labels[trigger] ?? trigger;
		},

		queue: {
			left: (count) =>
				count === 1
					? 'Una cosa sola. Resta qui finch\u00e9 non la decidi.'
					: `${count} cose, una alla volta. Quello che non decidi resta qui.`,
			empty: 'Qui arriva quello che una tua modifica tocca nelle altre voci.',
			emptyAction: 'Scrivi una voce',
			done: 'Hai deciso tutto',
			doneHint: 'La prossima volta che cambi una voce, trovi qui quello che tocca.',
			home: 'Torna alla panoramica',
			filterLabel: 'Mostra',
			all: 'Tutto',
			edits: 'Modifiche',
			flags: 'Non torna',
			imports: 'Import',
			assistants: 'Assistenti',
			fromEdit: (entryName) =>
				entryName
					? `Dalla tua modifica ${/^[aA\u00e0\u00c0]/.test(entryName) ? 'ad' : 'a'} ${entryName}`
					: 'Da una tua modifica',
			flagsGroup: 'Non torna',
			fromDeletion: (name) => `Dopo aver eliminato ${name}`,
			mentions: 'una menzione da sistemare',
			fromImport: (playbook, when) => `Dall\u2019importazione ${playbook}, ${when}`,
			fromAssistant: (client) => `Da ${client}`,
			fromPlan: (provenance) => `Dopo ${provenance}`,
			fromTable: 'Abbozzate preparando il tavolo',
			toPrepare: 'da preparare',
			twoSentences: 'due frasi',
			severalSentences: 'più frasi',
			newName: 'un nome senza voce',
			noText:
				'Il testo non \u00e8 ancora scritto. Prepararlo costa crediti; toglierla non scrive nulla.',
			drop: 'Togli',
			importDone: 'Di questa importazione non aspetta più niente.',
			back: 'Torna alla lista',
			listLabel: 'Cose che aspettano una decisione',
			cardLabel: 'La decisione in vista',
			loading: 'Apro la scheda',
			more: (count) => `Mostra altre ${count}`,
			acceptedToast: (entityName) =>
				entityName ? `Proposta accettata: ${entityName}` : 'Proposta accettata',
			undo: 'Annulla',
			keyboardNext: 'successiva',
			keyboardPrevious: 'precedente',
			keyboardAccept: 'accetta',
			keyboardReject: 'rifiuta',
			keyboardUndo: 'annulla'
		},

		diffCard: {
			keptPassage: (block) =>
				block === 'secret'
					? 'Nascosto ai giocatori: un segreto'
					: 'Nascosto ai giocatori: una nota del GM',
			openKept: 'Scrivi il nuovo passo nel testo aperto',
			openKeptNote:
				'Ciò che questa bozza aggiunge su un segreto resta nascosto ai giocatori. Nel testo aperto, rivelare la voce può mostrarglielo.',
			newEntry: 'Nuova voce',
			accepted: 'accettata',
			rejected: 'rifiutata',
			accept: 'Accetta',
			reject: 'Rifiuta',
			undo: 'Annulla',
			changedRegions: (count) => `${count} punti modificati`,
			unchangedUnits: (count) =>
				count === 1 ? '1 frase non modificata' : `${count} frasi non modificate`,
			removedLabel: 'Rimosso:',
			addedLabel: 'Aggiunto:',
			changedLabel: 'Riscritto:',
			mention: {
				badge: 'menzione',
				intro: (name) => `Questa voce cita ${name}, che hai eliminato.`,
				cite: (entryName) => `${capitalized(withArticle('in', entryName))}`,
				choice: (count) =>
					count === 1
						? 'Se tieni il nome il testo resta uguale, senza link. Se rimuovi, togli dalla voce la frase qui sopra.'
						: 'Se tieni il nome il testo resta uguale, senza link. Se rimuovi, togli dalla voce le frasi qui sopra.',
				shared: (other) =>
					`Anche ${other} si chiama così: se lasci così, il collegamento porta lì.`,
				gone: (name) => `Questa voce non cita più ${name}.`,
				keep: 'Tieni il nome',
				remove: (count) => (count === 1 ? 'Rimuovi la frase' : 'Rimuovi le frasi'),
				leave: 'Lascia così'
			},
			kindLabel: (kind) => {
				const labels: Record<string, string> = {
					create: 'nuovo',
					update: 'modifica',
					relation: 'relazione',
					draft_entity: 'bozza',
					flag: 'segnalazione',
					relation_type_reuse: 'riusa tipo',
					relation_type_widen: 'amplia tipo',
					relation_type_new: 'nuovo tipo',
					value_claim: 'affermazione'
				};
				return labels[kind] ?? kind;
			},
			originLabel: (origin) => {
				if (origin === 'gm') return null;
				if (origin.startsWith('mcp:')) return `Da ${origin.slice(4)} (MCP)`;
				const labels: Record<string, string> = {
					loremaster: 'Dal Loremaster',
					import: "Da un'importazione",
					session: 'Da una sessione'
				};
				return labels[origin] ?? `Da ${origin}`;
			},
			renamed: (from, to) => `Nuovo nome: ${to} (ora ${from})`,
			namesAdded: (names) => `Altri nomi aggiunti: ${names}`,
			namesRemoved: (names) => `Altri nomi tolti: ${names}`,
			movedOn:
				'La voce è cambiata dopo questa bozza, in un passaggio che la bozza riscrive, quindi non si può accettare: cancellerebbe la tua modifica. Rifiutala, oppure fai la modifica nella voce.',
			currentText: 'La voce ora dice',
			endTie: 'Chiudere il legame',
			valueClaimValue: (value) => `\u201c${value}\u201d`,
			onlyYou: 'Solo per te: resta fuori dal tavolo e dalla wiki dei giocatori',
			entityTypeLabel: (type) => {
				const labels: Record<string, string> = {
					character: 'personaggio',
					place: 'luogo',
					faction: 'fazione',
					item: 'oggetto',
					event: 'evento',
					session: 'sessione',
					relation: 'relazione'
				};
				return labels[type] ?? type;
			},
			rejectReasonLabel: (value) => PROPOSAL_REJECT_REASON_LABELS_IT[value] ?? value,
			waitingOnEntries: (names) =>
				`Accetta prima ${names}, poi questo collegamento potrà essere accettato`,
			supersededEndpoint: 'Scartato: una voce necessaria a questo collegamento è stata rifiutata',
			supersededSource: 'Ritirato: la pagina non lo dice più',
			supersededName: 'Ritirato: nome di un’altra voce',
			sameAs: {
				question: 'È la stessa voce?',
				source: (path) =>
					path ? `Anche in questa importazione, da "${path}"` : 'Già nel tuo mondo',
				same: (name) => `Sì, è "${name}"`,
				orNew: 'Con Accetta resta una voce a sé.',
				joined: "Unita all'altra scheda"
			},
			gmOnly: 'Solo per il GM',
			notAdmittedNotice: (typeLabel, fromLabel, toLabel) =>
				`Questo collegamento richiede che "${typeLabel}" ammetta ${fromLabel} verso ${toLabel}.`,
			notAdmittedWidenButton: 'Consentilo e accetta',
			notAdmittedShipped: (typeLabel) =>
				`"${typeLabel}" fa parte del catalogo di Canonry e cambia solo con una nuova versione.`,
			notAdmittedShippedLink:
				'Aggiungi una tua versione di questo tipo nelle impostazioni dei tipi di relazione.'
		},

		filterBuckets: {
			all: 'Tutti',
			character: 'Personaggi',
			place: 'Luoghi',
			faction: 'Fazioni',
			item: 'Oggetti',
			event: 'Eventi',
			session: 'Sessioni',
			relation: 'Relazioni',
			relation_type: 'Vocabolario'
		},

		relationVocab: {
			reuseHeading: 'Riusa un tipo di relazione esistente',
			widenHeading: 'Amplia un tipo di relazione esistente',
			newHeading: 'Nuovo tipo di relazione',
			askReuse: 'Il modello lo ha chiamato in un altro modo: ecco il tipo a cui si riferisce.',
			askWiden: 'Questo tipo esiste già, ma non ammette ancora questa coppia di elementi.',
			askNew: 'Questo mondo non ha ancora questo tipo di relazione.',
			reuseType: (label, inverseLabel) =>
				`Riusa il tuo tipo esistente "${label}" / "${inverseLabel}"`,
			admitsCurrently: (pairs) => `Attualmente ammette ${pairs}.`,
			widensTo: (fromLabel, toLabel) =>
				`Lo amplia per ammettere anche ${fromLabel} \u2192 ${toLabel}.`,
			newAdmits: (pairs) => `Ammetterebbe ${pairs}.`,
			writtenByYou:
				'Questo tipo di legame lo hai scritto tu. Non è nel catalogo finché non lo accetti.',
			yourReason: 'Il tuo motivo',
			waitingCount: (count) => {
				const form = pluralRules('it').select(count);
				return `${count} ${form === 'one' ? 'relazione in attesa' : 'relazioni in attesa'} di questo`;
			},
			unblocks: (count) => {
				const form = pluralRules('it').select(count);
				return `sblocca ${count} ${form === 'one' ? 'relazione' : 'relazioni'}`;
			},
			cardinalityLabel: (cardinality) => {
				const labels: Record<string, string> = {
					one_to_one: 'uno a uno',
					one_to_many: 'uno a molti',
					many_to_one: 'molti a uno',
					many_to_many: 'molti a molti'
				};
				return labels[cardinality] ?? cardinality;
			}
		},

		evidence: {
			button: 'Mostra la fonte',
			embeddingOnly: 'Solo similarità di embedding',
			instructionOnly: 'La tua richiesta al Loremaster, non un collegamento nel canone',
			close: 'Chiudi',
			reasonRelation: (path, hops) => {
				const form = pluralRules('it').select(hops);
				return `relazione ${path}, ${hops} ${form === 'one' ? 'salto' : 'salti'}`;
			},
			reasonRelationRead: 'attraverso una relazione letta dal testo',
			reasonRelationDerived: 'attraverso una relazione ricavata da una regola',
			reasonMention: (direction, matchedText) =>
				`menzione ${direction === 'forward' ? 'in avanti' : "all'indietro"} ("${matchedText}")`,
			reasonEmbedding: 'solo somiglianza testuale, nessun collegamento nel grafo',
			reasonInstruction: 'quello che hai chiesto al Loremaster, da cui è stata scritta',
			reasonEntryQuote: (entryName) => `una frase di "${entryName}"`,
			reasonSourceQuote: (source, verified) =>
				verified
					? `citato da "${source}"`
					: `citato da "${source}", non verificato con nulla di quello che c'è qui`,
			sourceUnchecked: 'Una citazione che Canonry non può verificare, non una frase del tuo canone',
			reasonImportAmbiguous: (path, count, page) => {
				const form = pluralRules('it').select(count);
				return `corrispondenza ambigua in "${path ?? "l'import"}"${page ? `, pagina ${page}` : ''}, con ${count} ${form === 'one' ? 'voce' : 'voci'}`;
			},
			reasonImportMatched: (path, page) =>
				`corrisponde a una voce esistente in "${path ?? "l'import"}"${page ? `, pagina ${page}` : ''}`,
			reasonImportExtracted: (path, page) =>
				`estratto da "${path ?? "l'import"}"${page ? `, pagina ${page}` : ''}`
		},

		rejectChips: {
			prompt: 'Perché no?',
			wrong: PROPOSAL_REJECT_REASON_LABELS_IT.wrong,
			alreadyTrue: PROPOSAL_REJECT_REASON_LABELS_IT['already true'],
			notCanonYet: PROPOSAL_REJECT_REASON_LABELS_IT['not canon yet'],
			tooMuch: PROPOSAL_REJECT_REASON_LABELS_IT['too much'],
			prose: PROPOSAL_REJECT_REASON_LABELS_IT.prose,
			other: 'Altro\u2026',
			otherPlaceholder: 'dicci di più\u2026',
			save: 'Salva'
		},

		inline: {
			regionLabel: 'Proposte che aspettano una tua decisione',
			heading: (pending) =>
				pending === 1 ? '1 proposta da rivedere' : `${pending} proposte da rivedere`,
			headingSettled: 'Nessuna proposta in attesa qui',
			position: (index, total) => `${index} di ${total}`,
			announced: (decision, name, position, total, shown) => {
				const done = {
					accept: 'Accettata',
					reject: 'Scartata',
					undo: 'Annullata',
					leave: 'Lasciata cos\u00ec',
					drop: 'Tolta'
				}[decision];
				return `${done}: ${name}. Ora ${position} di ${total}: ${shown}.`;
			},
			failed: (message) => `Non è stato possibile registrare la decisione: ${message}`,
			awaitingDiff: (count) =>
				count === 1
					? '1 candidata su questa voce non ha ancora una bozza.'
					: `${count} candidate su questa voce non hanno ancora una bozza.`,
			awaitingDiffLink: 'guardale in Da decidere'
		},

		errors: {
			proposalNotFound: 'Questa proposta non esiste in questo universo.',
			unknownAction: 'Decisione non riconosciuta.',
			missingRejectReason: 'Manca il motivo del rifiuto.',
			notRejected: 'Questa proposta non è stata rifiutata.',
			plotNotKept:
				'Qui non è stato possibile nascondere queste frasi ai giocatori, quindi non è cambiato nulla. Dopo aver accettato, modifica la voce.',
			cardChanged:
				'Un’importazione ha cambiato questa scheda dopo che l’hai aperta. Rileggila, poi decidi.',
			entryMovedOn:
				'La voce è cambiata dopo questa bozza. Non è stato scritto nulla: guarda cosa dice ora.',
			undoChangedSince:
				'La voce è stata modificata dopo quell’accettazione, quindi annullare cancellerebbe anche la modifica. Non è stato annullato nulla.',
			predicateInvalid:
				'Questo tipo di legame non è più compatibile con il catalogo (un tipo che nomina è cambiato). Non è stato aggiunto nulla: riscrivilo.',
			predicateLabelTaken:
				'Nel frattempo l\u2019universo ha ottenuto un tipo di legame con questa etichetta. Non è stato aggiunto nulla: riscrivilo con un\u2019altra etichetta.',
			sameAsNotOffered: 'Questa scheda non lo chiede più. Ricarica per vedere cosa chiede ora.',
			predicateInverseGone:
				"Il tipo di legame di cui questo doveva essere l'inverso non c'è più o nel frattempo ha già un inverso. Non è stato aggiunto nulla: riscrivilo."
		}
	},

	import: {
		review: {
			stillImporting: (count) =>
				`Importazione in corso — ${count} ${count === 1 ? 'proposta' : 'proposte'} finora.`,
			statusNote: {
				stoppedAtCeiling: (note) =>
					note
						? `Import in pausa al tetto di credito: ${note}`
						: 'Import in pausa al tetto di credito — riavvialo per continuare da dove si era fermato.',
				switchedOff: (note) => `Import in pausa: ${note}`,
				cancelled: (note) => (note ? `Import annullato: ${note}` : 'Import annullato.'),
				failed: (note) => (note ? `Import non riuscito: ${note}` : 'Import non riuscito.')
			},
			documentsProgress: (settled, total) =>
				`${settled} di ${total} document${total === 1 ? 'o' : 'i'} elaborat${total === 1 ? 'o' : 'i'}`,
			matched: {
				heading: (count) =>
					count === 1
						? '1 nota corrisponde a una voce che hai gi\u00e0'
						: `${count} note corrispondono a voci che hai gi\u00e0`,
				outcome: {
					unchanged: 'invariata dall\u2019ultima importazione',
					nothing_new: 'niente di nuovo da aggiungere',
					update: '\u00e8 stato proposto un aggiornamento'
				}
			},
			missing: {
				heading: (count) =>
					count === 1
						? '1 entità risulta mancante in questo import'
						: `${count} entità risultano mancanti in questo import`,
				explanation:
					'Esistevano dopo un import precedente di questa fonte ma non sono state trovate questa volta. Non è stato cancellato nulla — apri ciascuna e decidi cosa significa.'
			},
			errors: {
				relationEndpointNotAccepted:
					"Questo collegamento nomina una voce che l'import sta ancora proponendo. Accetta prima quella voce.",
				notAdmitted: (typeLabel, fromLabel, toLabel) =>
					`"${typeLabel}" non ammette ${fromLabel} verso ${toLabel}.`,
				relationTypeNotOwned: 'Solo un tipo creato da questo universo può essere ampliato.'
			}
		},

		outcomeNote: {
			finished: (documents, proposals) =>
				`${documents} ${documents === 1 ? 'documento elaborato' : 'documenti elaborati'}, ${proposals} ${proposals === 1 ? 'proposta generata' : 'proposte generate'}`,
			noDocuments: 'Nessun documento da elaborare.',
			rulesOnly: 'Nessun documento andava letto da un modello.',
			notRead: (count) =>
				count === 1
					? 'La generazione è disattivata: 1 documento non è stato letto.'
					: `La generazione è disattivata: ${count} documenti non sono stati letti.`,
			interrupted:
				'L’importazione si è fermata prima della fine. Quello che ha proposto resta: decidilo prima di riavviarla, così niente viene proposto due volte.',
			noCredits:
				'I tuoi crediti non bastano più per questa importazione, che quindi non è andata avanti. Quello che ha letto resta: continuala quando i crediti coprono il resto.',
			waiting: (documents, pages) => {
				// Nessuna pagina quando tutto ciò che resta è già stato pagato.
				const size = pages === 0 ? '' : `, ${pages} pagin${pages === 1 ? 'a' : 'e'}`;
				return `Da leggere: ${documents} document${documents === 1 ? 'o' : 'i'}${size}. Quello che ha letto resta: continua l’import quando i crediti ne coprono di più.`;
			},
			unchanged: (documents) =>
				documents === 1
					? "Nulla di cambiato: l'unico documento corrisponde a ciò che era già stato importato."
					: `Nulla di cambiato: tutti i ${documents} documenti corrispondono a ciò che era già stato importato.`,
			stoppedNoOffender: (documents, proposals) =>
				`Interrotto prima della fine: ${documents} ${documents === 1 ? 'documento concluso' : 'documenti conclusi'}, ${proposals} ${proposals === 1 ? 'proposta generata' : 'proposte generate'}`,
			embeds: (path, count) =>
				count === 1
					? `1 file incorporato è stato lasciato fuori, perché un parser non legge immagini né suoni: ${path}`
					: `${count} file incorporati sono stati lasciati fuori, perché un parser non legge immagini né suoni, tra cui ${path}`,
			tooLong: (path, count) =>
				count === 1
					? `${path} non è stato proposto: il testo è troppo lungo perché l’editor possa salvarlo`
					: `${count} testi non sono stati proposti, troppo lunghi perché l’editor possa salvarli, tra cui ${path}`,
			cutPages: (path, count) =>
				count === 1
					? `${path} è lunga: la parte finale non è stata guardata per ciò che dice di altre voci`
					: `${count} pagine sono lunghe, tra cui ${path}: la loro parte finale non è stata guardata per ciò che dicono di altre voci`,
			readSince: (path, count) =>
				count === 1
					? `1 documento non è stato letto, perché un import successivo lo aveva già letto: ${path}`
					: `${count} documenti non sono stati letti, perché un import successivo li aveva già letti, il primo è ${path}`,
			passedOver: (path, count) =>
				count === 1
					? `1 documento non è stato letto, perché non rientra nel tuo piano: ${path}`
					: `${count} documenti non sono stati letti, perché non rientrano nel tuo piano, il primo è ${path}`,
			crowdedPages: (path, count) =>
				count === 1
					? `${path} nomina molte voci: di ciò che ne dice sono state guardate solo quelle che nomina di più`
					: `${count} pagine nominano molte voci, tra cui ${path}: sono state guardate solo quelle che ciascuna nomina di più`,
			uncheckedPages: (path, count) =>
				count === 1
					? `${path} non è stata controllata per ciò che svela la trama, perché il controllo è fallito: leggine il testo prima di rivelarlo`
					: `${count} pagine non sono state controllate per ciò che svela la trama, tra cui ${path}, perché il controllo è fallito: leggine il testo prima di rivelarlo`,
			uncarried: (path, count) =>
				count === 1
					? `alcuni passaggi di ${path} non sono stati trovati su nessuna scheda`
					: `alcuni passaggi di ${count} pagine non sono stati trovati su nessuna scheda, tra cui ${path}`,
			pagesLeft: (path, count, others) => {
				const pages =
					count === 1
						? '1 pagina scansionata non è ancora stata guardata'
						: `${count} pagine scansionate non sono ancora state guardate`;
				const where =
					others === 0
						? path
						: `${path} e in ${others === 1 ? 'un altro file' : `altri ${others} file`}`;
				return `${pages}, in ${where}`;
			},
			unlisted: (path, count) =>
				count === 1
					? `i passaggi di ${path} non sono stati confrontati con le schede: leggi la pagina per intero`
					: `i passaggi di ${count} pagine non sono stati confrontati con le schede, tra cui ${path}: leggile per intero`,
			generationOff: (documents, proposals) =>
				`La generazione è stata disattivata, quindi non è stato letto altro: ${documents} ${documents === 1 ? 'documento concluso' : 'documenti conclusi'}, ${proposals} ${proposals === 1 ? 'proposta generata' : 'proposte generate'}`,
			offenderReason: {
				step_ceiling: 'ha raggiunto il limite di passi previsto per questo documento',
				cancelled_before_step: 'annullato prima che questo passo iniziasse',
				cancelled_mid_step: 'annullato a metà di un passo',
				tool_calls_unparseable:
					'tutte le chiamate a strumenti di questo passo non erano interpretabili, probabilmente troncate dal limite di output',
				step_worst_case_exceeds_budget:
					'il costo massimo di questo passo non entra nel budget di credito rimasto per questo import',
				job_budget_exhausted: 'il budget di credito di questo import è esaurito',
				never_started: 'mai avviato',
				model_call_failed: (errorName) => `la chiamata al modello è fallita: ${errorName}`,
				loop_guard: (toolName, count) =>
					`bloccato in un ciclo: ${toolName} è stato chiamato con gli stessi argomenti ${count} ${count === 1 ? 'volta' : 'volte'} di fila, quindi il documento è stato interrotto invece di proseguire fino al suo limite di passi`,
				other: (text) => text
			},
			offender: (path, reasonText) => `${path}: ${reasonText}`,
			offenderWithOthers: (base, othersCount) =>
				`${base} (e altri ${othersCount} ${othersCount === 1 ? 'documento che non è finito correttamente' : 'documenti che non sono finiti correttamente'})`,
			lossy: (path, count) =>
				`${path} ha perso ${count} ${count === 1 ? 'chiamata a uno strumento' : 'chiamate a strumenti'} lungo il percorso, probabilmente troncate dal limite di output di un passo`,
			lossyWithOthers: (base, othersCount) =>
				`${base} (e altri ${othersCount} ${othersCount === 1 ? 'documento che ne ha perse alcune' : 'documenti che ne hanno perse alcune'})`,
			skippedImages: (path, format, count) =>
				count === 1
					? `1 immagine non è stata salvata perché Canonry non conserva quel formato: ${path} (${format})`
					: `${count} immagini non sono state salvate perché Canonry non conserva quei formati: ${path} (${format}) e ${count - 1} ${count - 1 === 1 ? 'altra' : 'altre'}`
		},

		start: {
			headTitle: 'Inizia un mondo · Canonry',
			heading: 'Inizia dal tuo mondo',
			headingFor: (worldName) => `Le prime parole per ${worldName}`,
			intro: 'Scrivi una frase, o porta gli appunti che hai già. Il resto viene dopo.',
			sentenceLabel: 'Una frase sul tuo mondo',
			sentencePlaceholder: 'Valdoria è un porto franco dove la Guardia non viene pagata.',
			sentenceHint: 'Resta come l’hai scritta, parola per parola, nella prima voce.',
			example: 'Usa la frase di esempio',
			nameLabel: 'Nome del tuo mondo',
			kindLabel: 'Tipo della prima voce',
			firstEntry: (name) => `La prima voce si chiama “${name}”.`,
			namesNote:
				'Se il Loremaster la legge, chiede dei nomi nuovi uno alla volta. Nessuno diventa una voce finché non lo dici tu.',
			open: 'Apri il mondo',
			openExisting: (worldName) => `Scrivila ${withArticle('in', worldName)}`,
			opening: 'Apertura…',
			notesHeading: 'Hai già degli appunti?',
			afterImport:
				'Canonry li legge e prepara delle proposte. Nessuna entra nel canone finché non la accetti.',
			empty: 'Apri un mondo vuoto',
			defaultName: (userName) => `Il mondo di ${userName}`,
			preindexed: {
				cta: (baseName) => `Parti ${withArticle('da', baseName)}`,
				description:
					'Già indicizzato. Il tuo canone vince sempre, e te ne allontani una voce alla volta.',
				notConfigured: 'Su questa installazione non c’è ancora nessun universo pre-indicizzato.'
			},
			errors: {
				nameRequired: 'Prima dai un nome al tuo mondo.',
				sentenceRequired: 'Prima scrivi una frase.'
			}
		},

		upload: {
			headTitle: (universeName) => `Import ${withArticle('in', universeName)} · Canonry`,
			heading: 'Importa il tuo mondo',
			description:
				'Trascina un export da Obsidian, Kanka, World Anvil o OneNote, oppure un file PDF o DOCX. Canonry indovina la sorgente e ti mostra cosa ha trovato prima che parta qualsiasi cosa.',
			noLiveModelNotice:
				'Questa installazione non ha un modello live configurato, quindi in questo momento possono davvero partire solo gli import da Obsidian, Kanka e testo generico (il rilevamento funziona comunque per tutto).',
			turnOn: 'Riattiva la generazione',
			rulesOnly:
				'La generazione è spenta per questo mondo, quindi i file li legge un parser, senza modello. Ogni nota o scheda diventa una proposta con il testo com’è scritto, [[collegamenti]] compresi. Le relazioni sono proposte solo dove un file Kanka le elenca tra le sue schede. Le proprietà delle note, i file incorporati e i link delle pagine web non vengono letti. I commenti di Obsidian diventano note che vedi solo tu.',
			rules: {
				heading: 'Pagine che potrebbero essere regole o cataloghi',
				intro:
					'Una pagina tenuta come regole resta com’è scritta, non la legge nessun modello e non si paga, e la trovi in Regole, nel menu. Non vengono tenute le immagini, né gli indirizzi dei link di file HTML, Word e PDF.',
				sure: 'Quasi solo prezzi, dadi o statistiche, oppure già tenute come regole.',
				maybe: (count) =>
					count === 1
						? '1 pagina potrebbe essere di regole o un catalogo: ha molti prezzi, dadi o statistiche, oppure è un lungo elenco di piccole cose. Se non scegli diversamente, viene trattata come le altre, e da un elenco un modello può fare una voce per ogni riga.'
						: `${count} pagine potrebbero essere di regole o cataloghi: hanno molti prezzi, dadi o statistiche, oppure sono lunghi elenchi di piccole cose. Se non scegli diversamente, vengono trattate come le altre, e da un elenco un modello può fare una voce per ogni riga.`,
				choice: {
					keep: 'Tieni come regole',
					read: 'Leggi come voci',
					later: 'Per ora non leggerla',
					leave: 'Lascia fuori'
				},
				note: {
					rules_page: 'È già una pagina di regole: questa importazione la aggiorna.',
					edited:
						'Hai modificato questa pagina di regole, quindi l’importazione non la sovrascrive.',
					read_before: 'Un’importazione precedente ha letto questa pagina come voci.',
					too_long: 'Troppo lunga per tenerla come pagina di regole.',
					scanned: 'Ora ha pagine senza testo, quindi non viene tenuta come regole.'
				},
				update: 'Aggiorna le cifre',
				kept: (count) =>
					count === 1
						? '1 pagina di regole resta com’è scritta: non viene letta né pagata.'
						: `${count} pagine di regole restano come sono scritte: non vengono lette né pagate.`,
				left: (count) => (count === 1 ? '1 pagina resta fuori.' : `${count} pagine restano fuori.`),
				unread: (count) =>
					count === 1
						? 'La generazione è disattivata: questa importazione tiene le pagine di regole e non legge l’altro documento.'
						: `La generazione è disattivata: questa importazione tiene le pagine di regole e non legge gli altri ${count} documenti.`
			},
			uploadButton: 'Carica',
			uploading: 'Caricamento…',
			confirm: {
				otherFormat: 'Altro formato',
				uploadedSummary: (fileName, kilobytes) => `${fileName} caricato, ${kilobytes} KB`,
				detected: (label) => `Rilevato: ${label}`,
				notDetected: (label) => `Formato non rilevato con sicurezza: ${label}`,
				detail: (d) => {
					switch (d.kind) {
						case 'obsidian':
							return `${d.notes} ${d.notes === 1 ? 'nota trovata' : 'note trovate'}, con cartella .obsidian`;
						case 'obsidian-unsure':
							return `${d.markdownFiles} file Markdown, ma senza cartella .obsidian`;
						case 'kanka':
							return `${d.entries} ${d.entries === 1 ? 'voce' : 'voci'} di un export Kanka`;
						case 'world-anvil':
							return 'cartelle json/ e html/ trovate, corrispondono a un Full World Export';
						case 'onenote':
							return `${d.pages} ${d.pages === 1 ? 'pagina esportata' : 'pagine esportate'}, con cartella _files/ associata`;
						case 'pdf':
							return 'un file PDF';
						case 'docx':
							return 'un file DOCX';
						case 'generic':
							return `${d.files} file, schema di export non riconosciuto`;
					}
				},
				notice: (n) => {
					switch (n) {
						case 'printed-notebook':
							// #604: "ci sono tutte le pagine" è uscita da questa frase. Era vera per le
							// due stampe di sezione del corpus e falsa per quella di tutto il blocco
							// appunti, e una riga che promette un import completo quando l'export non lo
							// era è proprio quello che vieta la garanzia 5.
							return (
								'Questo PDF lo ha stampato OneNote, quindi a Canonry arriva un unico documento ' +
								'lungo e non il blocco appunti: una pagina secondaria ora è solo un altro ' +
								'titolo, e niente nel file dice sotto quale pagina stava. Se esporti invece ' +
								"l'albero delle pagine quella struttura resta, e la guida all'import da OneNote " +
								'spiega come.'
							);
						case 'printed-many-sections':
							return (
								'I piè di pagina di questo file nominano più di una sezione, quindi viene da un ' +
								"export di tutto il blocco appunti. Di quell'export sappiamo che lascia fuori " +
								'delle pagine dal file che OneNote scrive, e niente nel file dice quali, così ' +
								'questo import può proporre solo quello che il file contiene. Esportare una ' +
								'sezione alla volta non le perde, e ogni sezione la puoi caricare in questo ' +
								'universo.'
							);
						case 'onenote-scope-unknown':
							return (
								'Una pagina Web in file unico non registra se viene da una sola sezione o da ' +
								'tutto il blocco appunti, quindi Canonry non può sapere quale dei due sia. La ' +
								"differenza conta: dell'export di tutto il blocco appunti sappiamo che lascia " +
								'fuori delle pagine dal file che OneNote scrive, mentre esportare una sezione ' +
								'alla volta non lo fa. Se qui hai esportato tutto il blocco appunti, esporta ' +
								"ogni sezione per conto suo e caricale una dopo l'altra."
							);
					}
				},
				playbookLabel: 'Playbook da eseguire'
			},
			estimate: {
				sizeLabel: 'Dimensione',
				documentCount: (count) => `${count} document${count === 1 ? 'o' : 'i'}`,
				timeLabel: 'Tempo',
				estimatedMinutes: (minutes) => `circa ${minutes} minut${minutes === 1 ? 'o' : 'i'}`,
				costLabel: 'Costo',
				estimatedCredits: (credits) => {
					const n = numberFormat('it', { maximumFractionDigits: 2, useGrouping: 'always' }).format(
						credits
					);
					return pluralRules('it').select(credits) === 'one' ? `${n} credito` : `${n} crediti`;
				},
				paidPages: (count, price) =>
					count === 1 ? `1 pagina a ${price}.` : `${count} pagine a ${price} ciascuna.`,
				freePages: (count) =>
					count === 1
						? '1 pagina è gratis, una delle prime che il tuo account importa.'
						: `${count} pagine sono gratis, tra le prime che il tuo account importa.`,
				pageRule:
					'Un documento lungo conta più di una pagina: una ogni 10.000 caratteri, e una pagina scansionata ne vale 2.500.',
				unchangedDocuments: (count) =>
					count === 1
						? '1 documento non è cambiato dall’ultimo import e non viene riletto.'
						: `${count} documenti non sono cambiati dall’ultimo import e non vengono riletti.`,
				start: 'Avvia l’import',
				startFor: (credits) => `Avvia l’import, ${credits}`,
				startFree: 'Avvia l’import, senza crediti',
				consent: 'Niente parte e niente viene speso finché non lo premi.',
				starting: 'Avvio import…'
			},
			errors: {
				costWentUp: (credits) =>
					`Questa importazione ora costa ${credits}, più di quanto diceva il pulsante, quindi non è partito niente. Premi di nuovo Avvia per accettare.`,
				fewerPages: (pages) =>
					`Ora si ${pages === 1 ? 'può leggere solo 1 pagina' : `possono leggere solo ${pages} pagine`}, meno di quante diceva il pulsante, quindi non è partito niente. Premi di nuovo per accettare.`,
				chooseFile: 'Scegli un file da caricare.',
				tooLarge: (maxMegabytes) =>
					`Il file supera il limite di ${maxMegabytes} MB per un’importazione. Dividi l’esportazione o lascia fuori gli allegati più pesanti.`,
				refusedFile: (fileName, reason) =>
					({
						too_large_unpacked: `"${fileName}" è stato rifiutato perché, scompattato, supera quanto Canonry riesce a leggere in una volta. Dividi l'esportazione e carica le parti una alla volta.`,
						kanka_too_large: `"${fileName}" è stato rifiutato perché le sue voci contengono più testo di quanto Canonry legga in una volta. Scompatta l'esportazione, comprimi alcune cartelle alla volta (characters, locations e così via) e carica ogni zip. Se una singola voce è molto lunga, accorciala in Kanka ed esporta di nuovo.`,
						too_many: `"${fileName}" è stato rifiutato perché contiene più file o pagine di quanti ne accetta un'importazione. Dividi l'esportazione e carica le parti una alla volta.`,
						unsafe_path: `"${fileName}" è stato rifiutato perché un file al suo interno ha un percorso che esce dall'archivio, o è troppo lungo. Comprimi di nuovo l'esportazione a partire dalla sua cartella.`,
						damaged: `Impossibile leggere "${fileName}": è danneggiato, oppure non è il tipo di file che il nome indica. Esportalo di nuovo e carica la copia nuova.`,
						unavailable: `Impossibile leggere "${fileName}" in questo momento: il server non è riuscito ad avviare la lettura. Riprova tra un momento.`
					})[reason],
				serverBusy: 'Il server è occupato con altri caricamenti. Riprova tra un momento.',
				lostUpload: 'Il caricamento si è perso — riprova.',
				needsLiveModel: (playbookLabel) =>
					`Avviare un import ${playbookLabel} richiede un modello live, e questa installazione non ha credenziali AI_GATEWAY_* configurate. Gli import da Obsidian, Kanka e testo generico non ne hanno bisogno.`,
				generationOff: (label) =>
					`La generazione è spenta per questo mondo, e per leggere ${label} serve un modello.`,
				noDocumentsFound: 'Questo playbook non ha riconosciuto nessun documento nel file caricato.',
				unreadableFormat: (format, path) => {
					const cosa = {
						mhtml:
							'un archivio Web (.mht) che non ha scritto OneNote: Canonry legge la pagina Web in ' +
							'file unico che esporta OneNote e non ha un lettore per una pagina salvata da un ' +
							'browser. Esporta o stampa lo stesso contenuto in PDF e carica quel file',
						xps:
							'un documento XPS, che è lo stesso blocco appunti stampato che sarebbe un PDF e per ' +
							'cui Canonry non ha un lettore. Stampa o esporta la stessa cosa in PDF e carica quel file'
					}[format];
					const chiusa = 'Non è partito niente e non hai speso nessun credito.';
					return `Canonry non riesce a leggere "${path}": è ${cosa}. ${chiusa}`;
				},
				refused: {
					jobsQuota: 'Import rifiutato: hai raggiunto il tuo limite di import.',
					documentsQuota: 'Import rifiutato: questo import ha troppi documenti per il tuo piano.',
					insufficientCredits: 'Import rifiutato: i crediti non bastano per il suo costo.'
				}
			},
			short: {
				over: (cost, left) => `Leggere tutto costa ${cost}; hai a disposizione ${left}.`,
				canRead: (pages, total) =>
					`Ora ${pages === 1 ? 'si può leggere 1 pagina' : `si possono leggere ${pages} pagine`} su ${total}.`,
				waits: (pages, documents) =>
					`In attesa, finché non continui l’import: ${pages} pagin${pages === 1 ? 'a' : 'e'}, in ${documents} document${documents === 1 ? 'o' : 'i'}.`,
				passed: (names, count, more) =>
					count === 1
						? `${names} non rientra nel tuo piano: da solo richiede più crediti di quanti il piano ne dia in un mese, quindi non viene letto.`
						: `${count} documenti non rientrano nel tuo piano: ciascuno da solo richiede più crediti di quanti il piano ne dia in un mese, quindi non vengono letti: ${names}${more > 0 ? ` e altri ${more}` : ''}.`,
				rest: (credits) => `Leggere quello che aspetta costa ${credits} in più.`,
				none: 'Quello che hai non copre nemmeno il primo documento, quindi ora non si può leggere niente.',
				restarts: (date) => `I crediti inclusi ripartono il ${date}.`,
				read: (pages, credits) => `Leggi ${pages} pagin${pages === 1 ? 'a' : 'e'}, ${credits}`,
				readFree: (pages) => `Leggi ${pages} pagin${pages === 1 ? 'a' : 'e'}, senza crediti`
			},
			sizeLimit: (maxMegabytes) => `Fino a ${maxMegabytes} MB.`,
			dropzone: {
				heading: 'Trascina qui la tua esportazione',
				hint: 'oppure fai clic per sfogliare i file',
				formats:
					'Obsidian, Kanka, World Anvil, OneNote, PDF, DOCX, oppure una cartella di file Markdown o di testo semplice.'
			},
			preview: {
				useFormat: 'Usa invece questo formato',
				cancel: 'Annulla'
			}
		},

		job: {
			headTitle: (heading, universeName) => `${heading} · ${universeName} · Canonry`,
			headingRunning: 'Importazione del tuo mondo in corso',
			headingQueued: 'In attesa di partire',
			waiting:
				'Questa importazione aspetta il suo turno e parte da sola quando c’è posto: ne gira una tua alla volta. Puoi lasciare la pagina.',
			headingTerminal: {
				finished: 'Import completato',
				stoppedAtCeiling: 'Import in pausa al tetto di credito',
				waiting: 'Import in pausa: ci sono pagine in attesa',
				switchedOff: 'Import in pausa: la generazione è stata disattivata',
				cancelled: 'Import annullato',
				failed: 'Import non riuscito'
			},
			statusWord: {
				queued: 'in coda',
				running: 'in corso',
				finished: 'completato',
				stopped_at_ceiling: 'fermato al tetto',
				switched_off: 'in pausa, generazione spenta',
				cancelled: 'annullato',
				failed: 'non riuscito'
			},
			lost: 'Questa pagina non riesce più a seguire l’import. Ricarica per vedere a che punto è.',
			unreachable: 'Il server non risponde. La pagina si aggiorna quando torna.',
			interrupted: {
				resumes:
					'L’import si è interrotto e riprende da solo, di solito entro pochi minuti. Quello che ha già proposto resta.',
				stops:
					'L’import si è interrotto troppe volte e sta per essere fermato. Quello che ha già proposto resta.'
			},
			reload: 'Ricarica',
			processed: (done, total) =>
				`${done} di ${total} document${total === 1 ? 'o letto' : 'i letti'}`,
			reading: 'Sto leggendo i tuoi appunti. Puoi lasciare la pagina: l’import continua.',
			progressLabel: 'Documenti letti',
			cancel: 'Annulla l’import',
			cancelAsk:
				'Fermare l’import adesso? Quello che ha già proposto resta da rivedere. Un import annullato non si può riprendere.',
			cancelConfirm: 'Ferma l’import',
			keepGoing: 'Lascia andare',
			resumeFor: (credits) => `Continua, ${credits}`,
			left: (pages, cost, left) =>
				`Ancora da leggere: ${pages} pagin${pages === 1 ? 'a' : 'e'}, ${cost} in tutto; hai a disposizione ${left}.`,
			resumeFree: 'Continua, senza crediti',
			resuming: 'Riprendo…',
			startAgain: 'Ricomincia l’import',
			startAgainHint:
				'Da qui non si può riprendere. Ricominciando, il file viene letto dall’inizio.',
			reviewNow: (count) => `Rivedi ${count} ora`,
			goToUniverse: (universeName) => `Vai ${withArticle('a', universeName)}`,
			rules: {
				heading: 'Pagine di regole',
				kept: (count) => (count === 1 ? '1 tenuta' : `${count} tenute`),
				updated: (count) => (count === 1 ? '1 aggiornata' : `${count} aggiornate`),
				edited: (count) =>
					count === 1
						? '1 non sovrascritta, perché l’hai modificata'
						: `${count} non sovrascritte, perché le hai modificate`,
				left: (count) => (count === 1 ? '1 lasciata fuori' : `${count} lasciate fuori`),
				unread: (count) =>
					count === 1
						? '1 documento non è stato letto, perché la generazione è disattivata.'
						: `${count} documenti non sono stati letti, perché la generazione è disattivata.`
			},
			uncarried: {
				heading: 'Passaggi non trovati sulle schede',
				explanation:
					'Questi passaggi non sono stati trovati su nessuna scheda creata o abbinata da questo import, anche se una scheda potrebbe dirli con altre parole. Leggili e scrivi ciò che ti serve. Potrebbero mancarne altri.',
				count: (count) => (count === 1 ? '1 passaggio' : `${count} passaggi`),
				more: (count) =>
					count === 1
						? 'Un altro di questa pagina non è mostrato.'
						: `Altri ${count} di questa pagina non sono mostrati.`,
				gmOnly: 'Nascosto ai giocatori',
				entries: 'Voci abbinate a questa pagina:'
			},
			errors: {
				generationOff:
					'La generazione è spenta per questo mondo. Riattivala nelle impostazioni del mondo per continuare questo import.',
				notResumable: 'Questo import non si può riprendere.',
				fileGone: 'Il file caricato non si legge più. Ricomincia l’import con quello.',
				noCredits: 'Non hai abbastanza crediti per continuare questo import.',
				fewerPages: (pages) =>
					`Ora si ${pages === 1 ? 'può leggere solo 1 pagina' : `possono leggere solo ${pages} pagine`}, meno di quante diceva il pulsante, quindi non è partito niente. Premi di nuovo per accettare.`,
				costWentUp: (credits) =>
					`Continuare ora costa ${credits}, più di quanto diceva il pulsante, quindi non è partito niente. Premi di nuovo Continua per accettare.`,
				jobNotFound: 'Nessun import di questo tipo.',
				signInRequired: 'Accesso richiesto.'
			}
		},

		liveFeed: {
			empty: 'Nessuna proposta ancora.',
			explanation: "Le proposte appariranno qui man mano che l'importazione le produce.",
			badge: {
				create: 'nuovo',
				update: 'modifica',
				relation: 'relazione',
				draft_entity: 'bozza',
				flag: 'segnalazione',
				relation_type_reuse: 'riusa tipo',
				relation_type_widen: 'amplia tipo',
				relation_type_new: 'nuovo tipo',
				value_claim: 'affermazione'
			},
			untitledProposal: 'Proposta senza titolo',
			accepted: 'accettata',
			from: (path, page) => `da ${path}${page ? `, pagina ${page}` : ''}`,
			outcome: { rejected: 'rifiutata', superseded: 'sostituita' }
		},
		existing: {
			fileInputLabel: 'File di esportazione',
			jobsHeading: 'Importazioni precedenti',
			jobsEmpty: 'Nessuna importazione è stata ancora eseguita in questo mondo.',
			proposals: (count) => (count === 1 ? '1 proposta' : `${count} proposte`),
			openLink: 'Apri',
			viewerNotice: "Solo chi ha un ruolo di editor o proprietario può avviare un'importazione."
		}
	},

	table: {
		title: 'Gioca',
		onlyYou: 'Solo per te',
		onlyYouNamed: (name) => `${name} (solo per te)`,
		entryView: {
			back: 'Torna al tavolo',
			edit: 'Modifica (mostra tutto)',
			closed: 'I segreti non sono mostrati.',
			nothing: 'Niente di nascosto.',
			shown: (count) =>
				count === 1 ? 'Mostro 1 cosa nascosta.' : `Mostro ${count} cose nascoste.`,
			show: 'Mostra i segreti',
			hide: 'Nascondi i segreti',
			linksLabel: 'Legami e fatti',
			hiddenLinks: 'Legami e fatti tenuti fuori dal tavolo',
			failed: 'Non sono riuscito a caricare i segreti. Riprova.'
		},
		leave: {
			title: 'Lasciare il tavolo?',
			body: 'La pagina che apri mostra i tuoi segreti.',
			stay: 'Resta',
			confirm: 'Esci'
		},

		theme: {
			toLight: 'Passa il tavolo al chiaro',
			toDark: 'Passa il tavolo allo scuro'
		},

		header: {
			session: (name) => `${name}, al tavolo`,
			noSession: 'Nessuna sessione dichiarata',
			changePlace: 'Cambia luogo',
			end: 'Chiudi la serata',
			endWarning:
				'La serata finisce per chiunque sia collegato. Il luogo si azzera e le proposte di stasera restano in attesa di te.',
			confirmEnd: 'Chiudi',
			stay: 'Resta al tavolo'
		},

		declareContext: {
			formLabel: 'Dichiara il contesto',
			whereArePlayers: 'Dove si trovano i giocatori?',
			placePlaceholder: 'Scrivi il nome di un luogo...',
			placeCandidatesLabel: 'Luoghi candidati',
			noPlaceMatch: (query) => `Nessun luogo corrisponde a "${query}".`,
			sessionLabel: 'Sessione (serve per rivelare)',
			noSessionOption: 'Nessuna sessione dichiarata',
			cancel: 'Annulla',
			declare: 'Dichiara',
			declaring: 'Dichiarazione…'
		},

		brief: {
			missing: 'Ancora nessuna sintesi per questa voce.',
			mayBeOutdated: 'potrebbe essere superata',
			prepared: 'Scritto dal Loremaster'
		},

		who: {
			heading: 'Chi è qui',
			foundIn: (ms) => `trovati in ${ms}ms`,
			empty:
				'Ancora nessuna relazione a due salti dal luogo dichiarato. L\u2019elenco si popola appena ce n\u2019è una.',
			declaredPlace: 'il luogo dichiarato',
			hopsFromPlace: (hops) => `a ${hops} ${hops === 1 ? 'salto' : 'salti'} dal luogo dichiarato`,
			read: 'letto',
			derived: 'dedotto',
			saysHeading: (name) => `Cosa dice il canone ${withArticle('di', name)}`,
			more: (count) => `${count} in più`,
			revealed: 'I giocatori lo sanno',
			reveal: (name) => `Rivela ${name} ai giocatori`,
			revealNeedsSession: 'Dichiara una sessione per rivelare qualcosa ai giocatori.',
			confirmReveal: (name) => `Rivelare ${name} ai giocatori? Non si può annullare.`,
			revealedInPart: 'I giocatori ne conoscono una parte',
			confirmRevealRest: (name) =>
				`I giocatori conoscono una parte ${withArticle('di', name)}. Se riveli adesso ricevono tutto quello che hai lasciato fuori. Rivelare tutto?`,
			diaryKept: 'La sessione \u00e8 solo tua: il diario non ne mostra niente.',
			diaryName: 'Nel diario entra il nome della sessione, non il suo testo.',
			confirm: 'Rivela',
			cancel: 'Annulla',
			note: (name) => `Nota ${withArticle('su', name)}`,
			proposalWaiting: 'Proposta in attesa',
			noteWaiting: 'La tua nota è in attesa',
			doesNotAddUp: 'Non torna'
		},

		place: {
			heading: 'Il luogo',
			nearby: 'Nei dintorni'
		},

		scene: {
			heading: 'La scena di stasera'
		},

		actionLabels: {
			npcHere: 'PNG qui',
			createChildLocation: 'Nuovo luogo',
			quickNote: 'Nota'
		},

		dock: {
			barLabel: 'Azioni del tavolo',
			whoIsThis: 'Chi è',
			revealPlace: 'Rivela il luogo',
			drafting: 'Bozza in corso…',
			nameChildLocation: (place) => `Nome di un luogo dentro ${place}`,
			locationPlaceholder: 'es. La Cantina di Sale',
			create: 'Crea',
			creating: 'Creazione…',
			cancel: 'Annulla',
			npcWithoutModel: 'Il Loremaster è spento: PNG qui salva una scheda vuota da compilare.'
		},

		quickNoteForm: {
			formLabel: 'Prendi una nota rapida',
			disclaimer:
				'Mai applicata direttamente - diventa una proposta in attesa, revisionata come ogni altra, dopo la sessione.',
			about: 'Riguardo a',
			note: 'Nota',
			notePlaceholder: 'es. Aldric ha esitato quando ho nominato il registro',
			cancel: 'Annulla',
			saveAsProposal: 'Salva come proposta',
			savingAsProposal: 'Salvataggio come proposta…'
		},
		instantSearch: {
			whoIsThis: 'Chi è?',
			placeholder: 'Chi è? Un nome, un alias, una regola',
			searching: 'ricerca…',
			searchingByMeaning: 'Nessun nome esatto. Cerco per significato…',
			byName: 'per nome',
			byMeaning: 'vicino per significato',
			found: (count) => `${count} ${count === 1 ? 'risultato' : 'risultati'}`,
			noMatch: (query) => `Nessun risultato per "${query}".`,
			aka: (alias) => `detto anche ${alias}`
		},

		rulesPage: {
			label: 'Pagina di regole',
			closed: 'La pagina non è a schermo.',
			open: 'La pagina è a schermo.',
			show: 'Mostra la pagina',
			hide: 'Nascondi la pagina',
			failed: 'La pagina non si è caricata. Riprova.',
			back: 'Torna al tavolo',
			edit: 'Modifica (lascia il tavolo)'
		},

		ambientPlayer: {
			heading: 'Atmosfera',
			layer: (n) => `Suono ${n}`,
			showAudioGraph: 'Mostra il grafico audio',
			hideAudioGraph: 'Nascondi il grafico audio',
			noSound: 'Questo luogo non ha un suono.',
			notYet: 'Questo luogo non ha ancora un suono.',
			explain: (sounds, perSound) => {
				const read = `Il Loremaster legge la voce del luogo, senza i segreti, e crea fino a ${sounds} suoni.`;
				return perSound > 0
					? `${read} Ogni suono nuovo costa ${perSound} crediti; uno già creato si riusa gratis.`
					: `${read} Vengono creati con la tua chiave ElevenLabs e non costano crediti.`;
			},
			createFor: (credits) => `Crea il suono · fino a ${credits} crediti`,
			create: 'Crea il suono',
			creating: 'Creo il suono…',
			createFailed: 'Non è stato possibile creare il suono.',
			someFailed: (count) =>
				count === 1
					? 'Un suono non è riuscito e non è stato addebitato.'
					: `${count} suoni non sono riusciti e non sono stati addebitati.`,
			missing: (count, perSound) => {
				const left = count === 1 ? 'Manca ancora un suono.' : `Mancano ancora ${count} suoni.`;
				return perSound > 0
					? `${left} Ogni suono nuovo costa ${perSound} crediti; uno già creato si riusa gratis.`
					: `${left} Vengono creati con la tua chiave ElevenLabs e non costano crediti.`;
			},
			createMissingFor: (credits) => `Completa il suono · fino a ${credits} crediti`,
			createMissing: 'Completa il suono',
			loopType: { continuous: 'continuo', oneshot: 'una volta', interval: 'a tratti' },
			layerSummary: (count) => `${count} ${count === 1 ? 'suono' : 'suoni'}`,
			play: 'Riproduci',
			stop: 'Ferma',
			starting: 'Avvio…',
			audioPausedByBrowser:
				"L'audio è in pausa per via del browser finché non interagisci con la pagina.",
			enableAudio: 'Attiva audio',
			layersFailedToLoad: (count) => {
				const noun = count === 1 ? 'suono' : 'suoni';
				const verb = count === 1 ? 'non è stato caricato' : 'non sono stati caricati';
				return `${count} ${noun} ${verb}.`;
			},
			master: 'Master',
			crossfade: 'Dissolvenza',
			muteLayer: (prompt) => `Silenzia ${prompt}`,
			unmuteLayer: (prompt) => `Riattiva ${prompt}`,
			couldNotLoadPack: (status) => `Impossibile caricare il suono (${status})`,
			couldNotStart: 'Impossibile avviare il suono',
			crossfadeFailed: 'Dissolvenza non riuscita',
			layersAriaLabel: 'Suoni',
			audioGraphAriaLabel: 'Grafico audio'
		},

		arrivals: {
			heading: 'Arrivato ora',
			empty: 'Non è ancora arrivato nulla.',
			noteSaved: (targetName) => `Nota salvata ${withArticle('su', targetName)}`,
			draft: 'Bozza del Loremaster',
			scaffold: 'Scheda vuota, senza modello',
			draftedFrom: (place) =>
				`Scritta a partire dal solo nome ${place}: il Loremaster non ne ha letto il testo.`,
			scaffoldFrom: (place) => `Compilata dal solo nome ${place}, senza modello.`,
			characterReady: 'Per questo luogo è pronto un personaggio.',
			showCharacter: 'Mostra il personaggio',
			hideCharacter: 'Nascondi il personaggio',
			characterFailed: 'Non è stato possibile mostrare il personaggio.',
			preparedFrom: (place, quote) => `Scritta a partire dalla voce ${place}: "${quote}"`,
			decideLater: 'Decidila nella coda'
		},

		home: {
			noContextDeclared:
				'Il tavolo tiene sottomano chi è nel luogo dichiarato e risponde senza aspettare un modello. Niente entra nel canone finché non lo decidi.',
			beginTableMode: 'Dichiara dove si trovano i giocatori',
			draftingNpc: 'Bozza del PNG in corso…',
			actionFailed: {
				npc: (reason) => `Non è stato possibile creare la bozza del PNG: ${reason}`,
				location: (reason) => `Non è stato possibile creare il luogo figlio: ${reason}`,
				reveal: (reason) => `Non è stato possibile registrare la rivelazione: ${reason}`
			},
			unknownReason: 'motivo sconosciuto',
			savedAsProposal: (via) => `Salvata come proposta (${via})`,
			savedAsProposalScaffold: (via) =>
				`Salvata come proposta (${via}, nessun modello: una scheda vuota da compilare)`,
			markedRevealed: (name, sessionKept) =>
				`Rivelazione registrata: ${name}. ${
					sessionKept
						? 'La sessione \u00e8 solo tua: il diario non ne mostra niente.'
						: 'Nel diario entra il nome della sessione, non il suo testo.'
				}`,
			revealedOlder: (name) =>
				`I giocatori conoscono già ${name}, ma leggono una versione precedente. Rivela quella nuova dalla sua pagina.`,
			noteSaveFailed: 'Impossibile salvare la nota',
			sessionEnded: (proposalCount) =>
				`Sessione terminata. ${proposalCount} proposta${proposalCount === 1 ? '' : 'e'} arrivat${proposalCount === 1 ? 'a' : 'e'} mentre giocavate.`
		},

		server: {
			notFound: 'Non trovato',
			declareBeforeAction:
				'dichiara un luogo prima di avviare un\u2019azione rapida - qui ogni azione è "legata al contesto"',
			nameLocationBeforeCreating: 'assegna un nome al luogo figlio prima di crearlo',
			unknownActionKind: (kind) => `tipo di azione rapida sconosciuto "${kind}"`,
			noSessionDeclared:
				'segnare come rivelato richiede una sessione dichiarata - impostane una dichiarando il contesto',
			placeKept: 'questo luogo lo tieni solo per te - rendilo prima rivelabile dalla sua pagina',
			knownInPart: (name) =>
				`I giocatori conoscono solo una parte ${withArticle('di', name)}. Tocca di nuovo rivela per dare loro il resto.`,
			noteEmpty: 'la nota è vuota',
			pickNoteTarget: 'scegli a quale voce si riferisce questa nota',
			entryNotFound: 'quella voce non esiste in questo universo',
			gmOnly: (name) => `${name} è riservata al GM, quindi i giocatori non possono vederla`,
			generationOff: 'in questo mondo il Loremaster è spento',
			soundAiOff: 'La generazione è spenta per questo mondo.',
			soundRunning: 'Questo suono è già in creazione. Compare qui quando è pronto.',
			soundNoCredits: 'Non hai abbastanza crediti per creare questo suono.',
			soundNoCreditsToStart: (credits) =>
				`Servono almeno ${credits} crediti: quali suoni si possono riusare si sa solo dopo aver letto la voce.`,
			soundFailed: 'Non è stato possibile creare il suono.',
			placeMoved:
				'Il tavolo si è spostato in un altro luogo, quindi non è stato fatto nulla. Controlla dove sei e tocca di nuovo.',
			noteProposalFailed: 'non è stato possibile creare la proposta della nota',
			nothingIndexedYet: 'ancora nulla di indicizzato per questo universo',
			embeddingFailed: (reason) => `l\u2019embedding della ricerca non è riuscito (${reason})`,
			quickNoteRationale: (hadPlaceDeclared) =>
				`Registrata come nota rapida al tavolo${hadPlaceDeclared ? ' mentre era dichiarato un luogo' : ''}. Mai applicata direttamente - revisionala come ogni altra proposta.`,
			npcDraftedRationale: (placeName) =>
				`Proposto tramite l\u2019azione rapida "+ PNG qui" mentre ${placeName} era il contesto dichiarato.`,
			npcScaffoldRationale: (placeName, unavailableReason) =>
				`Proposto tramite "+ PNG qui" mentre ${placeName} era il contesto dichiarato. La scrittura del Loremaster non era disponibile (${unavailableReason}), quindi questo è uno scheletro vuoto da completare invece di un tocco scartato.`,
			createLocationRationale: (placeName) =>
				`Creato tramite l\u2019azione rapida del luogo figlio mentre ${placeName} era il contesto dichiarato.`
		}
	},

	works: {
		types: {
			oneshot: 'Oneshot',
			module: 'Modulo',
			campaign: 'Campagna',
			story: 'Storia',
			novel: 'Romanzo'
		},
		statuses: {
			planning: 'In preparazione',
			running: 'In corso',
			finished: 'Conclusa',
			abandoned: 'Abbandonata'
		},
		kinds: {
			act: 'Atto',
			chapter: 'Capitolo',
			scene: 'Scena',
			encounter: 'Incontro'
		},
		errors: {
			workNeedsName: "Un'opera ha bisogno di un nome",
			pickWorkType: 'Scegli il tipo di opera',
			nodeNeedsTitle: 'Un nodo ha bisogno di un titolo',
			pickNodeKind: 'Scegli il tipo di nodo',
			missingBody: 'Testo mancante'
		},
		index: {
			empty: "Nessun'opera ancora.",
			nameLabel: 'Nome',
			typeLabel: 'Tipo',
			summaryLabel: 'Riassunto',
			summaryOptional: '(facoltativo)',
			createButton: 'Crea opera',
			creating: 'Creazione…'
		},
		tree: {
			ariaLabel: "Albero dell'opera",
			emptyHint:
				"Aggiungi il primo nodo - di solito un atto, ma un'avventura singola breve può iniziare direttamente da una scena.",
			titleLabel: 'Titolo',
			kindLabel: 'Tipo',
			addNodeButton: 'Aggiungi nodo',
			addingNode: 'Aggiunta…'
		},
		node: {
			moveUp: 'Sposta su',
			moveDown: 'Sposta giù',
			titleSrLabel: 'Titolo',
			save: 'Salva',
			saving: 'Salvataggio…',
			addChildSummary: (nodeTitle) => `Aggiungi un nodo sotto ${nodeTitle}`,
			usesHeading: 'Voci nominate qui',
			noUses: 'Nessuna voce citata ancora.',
			changedAt: (when) => `modificata: ${when}`,
			usesHint:
				'Apri una voce per leggere cosa è cambiato: accettare una propagazione avviene lì, oppure in fase di revisione.'
		}
	},
	map: {
		headTitle: (universeName) => `Mappa dei legami, ${universeName}`,
		title: 'Mappa dei legami',
		description:
			'Linea continua per ciò che hai scritto, tratteggio per ciò che aspetta te, punti per ciò che è dedotto da una regola.',
		style: { written: 'Scritto', proposed: 'Proposto', derived: 'Dedotto da una regola' },
		legendRead: 'Letto dal tuo testo',
		read: 'letto',
		canvasLabel:
			'Mappa dei legami. Le frecce la spostano, più e meno cambiano lo zoom, 0 torna al centro. Gli stessi legami sono nell’elenco.',
		zoomIn: 'Ingrandisci',
		zoomOut: 'Rimpicciolisci',
		recentre: 'Torna al centro',
		whole: 'Tutto il mondo',
		partial: (shown, total) => `Mostrate ${shown} voci su ${total}, quelle intorno al centro.`,
		viewLabel: 'Vista',
		viewMap: 'Mappa',
		viewList: 'Elenco',
		find: 'Centra la mappa su una voce',
		noResults: 'Nessuna voce con questo nome.',
		openEntry: 'Apri la voce',
		centreHere: 'Centra qui la mappa',
		links: (count) => (count === 1 ? '1 legame' : `${count} legami`),
		noLinksHere: 'Qui non ci sono legami.',
		why: 'Da dove viene',
		whyFor: (link) => `Da dove viene: ${link}`,
		back: 'Torna ai legami',
		between: (a, b) => `Tra ${a} e ${b}`,
		asserted: 'Questo legame l’hai aggiunto tu, senza una frase.',
		noSentence: 'Per questo legame non è rimasta una frase.',
		decide: 'Decidi',
		loading: 'Caricamento',
		failed: 'Non si è caricato.',
		retry: 'Riprova',
		empty: 'Ancora niente da disegnare',
		emptyExplanation: 'Le voci compaiono qui man mano che le scrivi, unite quando le colleghi.',
		sessionAt: (ordinal, name) => `Alla sessione ${ordinal}: ${name}`,
		changed: (from, to, count) =>
			count === 0
				? `Dalla sessione ${from} alla ${to} non cambia nessun legame.`
				: `Dalla sessione ${from} alla ${to} ${count === 1 ? 'cambia 1 legame' : `cambiano ${count} legami`}.`,
		appeared: 'Comparsi',
		disappeared: 'Spariti',
		more: (count) => `altri ${count}`
	},
	campaign: {
		title: 'Campagna',
		newWork: 'Nuova opera',
		worksLabel: 'Opere',
		next: (name) => `Prossima: ${name}`,
		running: (name) => `Al tavolo ora: ${name}`,
		allPlayed: 'Tutte le sessioni sono state giocate',
		noSessions: 'Ancora nessuna sessione.',
		newSession: 'Nuova sessione',
		sessionName: (number) => `Sessione ${number}`,
		lastPlace: (place) => `L’ultima volta il gruppo si trovava qui: ${place}.`,
		restartFrom: 'Si riparte da',
		pending: (count) => `${count} da decidere`,
		backToTable: 'Torna al tavolo',
		sessions: 'Sessioni',
		playedOn: (date) => `Giocata il ${date}`,
		played: 'Giocata',
		notPlayed: 'Non ancora giocata',
		nothingWritten: 'Ancora nulla di scritto.',
		write: 'Scrivi',
		began: 'Da questa sessione',
		ended: 'Vale per l’ultima volta in questa sessione',
		revealed: 'I giocatori hanno scoperto',
		quotedFrom: (entryName) => `${withArticle('da', entryName)}`,
		nothingChanged: 'Nessun cambiamento registrato in questa sessione.',
		more: (count) => `altre ${count}`,
		earlier: (count) =>
			count === 1 ? 'Mostra 1 sessione precedente' : `Mostra ${count} sessioni precedenti`,
		read: 'letto',
		bring: 'Porta al tavolo',
		where: 'Dove si trovano i giocatori?',
		pickPlace: 'Scegli un luogo',
		whichSession: 'Quale sessione?',
		declaresNoSession: 'Senza sessione, al tavolo non si può rivelare nulla.',
		bringFailed: 'Non è stato possibile portarla al tavolo',
		noPlaces: 'Ancora nessun luogo in questo mondo.'
	},

	rules: {
		title: 'Regole',
		headTitle: (world) => `Regole \u00b7 ${world}`,
		description: 'Le regole che usi al tavolo, come le hai scritte. I giocatori non le vedono.',
		newPage: 'Nuova pagina',
		searchPlaceholder: 'Cerca nelle regole',
		searchClear: 'Cancella la ricerca',
		found: (count) => `${count} ${pluralRules('it').select(count) === 'one' ? 'pagina' : 'pagine'}`,
		noMatch: (query) => `Nessuna pagina di regole dice "${query}".`,
		empty: 'Ancora nessuna pagina di regole: scrivine una, o porta dentro i file dove le tieni.',
		writtenByYou: 'Scritta da te',
		fromFile: (file) => `Da ${file}`,
		fromImport: 'Da un\u2019importazione',
		notForPlayers: 'I giocatori non la vedono.',
		edit: 'Modifica',
		delete: 'Elimina',
		deleteTitle: (title) => `Eliminare ${title}?`,
		deleteBody: 'La pagina e il suo testo vengono eliminati. Non si può tornare indietro.',
		deleteConfirm: 'Elimina la pagina',
		deleting: 'Elimino\u2026',
		deleteChanged:
			'Questa pagina è cambiata dopo che l\u2019hai aperta, quindi non è stata eliminata. Rileggila prima.',
		cancel: 'Annulla',
		newTitle: 'Nuova pagina di regole',
		editTitle: 'Modifica la pagina',
		titleLabel: 'Titolo',
		titlePlaceholder: 'Un listino, le regole di casa, una tabella',
		textLabel: 'Testo della pagina, markdown',
		save: 'Salva',
		saving: 'Salvo\u2026',
		leaveAsk: 'Uscire senza salvare? Quello che hai scritto va perso.',
		saveFailed:
			'Il salvataggio non è andato a buon fine. Il tuo testo è ancora qui. Se sei uscito dall\u2019account, accedi in un\u2019altra scheda e salva di nuovo.',
		titleRequired: 'Dai un titolo alla pagina.',
		titleTooLong: (max) =>
			`Un titolo tiene al massimo ${numberFormat('it', { useGrouping: 'always' }).format(max)} caratteri.`,
		bodyTooLong: (max) =>
			`Una pagina di regole tiene al massimo ${numberFormat('it', { useGrouping: 'always' }).format(max)} caratteri.`,
		conflict:
			'Questa pagina è cambiata dopo che l\u2019hai aperta. Non è stato salvato niente, e il tuo testo è ancora qui.',
		conflictShow: 'Cosa dice ora la pagina',
		saveOver: 'Salva il mio testo sopra',
		gone: 'Questa pagina è stata eliminata dopo che l\u2019hai aperta. Il tuo testo è ancora qui.',
		saveAsNew: 'Salvala come pagina nuova',
		notFound: 'Questa pagina di regole non c\u2019è. Forse è stata eliminata.',
		tableLabel: 'Tabella'
	},

	universe: {
		nav: {
			decide: 'Da decidere',
			home: 'Panoramica',
			entries: 'Voci',
			map: 'Mappa dei legami',
			rules: 'Regole',
			campaign: 'Campagna',
			table: 'Gioca',
			players: 'Giocatori',
			settings: 'Impostazioni',
			import: 'Porta dentro',
			world: 'Mondo',
			atTable: 'Al tavolo'
		},

		sidebar: {
			navAriaLabel: 'Navigazione universo',
			primaryNavAriaLabel: 'Principale'
		},

		switcher: {
			heading: 'I tuoi universi',
			closeLabel: 'Chiudi',
			kind: { homebrew: 'Originale', derived: 'Derivato' },
			switchAriaLabel: 'Cambia universo',
			derivedBadge: 'derivato',
			derivedFrom: (baseUniverseName) => `derivato ${withArticle('da', baseUniverseName)}`,
			entryCount: (count) => (count === 1 ? '1 voce' : `${count} voci`),
			allUniverses: 'Tutti gli universi',
			newUniverse: 'Nuovo universo'
		},

		index: {
			homebrewEyebrow: 'Universo originale',
			derivedEyebrow: 'Universo derivato',
			derivedNoticeBefore: 'Derivato: legge il proprio canone più il corpus indicizzato di ',
			derivedNoticeAfter: ', in sola lettura. Il tuo canone vince sempre.',
			newEntryAction: 'Nuova voce',
			home: {
				pulseMoving: (total, latest, weeks) => {
					const fmt = numberFormat('it', { maximumFractionDigits: 0, useGrouping: 'always' });
					const changes = total === 1 ? '1 modifica' : `${fmt.format(total)} modifiche`;
					// #487: un mondo seminato o giovane mette ogni modifica nella settimana più
					// recente, quindi `total` e `latest` coincidono. Ripetere lo stesso numero
					// sembra un errore; dire che è successo tutto in questa settimana è lo
					// stesso fatto detto una volta sola.
					let tail: string;
					if (latest === total) {
						tail =
							total === 1
								? 'è successa negli ultimi sette giorni'
								: 'tutte negli ultimi sette giorni';
					} else if (latest === 0) {
						tail = 'nessuna negli ultimi sette giorni';
					} else {
						tail = `${fmt.format(latest)} negli ultimi sette giorni`;
					}
					return `${changes} nelle ultime ${weeks} settimane, ${tail}.`;
				},
				pulseQuiet: (weeks, lastChange) =>
					lastChange
						? `Niente è cambiato da ${weeks} settimane. Ultima modifica: ${lastChange}.`
						: `Niente è cambiato da ${weeks} settimane.`,
				pulseWeekTitle: (count, weeksAgo) => {
					const changes = count === 1 ? '1 modifica' : `${count} modifiche`;
					if (weeksAgo === 0) return `ultimi sette giorni: ${changes}`;
					return weeksAgo === 1
						? `1 settimana fa: ${changes}`
						: `${weeksAgo} settimane fa: ${changes}`;
				},
				pulseAxisStart: (weeks) => `${weeks} settimane fa`,
				pulseAxisEnd: 'ultimi sette giorni',
				waitingCount: (pending) =>
					pending === 1 ? '1 cosa aspetta te' : `${pending} cose aspettano te`,
				waitingFromEntry: (pending, entryName) => `${pending} ${withArticle('da', entryName)}`,
				waitingFromImport: (pending) => `${pending} da un\u2019importazione`,
				waitingFromOther: (pending) => `${pending} da altrove`,
				decide: 'Decidi',
				nothingWaiting: 'Non c\u2019è niente in attesa.',
				changedHeading: 'Cambiato di recente',
				activityEmpty: 'Qui non è ancora successo niente.',
				activityRevision: (entityName) => `Riscrittura ${withArticle('di', entityName)}`,
				activityRelation: (fromName, label, toName) => `${fromName} ${label} ${toName}`,
				activityWork: (workName, nodeTitle) => `${nodeTitle} \u00b7 ${workName}`,
				authorAi: 'proposta del Loremaster',
				readFromText: 'letta dal testo',
				allEntries: 'Tutte le voci',
				recentHeading: 'Voci recenti',
				tableHeading: 'Al tavolo adesso',
				tableRunning: 'Il tavolo è aperto',
				tablePlace: (placeName) => `I giocatori sono ${withArticle('a', placeName)}`,
				backToTable: 'Torna al tavolo',
				nextSessionHeading: 'Prossima sessione',
				sessionNumber: (ordinal) => `Sessione ${ordinal}`,
				openSession: 'Apri la sessione',
				openTable: 'Apri il tavolo',
				emptyHeading: 'Qui non c\u2019è ancora nessuna voce.',
				startWorld: 'Parti da una frase o dai tuoi appunti',
				writeFirst: 'Scrivi una voce',
				write: 'Scrivi una voce',
				bringIn: 'Porta dentro'
			},
			entries: {
				headTitle: (universeName) => `Voci: ${universeName}`,
				title: 'Voci',
				total: (count) => {
					const fmt = numberFormat('it', { maximumFractionDigits: 0, useGrouping: 'always' });
					return count === 1 ? '1 voce' : `${fmt.format(count)} voci`;
				},
				write: 'Scrivi una voce',
				columnName: 'Nome',
				columnKind: 'Tipo',
				columnLinks: 'Legami',
				columnFacts: 'Fatti',
				columnChanged: 'Cambiata',
				sortBy: (column) => `Ordina per ${column}`,
				sortLabel: 'Ordina',
				sortOption: {
					changed: 'Cambiate per ultime',
					name: 'Nome, dalla A',
					type: 'Tipo',
					relations: 'Più legami',
					facts: 'Più fatti'
				},
				tableAriaLabel: 'Voci',
				moveHint: 'muovi',
				openHint: 'apri',
				range: (from, to, total) => {
					const fmt = numberFormat('it', { maximumFractionDigits: 0, useGrouping: 'always' });
					return `${fmt.format(from)}\u2013${fmt.format(to)} di ${fmt.format(total)}`;
				},
				pageOf: (page, pages) => `pagina ${page} di ${pages}`,
				previousPage: 'Precedente',
				nextPage: 'Successiva',
				kindGroupLabel: 'Tipo',
				stateGroupLabel: 'Mostra solo',
				waiting: 'Da decidere',
				noLinks: 'Senza legami',
				revealed: 'Rivelate',
				notRevealed: 'Non rivelate',
				clearFilters: 'Togli i filtri',
				rowWaiting: 'Da decidere',
				rowNoLinks: 'Senza legami',
				rowRevealed: 'Rivelata',
				preview: {
					label: 'Anteprima della voce',
					meta: (kind, when) => `${kind}, cambiata ${when}`,
					waiting: (count) =>
						count === 1 ? 'Una proposta aspetta' : `${count} proposte aspettano`,
					decide: 'Decidi',
					playersKnow: 'I giocatori la conoscono',
					playersDont: 'Non rivelata ai giocatori',
					links: (count) => (count === 1 ? '1 legame' : `${count} legami`),
					facts: (count) => (count === 1 ? '1 fatto' : `${count} fatti`),
					moreLinks: (count) => (count === 1 ? 'un altro' : `altri ${count}`),
					noLinks: 'Nessun legame. Nasce quando il testo nomina un\u2019altra voce.',
					holdsSecret: 'Contiene anche un segreto che i giocatori non vedono.',
					holdsNote: 'Contiene anche una nota del GM che i giocatori non vedono.',
					holdsBoth: 'Contiene anche un segreto e una nota del GM che i giocatori non vedono.',
					noText: 'Ancora niente di scritto.',
					open: 'Apri',
					write: 'Scrivi'
				}
			},
			newEntry: {
				headTitle: (universeName) => `Nuova voce: ${universeName}`,
				nameLabel: 'Nome della voce',
				namePlaceholder: 'Come si chiama?',
				textLabel: 'Testo della voce',
				kindHeading: 'Tipo',
				looksLike: (kind) => `Sembra: ${kind}.`,
				fromName: 'dal nome che le hai dato',
				fromText: 'dal tuo testo',
				fromReading: (entryName) => `letto dal Loremaster ${withArticle('in', entryName)}`,
				confirm: (kind) => `Sì: ${kind}`,
				pickAnother: 'Scegli un altro tipo',
				change: 'Cambia',
				noSignal: 'Niente di quello che hai scritto dice che tipo è. Scegline uno.',
				chosen: (kind) => `Tipo: ${kind}`,
				needsName: 'Dalle un nome per salvare.',
				needsKind: 'Conferma il tipo per salvare.',
				exists: (name) => `${name} esiste già.`,
				existsHint:
					'Scrivi in quella voce. Torna indietro col browser e ritrovi quello che hai scritto qui.',
				openExisting: (name) => `Apri ${name}`,
				draftPending:
					'Il Loremaster propone questo nome anche in Da decidere. Salvando qui la proposta resta aperta.',
				leaveAsk: 'Uscire senza salvare? Quello che hai scritto qui non è salvato.',
				playersNote: 'I giocatori non la vedono finché non la riveli.',
				save: 'Salva',
				saving: 'Salvataggio\u2026',
				cancel: 'Annulla',
				nameRequiredError: 'Serve un nome.',
				typeRequiredError: 'Scegli un tipo.'
			},
			filters: {
				all: 'Tutte',
				typeLabel: (type) => {
					const labels: Record<string, string> = {
						character: 'Personaggio',
						place: 'Luogo',
						faction: 'Fazione',
						event: 'Evento',
						item: 'Oggetto',
						session: 'Sessione'
					};
					return labels[type] ?? type;
				}
			},
			searchPlaceholder: 'Cerca per nome, alias o testo\u2026',
			searchClear: 'Cancella ricerca',
			searchResultCount: (query, count) => {
				const verb = count === 1 ? '1 voce corrisponde' : `${count} voci corrispondono`;
				return `${verb} a "${query}".`;
			},
			emptyColdMessage: 'Ancora niente qui. Comincia con la prima voce.',
			emptyFilteredMessage: 'Nessuna voce corrisponde a questo filtro.',
			emptySearchMessage: (query) => `Nessuna voce corrisponde a "${query}".`,
			relativeTime: {
				justNow: 'proprio ora',
				minutesAgo: (minutes) => `${minutes} min fa`,
				hoursAgo: (hours) => `${hours} h fa`,
				daysAgo: (days) => `${days} g fa`,
				weeksAgo: (weeks) => `${weeks} sett fa`,
				monthsAgo: (months) => `${months} mesi fa`
			}
		},

		list: {
			heading: 'I tuoi universi',
			newUniverse: 'Nuovo universo'
		},

		ask: {
			failedWithDraftBody:
				'La risposta non è riuscita. Quello che aveva preparato è qui sotto, in attesa della tua decisione.',
			answerReady: 'La risposta è pronta.',
			noCredits: {
				title: 'I crediti di questo periodo sono finiti',
				body: (date) =>
					date
						? `Il Loremaster riprende a scrivere il ${date}. Leggere e cercare restano gratis.`
						: 'Leggere e cercare restano gratis.',
				plans: 'Vedi i piani',
				search: 'Cerca nel canone'
			},
			failedBody:
				'Non è arrivata nessuna risposta e niente è stato scritto. La domanda è ancora qui.',
			interruptedBody: 'La risposta si è fermata a metà e non è stata conservata.',
			retry: 'Riprova',
			askRest: 'Chiedi il resto',
			restQuestion: 'Continua da dove si è fermata l’ultima risposta.',
			off: {
				title: (world) => `Il Loremaster non scrive ${withArticle('in', world)}`,
				body: 'Puoi ancora chiedere: trovi le frasi del tuo canone, senza una risposta scritta da un modello e senza costi.',
				resume: 'Riprendi la scrittura',
				placeholder: 'Cerca nel tuo canone…'
			},
			price: (credits) =>
				credits === 1 ? 'Una risposta costa 1 credito.' : `Una risposta costa ${credits} crediti.`,
			priceWriting: 'Una voce che scrive si paga a parte.',
			freeSearch: 'Cercare nel tuo canone non costa niente.',
			newQuestion: 'Nuova domanda',
			conversations: 'Conversazioni',
			hero: {
				heading: (world) => `Chiedi ${withArticle('di', world)}`,
				body: 'Il Loremaster risponde citando le frasi delle tue voci, e una domanda di seguito continua la stessa conversazione.'
			},
			openDecide: 'Apri in Da decidere',
			proposalLoading: 'Preparo quello che propone…',
			proposalFailed: 'La proposta non si può mostrare qui.',
			headTitle: (universeName) => `Chiedi: ${universeName}`,
			crumb: (universeName) => `Chiedi · ${universeName}`,
			placeholder: 'Fai una domanda su questo universo…',
			placeholderFollowUp: 'Fai una domanda di approfondimento…',
			ask: 'Chiedi',
			asking: 'Sto chiedendo…',
			askFailed: 'Richiesta non riuscita.',
			questionRequired: 'Serve una domanda.',
			methodNotAllowed: 'Invia una domanda con POST.',
			noLiveModel:
				'La generazione è disattivata per questo universo: qui si legge direttamente il tuo canone, a costo zero, invece di una risposta scritta da un modello.',
			detailLevelLabel: 'Livello di dettaglio',
			levels: {
				'1_line': '1 riga',
				short: 'Breve',
				normal: 'Normale',
				detailed: 'Dettagliata',
				full: 'Completa'
			},
			ownCanonLabel: 'il tuo canone',
			indexedBadge: 'indicizzata',
			rulesPageLabel: 'la tua pagina di regole',
			sourcesNote:
				'Le frasi da cui è scritta la risposta, citate dalle pagine in cui si trovano. Il Loremaster ha avuto queste e nient’altro.',
			sourcesEmpty:
				'Il tuo canone non risponde ancora a questo: qui sopra c’è conoscenza generale.',
			deletedEntry: 'Questa voce è stata eliminata nel frattempo.',
			close: 'Chiudi',
			loading: 'Caricamento…',
			disclosure:
				'A ogni domanda qui viene data una risposta, conservata automaticamente come una tua nota raggruppata in questa conversazione: non entra a fare parte di una voce senza una proposta che accetti, i giocatori non la vedono, e resta finché non elimini la conversazione. ',
			emptyState: {
				heading: 'Chiedi al Loremaster',
				body: (universeName) =>
					`Chiedi qualsiasi cosa ${withArticle('su', universeName)}: personaggi, luoghi, eventi, storia. Una domanda di approfondimento continua questa stessa conversazione, quindi puoi scavare quanto vuoi.`,
				tryAsking: 'Prova a chiedere:'
			},
			propose: {
				redirectedToEdit: (entityName) =>
					`${entityName} esiste già, quindi è diventata una proposta di modifica.`,
				redirectedToCreate: (entityName) =>
					`Non esiste ancora una voce chiamata ${entityName}, quindi è diventata una proposta di nuova voce.`,
				alreadyAbove: (entityName) =>
					`La proposta per ${entityName} è quella già mostrata qui sopra.`,
				failed: (message) =>
					`Un tentativo di proposta non è riuscito, e non è stato proposto nulla: ${message}`
			},
			truncated: {
				notice:
					'Questa risposta si interrompe dove il Loremaster ha esaurito lo spazio, non dove aveva finito. Richiedi la parte che manca e avrà lo spazio per scriverla.',
				proposalsLost: (count) => {
					const n = numberFormat('it', {
						maximumFractionDigits: 0,
						useGrouping: 'always'
					}).format(count);
					const form = pluralRules('it').select(Math.round(count));
					return form === 'one'
						? 'Anche una proposta che aveva iniziato è stata troncata, quindi per quella non è stato proposto nulla.'
						: `Anche ${n} proposte che aveva iniziato sono state troncate, quindi per quelle non è stato proposto nulla.`;
				}
			},
			keep: {
				failed: 'Non è stato possibile conservare questa risposta.',
				// The elision stays on the prefix, so the link's own text is a real word rather
				// than something starting with an apostrophe.
				noteLinkBefore:
					"Quale azienda legge la tua campagna per rispondere a una domanda è indicato nell'",
				noteLink: 'informativa completa',
				historyLink: 'Conversazioni'
			},
			kept: {
				headTitle: (universeName) => `Conversazioni: ${universeName}`,
				crumb: (universeName) => `Conversazioni · ${universeName}`,
				heading: 'Conversazioni',
				note: 'Il Loremaster conserva automaticamente ogni domanda e risposta, come una tua nota raggruppata per conversazione. Nulla qui entra a fare parte di una voce senza una proposta che accetti, i giocatori non la vedono, e una conversazione resta finché non la elimini.',
				empty:
					'Ancora nulla. Chiedi qualcosa al Loremaster, dal pannello o da questa pagina, e comparirà qui.',
				askLink: 'Chiedi al Loremaster',
				turnCount: (count) => {
					const n = numberFormat('it', {
						maximumFractionDigits: 0,
						useGrouping: 'always'
					}).format(count);
					const form = pluralRules('it').select(Math.round(count));
					return form === 'one' ? `${n} scambio` : `${n} scambi`;
				},
				delete: 'Elimina',
				deleteConfirmPrompt: 'Eliminare questa intera conversazione definitivamente?',
				deleteConfirmCancel: 'Annulla',
				deleteFailed: 'Non è stato possibile eliminare questa conversazione.',
				deleteNotFound: 'Questa conversazione non esiste più.'
			},
			history: {
				headTitle: (universeName) => `Loremaster: ${universeName}`,
				note: 'Il Loremaster conserva automaticamente ogni domanda e risposta, come una tua nota raggruppata per conversazione. Nulla qui entra a fare parte di una voce senza una proposta che accetti, i giocatori non la vedono, e una conversazione resta finché non la elimini.',
				noteLabel: 'Come vengono gestite le tue domande',
				searchPlaceholder: 'Cerca cosa hai chiesto…',
				searchResultCount: (query, count) => {
					const answers =
						count === 1 ? '1 risposta corrisponde a' : `${count} risposte corrispondono a`;
					return `${answers} "${query}".`;
				},
				emptyColdMessage:
					'Ancora nulla. Chiedi qualcosa al Loremaster dal pannello, e comparirà qui.',
				emptySearchMessage: (query) => `Nessuna risposta corrisponde a "${query}".`,
				turnCount: (count) => {
					const n = numberFormat('it', {
						maximumFractionDigits: 0,
						useGrouping: 'always'
					}).format(count);
					const form = pluralRules('it').select(Math.round(count));
					return form === 'one' ? `${n} scambio` : `${n} scambi`;
				},
				delete: 'Elimina',
				deleteConfirmPrompt: (turnCount) => {
					const n = numberFormat('it', {
						maximumFractionDigits: 0,
						useGrouping: 'always'
					}).format(turnCount);
					const form = pluralRules('it').select(Math.round(turnCount));
					const exchanges = form === 'one' ? `${n} scambio` : `${n} scambi`;
					return `Eliminare questa conversazione e i suoi ${exchanges} in modo definitivo? Non si può annullare.`;
				},
				deleteConfirmCancel: 'Annulla',
				deleteFailed: 'Non è stato possibile eliminare questa conversazione.',
				deleteNotFound: 'Questa conversazione non esiste più.'
			}
		},

		settings: {
			headTitle: (section, universeName) => `${section}: ${universeName}`,
			heading: 'Impostazioni',
			subtitle: (universeName) => `Valgono per ${universeName}.`,
			sections: {
				general: 'Generale e lingue',
				loremaster: 'Loremaster',
				assistants: 'Assistenti collegati',
				media: 'Immagini e suoni',
				export: 'Esporta',
				delete: 'Elimina il mondo'
			},
			assistants: {
				description: 'Usa Claude, ChatGPT o un altro assistente che parla MCP sul tuo mondo.',
				writingStopped:
					'In questo mondo la scrittura è ferma: gli assistenti possono leggerlo, e Canonry rifiuta le loro proposte.',
				resumeWriting: 'Riprendila in Loremaster',
				switchLabel: (universeName) => `Assistenti ${withArticle('su', universeName)}`,
				on: 'Accesi. Solo chi possiede questo mondo può collegarne uno.',
				off: 'Spenti. Canonry rifiuta ogni chiamata di un assistente su questo mondo, anche da quelli già collegati. Accendili e tornano a funzionare.',
				turnOn: 'Accendi',
				turnOff: 'Spegni',
				ownerOnly: 'Solo chi possiede questo mondo può gestire gli assistenti collegati.',
				guideLink: 'Come collegare Claude o ChatGPT',
				addressLabel: 'Indirizzo da dare all’assistente',
				addressHint: 'L’assistente ti rimanda qui per accedere e scegliere mondi e permessi.',
				copy: 'Copia',
				copied: 'Copiato',
				connectedHeading: 'Chi è collegato',
				refusedWhileOff:
					'Assistenti spenti: Canonry rifiuta ogni loro chiamata finché non li accendi.',
				none: 'Nessun assistente è collegato a questo mondo.',
				noneWhileOff:
					'Nessun assistente è collegato a questo mondo. Accendi l’interruttore prima di collegarne uno.',
				connectedBy: (person) => `Collegato da ${person}`,
				connectedOn: (date) => `Data di collegamento: ${date}`,
				lastCall: (date) => `Ultima chiamata: ${date}`,
				noCall: 'Nessuna chiamata negli ultimi 90 giorni',
				scopes: {
					'canon:read': 'Leggere',
					'canon:propose': 'Suggerire',
					'session:submit': 'Inviare trascrizioni'
				},
				revoke: 'Revoca',
				revokeNamed: (client) => `Revoca ${client}`,
				revokeConfirm: (client, universeName) =>
					`Dalla prossima chiamata ${client} non raggiunge più ${universeName}. Per riaverlo va ricollegato.`,
				revokeYes: (client) => `Sì, revoca ${client}`,
				keep: 'Annulla',
				records: (calls, proposals) =>
					`Di ogni chiamata Canonry conserva strumento, mondo, ora, durata ed esito, mai il testo letto o inviato. Un collegamento può fare ${calls} richieste e ${proposals} proposte al minuto.`,
				canHeading: 'Un assistente collegato può',
				can: [
					'Leggere tutto quello che c’è nei mondi che spunti: voci, segreti, note del GM, proposte in attesa e segnalazioni',
					'Suggerire modifiche e voci nuove, che aspettano te col suo nome'
				],
				cannotHeading: 'Non può',
				cannot: [
					'Accettare al posto tuo o scrivere nel tuo canone',
					'Rivelare o pubblicare qualcosa ai giocatori'
				]
			},
			general: {
				assistantsStopped:
					'In questo mondo gli assistenti collegati sono spenti: ogni chiamata di quelli collegati viene rifiutata.',
				manageAssistants: 'Assistenti collegati',
				worldLabel: 'Nome del mondo',
				rename: 'Rinomina',
				renaming: 'Rinomino…',
				renamed: 'Rinominato.',
				nameRequired: 'Dai un nome al mondo.',
				ownerOnly: 'Solo il proprietario può rinominare questo mondo.',
				address: (path) =>
					`Rinominarlo lascia l’indirizzo, ${path}, e con lui il link dei giocatori.`,
				contents: (entries, media) =>
					`${entries} ${entries === 1 ? 'voce' : 'voci'}, ${media} ${media === 1 ? 'immagine o suono' : 'immagini e suoni'}`,
				typeLabel: 'Tipo di mondo',
				homebrew: 'Originale',
				homebrewHint: 'Lo scrivi tu, senza un mondo di base sotto.',
				derived: (base) => (base ? `Costruito su ${base}` : 'Costruito su un mondo di base'),
				derivedHint: 'Il tuo canone vince su quello del mondo di base.',
				entryLanguageLabel: 'Lingua delle voci',
				entryLanguage: 'Rilevata voce per voce, al salvataggio',
				entryLanguageHint:
					'Puoi correggerla nella voce. Canonry non traduce quello che hai scritto.',
				translatedLink: 'Cosa viene tradotto',
				interfaceLabel: 'Lingua dell’interfaccia',
				interfaceHint: 'È del tuo account, uguale in tutti i mondi.',
				changeLanguage: 'Cambia lingua',
				themeLabel: 'Tema',
				themeValue: 'Chiaro, scuro o come il dispositivo',
				openAppearance: 'Apri Aspetto',
				noVoice: 'Il Loremaster non ha ancora una voce per questo mondo.',
				chooseVoice: 'Scegli la voce',
				noStyle: 'Le immagini non hanno ancora uno stile per questo mondo.',
				chooseStyle: 'Scegli lo stile'
			},
			sounds: {
				heading: 'Suoni',
				text: 'Il suono d’ambiente si crea e si avvia dal tavolo, luogo per luogo, con un pulsante che dice quanto costa. Un suono già fatto si riusa.',
				openTable: 'Apri il tavolo'
			},
			export: {
				allWorlds: 'Tutti i tuoi mondi',
				download: (universeName) => `Scarica ${universeName}`
			},
			deletion: {
				intro: 'Non si può annullare. Il tuo account e gli altri mondi restano.',
				goes: (universeName) => `Spariscono con ${universeName}:`,
				entries: (count) => `${count} ${count === 1 ? 'voce' : 'voci'}, con la loro storia`,
				proposals: (count) =>
					`${count} ${count === 1 ? 'proposta ancora' : 'proposte ancora'} da decidere`,
				media: (count) => `${count} ${count === 1 ? 'immagine o suono' : 'immagini e suoni'}`,
				conversations: (count) =>
					`${count} ${count === 1 ? 'risposta conservata' : 'risposte conservate'} del Loremaster`,
				players: (path) => `Le pagine dei giocatori a ${path}`,
				imports: 'Gli import in corso, che si fermano, e i file che hai caricato',
				copyFirst: 'Prima tienine una copia.',
				exportLink: 'Esporta',
				confirmLabel: (universeName) => `Scrivi ${universeName} per confermare`,
				button: (universeName) => `Elimina ${universeName}`,
				deleting: 'Elimino…',
				mismatch: (universeName) => `Scrivi il nome del mondo, ${universeName}, esattamente.`,
				ownerOnly: 'Solo l’account che possiede questo mondo può eliminarlo.',
				derived: (names) =>
					`Altri mondi sono costruiti su questo, quindi non si può eliminare finché esistono: ${names}.`
			},
			unsetMark: 'Da impostare',
			aiToggle: {
				heading: 'Scrittura del Loremaster',
				description: (universeName) =>
					`Disattiva nuove proposte, anche quelle degli assistenti collegati, immagini, Chiedi e il precalcolo per ${universeName}. Ricerca e suggerimenti di menzione continuano a leggere questo universo, e non costano nulla.`,
				stopWriting: 'Ferma la scrittura',
				stoppingWriting: 'Interruzione della scrittura…',
				resumeWriting: 'Riprendi la scrittura',
				resumingWriting: 'Ripresa della scrittura…',
				offNotice: (universeName) =>
					`La scrittura è disattivata per ${universeName}. Ricerca e suggerimenti di menzione continuano comunque a pesare sulla tua quota inclusa come qualsiasi altra richiesta; semplicemente non costano nulla, attivi o no.`,
				waiting: (entries, credits) =>
					`${entries === 1 ? '1 voce non è ancora stata letta' : `${entries} voci non sono ancora state lette`}. Riprendendo ${entries === 1 ? 'viene letta' : 'vengono lette'}, ${credits === 0 ? 'senza crediti' : `a ${credits} crediti ogni 40 frasi di ciascuna`}.`
			},
			propagationCap: {
				heading: 'Limite di propagazione',
				description: (universeName, ownTextKeys) =>
					`Quante voci può proporre il piano di un salvataggio per ${universeName}. Ogni voce per cui il copilota scrive una differenza costa un credito${ownTextKeys ? ', a meno che non la faccia girare la tua chiave' : ''}, quindi alzare questo valore significa accettare di spendere di più a ogni salvataggio.`,
				capLabel: 'Limite',
				noLimitLabel: 'Nessun limite',
				save: 'Salva',
				saving: 'Salvataggio…',
				capNotice: (cap) => {
					const form = pluralRules('it').select(cap);
					return {
						prefix: 'Limitato a ',
						suffix: form === 'one' ? ' voce per piano.' : ' voci per piano.'
					};
				},
				noLimitNotice:
					'Nessun limite: il piano di un salvataggio può includere ogni candidato collegato a ciò che è cambiato, per quanti siano, e ogni differenza che completi durante la revisione costa comunque un credito, o nessuno con la tua chiave. Nulla viene scritto senza la tua conferma.',
				invalidCapError: 'Inserisci un numero maggiore o uguale a 1, oppure disattiva il limite.'
			},
			imageStyle: {
				heading: 'Stile delle immagini',
				description: (universeName) =>
					`Da cosa parte una nuova immagine ${withArticle('in', universeName)} quando la sua voce non ha uno stile proprio. Una voce può comunque sostituirlo per sé.`,
				selectedLabel: 'Selezionato',
				customCard: {
					label: 'Stile personalizzato',
					hint: 'Scrivi un tuo nome e un tuo modificatore del prompt invece di un preset già pronto.'
				},
				nameLabel: 'Nome',
				promptModifierLabel: 'Modificatore del prompt',
				save: 'Salva',
				saving: 'Salvataggio…',
				nameRequiredError: 'Dai un nome allo stile.',
				promptModifierRequiredError: 'Descrivi cosa aggiunge lo stile a un prompt.',
				pickError: 'Impossibile impostare quello stile. Riprova.'
			},
			narration: {
				heading: 'Voce del Loremaster',
				description: (universeName) =>
					`Come suona il Loremaster quando risponde a una domanda o completa una voce esile per ${universeName} - mai cosa può scrivere, solo come lo dice.`,
				pickerLegend: 'Scegli una voce',
				selectedLabel: 'Selezionata',
				customCard: {
					label: 'Voce personalizzata',
					hint: 'Scrivi un tuo nome e una tua clausola del prompt invece di un preset già pronto.'
				},
				nameLabel: 'Nome',
				promptClauseLabel: 'Clausola del prompt',
				save: 'Salva',
				saving: 'Salvataggio…',
				nameRequiredError: 'Dai un nome alla voce.',
				promptClauseRequiredError: 'Descrivi come deve suonare questa voce.',
				pickError: 'Impossibile impostare quella voce. Riprova.'
			},
			loremasterConversations: {
				text: 'A ogni domanda fatta nel pannello del Loremaster viene data una risposta, conservata automaticamente e raggruppata per conversazione, finché non la elimini.',
				link: 'Vedi cosa viene conservato'
			},
			bringIn: {
				heading: 'Porta dentro i tuoi appunti',
				description: (universeName) =>
					`Porta ${withArticle('in', universeName)} i tuoi appunti e le esportazioni di altri strumenti. Quello che arriva ti aspetta come proposte.`
			},
			precedence: {
				heading: 'Precedenza',
				description: (universeName) =>
					`Il tuo canone vince sempre. Una pagina sorgente che una voce qui soppianta viene segnata sotto, non cancellata, e smette di comparire nel recupero per ${universeName}.`,
				empty: 'Nessuna sostituzione ancora.',
				supersededBadge: 'soppiantata',
				remove: 'rimuovi',
				removing: 'Rimozione…',
				declareHeading: 'Dichiara una sostituzione',
				entryLabel: 'La tua voce',
				baseSourceLabel: 'Fonte di base',
				sourceUrlLabel: 'Url della pagina sorgente',
				noteLabel: 'Nota',
				optional: '(facoltativo)',
				submit: 'Sostituisci',
				superseding: 'Sostituzione…',
				onlyDerivedError: 'Solo un universo derivato può soppiantare una pagina sorgente.',
				pickEntryError: 'Scegli quale voce soppianta la pagina.',
				pickSourceError: 'Scegli a quale fonte appartiene la pagina.',
				sourceUrlRequiredError: 'Alla pagina sorgente serve un url.',
				alreadySupersededError: 'Questa pagina è già stata soppiantata.',
				missingIdError: 'Id della sostituzione mancante.'
			}
		},
		// LOR-1230: il catalogo dei tipi di voce, `/w/[universe]/kinds`, accanto a quello delle
		// relazioni.
		kinds: {
			close: 'Chiudi',
			title: 'Tipi di voce',
			description: (universeName) =>
				`Ogni tipo di voce che ${universeName} può archiviare: i sei di Canonry e quelli che questo mondo aggiunge sotto di essi. Una voce di un tipo che aggiungi si legge, si filtra e si vede come il tipo sotto cui sta.`,
			shippedHeading: 'Tipi di serie',
			shippedDescription:
				'I sei con cui parte ogni universo. Aggiungerne è una nuova versione, non un’impostazione, quindi questo elenco è di sola lettura.',
			ownHeading: 'I tipi propri di questo universo',
			ownDescription:
				'Tipi aggiunti da questo mondo, ognuno sotto uno esistente: una taverna sotto luogo, una divinità sotto personaggio.',
			emptyOwn: 'Nessun tipo proprio ancora.',
			emptyOwnExplanation:
				'Aggiungine uno sotto un tipo di serie, o sotto uno che hai già aggiunto, e compare nella finestra Nuova voce e nel filtro delle voci.',
			table: {
				kind: 'Tipo',
				under: 'Sotto',
				uses: 'Voci',
				actions: 'Azioni'
			},
			entityTypeLabel: (type) => {
				const labels: Record<string, string> = {
					character: 'Personaggio',
					place: 'Luogo',
					faction: 'Fazione',
					item: 'Oggetto',
					event: 'Evento',
					session: 'Sessione'
				};
				return labels[type] ?? type;
			},
			add: {
				trigger: 'Aggiungi un tipo',
				dialogTitle: 'Aggiungi un tipo',
				dialogDescription:
					'Dai un nome al tipo e scegli quello sotto cui sta. Le sue voci si disegneranno, si filtreranno e si conteranno come quel tipo.',
				labelField: 'Nome',
				parentField: 'Sta sotto',
				translationsHeading: 'In altre lingue',
				translationsHint:
					'Facoltativo. Una lingua lasciata vuota mostra il nome scritto qui sopra.',
				submit: 'Aggiungi tipo',
				labelRequiredError: 'Dai un nome al tipo.',
				parentRequiredError: 'Scegli il tipo sotto cui sta.',
				conflictError: 'Questo universo ha già un tipo con quel nome.',
				shippedKeyError: 'Quel nome è già uno dei tipi forniti da Canonry.',
				unknownParentError: 'Il tipo sotto cui dovrebbe stare non esiste in questo universo.'
			},
			edit: {
				trigger: 'Modifica',
				dialogTitle: (label) => `Modifica ${label}`,
				dialogDescription:
					'Rinomina il tipo o scrivilo in un’altra lingua. Le sue voci restano del loro tipo, comunque si chiami.',
				labelField: 'Nome',
				translationsHeading: 'In altre lingue',
				translationsHint:
					'Facoltativo. Una lingua lasciata vuota mostra il nome scritto qui sopra.',
				submit: 'Salva',
				labelRequiredError: 'Dai un nome al tipo.',
				conflictError: 'Questo universo ha già un tipo con quel nome.',
				notOwnedError: 'Questo tipo non appartiene a questo universo.'
			},
			remove: {
				heading: 'Elimina questo tipo',
				description: 'Eliminare un tipo lo toglie dal catalogo. Non si può annullare.',
				blockedDescription: (entries, kinds, relationTypes, proposals) => {
					const parts: string[] = [];
					if (entries > 0) parts.push(`${entries} ${entries === 1 ? 'voce' : 'voci'}`);
					if (kinds > 0) parts.push(`${kinds} ${kinds === 1 ? 'tipo' : 'tipi'} sotto di esso`);
					if (relationTypes > 0) {
						parts.push(
							`${relationTypes} ${relationTypes === 1 ? 'tipo di relazione' : 'tipi di relazione'}`
						);
					}
					if (proposals > 0) {
						parts.push(
							`${proposals} ${proposals === 1 ? 'proposta in sospeso' : 'proposte in sospeso'}`
						);
					}
					return `Non si può eliminare finché ne dipendono: ${parts.join(', ')}.`;
				},
				submit: 'Elimina tipo',
				inUseError: (entries, kinds, relationTypes, proposals) =>
					`Ancora in uso: ${entries} voci, ${kinds} tipi sotto di esso, ${relationTypes} tipi di relazione, ${proposals} proposte in sospeso.`,
				notOwnedError: 'Questo tipo non appartiene a questo universo.'
			}
		},
		// Issue #795 (DECISIONS.md "Round twenty-one"): il catalogo vero e proprio si è
		// spostato fuori dalle impostazioni, sulla sua rotta, `/w/[universe]/relations` -
		// una pagina a pieno titolo ora, collegata sia da Impostazioni sia da Voci.
		// `universe.settings.relations` sopra tiene solo il testo della scheda del gruppo
		// Canone; tutto ciò che la pagina e le sue finestre leggono è qui adesso.
		relations: {
			close: 'Chiudi',
			title: 'Tipi di legame',
			description: (universeName) =>
				`Ogni tipo di relazione che ${universeName} può usare: il catalogo di serie con cui parte ogni mondo, e quello proprio di questo universo. Rinomina, amplia o traduci i tuoi, unisci due tipi in uno; quelli di serie restano cosa di una migrazione.`,
			shippedHeading: 'Catalogo di serie',
			shippedDescription:
				"Le etichette con cui parte ogni universo: dieci tra voci e una per un valore. Modificarne una è una migrazione, non un'impostazione, quindi questo elenco è di sola lettura.",
			ownHeading: 'I tipi propri di questo universo',
			ownDescription:
				"Tipi inventati da questo universo, a mano o tramite una proposta d'importazione accettata.",
			emptyOwn: 'Nessun tipo di relazione proprio ancora.',
			emptyOwnExplanation:
				"Un tipo compare qui appena un GM ne aggiunge uno, o accetta una proposta d'importazione che inventa una nuova etichetta.",
			summary: (inverseLabel, from, to, cardinality) => {
				const base = `Inversa “${inverseLabel}”. Collega ${from} a ${to}`;
				return cardinality ? `${base}, ${cardinality}.` : `${base}.`;
			},
			cardinalityLabel: (value) => {
				const labels: Record<string, string> = {
					one_to_one: 'uno a uno',
					one_to_many: 'uno a molti',
					many_to_one: 'molti a uno',
					many_to_many: 'molti a molti'
				};
				return labels[value] ?? value;
			},
			entityTypeLabel: (type) => {
				const labels: Record<string, string> = {
					character: 'personaggio',
					place: 'luogo',
					faction: 'fazione',
					item: 'oggetto',
					event: 'evento',
					session: 'sessione'
				};
				return labels[type] ?? type;
			},
			// Issue #795: intestazioni della vera `<table>` che ciascuna delle due sezioni
			// sotto ora disegna (al posto della lista `<ul>`/`<li>` del round sedici); la
			// vecchia frase `usageCount` sparisce con essa, a favore di un numero nudo e
			// allineato a destra sotto `uses`, come conta ogni altra tabella del prodotto.
			table: {
				label: 'Etichetta',
				uses: 'Utilizzi',
				actions: 'Azioni'
			},
			rename: {
				trigger: 'Rinomina',
				dialogTitle: (label) => `Rinomina "${label}"`,
				dialogDescription:
					'Una riga sola contiene entrambe le etichette, così i due lati della relazione non possono mai disallinearsi.',
				labelField: 'Etichetta',
				inverseLabelField: 'Etichetta inversa',
				submit: 'Salva',
				labelRequiredError: "L'etichetta non può essere vuota.",
				inverseLabelRequiredError: "L'etichetta inversa non può essere vuota.",
				conflictError: "Questo universo ha già un tipo con quell'etichetta.",
				notOwnedError: 'Solo un tipo creato da questo universo può essere rinominato.'
			},
			widen: {
				trigger: 'Amplia',
				dialogTitle: (label) => `Amplia "${label}"`,
				dialogDescription:
					'Aggiungi i tipi di entità che questa relazione può collegare. Cresce soltanto: restringerla rischierebbe relazioni che il grafo ha già.',
				fromHeading: 'Da',
				toHeading: 'A',
				currentlyAdmits: 'Ammette già',
				addOption: (typeLabel) => `Aggiungi ${typeLabel}`,
				submit: 'Amplia',
				noChangeError: 'Seleziona almeno un tipo di entità da aggiungere.',
				notOwnedError: 'Solo un tipo creato da questo universo può essere ampliato.',
				literalRangeError:
					'Un tipo di legame che contiene un valore non ha un codominio da ampliare.'
			},
			fork: {
				trigger: 'Aggiungi la tua versione',
				dialogTitle: (label) => `La tua versione di "${label}"`,
				dialogDescription:
					'Il catalogo di serie cambia solo con una nuova versione, quindi questo universo prende una copia del tipo con le stesse parole, che collega quello che ti serve. Nel canone non entra nulla: il collegamento che ti ha portato qui aspetta ancora che tu lo accetti.',
				fromHeading: 'Da',
				toHeading: 'A',
				shippedAdmits: 'Il tipo di serie collega',
				addOption: (typeLabel) => `Aggiungi ${typeLabel}`,
				submit: 'Aggiungi la mia versione',
				noChangeError: 'Seleziona almeno un tipo di entità da aggiungere.',
				notShippedError:
					"Questo tipo appartiene già all'universo, quindi amplialo invece di copiarlo.",
				conflictError:
					'Questo universo ha già la sua versione di questo tipo. Amplia quella, invece.',
				createdNotice: (label) =>
					`Adesso questo universo ha la sua versione di "${label}". Torna alla revisione dell'import e accetta di nuovo il collegamento.`
			},
			translate: {
				trigger: 'Aggiungi una traduzione',
				dialogTitle: (label) => `Traduci "${label}"`,
				dialogDescription:
					"Le tue parole, lette in un'altra lingua dell'interfaccia. Lascia una lingua vuota per mostrare l'etichetta esattamente come l'hai scritta anche lì.",
				labelField: 'Etichetta',
				inverseLabelField: 'Etichetta inversa',
				submit: 'Salva',
				incompletePairError:
					'Compila entrambi i campi per una lingua, oppure lasciali entrambi vuoti.',
				notOwnedError: 'Solo un tipo creato da questo universo può essere tradotto.'
			},
			merge: {
				trigger: 'Unisci',
				dialogTitle: 'Unisci due tipi di relazione',
				dialogDescription:
					"Per fare ordine dopo un'importazione che ha chiamato la stessa relazione in due modi. Ogni relazione che usa il tipo perdente si sposta sul tipo in cui viene unito, e il tipo perdente viene rimosso.",
				fromLabel: 'Unisci questo tipo',
				intoLabel: 'In questo tipo',
				pickFromPlaceholder: 'Scegli un tipo di questo universo',
				pickIntoPlaceholder: 'Scegli il tipo in cui unirlo',
				countWarning: (count, fromLabel, intoLabel) => {
					const form = pluralRules('it').select(count);
					const uses = form === 'one' ? 'relazione usa' : 'relazioni usano';
					const moves = form === 'one' ? 'la sposta' : 'le sposta tutte';
					return `${count} ${uses} "${fromLabel}". L'unione ${moves} su "${intoLabel}", e "${fromLabel}" viene rimosso.`;
				},
				countWarningZero: (fromLabel, intoLabel) =>
					`"${fromLabel}" non ha ancora relazioni. L'unione lo rimuove e lascia "${intoLabel}" com'è.`,
				sameTypeError: 'Scegli due tipi diversi.',
				notOwnedError: 'Solo un tipo creato da questo universo può essere unito e rimosso.',
				notAdmittedError: (count, intoLabel) =>
					`${count} ${count === 1 ? 'relazione collega voci che "' + intoLabel + '" non ammette' : 'relazioni collegano voci che "' + intoLabel + '" non ammette'}. Allarga prima "${intoLabel}", poi unisci. Non è stato spostato nulla.`,
				submit: 'Unisci',
				movedToast: (count, intoLabel) => {
					if (count === 0) return `Unito in "${intoLabel}".`;
					const suffix = count === 1 ? 'a' : 'e';
					const noun = count === 1 ? 'relazione' : 'relazioni';
					return `Spostat${suffix} ${count} ${noun} in "${intoLabel}".`;
				}
			},
			predicate: {
				newTrigger: 'Nuovo tipo di legame',
				traitsColumn: 'Caratteristiche',
				traitsLabel: (label) => `Caratteristiche di ${label}`,
				noTraits: 'Nessuna',
				flag: {
					symmetric: {
						label: 'Simmetrico',
						hint: 'Se A è in relazione con B, B è in relazione con A allo stesso modo. È il proprio inverso.'
					},
					transitive: {
						label: 'Transitivo',
						hint: 'Se A è in relazione con B e B con C, allora A è in relazione con C.'
					},
					functional: {
						label: 'Funzionale',
						hint: 'Un soggetto ha un solo valore alla volta.'
					},
					temporal: {
						label: 'Temporale',
						hint: 'Un\u2019affermazione vale da una sessione a un\u2019altra.'
					}
				},
				inverseOther: (label) => `Inverso di “${label}”`,
				inverseOtherUnnamed: 'Ha un inverso proprio',
				literalChip: (valueTypeLabel) => `Contiene ${valueTypeLabel}`,
				valueType: { text: 'un testo', number: 'un numero', boolean: 'un valore sì/no' },
				literalSummary: (valueTypeLabel, from, cardinality) => {
					const base = `Contiene ${valueTypeLabel} per ${from}`;
					return cardinality ? `${base}, ${cardinality}.` : `${base}.`;
				},
				dialogTitle: 'Proponi un tipo di legame',
				dialogDescription:
					'Un tipo di legame può avere delle caratteristiche. Va prima tra le tue proposte ed entra nel catalogo quando lo accetti. Le caratteristiche vengono registrate e controllate qui; per ora nulla ragiona su di esse.',
				labelField: 'Etichetta',
				inverseLabelField: 'Etichetta inversa',
				inverseLabelSameHint:
					'Un tipo di legame simmetrico si legge uguale nei due sensi, quindi tiene la sua etichetta.',
				cardinalityField: 'Quanti',
				objectHeading: 'A cosa punta',
				objectEntity: 'Un\u2019altra voce',
				objectLiteral: 'Un valore (come uno stato o un titolo)',
				valueTypeField: 'Tipo di valore',
				domainHeading: 'Dominio: a chi si applica',
				domainHint: 'Un tipo include quelli sotto di sé: un luogo include una taverna.',
				rangeHeading: 'Codominio: a cosa può puntare',
				rangeHint: 'Stessa regola del dominio.',
				rangeLiteralNone: 'Un valore non ha un codominio di tipi.',
				traitsHeading: 'Caratteristiche',
				inverseField: 'Tipo di legame inverso',
				inverseNone: "Nessuno, l'etichetta inversa è solo una formulazione",
				inverseSymmetricNote: 'Un tipo di legame simmetrico è il proprio inverso.',
				whyField: 'Perché questo tipo di legame',
				whyHint: 'Compare nella proposta, come prova.',
				submit: 'Proponi',
				proposedNotice: (label) =>
					`“${label}” è tra le tue proposte. Entra nel catalogo quando lo accetti.`,
				openInbox: 'Apri le proposte',
				violation: {
					domainEmpty: 'Scegli almeno un tipo a cui si applica.',
					rangeEmpty: 'Scegli almeno un tipo a cui può puntare.',
					unknownKind: 'Un tipo scelto non esiste in questo universo.',
					literalNeedsValueType: 'Scegli il tipo di valore.',
					entityHasValueType: 'Un tipo di legame che punta a una voce non ha un tipo di valore.',
					literalHasRange: 'Un valore non ha un codominio di tipi.',
					literalCardinality:
						'Un valore è tenuto da un soggetto o da più soggetti, non il contrario.',
					literalSymmetric: 'Un valore non può essere simmetrico.',
					literalTransitive: 'Un valore non può essere transitivo.',
					literalInverse: 'Un valore non ha un inverso.',
					symmetricInverseOther: 'Un tipo di legame simmetrico è il proprio inverso, non un altro.',
					symmetricCardinality: 'Un tipo di legame simmetrico è uno a uno o molti a molti.',
					symmetricEnds: 'Un tipo di legame simmetrico ha gli stessi tipi ai due capi.',
					functionalCardinality: 'Un tipo di legame funzionale è uno a uno o molti a uno.',
					transitiveEnds:
						'Un tipo di legame transitivo ha bisogno di un tipo presente sia nel dominio sia nel codominio.',
					inverseEnds:
						'Un inverso scambia i due capi: il suo dominio è il codominio di questo tipo di legame e il suo codominio è il dominio.',
					inverseCardinality:
						'Un inverso inverte la cardinalità: uno a molti diventa molti a uno, le altre due restano uguali.'
				},
				labelRequiredError: "L'etichetta non può essere vuota.",
				inverseLabelRequiredError: "L'etichetta inversa non può essere vuota.",
				conflictError: 'Questo universo ha già un tipo di legame con questa etichetta.',
				pendingError: 'Una proposta per un tipo di legame con questa etichetta è già in attesa.',
				inverseUnavailableError:
					'Quel tipo di legame non si può abbinare: deve essere proprio di questo universo, puntare a una voce e non avere ancora un inverso.',
				whyRequiredError: 'Di\u2019 perché serve questo tipo di legame.',
				notAllowedError: 'Questa combinazione di caratteristiche non è ammessa.'
			}
		},
		players: {
			headTitle: (universeName) => `Giocatori · ${universeName}`,
			heading: 'Giocatori',
			description: 'Cosa ha scoperto il gruppo, e cosa è ancora dietro lo schermo.',
			olderHeading: 'Versioni vecchie nella wiki dei giocatori',
			wikiLinkLabel: 'La wiki dei giocatori',
			openWikiLink: 'Apri la wiki dei giocatori',
			// Issue #791: nome accessibile della pillola dell'indirizzo, dato che l'etichetta
			// visibile è il testo dell'indirizzo stesso.
			copyAddressLabel: (address) => `Copia l'indirizzo della wiki, ${address}`,
			addressCopiedLabel: 'Copiato',
			invitationsNotice:
				"Non esiste ancora un invito da inviare: condividi l'indirizzo della wiki direttamente con i tuoi giocatori.",
			revealedHeading: 'Rivelato',
			openInWiki: (entityName) => `Apri ${entityName} nella wiki dei giocatori`,
			revealedEmpty: 'Nulla è stato ancora rivelato al gruppo.',
			revealedEmptyAction: 'Vai alla modalità Tavolo',
			kindLabel: { entity: 'Voce', fact: 'Fatto', relation: 'Relazione' },
			sessionUnknown: 'una sessione non tracciata',
			hiddenHeading: 'Ancora dietro lo schermo',
			hiddenDescription: 'Rivelabile, e non ancora trovato.',
			hiddenEmpty: "Non c'è più nulla da scoprire.",
			hiddenConnectedBadge: 'Collegato',
			hiddenConnectedHint: 'Legato a qualcosa che il gruppo già conosce.',
			entityTypeLabel: (type) => {
				const labels: Record<string, string> = {
					character: 'Personaggio',
					place: 'Luogo',
					faction: 'Fazione',
					item: 'Oggetto',
					event: 'Evento',
					session: 'Sessione'
				};
				return labels[type] ?? type;
			}
		}
	},

	admin: {
		tabs: {
			label: 'Amministrazione',
			indexing: 'Indicizzazione',
			metrics: 'Metriche',
			models: 'Modelli',
			pricing: 'Prezzi'
		},
		unattributed: 'non attribuito',
		save: 'Salva',
		saving: 'Salvataggio…',

		models: {
			browserTitle: 'Modelli, Canonry admin',
			textHeading: 'Modelli di testo',
			textIntro1:
				'Il modello attivo per ciascuno scopo vive in <code class="text-meta">model_config</code>, non nel codice, e ogni flusso - le quattro modalità del Loremaster, la propagazione, la generazione a caldo, l\'indicizzazione, l\'embedding - lo legge tramite <code class="text-meta">resolveModel</code>. Una modifica qui ha effetto dalla chiamata successiva, senza deploy né riavvio. Il provider è vincolato a ciò che <code class="text-meta">createLanguageModel</code> può effettivamente costruire; un provider fuori da questo elenco non è proposto.',
			textIntro2:
				'Una domanda in italiano su un canone in inglese deve trovare il blocco inglese, quindi lo scopo <strong>embedding</strong> è una scelta multilingue deliberata, non gratuita. I candidati sono stati confrontati sui benchmark di retrieval multilingue pubblicati (MIRACL, MTEB Multilingual), limitati ai provider che questa build può costruire. Consigliato: <code class="text-meta">google</code> / <code class="text-meta">gemini-embedding-001</code> (#1 nella classifica MTEB Multilingual, ~100 lingue). Lacuna che questo riquadro non può colmare: qui non esiste una credenziale di embedding attiva per confermare il recall en/it nello specifico - né MIRACL né MTEB pubblicano un punteggio isolato inglese&harr;italiano, quindi resta un benchmark ancora da fare una volta disponibile una credenziale reale, non un dato consolidato.',
			table: {
				purpose: 'Scopo',
				currentlyActive: 'Attualmente attivo',
				provider: 'Provider',
				modelId: 'ID modello',
				notConfigured: 'non configurato',
				actions: 'Azioni',
				providerUnknown: (provider) =>
					`il provider "${provider}" non è tra quelli noti a questa app - nessuna chiamata può essere costruita finché non viene cambiato.`
			},
			purposeLabel: {
				cheap: 'Economico - generazione di candidati, azioni rapide',
				premium: 'Premium - diff, ask, propagazione',
				multimodal: 'Multimodale',
				embedding:
					'Embedding - ricerca per similarità, deduplica della cache a caldo, retrieval (deve essere multilingue - vedi nota sotto)',
				image:
					'Immagine (scopo testuale; vedi Modelli immagine più sotto per il generatore vero e proprio)',
				rerank:
					'Riordino - riordina ciò che una ricerca ha trovato. Salvando si accende; si spegne solo nel database (model_config, active = false)',
				import: 'Importazione - lettura dei documenti importati'
			},
			saved: 'Salvato. Ha effetto immediatamente.',
			indexingIntroPre:
				'Cambiare lo scopo embedding sostituisce la collezione che tutto il prodotto legge, e il worker se ne accorge da solo: da quel momento ogni universo ha in sospeso un recupero. Con quale frequenza rinunciano, e quanta parte torna a posto senza che nessuno chieda nulla, sta in',
			imageHeading: 'Modelli immagine',
			imageIntro1:
				'Il modello attivo per ciascuna funzione vive qui, non nel codice, e una modifica qui ha effetto dalla prossima richiesta di "Genera immagine" - senza deploy né riavvio.',
			imageIntro2Pre:
				'Predefinito iniziale: <code class="text-meta">prunaai/p-image</code> per un singolo ritratto, <code class="text-meta">black-forest-labs/flux-schnell</code> per il lotto da quattro varianti. Il prezzo per immagine è la nostra contabilità dei costi, nella valuta in cui lo quota il provider, mai il prezzo in crediti che vede un GM - quello vive in',
			imageTable: {
				feature: 'Funzione',
				pricePerImage: 'Prezzo / immagine',
				currency: 'Valuta',
				aspectRatio: 'Formato',
				aspectRatioNotSet: 'predefinito del modello',
				coverAspectRatios: (shapes) =>
					`Una copertina viene disegnata nel formato del tipo di voce, quindi questo modello deve accettare ${shapes}.`,
				active: 'attivo',
				inactive: 'inattivo',
				actions: 'Azioni'
			},
			featureLabel: {
				portrait: "Ritratto - un'immagine per richiesta",
				variants: 'Varianti - fino a quattro tra cui scegliere',
				scene: 'Scena - una sola immagine panoramica per il corpo di una voce'
			},
			errors: {
				unknownPurpose: (purpose) => `"${purpose}" non è uno scopo di modello noto.`,
				unknownProvider: (provider, choices) =>
					`"${provider}" non è un provider noto. Scegli tra: ${choices}.`,
				modelIdRequired: "L'ID del modello è obbligatorio.",
				providerAndModelIdRequired: 'Provider e ID del modello sono obbligatori.',
				invalidPricePerImage:
					'Inserisci un prezzo per immagine non negativo, con al massimo 6 cifre decimali.',
				invalidCurrency: 'Scegli una delle valute elencate.',
				aspectRatioUnsupported: (modelId, aspectRatio, accepted) =>
					`Questa funzione genera in ${aspectRatio} e "${modelId}" non accetta quel formato. Accetta: ${accepted}. Scegli un modello che offra ${aspectRatio}, oppure cambia prima il formato sulla riga.`,
				aspectRatioModelUnknown: (modelId, aspectRatio) =>
					`Questa funzione genera in ${aspectRatio} e nessuno ha annotato quali formati accetta "${modelId}", quindi salvarlo significherebbe tirare a indovinare. Leggi l'enum aspect_ratio del modello dal suo provider e aggiungilo prima a IMAGE_MODEL_ASPECT_RATIOS in @canonry/media.`
			}
		},

		metrics: {
			browserTitle: 'Metriche, Canonry admin',
			heading: 'Metriche',
			intro:
				'I due numeri che decidono se il copilota funziona, più i tre che dicono se il resto del prodotto funziona. Solo per lo staff, e volutamente non mostrati al GM - un GM che ottimizza il proprio tasso di accettazione è un incentivo strano per entrambe le parti del rapporto.',
			table: {
				produced: 'Prodotte',
				accepted: 'Accettate',
				rejected: 'Respinte',
				rate: 'Tasso',
				universe: 'Universo',
				noDataYet: 'nessun dato ancora'
			},
			noUniversesYet: 'Nessun universo ancora.',
			accept: {
				heading: 'Tasso di accettazione',
				intro: (windowDays) =>
					`<code class="text-meta">proposal.outcome</code>, \`superseded\` e \`pending\` esclusi dal denominatore - calcolato dalla funzione <code class="text-meta">acceptRate</code> di <code class="text-meta">@canonry/eval</code>, la stessa che valuta il corpus di propagazione per le modifiche a prompt e modello. Finestra: ultimi ${windowDays} giorni.`,
				noProposalsYet:
					"Nessuna proposta è stata ancora prodotta. Un tasso di accettazione dello 0% qui sarebbe una bugia per omissione, non una lettura onesta, quindi questo pannello non mostra nulla finché non c'è qualcosa da mostrare.",
				acceptRateLabel: 'Tasso di accettazione (proposte decise)',
				table: { weekOf: 'Settimana del', kind: 'Tipo', model: 'Modello' },
				byLocale: {
					heading: "Per lingua dell'interfaccia",
					intro:
						'<code class="text-meta">proposal.locale</code> - la lingua dell\'interfaccia in cui è stata prodotta la proposta, calcolata dalla stessa <code class="text-meta">acceptRate</code> qui sopra. Una lingua senza ancora proposte compare come "nessun dato", mai come uno 0% inventato.',
					localeLabel: 'Lingua'
				}
			},
			timeToFirstAccept: {
				heading: 'Tempo alla prima proposta accettata',
				intro:
					"Dall'inizio di un import alla sua prima proposta accettata, per universo, come distribuzione: un singolo valore anomalo e lento è di per sé un rischio di churn, e una media nasconderebbe esattamente quell'anomalia.",
				noImportsYet: 'Nessun import è ancora stato eseguito.',
				noAcceptYet: (count) => `${count} import, nessuno con una proposta accettata finora.`,
				summary: (accepted, total, median) =>
					`${accepted} di ${total} import con una prima accettazione, mediana ${median}.`,
				importStarted: 'Import avviato',
				timeToFirstAcceptLabel: 'Tempo alla prima accettazione',
				stillWaiting: 'ancora in attesa'
			},
			warmRadius: {
				heading: 'Raggio di precalcolo',
				intro: (thresholdPercent) =>
					`Il tasso di successo a caldo - artefatti consumati sul totale generato - governa automaticamente il raggio di precalcolo: sotto il ${thresholdPercent}% si restringe dall'anello 2 all'anello 1. È la stessa lettura che <code class="text-meta">currentWarmRadius</code> usato dalla preparazione per decidere quanto estendersi, non una stima separata.`,
				consumed: 'Consumati',
				generated: 'Generati',
				hitRate: 'Tasso di successo',
				currentRadius: 'Raggio attuale',
				ring: (n) => `anello ${n}`
			},
			entropy: {
				heading: 'Entropia del canone',
				intro:
					"Voci aggiornate dopo una sessione rispetto a quelle create in preparazione, per universo - la metrica che dice se l'entropia del canone è stata davvero risolta o se questo è solo un altro posto dove annotarla.",
				createdInPrep: 'Create in preparazione',
				updatedAfterSession: 'Aggiornate dopo una sessione'
			},
			auditFlags: {
				heading: 'Segnalazioni della revisione per posizione',
				intro: (cap: number) =>
					`Archiviazioni sul totale delle segnalazioni prodotte, divise per la posizione che la segnalazione occupava nella sua revisione. Una revisione scrive al massimo ${cap} segnalazioni, e quel numero è una lettura delle specifiche piuttosto che una misura: se le archiviazioni crescono con la posizione, è già troppo generoso. Una segnalazione non si può accettare, solo archiviare o lasciare stare, quindi qui il rapporto è archiviate su prodotte e non un tasso di accettazione.`,
				position: 'Posizione nella revisione',
				produced: 'Segnalazioni prodotte',
				dismissed: 'Archiviate',
				stillOpen: 'Lasciate stare',
				dismissalRate: 'Tasso di archiviazione',
				noFlagsYet:
					'Nessuna segnalazione della revisione, per ora. Questo pannello ha bisogno che la revisione abbia girato su modifiche reali prima di dire qualcosa, e una linea tracciata su nessun dato sarebbe peggio di una tabella vuota.'
			}
		},

		pricing: {
			browserTitle: 'Prezzi delle operazioni, Canonry admin',
			title: 'Prezzi delle operazioni',
			intro1:
				"Il prezzo in crediti di ogni operazione a pagamento vive qui, non nel codice, e una modifica qui ha effetto immediato, non dopo la scadenza di una cache. Un prezzo pari a <b class=\"text-ink\">zero</b> significa che l'operazione è gratuita per l'utente: è l'intero meccanismo dietro alla lettura che resta gratuita, non un caso speciale aggiunto altrove.",
			intro2:
				"Gratis per l'utente non è gratis per noi: ogni chiamata, a pagamento o no, viene comunque registrata per intero con i suoi token reali e il suo costo in euro, perché la domanda sul margine trova risposta solo in quelle righe, in nessun altro posto.",
			kindLabel: {
				reading: 'Lettura, sempre gratuita',
				generation: 'Generazione, a pagamento',
				import: 'Import, a pagamento per documento'
			},
			table: {
				label: 'Etichetta',
				operation: 'Operazione',
				credits: 'Crediti',
				notes: 'Note',
				lastChange: 'Ultima modifica'
			},
			creditsFor: (label) => `Crediti per ${label}`,
			saved: 'Salvato.',
			lastChangeSummary: (from, to, changedBy, date) =>
				`${from} → ${to} crediti, ${changedBy}, ${date}`,
			noChangesYet: 'Nessuna modifica da quando è stato configurato inizialmente.',
			errors: {
				missingOperation: 'Operazione mancante.',
				invalidCredits: 'Inserisci un numero non negativo, con al massimo 4 cifre decimali.',
				unknownOperation: (operation) => `"${operation}" non è un'operazione nota.`
			}
		},

		indexing: {
			browserTitle: 'Recuperi di indicizzazione, amministrazione Canonry',
			title: 'Recuperi di indicizzazione',
			intro1:
				'Un universo le cui voci non hanno un punto nella propria collezione ha in sospeso un recupero: il worker elenca ciò che manca e programma un lavoro di sola indicizzazione per ogni voce. Tre situazioni lo richiedono: voci salvate mentre <code class="text-meta">model_config</code> non aveva una riga <b class="text-ink">embedding</b> attiva, la sostituzione di quella riga, e un recupero che ha rinunciato e a cui la scansione offre un altro tentativo.',
			intro2:
				"Un recupero che non riduce l'arretrato rinuncia dopo qualche passaggio, poi la scansione offre a quell'universo un altro tentativo a un intervallo che raddoppia ogni volta, da un'ora fino a una settimana: qui nulla aspetta che qualcuno prema un pulsante. Un nuovo tentativo serve solo dopo che qualcuno ha risolto la causa: fino a quel momento rinuncia di nuovo, ogni volta più tardi. Questa pagina mostra ciò che il meccanismo ha registrato su di sé, mai che l'indice di un universo corrisponda al suo canone.",
			noneYet:
				"Nessun recupero registrato. Un universo compare qui la prima volta che il worker trova sue voci senza punto nell'indice, cosa che in un'installazione con un modello di embedding sempre configurato può non succedere mai.",
			now: {
				heading: 'In questo momento',
				universesGivenUp: 'Universi che hanno rinunciato',
				entriesMissing: "Voci senza punto nell'indice",
				entriesMissingNote:
					'Questa cifra è quella che ciascuno di quegli universi ha registrato nel momento in cui ha rinunciato, non una nuova lettura della collezione. Cambia al recupero successivo, non quando una voce viene indicizzata.',
				inFlight: 'Recuperi in coda o in corso',
				universesEver: 'Universi che ne hanno avuto uno'
			},
			frequency: {
				heading: 'Con quale frequenza succede',
				intro:
					"La domanda per cui questa pagina esiste. Una finestra conta un recupero dove è finito e un nuovo tentativo dove è stato offerto, quindi l'ultima colonna è la parte dei problemi che si è risolta da sola.",
				window: 'Periodo',
				windowLabel: (days) => `Ultimi ${days} giorni`,
				allTime: 'Da sempre',
				deadLetters: 'Hanno rinunciato',
				universesAffected: 'Universi coinvolti',
				retries: 'Tentativi offerti',
				recoveries: 'Risolti da soli'
			},
			byUniverse: {
				heading: 'Per universo',
				intro:
					'Una riga per ogni universo che ha avuto un recupero in sospeso, con lo stato del più recente. Un universo che ha rinunciato compare in cima.',
				universe: 'Universo',
				state: 'Stato più recente',
				lastActivity: 'Ultima attività',
				shortfall: 'Arretrato',
				passes: 'Passaggi',
				deadLetters: 'Rinunce',
				inEpisode: "Dall'ultimo recupero completato",
				recoveries: 'Risolti'
			},
			attempts: {
				heading: 'Tutti i recuperi',
				intro: (shown, total) =>
					`Qui i ${shown} più recenti, su ${total} in tutto, dal più recente.`,
				reason: 'Motivo',
				requested: 'Richiesto',
				finished: 'Concluso',
				entries: 'Voci: totali / mancanti / programmate',
				lastError: 'Ultimo errore'
			},
			statusLabel: {
				pending: 'In coda',
				claimed: 'In corso',
				done: 'Completato',
				failed: 'Ha rinunciato'
			},
			reasonLabel: {
				missingPoints: 'Voci mancanti dalla ricerca',
				noEmbeddingModel: 'Nessun modello di embedding attivo allora',
				retryAfterDeadLetter: 'Altro tentativo dopo una rinuncia',
				embeddingModelChanged: 'Modello di embedding cambiato'
			},
			shortfallValue: (missing, total) => `${missing} su ${total}`,
			unknownValue: 'ancora nessuna osservazione'
		}
	},

	docs: {
		header: { label: 'Guide', guides: 'Guide', privacy: 'Privacy', signIn: 'Accedi' },
		hub: {
			browserTitle: 'Documentazione',
			title: 'Guide',
			intro:
				'Guide pratiche per portare un mondo dentro Canonry, e tutto ciò che ha bisogno di istruzioni concrete invece di materiale di riferimento tecnico.',
			importTitle: 'Portare dentro i tuoi appunti',
			importText: 'Cosa esportare da dove vive oggi il tuo mondo, fonte per fonte.',
			assistantsTitle: 'Collegare un assistente',
			assistantsText:
				'Usa Claude o ChatGPT su un mondo che possiedi: i passi, i permessi, come fermarlo.',
			languagesTitle: 'Lingue',
			languagesText: 'Cosa traduce Canonry, e cosa resta nella lingua in cui l\u2019hai scritto.',
			privacyTitle: 'Privacy',
			privacyText: 'Chi legge le parole della tua campagna, e cosa è pubblico.'
		},
		importIndex: {
			title: "Guide all'importazione",
			eyebrow: 'Documentazione',
			intro:
				"Canonry non ti chiede di scegliere una fonte prima di caricare qualcosa. Trascina una cartella o un file: Canonry ne osserva la forma, ti dice cosa pensa di aver trovato, e ti chiede conferma (o di scegliere un altro playbook da un elenco breve) prima di leggere altro. Queste guide esistono perché il file che consegni sia quello giusto fin dall'inizio: cosa esportare da dove vive oggi il tuo mondo, e cosa Canonry capisce e cosa no una volta che il file arriva.",
			sourcesHeading: 'Fonti'
		},
		importGuide: {
			browserTitle: (guideLabel) => `Guida all'importazione da ${guideLabel}`,
			eyebrow: "Guide all'importazione"
		},
		privacy: {
			title: 'Dove vanno le parole della tua campagna'
		}
	},
	errorPage: {
		code: (status) => `Errore ${status}`,
		notFoundHeading: 'Pagina non trovata',
		notFoundBody:
			"Non c'è nulla a questo indirizzo. Potrebbe essere stato spostato, oppure il link è sbagliato.",
		serverErrorHeading: 'Qualcosa è andato storto',
		serverErrorBody: 'La pagina non si è caricata. Riprova, oppure torna dove funzionava.',
		requestTooLarge: 'Questa richiesta è troppo grande.',
		uploadStalled: 'Il caricamento si è interrotto. Riprova.',
		uploadBusy: 'È in arrivo un altro caricamento. Riprova tra un momento.',
		worldHomeAction: 'Vai alla home del mondo',
		entriesAction: 'Sfoglia le voci',
		allUniversesAction: 'Vai ai tuoi universi',
		homeAction: 'Vai a Canonry',
		searchAction: 'Cerca',
		retryAction: 'Riprova'
	}
};
