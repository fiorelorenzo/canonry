import { RELATION_TYPE_CATALOGUE } from '@canonry/lang';
import { numberFormat, pluralRules } from './intl.js';
import type { Messages, RevealCount } from './messages.js';
import { withArticle } from '@canonry/lang';
import { capitalized } from './italian.js';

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
/** "1 frase e 1 immagine". */
function countedThings(count: RevealCount): string {
	const words = [
		count.headings && `${count.headings} ${count.headings === 1 ? 'titolo' : 'titoli'}`,
		count.sentences && `${count.sentences} ${count.sentences === 1 ? 'frase' : 'frasi'}`,
		count.pictures && `${count.pictures} ${count.pictures === 1 ? 'immagine' : 'immagini'}`,
		count.names && `${count.names} ${count.names === 1 ? 'nome' : 'nomi'}`,
		count.links && `${count.links} ${count.links === 1 ? 'legame' : 'legami'}`,
		count.facts && `${count.facts} ${count.facts === 1 ? 'fatto' : 'fatti'}`
	].filter(Boolean);
	return words.length > 1 ? `${words.slice(0, -1).join(', ')} e ${words.at(-1)}` : words.join('');
}

/** The first of a month is written as an ordinal. */
const ordinal = (date: string) => date.replace(/^1 /, '1° ');

export const it: Messages = {
	relationTypeLabel: (key) => RELATION_TYPE_CATALOGUE_IT[key],
	controls: {
		search: 'Cerca',
		noMatch: 'Nessun risultato',
		apply: 'Applica',
		saving: 'Salvo…',
		saved: 'Salvato',
		saveFailed: 'Non salvato. Riprova.',
		cancel: 'Annulla',
		undo: 'Annulla',
		breadcrumb: 'Percorso',
		notRestored: 'Non ripristinato. Rifallo a mano.',
		contents: 'Indice',
		modelRunning: {
			elapsed: (seconds) => `${seconds}s`,
			slow: 'Una bozza lunga può richiedere un minuto.'
		}
	},
	loremaster: {
		idle: 'Pronto.',
		greeting: 'Ciao.',
		listening: 'Ascolto.',
		reading: 'Leggo il tuo canone.',
		readingSave: 'Controllo le altre voci.',
		searching: 'Cerco nel tuo canone.',
		thinking: 'Ci penso.',
		drafting: 'Scrivo.',
		waiting: (count) => (count === 1 ? 'Una proposta in attesa.' : 'Proposte in attesa.'),
		done: 'Proposta accettata.',
		sorry: 'La richiesta non è riuscita.',
		asleep: 'In questo mondo il Loremaster è spento.',
		table: 'Scrivo per il tavolo.'
	},
	shell: {
		skipToContent: 'Vai al contenuto',
		routeLoading: 'Caricamento della pagina',
		signIn: 'Accedi',
		signOut: 'Esci',
		signingOut: 'Uscita in corso…',
		tagline: "Una wiki per il tuo mondo di gioco. L'IA propone, tu decidi.",
		sidebar: {
			accountNavAriaLabel: 'Navigazione account',
			accountNav: {
				universes: 'Mondi',
				account: 'Account',
				docs: 'Guide'
			},
			setupWarning: (count) =>
				count === 1 ? '1 impostazione da completare' : `${count} impostazioni da completare`,
			recents: 'Aperte di recente',
			running: 'Sessione in corso'
		},
		create: {
			label: 'Nuovo',
			entry: 'Voce',
			session: 'Sessione',
			rulesPage: 'Pagina di regole',
			import: 'Importa appunti'
		},
		rail: {
			search: 'Cerca o crea',
			collapse: 'Chiudi la barra',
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
			includedPopoverBody: 'Si usano per bozze, risposte, immagini e importazioni.',
			warmPopoverBody:
				'Serve a preparare le bozze prima di una sessione. Non intacca la quota inclusa.'
		},
		door: {
			title: 'Ogni scelta ha conseguenze',
			lead: 'Canonry è la wiki del tuo mondo di gioco. Cambi una voce e ti mostra quali altre può toccare.',
			createAccount: 'Crea il tuo mondo',
			exportNote: 'Esporti il canone in file Markdown con qualunque piano.'
		},
		accountMenu: {
			open: (name) => `Menu di ${name}`,
			account: 'Account',
			credits: 'Crediti',
			planAndCredits: 'Piano e crediti',
			worldSettings: 'Impostazioni del mondo',
			theme: 'Tema'
		},
		shortcuts: {
			title: 'Scorciatoie da tastiera',
			close: 'Chiudi',
			anywhere: 'Ovunque',
			writing: 'Mentre scrivi',
			entries: 'Voci',
			decide: 'Da decidere',
			palette: 'Cerca, crea o chiedi',
			rail: 'Apri o chiudi la barra',
			help: 'Mostra questo elenco',
			save: 'Salva',
			newEntry: 'Scrivi una voce',
			move: 'Successiva, precedente',
			open: 'Apri la voce',
			accept: 'Accetta',
			reject: 'Rifiuta',
			name: 'Apri il nome sottolineato',
			undo: 'Annulla'
		},
		// Issue #148 (I10 = B): il selettore del drawer nella barra superiore del
		// telefono, l'icona della palette e l'avatar dell'account, più la barra di
		// tab in basso in stile E4 che la modalità universo riceve sotto `md`.
		// "Entries"/"Proposals" si leggono da `universe.nav` nel punto di chiamata,
		// non ripetuti qui.
		phoneNav: {
			openNavDescription: 'Altre pagine, mondi e account.',
			closeNavLabel: 'Chiudi',
			tabsAriaLabel: 'Sezioni principali',
			decide: 'Decidi',
			more: 'Altro'
		},
		command: {
			count: (n) => (n === 1 ? '1 riga' : `${n} righe`),
			akaHint: (alias) => `detto anche ${alias}`,
			pill: 'Cerca o chiedi',
			pillSearch: 'Cerca o crea',
			open: (name) => `Apri ${name}`,
			create: (name) => `Crea “${name}”`,
			ask: 'Chiedi al Loremaster',
			inText: 'Nel testo',
			themeSet: (theme) => `${theme} attivo.`,
			newKind: {
				character: 'Nuovo personaggio',
				place: 'Nuovo luogo',
				faction: 'Nuova fazione',
				item: 'Nuovo oggetto',
				event: 'Nuovo evento'
			},
			theme: {
				dark: 'Tema scuro',
				light: 'Tema chiaro'
			},
			off: {
				title: 'Il Loremaster è spento',
				action: 'Riaccendilo'
			},
			results: 'Cosa può fare Invio',
			newSession: 'Nuova sessione',
			account: 'Account'
		},
		// Issue #285 (decisione O3): la cornice non porta il colore del copilota, quindi il
		// nome e il glifo sono le sole cose che dicono che questo è il copilota. "Loremaster"
		// è un nome di prodotto e resta invariato, come "Canonry".
		quickAsk: {
			name: 'Loremaster',
			closeLabel: 'Chiudi il Loremaster',
			// R6 (round tredici, #381): tre suggerimenti deterministici, mai da un modello.
			// `connects` legge il tipo di entità (sei valori), lo stesso schema a una
			// funzione per catalogo di `entityTypeLabel` più sotto, invece di una chiave
			// per tipo.
			suggestions: {
				entry: {
					summary: (entityName) => `Cosa dice il canone ${withArticle('su', entityName)}?`,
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
					shape: "Cosa c'è in questo mondo?",
					recent: 'Cosa è stato aggiunto di recente?',
					gaps: 'Cosa manca?'
				},
				proposals: {
					pending: 'Cosa aspetta una decisione?',
					oldest: 'Quale proposta aspetta da più tempo?',
					conflicts: 'Qualcosa rischia di contraddirsi?'
				}
			}
		}
	},

	settings: {
		subNavAriaLabel: 'Sezioni delle impostazioni',
		heading: 'Account',
		sections: {
			profile: 'Profilo e accesso',
			delete: 'Elimina account'
		},

		appearance: {
			title: 'Aspetto',
			description: 'Chiaro o scuro ovunque. Il tavolo ha il suo interruttore.',
			light: 'Chiaro',
			dark: 'Scuro',
			system: 'Segui il sistema',
			error: 'Scegli chiaro, scuro o segui il sistema.'
		},

		language: {
			title: 'Lingua',
			description:
				"La lingua dell'app e del Loremaster. Le voci restano nella lingua in cui sono scritte.",
			signInPrompt: 'Accedi per salvare la lingua.',
			signInLink: 'Accedi',
			error: 'Scegli una lingua dall\u2019elenco.'
		},

		billing: {
			title: 'Piano e crediti',
			signInPrompt: 'Accedi per vedere piano e saldo.',
			signInLink: 'Accedi',
			remaining: (count) => `${numberFormat('it').format(count)} rimasti`,
			costs: {
				heading: 'Quanto costa',
				rule: 'Paghi quando qualcosa entra nel mondo. Un discorso o un’idea che resta nella conversazione è gratis; una voce, una modifica, un’immagine, un suono e un’importazione si pagano.',
				answer: 'Una risposta',
				completedEntry: 'Una voce completata',
				save: 'Salvare una voce',
				update: 'La bozza di un aggiornamento',
				importedPage: 'Una pagina importata',
				picture: 'Un’immagine o un ritocco',
				sound: 'Un suono per un luogo',
				brief: 'Una sintesi preparata',
				character: 'Un personaggio preparato',
				upTo: (credits) => `fino a ${credits}`
			},
			movements: {
				heading: 'Ultimi movimenti',
				saveOf: (name) => `Salvataggio di ${name}`,
				importing: 'Pagine importate',
				importingFree: (pages) =>
					pages === 1 ? 'Importazione: 1 pagina gratis' : `Importazione: ${pages} pagine gratis`,
				none: 'Nessun movimento ancora.',
				spend: 'Uso',
				refund: 'Rimborso',
				refundOf: (what) => `Rimborso: ${what}`,
				grant: 'Crediti aggiunti',
				expiry: 'Crediti scaduti'
			},
			preparation: {
				heading: 'Preparazione al tavolo',
				body: 'Quando indichi il luogo del gruppo, e ogni notte per una settimana dopo aver giocato, Canonry prepara sintesi e un personaggio per quel luogo. Usa la preparazione al tavolo, non la quota inclusa.',
				on: 'La preparazione è attiva.',
				off: 'La preparazione è spenta.',
				turnOn: 'Accendi',
				turnOff: 'Spegni',
				spentHeading: 'Speso questo mese',
				nothingSpent: 'Questo mese niente speso.',
				deletedWorld: 'Un mondo eliminato',
				credits: (count) => `${numberFormat('it').format(count)} crediti`
			},
			checkoutCancelled: 'Pagamento annullato. Il piano non è cambiato.',
			currentPlan: (planName) => `Piano attuale: ${planName}`,
			renews: (date) => `Si rinnova il ${date}`,
			noRenewalDate: 'Nessuna data di rinnovo registrata.',
			freeRenews: 'I crediti inclusi si rinnovano il primo di ogni mese.',
			purchased: 'Comprati, non scadono',
			freeImports: {
				remaining: (count) =>
					`${numberFormat('it').format(count)} ${count === 1 ? 'rimasta' : 'rimaste'}`,
				heading: 'Pagine importate gratis',
				note: (total) =>
					`Restano delle prime ${total} pagine gratis. Una pagina sono 10.000 caratteri; una pagina scansionata ne conta 2.500.`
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
					? `${n(credits)} crediti al mese, più ${n(tablePrep)} per la preparazione al tavolo. Leggere, cercare e chiedere è gratis.`
					: `${n(credits)} crediti al mese, più ${n(tablePrep)} per la preparazione al tavolo. Finiti i crediti, la generazione si ferma fino al periodo successivo.`;
			},
			perMonth: '/mese',
			currentPlanBadge: 'Piano attuale',
			switchTo: (planName) => `Passa a ${planName}`,
			subscription: {
				endsOn: (planName, date) =>
					`Disdetto. Tieni ${planName} fino al ${date}, poi Free, senza altri addebiti.`,
				movesTo: (planName, date, price) => `Il ${date} passi a ${planName}, a ${price} al mese.`,
				pastDue: "L'ultimo pagamento non è riuscito. Riproveremo.",
				pastDueCard: 'Controlla la carta in Carta e fatture.',
				pastDueAfter:
					"Niente nuovi crediti finché non è pagato. Se tutti i tentativi falliscono, l'abbonamento è disdetto e l'account torna a Free.",
				incomplete: 'Il primo pagamento non è ancora confermato.',
				confirming: 'Pagamento in conferma. Ricarica la pagina tra un minuto.',
				portal: 'Carta e fatture',
				portalNote: 'Cambia la carta o scarica le fatture.',
				cancel: "Disdici l'abbonamento",
				cancelNote: (planName, date) =>
					`Tieni ${planName} fino al ${date}, poi Free. Fino ad allora puoi annullare.`,
				cancelNow: 'Disdici subito',
				cancelNowNote: "Termina subito: l'account passa a Free senza altri addebiti.",
				resume: "Tieni l'abbonamento",
				resumeNote: (date, price) => `Si rinnova il ${date}, a ${price} al mese.`,
				checkoutNote: (price) => `${price} al mese, IVA inclusa, finché non disdici.`,
				upgradeTo: (planName) => `Sali a ${planName}`,
				upgradeNote: (now, credits, tablePrep, price, date) =>
					`Circa ${now} ora per il resto del periodo, con ${credits} e ${numberFormat('it', { useGrouping: 'always' }).format(tablePrep)} per la preparazione al tavolo in più. Dal ${date}, ${price} al mese.`,
				downgradeTo: (planName) => `Scendi a ${planName}`,
				downgradeNote: (currentPlan, price, date) =>
					`Ora non paghi niente. ${currentPlan} fino al ${date}, poi ${price} al mese con i crediti di quel piano.`,
				keep: (planName) => `Resta su ${planName}`,
				keepNote: (pendingPlan, date) =>
					`Annulla il passaggio a ${pendingPlan} del ${date}. Ora non paghi niente.`,
				confirmUpgradeTitle: (planName) => `Salire a ${planName}?`,
				confirmUpgradeNow: (now, credits, tablePrep) =>
					`Paghi ora circa ${now} per il resto del periodo e ricevi subito ${credits} e ${numberFormat('it', { useGrouping: 'always' }).format(tablePrep)} per la preparazione al tavolo in più.`,
				confirmUpgradeThen: (planName, price, date) =>
					`Dal ${date} ${planName} costa ${price} al mese.`,
				confirmCard: (brand, last4) =>
					`L'addebito va sulla carta ${brand} che finisce con ${last4}.`,
				confirmLink: "L'addebito va sul metodo di pagamento salvato.",
				pay: (now) => `Paga ora circa ${now}`,
				confirmDowngradeTitle: (planName) => `Scendere a ${planName}?`,
				confirmCancelTitle: "Disdire l'abbonamento?",
				confirmCancelBody: (planName, date) =>
					`Ora non paghi niente. Tieni ${planName} fino al ${date}, poi Free. Fino ad allora puoi annullare.`,
				confirmCancelNowTitle: 'Disdire subito?',
				back: 'Annulla',
				backFromCancel: 'Indietro',
				portalPlan: (stripePlan, plan, date) =>
					`Il rinnovo è con Canonry ${stripePlan}. Tieni ${plan} fino al ${date}.`,
				portalPlanCancelled: (stripePlan, plan, date) =>
					`Stavi passando a Canonry ${stripePlan}. Tieni ${plan} fino al ${date} e non paghi più.`,
				paymentPending:
					'Il pagamento non è riuscito, quindi il piano non è cambiato. Completalo entro 23 ore, oppure cambia carta e riprova.',
				paymentLink: 'Completa il pagamento',
				seller:
					"Chi vende è Link, di Stripe: sull'estratto conto compare LINK.COM* seguito dal nostro nome, e le ricevute arrivano da Link.",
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
					already_subscribed: 'Hai già un abbonamento. Cambia piano da qui.',
					no_subscription: 'Questo account non ha un abbonamento.',
					payment_problem: 'Non puoi cambiare piano con un pagamento fallito o non confermato.',
					period_unpaid:
						"Il pagamento di questo periodo non è ancora confermato. Riprova tra un'ora.",
					cancelling: "Prima tieni l'abbonamento, poi cambia piano.",
					stale: 'La pagina non era aggiornata e non è cambiato niente. Ricontrolla.',
					withdrawal_over:
						'I giorni per recedere da questo acquisto sono finiti. Puoi ancora disdire il piano. Scrivi a support@canonry.io se pensi che sia un errore.',
					withdrew_recently:
						'Hai receduto da un acquisto meno di 12 mesi fa, quindi questo account non può ancora acquistare un piano a pagamento.',
					notConfigured: 'Qui i pagamenti non sono configurati.',
					stripeFailed: 'Operazione non riuscita. Riprova tra un minuto.'
				}
			},
			ownKeyNote:
				'Le chiamate con la tua chiave non consumano crediti. Se falliscono, non sono addebitate.',
			ownKeyNoteOff: 'I suoni con la tua chiave non consumano crediti. Testo e immagini sì.',
			ownKeyLink: 'Chiavi API',
			redirecting: 'Reindirizzamento…'
		},

		export: {
			title: 'Esporta',
			contents:
				'Uno zip con un file per voce, le regole in rules, legami e fatti in links.md. Comprende le voci solo tue.',
			missing:
				'Non ci sono: immagini e suoni, cosa hanno visto i giocatori, le versioni precedenti, quello che aspetta una tua decisione.',
			emptyState: 'Ancora nessun mondo.',
			downloadButton: 'Scarica lo .zip'
		},

		keys: {
			title: 'Chiavi API',
			infoLines: (ownTextKeys) =>
				ownTextKeys
					? [
							'Con la tua chiave, scrittura, lettura e suoni di quel fornitore non consumano crediti e seguono i suoi limiti. Le immagini costano sempre crediti.',
							'Il testo passa dal nostro gateway, che riceve la chiave a ogni richiesta; il fornitore lo tratta secondo le condizioni del tuo account. Se la chiave viene rifiutata, la chiamata non va a buon fine e non paghi; non viene usata finché non la sostituisci o la provi. Per usare i crediti, disattivala.',
							'La chiave è cifrata: ne vedi gli ultimi quattro caratteri e puoi eliminarla.'
						]
					: [
							'Con la tua chiave ElevenLabs i suoni non consumano crediti. Testo e immagini sì.',
							'La chiave è cifrata: ne vedi gli ultimi quattro caratteri e puoi eliminarla.'
						],
			infoLink: 'Informativa completa',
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
			replaceKeyLabel: 'Sostituisci chiave',
			addKeyLabel: 'Aggiungi chiave',
			apiKeyPlaceholder: (providerLabel) => `Chiave API ${providerLabel}`,
			replaceButton: 'Sostituisci',
			saveButton: 'Salva',
			addSignInRequired: 'Accedi per aggiungere una chiave.',
			addPickProvider: "Scegli un provider dall'elenco.",
			addPasteKey: 'Incolla la chiave prima di salvare.',
			addKeyTooShort: 'La chiave è troppo corta: controlla di averla copiata tutta.',
			forgetTitle: (provider) => `Dimenticare la chiave ${provider}?`,
			forgetBody: 'La chiave viene cancellata. Per usarla di nuovo va incollata da capo.',
			addSaveFailedFallback: 'Chiave non salvata. Riprova.',
			toggleSignInRequired: 'Accedi per modificare una chiave.',
			removeSignInRequired: 'Accedi per rimuovere una chiave.',
			unknownProvider: 'Provider sconosciuto.',
			callFailed: (provider, reason, status) => {
				switch (reason) {
					case 'rejected':
						return `Una chiamata con la tua chiave ${provider} è fallita (HTTP ${status}). Nessun addebito. Controllala in Chiavi API.`;
					case 'ours':
						return `La tua chiave ${provider} non è stata accettata. Nessun addebito. Controllala in Chiavi API.`;
					case 'unconfirmed':
						return `Non abbiamo potuto confermare quale chiave ha eseguito la chiamata: il tuo account ${provider} potrebbe averla fatturata. Nessun credito addebitato. Disattiva la chiave in Chiavi API per usare i crediti.`;
					case 'quarantined':
						return `La tua chiave ${provider} non è usata da quando una chiamata è fallita. Sostituiscila, provala o disattivala in Chiavi API.`;
					case 'held':
						return `Una chiamata sulla tua chiave ${provider} non è stata confermata, quindi la chiave aspetta qualche minuto. Disattivala in Chiavi API per usare i crediti.`;
					case 'busy':
						return `Un'altra chiamata sta ancora controllando la tua chiave ${provider}. Riprova tra poco.`;
					case 'paused':
						return `Nell'ultimo giorno troppe chiamate sulle tue chiavi sono state rifiutate, quindi le chiavi di testo sono in pausa. Disattiva la chiave ${provider} in Chiavi API per usare i crediti.`;
				}
			},
			failedOn: (date, status) =>
				status === null
					? `La chiamata del ${date} non è stata accettata con questa chiave. Nessun addebito.`
					: `La chiamata del ${date} è fallita (HTTP ${status}). Nessun addebito.`,
			failureNotice: (providers) => `L'ultima chiamata con la tua chiave ${providers} è fallita.`,
			failureNoticeLink: 'Controlla le chiavi',
			textKeyUnused: 'Non ancora usata: il testo usa le nostre chiavi e la tua quota.',
			keyVerified: "Controllata: l'ultima chiamata confermata ha usato questa chiave.",
			keyUnverified:
				'Non ancora controllata: la prossima chiamata aspetta la conferma del gateway che ha usato questa chiave.',
			keyHeld: (until) =>
				`Una chiamata non confermata potrebbe essere stata fatturata dal fornitore. La chiave non è usata prima del ${until}. Disattivala per usare i crediti.`,
			keysPaused:
				"Nell'ultimo giorno tre chiamate sono state rifiutate, quindi le chiavi di testo sono in pausa. Disattiva una chiave per usare i crediti.",
			testKey: 'Prova la chiave',
			testing: 'Prova in corso…',
			checkResult: (check) => {
				switch (check) {
					case 'verified':
						return 'La chiave funziona.';
					case 'rejected':
					case 'ours':
						return 'La chiave è stata rifiutata. Non viene usata finché non la sostituisci o la provi.';
					case 'unconfirmed':
						return 'Non abbiamo potuto confermare quale chiave ha eseguito la prova, e il fornitore potrebbe averla fatturata. Disattiva la chiave per usare i crediti.';
					case 'paused':
						return "Chiave non provata: troppe chiamate rifiutate nell'ultimo giorno.";
					case 'busy':
						return "Un'altra chiamata sta controllando questa chiave. Riprova tra poco.";
					case 'unrouted':
						return 'Ora non usiamo questo fornitore. La chiave resta salvata e inutilizzata.';
					case 'failed':
						return 'La prova è fallita per un motivo che non riguarda la chiave. Riprova più tardi.';
				}
			}
		},

		account: {
			signInPrompt: 'Accedi per vedere e modificare il tuo account.',
			signInLink: 'Accedi',
			nameLabel: 'Nome',
			nameSave: 'Salva nome',
			nameSaveFailedFallback: 'Nome non salvato. Riprova.',
			nameRequired: 'Inserisci un nome.',
			emailLabel: 'Email',
			emailNote: "L'email non si può cambiare.",
			passwordHeading: 'Password',
			currentPasswordLabel: 'Password attuale',
			newPasswordLabel: 'Nuova password',
			passwordSave: 'Cambia password',
			passwordWrong: 'La password attuale è errata.',
			passwordSaveFailedFallback: 'Password non cambiata. Riprova.',
			passwordRequired: 'Inserisci la password attuale e quella nuova.',
			sessionsHeading: 'Sessioni',
			sessionsDescription: 'Ti disconnette da tutti i dispositivi, incluso questo.',
			signOutEverywhereButton: 'Esci ovunque',
			signOutEverywhereInProgress: 'Uscita da tutti i dispositivi…',
			signOutEverywhereFailedFallback: 'Disconnessione non riuscita. Riprova.',
			deleteIntro: "Il link di conferma elimina l'account per sempre.",
			deleteImpact: (impact) => {
				const parts = [
					[impact.universes, 'mondo', 'mondi'],
					[impact.entities, 'voce', 'voci'],
					[impact.images, 'immagine', 'immagini']
				] as const;
				const said = parts.flatMap(([n, one, many]) => (n ? [`${n} ${n === 1 ? one : many}`] : []));
				return said.length === 0
					? ''
					: `Eliminando l'account elimini anche ${new Intl.ListFormat('it').format(said)}.`;
			},
			deleteCredits: (credits) =>
				`Perdi anche ${numberFormat('it', { useGrouping: 'always' }).format(credits)} crediti acquistati.`,
			deleteExportPrompt: 'Prima esporta ciò che vuoi conservare.',
			deleteExportLink: "Vai all'esportazione",
			deletePasswordLabel: 'Password attuale',
			deleteButton: 'Inviami un link di conferma',
			deleteSending: 'Invio…',
			deletePasswordRequired: 'Inserisci la password per ricevere il link di conferma.',
			deleteWrongPassword: 'Password errata.',
			deleteSendFailed: 'Email di conferma non inviata. Non è stato eliminato nulla. Riprova.',
			deleteSubscription:
				"Eliminando l'account l'abbonamento viene disdetto subito, e il resto del periodo non è rimborsato.",
			deleteBillingFailed:
				"Non siamo riusciti a disdire l'abbonamento, quindi l'account non è stato eliminato. Chiedi un nuovo link di conferma tra qualche minuto, e scrivi a privacy@canonry.io se succede ancora.",
			deleteWorldsInUse:
				"Il mondo di un'altra persona si basa su uno dei tuoi, quindi non è stato eliminato niente. Scrivi a privacy@canonry.io.",
			deleteRequested: "Controlla la posta: il link elimina l'account e scade tra 24 ore.",
			profileHeading: 'Profilo pubblico',
			profileDescription: 'La pagina pubblica mostra nome, nome utente e mondi pubblicati.',
			handleLabel: 'Nome utente',
			handleHint: 'Da 2 a 30 lettere, cifre o trattini singoli.',
			handleSave: 'Salva nome utente',
			handleUrlLabel: 'Il tuo profilo',
			handleChangeNote:
				'Se lo cambi, la pagina si sposta e il vecchio indirizzo smette di funzionare.',
			handleRemove: 'Rimuovi nome utente',
			handleRemoved: "Nome utente rimosso. La pagina non c'è più e l'indirizzo è libero.",
			handleError: (reason) => {
				switch (reason) {
					case 'empty':
						return 'Scrivi un nome utente.';
					case 'too-short':
						return 'Un nome utente ha almeno due caratteri.';
					case 'too-long':
						return 'Un nome utente ha al massimo trenta caratteri.';
					case 'format':
						return 'Usa solo lettere, cifre e trattini singoli in mezzo.';
					case 'reserved':
						return 'Parola riservata. Scegline un\u2019altra.';
					case 'taken':
						return 'Nome utente gi\u00e0 in uso.';
				}
			},
			profilePrivacyPrompt: 'Dettagli nella pagina sulla privacy:',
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
			passwordMet: (min) => `Almeno ${min} caratteri: fatto`,
			passwordTooShort: (min) => `La password deve avere almeno ${min} caratteri.`,
			passwordTooLong: (max) => `La password può avere al massimo ${max} caratteri.`,
			tooManyAttempts: 'Troppi tentativi. Aspetta qualche minuto e riprova.'
		},
		signIn: {
			title: 'Accedi',
			emailLabel: 'Email',
			passwordLabel: 'Password',
			signInFailed: 'Non è stato possibile accedere. Controlla email e password.',
			submit: 'Accedi',
			submitting: 'Accesso in corso…',
			noAccount: 'Non hai ancora un account?',
			signUpLink: 'Crea il tuo mondo',
			signUpAccountLink: 'Crea il tuo account',
			orDivider: 'oppure',
			continueWith: (provider) => `Continua con ${provider}`,
			providerFailed: (provider) => `Non è stato possibile continuare con ${provider}. Riprova.`,
			forgotPasswordLink: 'Password dimenticata?'
		},
		signUp: {
			title: 'Crea il tuo mondo',
			nameLabel: 'Nome',
			emailLabel: 'Email',
			passwordLabel: 'Password',
			emailTaken: 'C’è già un account con questa email.',
			signUpFailed: 'Non è stato possibile creare un account. Riprova.',
			submit: 'Crea account',
			accountTitle: 'Crea il tuo account',
			accountSubmit: 'Crea il tuo account',
			submitting: 'Creazione account…',
			haveAccount: 'Hai già un account?',
			signInLink: 'Accedi'
		},
		forgotPassword: {
			title: 'Recupera la password',
			subtitle: "Ti inviamo il link all'email del tuo account.",
			emailLabel: 'Email',
			submit: 'Invia link di recupero',
			submitting: 'Invio in corso…',
			sentTitle: 'Controlla la posta',
			success:
				'Se quell’indirizzo ha un account, il link di recupero è in arrivo. Scade tra un’ora.',
			notArriving: 'Non arriva? Controlla lo spam, poi',
			askAgain: 'chiedine un altro',
			sendFailed: 'Non è stato possibile inviare il link. Riprova tra poco.',
			backToSignIn: 'Torna all’accesso'
		},
		resetPassword: {
			title: 'Imposta una nuova password',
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
			unsent: (n) =>
				n === 1
					? '1 azione del tavolo non è ancora partita.'
					: `${n} azioni del tavolo non sono ancora partite.`,
			send: 'Invia ed esci',
			discard: 'Esci senza inviare',
			unsentFailed: 'Non è partito tutto. Riprova con la rete.',
			title: 'Uscita',
			heading: 'Uscita in corso…',
			failed: 'Uscita non riuscita.',
			retry: 'Riprova'
		},
		accountDeleted: {
			title: 'Account eliminato',
			body: "L'account e i suoi mondi sono stati eliminati. Quelle credenziali non funzionano più.",
			homeLink: 'Torna a Canonry'
		},
		consent: {
			title: 'Collega un assistente',
			asks: (clientName) => `${clientName} chiede di collegarsi a Canonry.`,
			claim: (host) =>
				`Dichiara di essere servito da ${host}. Canonry non può verificare chi lo gestisce.`,
			redirectNote: (target) => `Dopo la scelta il browser torna a ${target}.`,
			scopesLegend: 'Cosa può fare',
			scopes: {
				'canon:read': {
					title: 'Leggere il canone',
					detail:
						'Tutto nei mondi che scegli: voci, legami, segreti, note del GM, voci solo GM, proposte in attesa e segnalazioni.'
				},
				'canon:propose': {
					title: 'Suggerire modifiche e voci nuove',
					detail: 'Restano proposte finché non le accetti.'
				},
				'session:submit': {
					title: 'Inviare trascrizioni di sessione',
					detail: 'Nessuno strumento lo usa ancora.'
				}
			},
			universesLegend: 'Quali mondi',
			universesHint: 'Selezionane almeno uno.',
			noUniverses:
				'Non hai un mondo da collegare. Solo chi possiede un mondo può collegare un assistente.',
			cannotHeading: 'Cosa non può fare',
			cannot: [
				'Scrivere nel tuo canone: i suoi suggerimenti aspettano che tu li accetti.',
				'Raggiungere un mondo che non hai selezionato.'
			],
			disclosure:
				"Ciò che l'assistente legge va al suo fornitore, alle sue condizioni e non a quelle di Canonry.",
			privacyLink: 'Privacy',
			allow: 'Consenti',
			deny: 'Nega',
			expiredTitle: 'Richiesta scaduta',
			nothingTitle: 'Niente da approvare',
			problems: {
				expired: 'La richiesta è scaduta o è stata modificata. Ricollegati dal tuo assistente.',
				notMcp: 'La richiesta non riguarda il server MCP di Canonry.',
				noScopes: 'La richiesta non chiede alcun permesso.'
			},
			errors: {
				noUniverse: 'Seleziona almeno un mondo.',
				noScope: 'Seleziona almeno una cosa che può fare.',
				scopeNotAsked: 'Quel permesso non era richiesto. Ricollegati dal tuo assistente.',
				notYours: 'Puoi collegare un assistente solo a un mondo che possiedi.',
				assistantsOff:
					'In un mondo selezionato gli assistenti sono spenti. Accendili nelle sue Impostazioni.'
			},
			assistantsOff:
				'Qui gli assistenti sono spenti. Accendili in Impostazioni, Assistenti collegati, poi ricollegati.',
			disconnectNote:
				'Puoi scollegarlo quando vuoi in Impostazioni del mondo, Assistenti collegati.'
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
			docs: 'Guide',
			privacy: 'Privacy',
			terms: 'Termini',
			company:
				'Rebase S.r.l. · Via Podgora 11, 20122 Milano · P.IVA e C.F. 14971460960 · REA MI-2819107 · Capitale sociale 10.000 €'
		},
		picture: {
			label:
				'Un mondo di esempio: voci unite dai loro legami, e un cambiamento che raggiunge quelle che tocca.',
			canonCaption: 'Cambi una voce e Canonry ti mostra quali altre può toccare.',
			assistantCaption:
				'Un assistente collegato legge i mondi che scegli. Le sue proposte aspettano te.',
			example: 'Esempio'
		}
	},

	mail: {
		passwordReset: {
			subject: 'Reimposta la tua password Canonry',
			body: 'È stata chiesta una nuova password per questo account. Se sei stato tu, scegline una qui sotto.',
			button: 'Reimposta password',
			linkFallback: 'Oppure incolla questo link nel browser:',
			expiryNotice: "Questo link scade tra un'ora.",
			ignoreNotice: 'Se non sei stato tu, ignora questa email: la password non cambia.'
		},
		deleteAccount: {
			subject: "Conferma l'eliminazione del tuo account Canonry",
			body: "È stata chiesta l'eliminazione di questo account. Il link qui sotto elimina per sempre l'account con tutti i mondi, le voci, le revisioni, le proposte e le immagini. Non si può annullare.",
			button: 'Elimina il mio account',
			linkFallback: 'Oppure incolla questo link nel browser:',
			expiryNotice: 'Questo link scade tra 24 ore.',
			ignoreNotice: "Se non sei stato tu, ignora questa email: l'account resta com'è."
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
		notInWiki: 'Questa pagina non è nella wiki.',
		revealed: 'Rivelato',
		indexTitle: 'Il diario di campagna',
		emptyState: 'Ancora nessuna sessione.',
		learnedHeading: 'Cosa ha scoperto il gruppo',
		learnedEmpty: 'Nessuna scoperta in questa sessione.',
		nameOnly: 'Conoscete solo il nome',
		factsHeading: 'Cosa si sa',
		relationsHeading: 'Legami noti',
		media: {
			heading: 'Immagini'
		},
		nav: {
			label: 'Parti della wiki',
			diary: 'Diario',
			people: 'Persone',
			places: 'Luoghi',
			other: 'Altro',
			search: 'Cerca'
		},
		groups: {
			character: 'Persone',
			faction: 'Fazioni',
			place: 'Luoghi',
			item: 'Oggetti',
			event: 'Eventi'
		},
		listEmpty: {
			people: 'Non conoscete ancora nessuno.',
			places: 'Non conoscete ancora nessun luogo.',
			other: 'Non conoscete ancora oggetti né eventi.'
		},
		known: 'Sapete già',
		isNew: 'nuovo',
		searchPlaceholder: 'Un nome che ricordate',
		noResults: 'Nessun risultato.',
		sessionsHeading: 'Nelle sessioni',
		mapLabel: 'Mappa dei luoghi che conoscete',
		picture: {
			open: (name) => `Apri l’immagine di ${name}`,
			close: 'Chiudi',
			previous: 'Immagine precedente',
			next: 'Immagine successiva'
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
		emptyMessage: 'Ancora niente da leggere.',
		emptyExplanation: 'Un mondo compare qui quando chi lo scrive ne rivela le voci.'
	},

	plot: {
		mark: 'Potrebbe svelare la trama',
		reveal: (count) =>
			count === 1
				? 'Una frase segnata qui sotto potrebbe svelare la trama. Leggila prima di rivelare.'
				: `${count} frasi segnate qui sotto potrebbero svelare la trama. Leggile prima di rivelare.`,
		table: (count) =>
			count === 1
				? 'Ha una frase che potrebbe svelare la trama.'
				: `Ha ${count} frasi che potrebbero svelare la trama.`,
		see: 'Mostra cosa potrebbe svelarla'
	},
	reveal: {
		headTitle: (name) => `Rivela ${name}`,
		title: (name) => `Cosa imparano su ${name}`,
		intro: 'Spunta cosa leggono i giocatori.',
		session: 'Sessione',
		noSession: 'Nessuna sessione',
		diaryName: 'Il diario mostra il nome della sessione, non il testo.',
		diaryKept: 'Questa sessione è solo tua: non compare nel diario dei giocatori.',
		diaryText: 'Le frasi che riveli compaiono anche nel diario dei giocatori.',
		sentences: 'Frasi',
		noSentences: 'Questa voce non ha frasi da scegliere.',
		heading: 'Titolo',
		links: 'Legami',
		facts: 'Fatti',
		claimsNote: 'I giocatori non vedono la frase da cui viene un legame o un fatto.',
		known: (session) => (session ? `Rivelata in ${session}` : 'Rivelata'),
		secret: 'Segreto: i giocatori non lo ricevono. Per rivelarlo, toglilo dal segreto.',
		gmNotes: (count) =>
			count === 1
				? '1 nota del GM non è in elenco: non arriva ai giocatori.'
				: `${count} note del GM non sono in elenco: non arrivano ai giocatori.`,
		picture: 'Immagine',
		stale: 'Leggono ancora queste frasi, che la voce non ha più. Rivelando le togli:',
		kept: 'Questa voce è solo tua. Per rivelarla, rendila di nuovo rivelabile dalla voce.',
		preview: 'Come la leggono',
		previewWhere: 'Wiki dei giocatori',
		previewClaims: 'Imparano anche:',
		previewNothing: 'Non vedono ancora nulla.',
		previewNames: (names) => `Altri nomi: ${names}`,
		things: countedThings,
		revealThings: (things) => `Rivela ${things}`,
		revealName: 'Rivela il nome',
		updateRead: 'Aggiorna ciò che leggono',
		reveal: 'Rivela',
		tickAll: 'Spunta tutto',
		tickAllLeaves: (count) =>
			count === 1
				? '“Spunta tutto” lascia fuori la frase che può svelare la trama.'
				: `“Spunta tutto” lascia fuori le ${count} frasi che possono svelare la trama.`,
		wasSecret: 'Era un segreto',
		undoneSecret: 'Tornato nascosto. Qualcuno potrebbe averlo già letto.',
		doneSecret: 'Segreto rivelato',
		secretHow: 'È un segreto. Toglilo dal nascosto per rivelarlo.',
		openSentence: 'Apri la voce qui',
		markedToo: (count) =>
			count === 1 ? ', una segnata come segreto' : `, ${count} segnate come segreto`,
		immediate: 'Visibile subito a chiunque abbia l’indirizzo della wiki.',
		names: {
			heading: 'Nomi',
			why: 'I giocatori ricevono anche i nomi spuntati.',
			title: 'il titolo',
			newTitle: (former) => `il nuovo titolo: la conoscono come ${former}`,
			unseen: 'mai mostrato ai giocatori'
		},
		pictures: { heading: 'Immagini', label: (n) => `Immagine ${n}`, cover: 'Copertina' },
		changes: {
			heading: 'Cosa cambia per loro',
			removed: 'Non leggeranno più',
			added: 'Ora leggeranno',
			link: (written, from, to) =>
				from === null
					? `Il link “${written}” porterà a ${to}.`
					: to === null
						? `Il link “${written}” non porterà più a ${from}.`
						: `Il link “${written}”: ${from} → ${to}`,
			name: (from, to) => `Nome: ${from} → ${to}`,
			kind: (from, to) => `Tipo: ${from} → ${to}`,
			aliases: (from, to) => `Altri nomi: ${from || 'nessuno'} → ${to || 'nessuno'}`,
			cover: 'Cambia l’immagine di copertina.',
			sessions: (from, to) =>
				from === null
					? `fino alla sessione ${to}`
					: to === null
						? `dalla sessione ${from}`
						: `sessioni da ${from} a ${to}`
		},
		hide: {
			action: 'Nascondi',
			named: (what) => `Nascondi ai giocatori: ${what}`,
			title: 'Nascondere ai giocatori?',
			body: (what) => `Un giocatore potrebbe averlo già visto: “${what}”`,
			confirm: 'Nascondi ai giocatori',
			done: 'Nascosto ai giocatori.',
			page: 'Nascondi tutta la voce',
			pageTitle: (name) => `Nascondere ${name} ai giocatori?`,
			pageBody: 'La sua pagina lascia la wiki dei giocatori. Potrebbero averla già letta.'
		},
		done: (things) => `Rivelato: ${things}.`,
		doneName: 'Rivelato il nome.',
		updated: 'Aggiornato ciò che leggono.',
		undo: 'Annulla',
		undone: 'Annullato.',
		undoFailed: 'Non annullato: nel frattempo è cambiato. Nascondilo.',
		see: 'Vedi come la leggono',
		back: 'Torna ai giocatori',
		changed: 'Qualcosa è cambiato mentre sceglievi. Controlla cosa leggeranno.',
		failed: 'Non è stato rivelato nulla. Riprova.',
		previewFailed: 'Anteprima non disponibile. Ricarica la pagina.',
		choose: 'Scegli cosa leggono',
		knownHeading: 'Voci che conoscono',
		whole: 'Testo rivelato',
		part: 'In parte',
		left: (count) => {
			const things = countedThings(count);
			return things === '' ? 'Niente da rivelare' : `Da rivelare: ${things}`;
		},
		chooseShort: 'Scegli',
		chooseFor: (name) => `Scegli cosa imparano su ${name}`
	},

	mentionPreview: {
		gap: 'Nominata, non ancora scoperta.',
		empty: 'Ancora nessuno l’ha scritta.'
	},

	docsLanguages: {
		title: 'Cosa viene tradotto',
		interfaceHeading: 'L’app e il Loremaster usano la tua lingua',
		interfaceBody:
			'Menu, pulsanti, messaggi, date e numeri seguono la lingua del tuo account, inglese o italiano. Vale anche per ciò che il Loremaster ti dice: risposte, motivi di un piano, segnalazioni.',
		canonHeading: 'Le voci restano nella loro lingua',
		canonBody:
			'La lingua di ogni voce è rilevata quando la salvi, e puoi correggerla. Il testo che il Loremaster propone per una voce è nella lingua della voce; il motivo della proposta è nella tua.',
		namesBody: 'I nomi non si traducono. "The Gilded Rat" resta così anche in una frase italiana.',
		retrievalHeading: 'La ricerca funziona tra lingue diverse',
		retrievalBody:
			'Una domanda in italiano trova la voce in inglese che risponde: "chi gestisce il Ratto Dorato" e "who runs the Gilded Rat Tavern" possono portare alla stessa locanda.',
		noRewriteHeading: 'Il tuo testo non viene riscritto',
		noRewriteBody:
			'Un paragrafo proposto resta una proposta finché non lo accetti. Niente traduce il tuo mondo in background.',
		limitsHeading: 'Limiti',
		limitLocales: 'Due lingue: inglese e italiano.',
		limitNoBulkTranslation:
			'Nessuna traduzione in blocco di un mondo. Un paragrafo tradotto è una proposta che accetti, voce per voce.',
		limitQuotations:
			'Le citazioni restano in lingua originale, così puoi confrontarle con la voce.',
		limitCopilotDirection:
			'Il Loremaster risponde nella lingua dell’interfaccia, anche su una voce in un’altra lingua.'
	},

	credits: {
		amount: (value) => {
			const n = numberFormat('it', { maximumFractionDigits: 2, useGrouping: 'always' }).format(
				value
			);
			return pluralRules('it').select(value) === 'one' ? `${n} credito` : `${n} crediti`;
		},
		upToShort: 'fino a',
		upTo: (value) =>
			`fino a ${numberFormat('it', { maximumFractionDigits: 2 }).format(value)} crediti`,
		left: (value) =>
			`${numberFormat('it', { useGrouping: 'always' }).format(value)} crediti rimasti`,
		unit: (value) => (pluralRules('it').select(value) === 'one' ? 'credito' : 'crediti'),
		included: (value, date) =>
			`${numberFormat('it', { useGrouping: 'always' }).format(value)} inclusi, si rinnovano il ${ordinal(date)}`,
		includedEnds: (value, date) =>
			`${numberFormat('it', { useGrouping: 'always' }).format(value)} inclusi, fino al ${ordinal(date)}: poi il piano finisce`,
		includedUnpaid: (value) =>
			`${numberFormat('it', { useGrouping: 'always' }).format(value)} inclusi, non si rinnovano finché il pagamento non va a buon fine`,
		includedEnded: (value) =>
			`${numberFormat('it', { useGrouping: 'always' }).format(value)} inclusi, non si rinnovano`,
		includedOnly: (value) =>
			`${numberFormat('it', { useGrouping: 'always' }).format(value)} inclusi`,
		heldForImport: 'messi da parte per l’importazione in corso',
		heldForWork: 'messi da parte per un lavoro in corso',
		ends: (date) =>
			`Il piano finisce il ${ordinal(date)}: i crediti inclusi non si rinnovano, poi valgono quelli di Free.`,
		unpaid: 'I crediti inclusi non si rinnovano finché il pagamento non va a buon fine.',
		ended: 'Il piano è terminato: i crediti inclusi non si rinnovano.',
		bought: (value) =>
			`${numberFormat('it', { useGrouping: 'always' }).format(value)} comprati, non scadono`,
		costs: 'Costa',
		have: 'Ne hai',
		back: (date) => `I crediti inclusi tornano il ${ordinal(date)}.`,
		notEnough: 'Crediti insufficienti.',
		seePlans: 'Vedi i piani',
		prepSpent: 'La preparazione al tavolo è quasi finita.',
		paid: {
			answer: 'Si paga quando mandi la domanda. Scrivere una voce si paga a parte.',
			draft: 'Si paga quando la bozza arriva.',
			save: 'Si paga solo se vengono preparate modifiche. Salvare è gratis.',
			restore: 'Si paga solo se vengono preparate modifiche. Ripristinare è gratis.',
			image: 'Si paga solo se l’immagine arriva.',
			sound: 'Si paga ogni suono nuovo creato. Il riuso è gratis.',
			importing: 'Si paga man mano che le pagine vengono lette.',
			reading: 'Si paga man mano che le voci vengono lette.'
		}
	},
	limits: {
		tooLong: (max) =>
			`Testo troppo lungo: il limite è ${numberFormat('it', { useGrouping: 'always' }).format(max)} caratteri.`,
		entryTooLong: (name, max) =>
			`Nessuna bozza per ${name}: supera i ${numberFormat('it', { useGrouping: 'always' }).format(max)} caratteri.`,
		tooFast: 'Troppe ricerche. Aspetta un minuto.',
		notEnoughCredits: 'Crediti insufficienti per la bozza. Nessun addebito.'
	},

	entry: {
		deletion: {
			link: 'Elimina voce',
			title: (name) => `Eliminare ${name}?`,
			goes: 'Saranno eliminati per sempre anche:',
			history: 'il testo e la cronologia',
			claims: (count) => (count === 1 ? '1 legame o fatto' : `${count} legami e fatti`),
			pictures: (count) => (count === 1 ? '1 immagine' : `${count} immagini`),
			players: 'quello che i giocatori ne hanno visto',
			scenes: (count) =>
				count === 1
					? 'il suo posto in 1 scena della campagna'
					: `il suo posto in ${count} scene della campagna`,
			session: (ordinal) =>
				`È la sessione ${ordinal}. Legami e fatti che iniziano o finiscono lì tengono quel numero.`,
			latestSession: (ordinal) =>
				`È la sessione ${ordinal}, l\u2019ultima nota ai giocatori. Per loro il tempo resta lì.`,
			noMentions: "Nessun'altra voce la cita.",
			mentions: (count, linked) =>
				[
					count === 1 ? '1 voce la cita.' : `${count} voci la citano.`,
					linked > 0 &&
						`In Da decidere scegli ${linked === 1 ? 'per 1' : `per ${linked}`} se tenere il nome come testo o togliere la frase.`
				]
					.filter(Boolean)
					.join(' '),
			copyFirst: 'Prima tienine una copia.',
			confirm: (name) => `Elimina ${name}`,
			deleting: 'Eliminazione in corso',
			cancel: 'Tienila',
			importRunning:
				'Un’importazione potrebbe modificare questa voce. Attendi o fermala, poi elimina.'
		},
		page: {
			write: 'Scrivi',
			cancel: 'Annulla',
			saved: 'Salvata',
			backToGm: 'Torna alla tua vista',
			discarded: 'Le modifiche sono state scartate.',
			undo: 'Annulla',
			unsaved: 'Testo non salvato',
			resume: 'Continua',
			discard: 'Scarta',
			moreLinks: (count) => (count === 1 ? 'Un altro' : `Altri ${count}`),
			openInMap: 'Apri la mappa',
			map: (name) => `Legami di ${name}`,
			shownOnMap: (shown, total) => `${shown} di ${total} sulla mappa`,
			fewerLinks: 'Mostra meno',
			onlyYou: 'Solo per te',
			unrevealed: 'Nascosta ai giocatori',
			known: 'I giocatori la conoscono',
			unrevealedShort: 'Nascosta',
			knownShort: 'La conoscono',
			knownInPartShort: 'In parte',
			knownInPart: 'I giocatori la conoscono in parte',
			about: 'Su questa voce',
			players: 'Giocatori',
			seeAsPlayers: 'Vedi come loro',
			whatWasRead: (links, facts) =>
				`Letto nel testo: ${[
					links && `${links} ${links === 1 ? 'legame' : 'legami'}`,
					facts && `${facts} ${facts === 1 ? 'fatto' : 'fatti'}`
				]
					.filter(Boolean)
					.join(', ')}`,
			right: 'Giusto',
			wrong: 'Sbagliato',
			rightFor: (link) => `${link}: giusto`,
			written: (count) =>
				count === 1
					? 'Una frase è scritta come segreto.'
					: `${count} frasi sono scritte come segreto.`,
			hideWritten: 'Nascondi',
			hidWritten: (count) =>
				count === 1 ? 'Frase messa in un segreto' : `${count} frasi messe in un segreto`,
			wrongFor: (link) => `${link}: sbagliato`,
			citedIn: 'Citata in',
			namedBy: 'citata da',
			names: 'cita'
		},

		identity: {
			rename: (name) => `Rinomina ${name}`,
			nameLabel: 'Nome della voce',
			renamed: 'Rinominata.',
			renamedKept: (old) => `Rinominata. "${old}" resta tra gli altri nomi.`,
			dropOld: 'Non tenerlo',
			dropped: (old) => `"${old}" non è più un nome di questa voce.`,
			stillWritten: (names) => `Resta scritto in: ${names}.`,
			changed: 'La voce è cambiata nel frattempo.',
			undone: 'Annullato.',
			kindChange: (kind) => `Tipo: ${kind}. Cambia`,
			kindNow: (kind) => `Tipo cambiato: ${kind}.`,
			kindConfirmTitle: (kind) => `Cambiare il tipo in ${kind}?`,
			kindStays: 'Resta, e compare nei Controlli.',
			kindGoes: 'Dedotto: sparisce.',
			kindConfirm: (kind) => `Cambia in ${kind}`,
			kindRefused: 'Questo tipo non si può usare qui.',
			otherName: 'Altro nome',
			also: 'anche',
			editName: (name) => `Modifica il nome ${name}`
		},

		links: {
			add: 'Aggiungi un legame',
			withWhom: 'Con chi',
			search: 'Cerca una voce',
			noMatch: 'Nessuna voce.',
			verb: 'Legame',
			newType: 'Nuovo tipo di legame',
			submit: 'Aggiungi',
			correct: 'Correggi',
			cancel: 'Annulla',
			correctFor: (link) => `Correggi: ${link}`,
			remove: (link) => `Togli: ${link}`,
			removed: (link) => `Tolto: ${link}.`,
			removedRead: (link) => `Tolto: ${link}. Il prossimo salvataggio non lo riscrive.`,
			added: (link) => `Aggiunto: ${link}.`,
			corrected: (link) => `Corretto: ${link}.`,
			keptToYou: 'Resta solo per te.',
			wasHidden: 'Quello che correggi è nascosto ai giocatori.',
			exists: 'Questo legame c’è già.',
			refused: 'Questo legame non vale tra queste due voci.',
			incomplete: 'Scegli una voce e un legame.',
			failed: 'Non riuscito. Riprova.',
			derivedFrom: (links) => `Deriva da: ${links}`,
			undoRefused: {
				textChanged: 'Il testo è cambiato: il legame non si può rimettere.',
				gone: 'Il legame è cambiato nel frattempo.'
			}
		},

		review: {
			regionLabel: 'Cosa riguarda una modifica',
			reading: 'Controllo le altre voci',
			touches: (count) => (count === 1 ? 'Riguarda 1 voce' : `Riguarda ${count} voci`),
			draft: (count) => `Prepara ${count === 1 ? 'la modifica' : `${count} modifiche`}`,
			drafting: 'Preparazione delle modifiche',
			drop: (name) => `Togli ${name}`,
			sentenceChanged: (entryName) => `${withArticle('da', entryName)}, la frase che hai cambiato`,
			sentenceMentions: (entryName) => `${withArticle('da', entryName)}, dove se ne parla`,
			nothing: 'Niente da decidere per questa modifica.',
			namesTitle: 'Nomi senza voce',
			createNamed: (name, kind) => `Crea la voce ${name} (${kind})`,
			create: (name) => `Crea ${name}`,
			reworded: (now) => `La frase è cambiata, da controllare. Ora: “${now}”`,
			refuse: (name) => `${name} non è una voce`,
			leave: 'Lascia in Da decidere',
			closed: (count) => (count === 1 ? '1 avviso chiuso' : `${count} avvisi chiusi`),
			left: (count) => `${count} in Da decidere`,
			failed: 'Controllo delle voci collegate non riuscito.',
			stillReading: 'Ci vuole più del solito. Ricarica la pagina più tardi.',
			cannotDraft: 'Il modello di scrittura non è disponibile. Nessun addebito.',
			outOfCredits:
				'Sono finiti i crediti. Le modifiche pronte sono qui sotto, le altre restano in elenco.',
			noChange: (count) =>
				count === 1
					? '1 voce non aveva bisogno di modifiche.'
					: `${count} voci non avevano bisogno di modifiche.`,
			cannotDrop: 'Non tolta: nel frattempo è cambiata.',
			droppedFromList: (name) => `${name} non è più tra le voci da modificare.`,
			notBecomingEntry: (name) => `${name} non diventerà una voce.`,
			newName: (name, kind) => `Creare una voce per ${name} (${kind})?`,
			createEntry: 'Crea la voce',
			notAnEntry: 'No',
			created: (name) => `${name} ora \u00e8 una voce.`,
			openIt: 'Aprila'
		},

		aliases: {
			addButton: 'Aggiungi un nome',
			formLabel: 'Altri nomi di questa voce',
			textLabel: 'Nome',
			languageLabel: 'Lingua',
			untaggedOption: 'nessuna lingua',
			removeButton: 'Rimuovi questo nome',
			save: 'Salva',
			cancel: 'Annulla',
			empty: 'Ancora nessun altro nome.',
			hint: 'Una menzione di uno di questi nomi porta a questa voce.'
		},

		secrets: {
			hiddenBlock: 'Segreto \u00b7 resta nascosto anche quando riveli la voce',
			gmNoteBlock: 'Nota del GM \u00b7 mai mostrata ai giocatori'
		},

		visibility: {
			revealable: 'I giocatori non vedono nulla finché non la riveli.',
			revealed: 'I giocatori leggono ciò che hai rivelato.',
			kept: 'La vedi solo tu. Non si può rivelare.',
			keptRevealed:
				'La vedi solo tu. Se la restituisci, i giocatori rileggono ciò che leggevano prima.',
			keep: 'Nascondi ai giocatori',
			allow: 'Rendila rivelabile',
			giveBack: 'Restituiscila ai giocatori',
			failed: 'Non è stato possibile cambiarlo. Ricarica la pagina e riprova.'
		},
		older: {
			title: 'I giocatori leggono ancora una versione precedente di questa voce.',
			titleClaims:
				'I giocatori leggono ancora una versione precedente di ciò che sanno di questa voce.',
			fenced:
				'I giocatori leggono ancora un testo che hai nascosto. Rivela la nuova versione per toglierlo.',
			see: 'Guarda cosa cambia',
			newPictures: (count) => (count === 1 ? '1 immagine aggiunta' : `${count} immagini aggiunte`)
		},
		prose: {
			gmView: 'Vista GM',
			playersView: 'Vista giocatori',
			viewAriaLabel: 'Vista GM o giocatori',
			gmViewDescription: 'Vista GM: segreti e note del GM visibili.',
			playerPreviewActive: 'Anteprima giocatori: quello che vede il tavolo.',
			noEntryNamed: (name) => `Nessuna voce si chiama ancora “${name}”`,
			playersViewNothing: 'I giocatori non vedono nulla di questa voce.',
			changeBarLabel: 'Qui c’è una proposta in attesa. Aprila.'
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
			hint: 'La posizione nella linea del tempo. Le date dei legami la usano.',
			apply: 'Applica',
			saved: 'Salvato',
			blockersMore: (count) => `e altre ${count}`
		},

		cover: {
			placeholderAction: 'Aggiungi una copertina'
		},

		complete: {
			button: 'Completa',
			hint: 'Prepara una bozza di tutta la voce. Si paga quando la bozza arriva.',
			running: 'Il Loremaster prepara la bozza',
			empty: 'Niente da completare. Nessun addebito.',
			emptyCharged: 'Niente da completare. La bozza è stata addebitata:',
			emptyNowCharged: 'Dopo 5 bozze vuote in un giorno, si paga anche una bozza vuota:',
			genericFailure: 'Voce non completata',
			aiOff: 'Il Loremaster è spento in questo mondo.',
			notReadYet: 'Legami e fatti di questo testo non sono ancora aggiornati.'
		},

		sections: {
			ariaLabel: 'Dettagli della voce',
			relations: 'Legami',
			facts: 'Fatti',
			images: 'Immagini',
			history: 'Cronologia',
			audit: 'Controlli',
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
			listHeading: 'Legami da decidere',
			listNote: 'Creati prima di "Solo per te". Restano nascosti al tavolo finché non decidi.',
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
			empty: 'Ancora nessun legame.',
			explanation: 'Aggiungine uno, o accetta una proposta che lo aggiunge.',
			intervalFrom: (ordinal) => `dalla sessione ${ordinal}`,
			intervalUntil: (ordinal) => `fino alla sessione ${ordinal}`,
			intervalFromUntil: (from, until) => `dalla sessione ${from} alla sessione ${until}`,
			intervalEdit: 'Quando',
			intervalEditFor: (relation) => `Quando vale: ${relation}`,
			intervalFormLabel: 'Quando vale questo legame',
			intervalFromLabel: 'Dalla sessione',
			intervalUntilLabel: 'Fino alla sessione',
			intervalOpenOption: 'Nessun limite',
			intervalSessionOption: (ordinal, name) => `${ordinal}. ${name}`,
			intervalDateLabel: 'Data nel mondo',
			intervalDateHint: 'Scritta come nel tuo mondo.',
			intervalSave: 'Salva',
			intervalCancel: 'Annulla',
			intervalNoSessions: 'Questo mondo non ha ancora sessioni.',
			readBadge: 'letto nel testo',
			readNote: 'Letto dal testo di una voce. Non l’hai impostato tu.',
			readToggle: 'Dal testo',
			readToggleFor: (relation) => `Dal testo: ${relation}`,
			derivedBadge: 'dedotto',
			derivedNote:
				'Dedotto da altri legami, non scritto da nessuno. Sparisce se uno di quelli sparisce.',
			chainToggle: 'Come ne deriva',
			chainToggleFor: (relation) => `Come ne deriva: ${relation}`,
			chainStated: (sourceKind) =>
				({
					gm: 'scritto da te',
					proposal: 'proposta accettata',
					import: 'importato',
					reading: 'letto dal testo',
					session: 'da una sessione',
					derived: 'dedotto'
				})[sourceKind],
			chainRule: (rule) =>
				({
					inverse: 'lo stesso legame letto al contrario',
					symmetric: 'un legame che vale in entrambi i sensi',
					transitive: 'uno dopo l\u2019altro, quindi si concatenano'
				})[rule],
			chainFrom: (steps) => `da ${steps.join(' e ')}`
		},

		facts: {
			readBadge: 'letto nel testo',
			readNote: 'Letto dal testo di una voce. Non l’hai impostato tu.',
			empty: 'Ancora nessun fatto.',
			explanation: 'I fatti vengono letti dal testo. Questa voce non è ancora stata letta.',
			noneRead: 'Il testo di questa voce è stato letto e non dice fatti.'
		},

		history: {
			empty: 'Ancora nessuna versione.',
			explanation: 'Una versione compare quando salvi una modifica.',
			revisionAiAccepted: 'proposta del Loremaster',
			proposalLink: 'Vedi la proposta',
			summary: (count, who, when) =>
				`${count === 1 ? '1 versione' : `${count} versioni`}, l\u2019ultima ${who ? `di ${who}` : 'da una proposta'}, ${when}.`,
			open: 'Apri la cronologia',
			title: (entryName) => `Cronologia ${withArticle('di', entryName)}`,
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
			opensSecret:
				'Il ripristino riporta in chiaro un testo ora segreto. Controllalo prima di rivelare.',
			restoreHeading: (n) => `Ripristinare la versione ${n}?`,
			sameText: 'Il testo non cambia.',
			restoreNames: (now, then) => `Ripristina anche gli altri nomi: ora ${now}, poi ${then}`,
			onlyNames: (now, then) => `Cambiano solo gli altri nomi: ora ${now}, poi ${then}.`,
			cancelRestore: 'Annulla',
			undoRestore: 'Annulla il ripristino',
			restoreNote:
				'Il ripristino crea una nuova versione. I giocatori leggono il testo di prima finché non riveli di nuovo.',
			restored: (version, as) => `La versione ${version} \u00e8 tornata, come versione ${as}.`,
			changed: 'La voce è cambiata. Ricontrolla le versioni prima di ripristinare.'
		},

		audit: {
			title: (sides) => (sides === 2 ? 'Queste due frasi non tornano' : 'Queste frasi non tornano'),
			dismiss: 'Va bene cos\u00ec',
			left: 'Lasciata cos\u00ec',
			open: (entryName) => `Apri ${entryName}`,
			empty: 'Nessuna segnalazione su questa voce.',
			leftAsIs: 'Segnalazione chiusa: la voce resta com’è.',
			readingRemoved: 'Lettura tolta. La frase non verrà più letta così.',
			disclaimer: 'Da controllare, non necessariamente sbagliato.',
			ruleKicker: 'Da una regola',
			ruleNote: 'Segnalata da una regola, senza IA.',
			readingWrong: 'La lettura \u00e8 sbagliata',
			readingWrongHint: 'Toglie la lettura e ricorda che era sbagliata.',
			mark: {
				entry: (name) => `Non torna con una frase ${withArticle('di', name)}. Guardale insieme.`,
				here: 'Non torna con un\u2019altra frase di questa voce. Guardale insieme.',
				record: (name) =>
					`Non torna con un dato registrato ${withArticle('su', name)}. Guardali insieme.`,
				itself: 'Due cose che questa frase dice non tornano. Guardale.',
				numbered: (label, n, total) => `${label} (${n} di ${total})`,
				label: 'Non torna'
			},
			readingCorrectionRefused: 'Non si può correggere da qui.',
			readingUndoTooLate: 'La voce è stata salvata di nuovo: la lettura non si può rimettere.'
		},

		media: {
			aiOffBanner: 'Il Loremaster è spento in questo mondo.',
			generatedBadge: 'Generata',
			noStyle: {
				notice: 'Questo mondo non ha uno stile immagine.'
			},
			cancel: 'Annulla',
			notConfigured: 'Nessun modello di immagini configurato.',
			pictureRefused:
				'Il modello delle immagini ha rifiutato la richiesta. Cambia le parole e riprova. Non hai speso crediti.',
			pictureTimedOut:
				'Il modello delle immagini non ha risposto in tempo. Riprova. Non hai speso crediti.',
			pictureTooLarge: 'Questa immagine è troppo grande per il ritocco. Non hai speso crediti.',
			pictureFailed: 'L’immagine non è riuscita. Riprova. Non hai speso crediti.',
			studio: {
				title: (entityName) => `Immagini di ${entityName}`,
				close: 'Torna alla voce',
				newHeading: 'Una nuova immagine',
				changeHeading: 'Cosa cambio?',
				emptyHeading: 'Immagini',
				look: 'Cosa si vede',
				lookPlaceholder: 'Per esempio: una locandiera anziana al bancone',
				style: 'Stile',
				styleSame: 'Lo stesso per tutto il mondo',
				styleNone: 'Nessuno stile',
				styleOwn: 'Le parole di prima',
				styleChoose: 'Scegli lo stile del mondo',
				needsStyle: 'Scegli uno stile per disegnare.',
				draw: 'Disegna',
				retouch: 'Ritocca',
				mark: 'Segnalo sull’immagine',
				unmark: 'Togli il segno',
				markHeading: 'Solo in un punto',
				markArea: 'Segna il punto da cambiare',
				markHint: 'Trascina sul punto da cambiare.',
				markKeys: 'Frecce per spostare, Maiusc e frecce per ridimensionare, Canc per togliere.',
				markBox: 'Punto segnato',
				markCorner: 'Ridimensiona',
				onlyMarked: 'Cambia solo il punto segnato.',
				rest: 'Il resto non cambia.',
				pickOne: 'Scegli un ritocco o scrivilo.',
				words: 'O dillo a parole',
				wordsPlaceholder: 'Per esempio: aggiungi una cicatrice',
				removeMarked: 'Togli quello che ho segnato',
				suggestions: {
					character: [
						'Di notte',
						'Sguardo verso di noi',
						'Espressione severa',
						'Più anni',
						'Sfondo pulito'
					],
					place: ['Di notte', 'Sotto la pioggia', 'Con la neve', 'Pieno di gente', 'Senza persone'],
					item: [
						'Sfondo pulito',
						'Più consumato',
						'A lume di candela',
						'Più da vicino',
						'Con un’incisione'
					],
					faction: ['Colori più scuri', 'Più consumato', 'Sfondo pulito', 'Forme più semplici'],
					event: [
						'Di notte',
						'Sotto la pioggia',
						'Più da lontano',
						'Più da vicino',
						'Luce più cupa'
					],
					session: [
						'Di notte',
						'Sotto la pioggia',
						'Più da lontano',
						'Più da vicino',
						'Luce più cupa'
					]
				},
				drawing: 'Il Loremaster sta disegnando. Puoi uscire, la trovi qui.',
				ready: (entityName) => `L’immagine di ${entityName} è pronta.`,
				lost: 'Non è arrivata risposta. Ricarica la pagina prima di riprovare.',
				tryAgain: 'Riprova',
				dismiss: 'Chiudi',
				keep: 'Tieni',
				backToBefore: 'Torna a prima',
				another: 'Un altro tentativo',
				compare: 'Confronta',
				stopCompare: 'Chiudi il confronto',
				before: 'Prima',
				after: 'Dopo',
				slider: 'Quanto si vede di prima e dopo',
				tools: 'Azioni sull’immagine',
				useCover: 'Usa come copertina',
				isCover: 'È la copertina',
				coverBadge: 'Copertina',
				onlyYou: 'Solo per te',
				delete: 'Elimina',
				deleted: 'Immagine eliminata.',
				deleteFailed: 'L’immagine non è stata eliminata.',
				draftBadge: 'Bozza',
				uploadedBadge: 'Caricata',
				status: {
					draft: 'Bozza: la vedi solo tu.',
					hidden: 'La vedi solo tu.',
					seen: 'I giocatori la vedono.',
					later: 'I giocatori la vedono quando riveli la voce.',
					next: 'I giocatori non la vedono ancora.'
				},
				reveal: 'Rivela',
				reused: 'Era già disegnata. Non hai speso crediti.',
				versions: 'Versioni',
				original: 'Originale',
				empty: 'Nessuna immagine.',
				dropHint: 'Puoi trascinare o incollare un file.',
				dropHere: 'Lascia qui il file',
				failed: (status) => `Non riuscito (${status}).`,
				offline: 'Non riuscito. Controlla la connessione e riprova.'
			},
			upload: {
				button: 'Carica immagine',
				uploading: 'Caricamento in corso\u2026',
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
				emptyExisting: 'Nessuna immagine. Caricane o generane una qui sotto.',
				generateHeading: 'Generane una nuova',
				generateButton: 'Genera',
				insertThisImage: 'Inserisci questa immagine',
				useThisOne: 'Usa questa',
				generateFailedWithStatus: (status) => `Generazione non riuscita (${status})`,
				generateFailed: 'Generazione non riuscita',
				attachFailedWithStatus: (status) =>
					`Collegamento dell\u2019immagine non riuscito (${status})`,
				attachFailed: 'Collegamento dell\u2019immagine non riuscito',
				generating: 'Generazione in corso\u2026',
				discard: 'Scarta',
				inserting: 'Inserimento in corso\u2026',
				width: {
					heading: 'Larghezza',
					ariaLabel: 'Larghezza dell\u2019immagine nel testo',
					third: 'Un terzo',
					twoThirds: 'Due terzi',
					full: 'Intera'
				}
			},
			retouch: {
				invalid: 'Scegli un’immagine e scrivi cosa cambiare.'
			},
			publish: {
				gmOnlyMustBeBoolean: 'gmOnly deve essere un booleano'
			},
			cover: {
				mediaAssetIdMustBeStringOrNull: 'mediaAssetId deve essere una stringa oppure null',
				mustBeAnImage: 'Solo un\u2019immagine può essere una copertina'
			},
			delete: {
				refusedCover: 'È la copertina. Rimuovila da copertina, poi eliminala.',
				refusedInBody: 'È usata nel testo. Toglila dal testo, poi eliminala.'
			}
		},

		pause: {
			kind: 'Tipo',
			ended: (name, status, session) => `${name}: ${status}, dalla sessione ${session}.`,
			quoted: 'Dove il canone lo dice',
			unquoted: 'Nessuna frase registrata.',
			failed: 'Non ha funzionato. Riprova.'
		},
		editor: {
			save: 'Salva',
			saving: 'Salvataggio…',
			bodyAriaLabel: 'Testo della voce',
			placeholder: 'Scrivi qui',
			names: {
				linkAsYouType: 'Collega i nomi mentre scrivi',
				linked: (name) => `Collegamento ${withArticle('a', name)}. Annulla per toglierlo.`,
				sample: 'Sottolineato',
				unknown: 'un nome che non ha ancora una voce.',
				ambiguous: 'un nome di due voci: scegli con [[.'
			},
			imageWidth: {
				ariaLabel: 'Cambia la larghezza di questa immagine',
				third: 'Un terzo',
				twoThirds: 'Due terzi',
				full: 'Intera'
			},
			hidden: 'Segreto',
			gmNote: 'Nota per te',
			table: 'Tabella',
			headerCell: (column) => `Intestazione, colonna ${column}`,
			cell: (row, column) => `Riga ${row}, colonna ${column}`,
			addRow: 'Aggiungi riga',
			addColumn: 'Aggiungi colonna',
			removeRow: 'Togli riga',
			removeColumn: 'Togli colonna',
			removeTable: 'Togli tabella',
			hiddenEnd: 'Fine del segreto',
			gmNoteEnd: 'Fine della nota per te',
			hiddenInCell: 'Un segreto non va in una tabella che i giocatori leggono.',
			tableHidden: 'La tabella ora è un segreto.',
			picturesNowHidden: 'Le immagini di questo segreto ora sono solo per te.',
			pictureStillShown:
				"Non sono riuscito a tenere un'immagine solo per te: controllala tra le immagini della voce.",
			picturesLater: 'Salva la voce, poi aggiungi le immagini.',
			picturesNotHere: 'Qui le immagini non si possono aggiungere.',
			picturesLeft: 'Le immagini del testo incollato non ci sono: aggiungile con Immagine.',
			pictureNotPlaced: "L'immagine è tra quelle della voce: non è stata messa nel testo.",
			pictureNotHidden: "Non è stato possibile tenere l'immagine solo per te: non è nel testo.",
			notLoaded: "L'editor non si è caricato. Ricarica la pagina.",
			tableHead: ['Nome', 'Valore'],
			image: 'Immagine',
			removeImage: 'Togli immagine',
			linkText: 'Testo',
			linkTarget: 'Indirizzo o voce',
			linkInsert: 'Inserisci'
		},

		room: {
			more: 'Altro',
			kept: 'Bozza conservata',
			asPlayers: 'Come lo leggono i giocatori',
			playersHidden: 'I giocatori non vedono questa voce.',
			playersNothing: 'I giocatori non leggono niente di questo testo.',
			close: 'Chiudi',
			label: (name) => `Scrittura di ${name}`,
			restored: 'Questo è il testo non salvato di questo browser.',
			useSaved: 'Usa il testo salvato',
			draftDropped: 'Questo è il testo salvato.',
			restoreDraft: 'Usa il testo non salvato',
			changedElsewhere: 'La voce è stata salvata altrove mentre scrivevi.',
			keepMine: 'Tieni il mio testo',
			takeSaved: 'Usa l’altro testo',
			difference: 'L’altro testo, e cosa cambia il tuo',
			signedOut: 'Non salvato: non hai più l’accesso.',
			signIn: 'Accedi, poi salva',
			notSaved: 'Non salvato. Il testo resta in questo browser.',
			noStorage: 'Questo browser non tiene la bozza. Salva prima di uscire.',
			saved: 'Salvata'
		},

		toolbar: {
			ariaLabel: 'Formattazione',
			bold: 'Grassetto',
			boldGlyph: 'G',
			italic: 'Corsivo',
			italicGlyph: 'C',
			heading: 'Titolo',
			list: 'Elenco puntato',
			table: 'Tabella',
			link: 'Collegamento',
			secret: 'Segreto',
			secretHint: 'Segreto: i giocatori non lo leggono mai',
			undo: 'Annulla la modifica',
			redo: 'Ripeti'
		},

		mentionMenu: {
			ariaLabel: 'Suggerimenti di menzione',
			matching: (query) => `Corrispondenze per "${query}"`,
			noExactMatch: 'Nessuna corrispondenza esatta',
			noMatchBefore: (query) => `Nessuna voce di nome "${query}" ancora. Chiudila con`,
			noMatchAfter: 'per lasciarla non risolta.',
			aliasLabel: (aliases) => `anche: ${aliases}`
		},

		errors: {
			universeNotFound: (slug) => `Nessun mondo chiamato "${slug}"`,
			entryNotFound: (slug, universeName) =>
				`Nessuna voce chiamata "${slug}" ${withArticle('in', universeName)}`,
			viewerGmSide: 'Può farlo solo il GM. Leggi il mondo dalla pagina dei giocatori.',
			missingBody: 'Corpo mancante',
			missingLanguageChoice: 'Scelta della lingua mancante',
			unknownLanguage: (choice) => `Lingua sconosciuta "${choice}"`,
			aliasesInvalid: 'Impossibile leggere gli altri nomi',
			aliasLanguageUnknown: (language) => `Lingua sconosciuta "${language}"`,
			missingClaims: 'Legame mancante',
			intervalInvalid: 'Un legame non può finire prima di iniziare',
			intervalNotOrdinal: 'Una sessione \u00e8 un numero intero da 1 in su',
			intervalLabelTooLong: 'La data nel mondo pu\u00f2 avere al massimo 200 caratteri',
			intervalSessionMissing: (ordinals) => `Questo mondo non ha la sessione ${ordinals}`,
			intervalDerived: 'Un legame dedotto non ha date: modifica i legami da cui deriva',
			intervalDuplicate: 'Un altro legame della stessa fonte copre già questo periodo',
			claimNotFound: 'Questo legame non esiste più',
			ordinalInvalid: 'Il numero di una sessione \u00e8 un intero da 1 in su',
			ordinalNotASession: 'Solo una sessione ha un numero',
			ordinalTaken: (ordinal, sessionName) =>
				`${sessionName} \u00e8 gi\u00e0 la sessione ${ordinal}`,
			ordinalCrossesClaims: (from, to, count) =>
				`Spostare la sessione da ${from} a ${to} cambierebbe ${count} ${count === 1 ? 'legame che inizia o finisce' : 'legami che iniziano o finiscono'} nel mezzo. Modifica prima quelli.`,
			completeCannotRun: 'Il completamento non è disponibile. Riprova più tardi.',
			modifierMustBeString: 'modifier deve essere una stringa',
			featureInvalid: 'feature deve essere "portrait" o "scene"',
			generationOff: 'Il Loremaster è spento in questo mondo.',
			notEnoughCredits: 'Crediti insufficienti.',
			imagesNotSetUp: 'La generazione di immagini non è disponibile. Riprova più tardi.',
			imageServiceFailed: 'Il servizio di immagini non ha risposto. Riprova o cambia istruzione.',
			mediaAssetIdMustBeString: 'mediaAssetId deve essere una stringa',
			noSuchGeneratedImage: 'Immagine generata non trovata',
			alreadyAttached: 'Quell\u2019immagine è già allegata a una voce, oppure non esiste.',
			noSuchImage: 'Immagine non trovata'
		}
	},

	proposals: {
		title: 'Da decidere',

		provenance: (trigger, entityName) => {
			if (trigger === 'tool') {
				return entityName
					? `una chiamata di strumento ${withArticle('su', entityName)}`
					: 'una chiamata di strumento';
			}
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
			left: (count) => (count === 1 ? '1 decisione in attesa' : `${count} decisioni in attesa`),
			empty: 'Niente da decidere',
			emptyAction: 'Scrivi una voce',
			done: 'Hai deciso tutto',
			home: 'Torna al mondo',
			filterLabel: 'Mostra',
			all: 'Tutto',
			edits: 'Modifiche',
			flags: 'Contraddizioni',
			imports: 'Importazioni',
			assistants: 'Assistenti',
			fromEdit: (entryName) =>
				entryName
					? `Dalla tua modifica ${withArticle('a', entryName).replace(/^a (?=[aA\u00e0\u00c0])/, 'ad ')}`
					: 'Da una tua modifica',
			flagsGroup: 'Contraddizioni',
			fromDeletion: (name) => `Dopo aver eliminato ${name}`,
			mentions: 'una menzione da sistemare',
			fromImport: (playbook, when) =>
				playbook ? `Dall’importazione ${playbook}, ${when}` : `Dall’importazione del ${when}`,
			fromAssistant: (client) => `Da ${client}`,
			fromPlan: (provenance) => `Dopo ${provenance}`,
			fromTable: 'Abbozzate preparando il tavolo',
			fromOther: 'Altre proposte',
			toPrepare: 'da preparare',
			twoSentences: 'due frasi',
			severalSentences: 'più frasi',
			newName: 'un nome senza voce',
			noText: 'Non ancora scritto.',
			linkInverse: (words) => `al contrario: ${words}`,
			linkNoSource: 'Nessuna fonte: si decide nella sua scheda.',
			editNewer: 'La scheda adesso dice',
			editHidden: 'Solo per te',
			draftLabel: (count) => (count === 1 ? 'Prepara la modifica' : `Prepara ${count} modifiche`),
			drop: 'Togli',
			importDone: 'Niente in attesa da questa importazione.',
			noAnswer: 'Non è arrivata risposta: la tua decisione può essere salvata o no.',
			behind: (count) => (count === 1 ? 'un’altra in attesa' : `altre ${count} in attesa`),
			before: 'Adesso',
			after: 'Proposto',
			saving: 'Salvataggio della decisione…',
			why: 'Perché',
			entries: 'Tutte le voci',
			offline: 'sei offline.',
			serverError: 'Salvataggio non riuscito. Riprova.',
			edit: 'Modifica',
			editSave: 'Salva',
			editCancel: 'Scarta',
			editName: 'Nome',
			editKind: 'Tipo',
			editText: 'Testo',
			appended: 'Si aggiunge in fondo',
			changes: (count) => (count === 1 ? '1 modifica' : `${count} modifiche`),
			acceptCount: (count) => `Accetta ${count}`,
			rejectCount: (count) => `Rifiuta ${count}`,
			include: (number) => `Includi la modifica ${number}`,
			pickOne: 'Due modifiche riscrivono la stessa frase. Lasciane una.',
			sameSentence: 'Riscrive la stessa frase di una modifica spuntata.',
			alreadySaid: 'La voce lo dice già.',
			changeRefused: 'La voce è cambiata nello stesso punto.',
			seeRest: 'Vedi il resto',
			moreBelow: 'Altro sotto',
			acceptWith: (count) => (count === 1 ? 'Accetta con 1 legame' : `Accetta con ${count} legami`),
			links: (count) =>
				count === 1 ? 'Un legame di questa voce' : `${count} legami di questa voce`,
			linksHint: 'Quelli spuntati entrano con la voce. Gli altri restano da decidere.',
			pictures: (count) => (count === 1 ? '1 immagine' : `${count} immagini`),
			picturesHint: 'Togli la spunta a quelle da lasciare fuori.',
			pictureCover: 'Copertina',
			pictureHidden: 'Solo per te',
			linkCount: (count) => (count === 1 ? '1 legame' : `${count} legami`),
			linkType: (type, label) =>
				type === 'new'
					? `Nuovo tipo di legame: "${label}"`
					: type === 'widen'
						? `Il tipo "${label}" si allarga a questa coppia`
						: `Usa il tuo tipo "${label}"`,
			linkTypeSummary: (type) =>
				type === 'new'
					? 'Nuovo tipo di legame'
					: type === 'widen'
						? 'Tipo allargato'
						: 'Un tuo tipo di legame',
			linkWaits: (name) => `si aggiunge dopo ${name}`,
			listClose: 'Chiudi',
			unanswered: (count) =>
				count === 1 ? '1 legame senza risposta' : `${count} legami senza risposta`,
			rejectedLine: (name) => (name ? `Proposta rifiutata: ${name}` : 'Proposta rifiutata'),
			leftLine: (name) => (name ? `Lasciata com’è: ${name}` : 'Lasciata com’è'),
			droppedLine: (name) => (name ? `Bozza tolta: ${name}` : 'Bozza tolta'),
			joinedLine: (name) => (name ? `Unita a un’altra voce: ${name}` : 'Unita a un’altra voce'),
			removedLine: (name) => (name ? `Menzione rimossa: ${name}` : 'Menzione rimossa'),
			readingLine: 'Lettura segnata come sbagliata',
			fallen: (count) => (count === 1 ? '1 legame cade con lei' : `${count} legami cadono con lei`),
			addedLinks: (count) => (count === 1 ? '1 legame aggiunto' : `${count} legami aggiunti`),
			linkFailed: (reason) => `Un legame non è stato aggiunto: ${reason}`,
			listLabel: 'In attesa di decisione',
			cardLabel: 'La decisione in vista',
			loading: 'Apertura della scheda',
			more: (count) => `Mostra altre ${count}`,
			acceptedToast: (entityName) =>
				entityName ? `Proposta accettata: ${entityName}` : 'Proposta accettata',
			undo: 'Annulla',
			keyboardNext: 'successiva',
			keyboardPrevious: 'precedente',
			keyboardAccept: 'accetta',
			keyboardReject: 'rifiuta',
			keyboardUndo: 'annulla',
			keyboardEdit: 'modifica'
		},

		diffCard: {
			sourceSkipped: 'Il file è cambiato dopo la tua modifica. Il testo resta il tuo.',
			edited: 'Modificata da te',
			keptPassage: (block) =>
				block === 'secret'
					? 'Nascosto ai giocatori: un segreto'
					: 'Nascosto ai giocatori: una nota del GM',
			openKept: 'Scrivi il nuovo passo nel testo aperto',
			openKeptNote:
				'La bozza aggiunge qualcosa su un segreto, nascosto ai giocatori. Nel testo aperto, rivelando la voce possono vederlo.',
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
			pictureFrom: (address) => `Immagine da fuori: ${address}`,
			addedLabel: 'Aggiunto:',
			changedLabel: 'Riscritto:',
			mention: {
				badge: 'menzione',
				intro: (name) => `Questa voce cita ${name}, che hai eliminato.`,
				cite: (entryName) => `${capitalized(withArticle('in', entryName))}`,
				choice: (count) =>
					count === 1
						? 'Tenendo il nome il testo resta, senza link. Rimuovendo, la frase qui sopra sparisce.'
						: 'Tenendo il nome il testo resta, senza link. Rimuovendo, le frasi qui sopra spariscono.',
				shared: (other) => `Anche ${other} si chiama così: se lasci così, il link porta lì.`,
				gone: (name) => `Questa voce non cita più ${name}.`,
				keep: 'Tieni il nome',
				remove: (count) => (count === 1 ? 'Rimuovi la frase' : 'Rimuovi le frasi'),
				leave: 'Lascia così'
			},
			kindLabel: (kind) => {
				const labels: Record<string, string> = {
					create: 'nuovo',
					update: 'modifica',
					relation: 'legame',
					draft_entity: 'bozza',
					flag: 'segnalazione',
					relation_type_reuse: 'riusa tipo',
					relation_type_widen: 'amplia tipo',
					relation_type_new: 'nuovo tipo',
					value_claim: 'fatto'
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
			movedOn: 'La voce è cambiata nello stesso punto. Rifiuta, o modifica la voce a mano.',
			currentText: 'La voce ora dice',
			endTie: 'Chiudere il legame',
			valueClaimValue: (value) => `\u201c${value}\u201d`,
			onlyYou: 'Solo per te: nascosto al tavolo e ai giocatori',
			entityTypeLabel: (type) => {
				const labels: Record<string, string> = {
					character: 'personaggio',
					place: 'luogo',
					faction: 'fazione',
					item: 'oggetto',
					event: 'evento',
					session: 'sessione',
					relation: 'legame'
				};
				return labels[type] ?? type;
			},
			rejectReasonLabel: (value) => PROPOSAL_REJECT_REASON_LABELS_IT[value] ?? value,
			waitingOnEntries: (names) => `Accetta prima ${names}, poi potrai accettare il legame`,
			supersededEndpoint: 'Scartato: una voce necessaria a questo legame è stata rifiutata',
			supersededSource: 'Ritirato: la pagina non lo dice più',
			supersededName: 'Ritirato: nome di un’altra voce',
			sameAs: {
				question: 'Forse è una voce che hai già',
				source: (path) =>
					path
						? `Da ${path.slice(path.lastIndexOf('/') + 1)}, in questa importazione`
						: 'Già nel tuo mondo',
				same: (name) => `Unisci a ${name}`,
				mine: 'Voce nuova',
				theirs: 'Voce che hai già',
				create: 'Crea voce nuova',
				joined: "Unita all'altra scheda"
			},
			hiddenFromPlayers: (count) =>
				count === 1 ? 'Resta nascosta ai giocatori' : 'Restano nascoste ai giocatori',
			hiddenCount: (count) => (count === 1 ? '1 frase nascosta' : `${count} frasi nascoste`),
			showToPlayers: 'Mostra ai giocatori',
			playersWillRead: (count) =>
				count === 1 ? 'I giocatori potranno leggerla' : 'I giocatori potranno leggerle',
			hideFromPlayers: (count) => (count === 1 ? 'Tienila nascosta' : 'Tienile nascoste'),
			gmOnly: 'Solo GM',
			notAdmittedNotice: (typeLabel, fromLabel, toLabel) =>
				`"${typeLabel}" non ammette ${fromLabel} verso ${toLabel}.`,
			notAdmittedWidenButton: 'Consentilo e accetta',
			notAdmittedShipped: (typeLabel) =>
				`"${typeLabel}" è un tipo di Canonry e non si può modificare.`,
			notAdmittedShippedLink: 'Crea una tua versione nelle impostazioni dei tipi di legame.'
		},

		filterBuckets: {
			all: 'Tutti',
			character: 'Personaggi',
			place: 'Luoghi',
			faction: 'Fazioni',
			item: 'Oggetti',
			event: 'Eventi',
			session: 'Sessioni',
			relation: 'Legami',
			relation_type: 'Tipi di legame'
		},

		relationVocab: {
			reuseHeading: 'Riusa un tipo di legame',
			widenHeading: 'Amplia un tipo di legame',
			newHeading: 'Nuovo tipo di legame',
			askReuse: 'Hai già un tipo con questo significato.',
			askWiden: 'Questo tipo non ammette ancora questa coppia di voci.',
			askNew: 'Questo mondo non ha ancora questo tipo di legame.',
			reuseType: (label, inverseLabel) =>
				`Riusa il tuo tipo esistente "${label}" / "${inverseLabel}"`,
			admitsCurrently: (pairs) => `Ora vale per ${pairs}.`,
			widensTo: (fromLabel, toLabel) =>
				`Lo amplia per ammettere anche ${fromLabel} \u2192 ${toLabel}.`,
			newAdmits: (pairs) => `Vale per ${pairs}.`,
			writtenByYou: 'Hai scritto tu questo tipo. Entra nel catalogo quando lo accetti.',
			yourReason: 'Il tuo motivo',
			waitingCount: (count) => {
				const form = pluralRules('it').select(count);
				return `${count} ${form === 'one' ? 'legame in attesa' : 'legami in attesa'} di questo`;
			},
			unblocks: (count) => {
				const form = pluralRules('it').select(count);
				return `sblocca ${count} ${form === 'one' ? 'legame' : 'legami'}`;
			}
		},

		evidence: {
			button: 'Mostra la fonte',
			embeddingOnly: 'Testo simile, nessun legame',
			similarEntry: 'Abbinata per testo simile. Controlla che sia la stessa voce.',
			instructionOnly: 'La tua richiesta al Loremaster, non un legame nel canone',
			close: 'Chiudi',
			reasonRelation: (path, hops) => {
				const labels = path
					.split(' → ')
					.map((key) => `"${RELATION_TYPE_CATALOGUE_IT[key]?.label ?? key}"`)
					.join(' → ');
				return `${hops > 1 ? 'legame indiretto' : 'legame'}: ${labels}`;
			},
			reasonRelationRead: 'tramite un legame letto dal testo',
			reasonRelationDerived: 'tramite un legame dedotto da una regola',
			reasonMention: (direction, matchedText) =>
				direction === 'forward'
					? `la frase che hai scritto nomina "${matchedText}"`
					: `il suo testo nomina "${matchedText}"`,
			reasonEmbedding: 'solo testo simile, nessun legame',
			reasonInstruction: 'scritta dalla tua richiesta al Loremaster',
			reasonEntryQuote: (entryName) => `una frase di "${entryName}"`,
			reasonSourceQuote: (source, verified) =>
				verified ? `citato da "${source}"` : `citato da "${source}", non verificato`,
			sourceUnchecked: 'Una citazione che Canonry non può verificare, non una frase del tuo canone',
			reasonImportAmbiguous: (path, _count, page) =>
				`da ${path ?? "un'importazione"}${page ? `, pagina ${page}` : ''}`,
			reasonImportMatched: (path, page) =>
				`da ${path ?? "un'importazione"}${page ? `, pagina ${page}` : ''}`,
			reasonImportExtracted: (path, page) =>
				`da ${path ?? "un'importazione"}${page ? `, pagina ${page}` : ''}`
		},

		rejectChips: {
			prompt: 'Perché no?',
			wrong: PROPOSAL_REJECT_REASON_LABELS_IT.wrong,
			alreadyTrue: PROPOSAL_REJECT_REASON_LABELS_IT['already true'],
			notCanonYet: PROPOSAL_REJECT_REASON_LABELS_IT['not canon yet'],
			tooMuch: PROPOSAL_REJECT_REASON_LABELS_IT['too much'],
			prose: PROPOSAL_REJECT_REASON_LABELS_IT.prose,
			other: 'Altro\u2026',
			otherPlaceholder: 'il motivo…',
			save: 'Salva'
		},

		inline: {
			regionLabel: 'Proposte in attesa di una tua decisione',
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
			failed: (message) => `Decisione non registrata: ${message}`,
			awaitingDiff: (count) =>
				count === 1
					? '1 candidata su questa voce non ha ancora una bozza.'
					: `${count} candidate su questa voce non hanno ancora una bozza.`,
			awaitingDiffLink: 'guardale in Da decidere'
		},

		errors: {
			proposalNotFound: 'Questa proposta non esiste in questo mondo.',
			unknownAction: 'Decisione non riconosciuta.',
			missingRejectReason: 'Manca il motivo del rifiuto.',
			notRejected: 'Questa proposta non è stata rifiutata.',
			nameTaken: (name) => `C’è già una voce "${name}".`,
			notEditable: 'Questa proposta non ha testo da modificare.',
			alreadyDecided: 'Questa proposta è già stata decisa.',
			cannotAccept: 'Questa proposta non si può accettare.',
			nothingToUndo: 'Non c’è niente da annullare.',
			plotNotKept:
				'Non è stato possibile nascondere le frasi ai giocatori: nulla è cambiato. Accetta, poi modifica la voce.',
			cardChanged: 'Un’importazione ha cambiato la scheda. Rileggila, poi decidi.',
			entryMovedOn: 'La voce è cambiata dopo la bozza. Non è stato scritto nulla.',
			undoChangedSince:
				'Non annullato: la voce è cambiata dopo l’accettazione e annullando perderesti la modifica.',
			undoTypeInUse:
				'Non annullato: dopo l’accettazione il tipo di legame è stato usato o modificato.',
			cannotUndo: 'Non annullato: questa accettazione non si può annullare.',
			undoBusy: 'Non annullato: un legame in coda è in scrittura. Riprova.',
			predicateInvalid:
				'Il tipo di legame non è più compatibile con il catalogo. Non è stato aggiunto nulla: riscrivilo.',
			predicateLabelTaken:
				'Il mondo ha già un tipo di legame con questo nome. Non è stato aggiunto nulla: usa un altro nome.',
			sameAsNotOffered: 'La scheda non lo chiede più. Ricarica la pagina.',
			predicateInverseGone:
				'Il tipo inverso non c’è più o ha già un inverso. Non è stato aggiunto nulla: riscrivilo.'
		}
	},

	import: {
		review: {
			stillImporting: (count) =>
				`Importazione in corso — ${count} ${count === 1 ? 'proposta' : 'proposte'} finora.`,
			statusNote: {
				stoppedAtCeiling: (note) =>
					note
						? `Importazione in pausa al limite di crediti: ${note}`
						: 'Importazione in pausa al limite di crediti. Riavviala per continuare.',
				switchedOff: (note) => `Importazione in pausa: ${note}`,
				cancelled: (note) => (note ? `Importazione annullata: ${note}` : 'Importazione annullata.'),
				failed: (note) =>
					note ? `Importazione non riuscita: ${note}` : 'Importazione non riuscita.'
			},
			documentsProgress: (settled, total) =>
				`${settled} di ${total} ${total === 1 ? 'pagina letta' : 'pagine lette'}`,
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
						? '1 voce manca in questa importazione'
						: `${count} voci mancano in questa importazione`,
				explanation:
					'Un’importazione precedente le aveva trovate, questa no. Non è stato eliminato niente.'
			},
			errors: {
				relationEndpointNotAccepted: 'Il legame nomina una voce ancora proposta. Accettala prima.',
				notAdmitted: (typeLabel, fromLabel, toLabel) =>
					`"${typeLabel}" non ammette ${fromLabel} verso ${toLabel}.`
			}
		},

		outcomeNote: {
			finished: (documents, proposals) =>
				`${documents} ${documents === 1 ? 'pagina letta' : 'pagine lette'}, ${proposals} ${proposals === 1 ? 'proposta' : 'proposte'}`,
			noDocuments: 'Nessuna pagina da leggere.',
			rulesOnly: 'Nessuna pagina andava letta.',
			notRead: (count) =>
				count === 1
					? 'Il Loremaster è spento: 1 pagina non è stata letta.'
					: `Il Loremaster è spento: ${count} pagine non sono state lette.`,
			interrupted:
				'L’importazione si è fermata. Decidi le proposte prima di riavviarla, così non si ripetono.',
			noCredits: 'Crediti insufficienti per finire. Continua quando hai più crediti.',
			waiting: (documents, pages) => {
				const size = pages === 0 || pages === documents ? '' : ` (${pages} da pagare)`;
				return `Da leggere: ${documents} ${documents === 1 ? 'pagina' : 'pagine'}${size}. Continua quando hai più crediti.`;
			},
			unchanged: (documents) =>
				documents === 1
					? 'La pagina è uguale all’ultima importazione.'
					: `Tutte le ${documents} pagine sono uguali all’ultima importazione.`,
			stoppedNoOffender: (documents, proposals) =>
				`Interrotta prima della fine: ${documents} ${documents === 1 ? 'pagina letta' : 'pagine lette'}, ${proposals} ${proposals === 1 ? 'proposta' : 'proposte'}`,
			embeds: (path, count) =>
				count === 1
					? `1 file incorporato non importato: ${path}`
					: `${count} file incorporati non importati, tra cui ${path}`,
			tooLong: (path, count) =>
				count === 1
					? `${path} non è stato proposto: il testo è troppo lungo perché l’editor possa salvarlo`
					: `${count} testi non sono stati proposti, troppo lunghi perché l’editor possa salvarli, tra cui ${path}`,
			cutPages: (path, count) =>
				count === 1
					? `${path} è lunga: la parte finale non è stata controllata per le altre voci`
					: `${count} pagine sono lunghe, tra cui ${path}: la parte finale non è stata controllata per le altre voci`,
			readSince: (path, count) =>
				count === 1
					? `${path} non è stata letta: l’aveva già letta un’importazione successiva`
					: `${count} pagine non sono state lette, già lette da un’importazione successiva, tra cui ${path}`,
			passedOver: (path, count) =>
				count === 1
					? `${path} non è stata letta: supera i crediti del piano`
					: `${count} pagine non sono state lette: superano i crediti del piano, tra cui ${path}`,
			crowdedPages: (path, count) =>
				count === 1
					? `${path} nomina molte voci: sono state controllate solo le più citate`
					: `${count} pagine nominano molte voci, tra cui ${path}: sono state controllate solo le più citate`,
			uncheckedPages: (path, count) =>
				count === 1
					? `${path} non è stata controllata per la trama: leggila prima di rivelarla`
					: `${count} pagine non sono state controllate per la trama, tra cui ${path}: leggile prima di rivelarle`,
			uncarried: (path, count) =>
				count === 1
					? `alcune frasi di ${path} non sono in nessuna proposta`
					: `alcune frasi di ${count} pagine non sono in nessuna proposta, tra cui ${path}`,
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
					? `le frasi di ${path} non sono state confrontate con le proposte: leggi la pagina`
					: `le frasi di ${count} pagine non sono state confrontate con le proposte, tra cui ${path}: leggile`,
			generationOff: (documents, proposals) =>
				`Il Loremaster è stato spento: ${documents} ${documents === 1 ? 'pagina letta' : 'pagine lette'}, ${proposals} ${proposals === 1 ? 'proposta' : 'proposte'}`,
			offenderReason: {
				step_ceiling: 'la pagina è troppo lunga per una sola lettura',
				cancelled_before_step: 'annullato prima che questo passo iniziasse',
				cancelled_mid_step: 'annullato a metà di un passo',
				tool_calls_unparseable: 'la risposta del modello era illeggibile, probabilmente troncata',
				step_worst_case_exceeds_budget:
					'il passo successivo potrebbe costare più dei crediti rimasti per l’importazione',
				job_budget_exhausted: 'crediti dell’importazione esauriti',
				never_started: 'mai avviato',
				model_call_failed: (errorName) => `la chiamata al modello è fallita: ${errorName}`,
				loop_guard: (toolName, count) =>
					`ciclo ripetuto: ${toolName}, ${count} ${count === 1 ? 'volta' : 'volte'} con gli stessi dati`,
				other: (text) => text
			},
			offender: (path, reasonText) => `${path}: ${reasonText}`,
			offenderWithOthers: (base, othersCount) =>
				`${base} (e altre ${othersCount} ${othersCount === 1 ? 'pagina non finita' : 'pagine non finite'})`,
			lossy: (path, count) =>
				`${path} ha perso ${count} ${count === 1 ? 'modifica' : 'modifiche'}, probabilmente per una risposta troncata`,
			lossyWithOthers: (base, othersCount) =>
				`${base} (e altre ${othersCount} ${othersCount === 1 ? 'pagina' : 'pagine'})`
		},

		start: {
			headTitle: 'Inizia un mondo',
			heading: 'Inizia dal tuo mondo',
			headingFor: (worldName) => `Le prime parole per ${worldName}`,
			intro: 'Scrivi una frase o importa i tuoi appunti.',
			sentenceLabel: 'Una frase sul tuo mondo',
			sentencePlaceholder: 'Valdoria è un porto franco dove la Guardia non viene pagata.',
			sentenceHint: 'Diventa la prima voce, parola per parola.',
			example: 'Usa la frase di esempio',
			nameLabel: 'Nome del tuo mondo',
			kindLabel: 'Tipo della prima voce',
			firstEntry: (name) => `La prima voce si chiama “${name}”.`,
			namesNote:
				'I nomi nuovi sono proposti uno alla volta. Nessuno diventa una voce se non lo confermi.',
			open: 'Apri il mondo',
			openExisting: (worldName) => `Scrivila ${withArticle('in', worldName)}`,
			opening: 'Apertura…',
			notesHeading: 'Hai già degli appunti?',
			afterImport: 'Canonry ne fa proposte. Nessuna entra nel canone finché non la accetti.',
			empty: 'Apri un mondo vuoto',
			defaultName: (userName) => `Il mondo di ${userName}`,
			preindexed: {
				cta: (baseName) => `Parti ${withArticle('da', baseName)}`,
				description: 'Già indicizzato. Il tuo canone prevale sempre.',
				notConfigured: 'Qui non ci sono mondi pronti.'
			},
			errors: {
				nameRequired: 'Prima dai un nome al tuo mondo.',
				sentenceRequired: 'Prima scrivi una frase.'
			}
		},

		upload: {
			heading: 'Importa i tuoi appunti',
			noLiveModelNotice:
				'Qui non è configurato un modello live: partono solo gli export Obsidian, Kanka e di testo.',
			turnOn: 'Riaccendi il Loremaster',
			rulesOnly:
				'Il Loremaster è spento: nessun modello legge i file. Ogni nota o scheda diventa una proposta con il testo com’è, [[collegamenti]] compresi. I legami sono proposti solo dove un file Kanka li elenca. Proprietà delle note, file incorporati e link web non vengono letti. I commenti di Obsidian diventano note che vedi solo tu.',
			rules: {
				heading: 'Pagine che potrebbero essere regole o cataloghi',
				intro:
					'Le pagine tenute come regole restano come sono, non le legge un modello e non si pagano. Le trovi in Regole. Non si tengono immagini né indirizzi dei link di file HTML, Word e PDF.',
				sure: 'Quasi solo prezzi, dadi o statistiche, oppure già tenute come regole.',
				maybe: (count) =>
					count === 1
						? '1 pagina potrebbe essere di regole o un catalogo. Se non scegli, viene letta come le altre e ogni riga di un elenco può diventare una voce.'
						: `${count} pagine potrebbero essere di regole o cataloghi. Se non scegli, vengono lette come le altre e ogni riga di un elenco può diventare una voce.`,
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
						? 'Il Loremaster è spento: tiene le pagine di regole e non legge l’altra pagina.'
						: `Il Loremaster è spento: tiene le pagine di regole e non legge le altre ${count} pagine.`
			},
			uploadButton: 'Carica',
			uploading: 'Caricamento…',
			confirm: {
				otherFormat: 'File di testo',
				uploadedSummary: (fileName, kilobytes) => `${fileName} caricato, ${kilobytes} KB`,
				recognised: (kind, pages, pictures) => {
					const what = {
						markdown: 'Una cartella di appunti Markdown',
						kanka: 'Un export di Kanka',
						'world-anvil': 'Un export di World Anvil',
						onenote: 'Appunti di OneNote',
						pdf: 'Un PDF',
						docx: 'Un documento Word',
						text: 'File di testo'
					}[kind];
					const count = [
						`${pages} ${pages === 1 ? 'pagina' : 'pagine'}`,
						...(pictures > 0 ? [`${pictures} ${pictures === 1 ? 'immagine' : 'immagini'}`] : [])
					].join(', ');
					return `${what}: ${count}`;
				},
				wrong: 'Non è giusto?',
				notice: (n) => {
					switch (n) {
						case 'printed-notebook':
							return (
								'Questo PDF è stampato da OneNote: arriva come un unico documento e le pagine ' +
								'secondarie perdono il loro posto. La guida OneNote spiega come esportare ' +
								"l'albero delle pagine."
							);
						case 'printed-many-sections':
							return (
								'Il file contiene più di una sezione, quindi viene da un export di tutto il ' +
								'blocco appunti, che può lasciare fuori delle pagine. Esporta e carica una ' +
								'sezione alla volta.'
							);
						case 'onenote-scope-unknown':
							return (
								'Canonry non può sapere se il file contiene una sezione o tutto il blocco ' +
								"appunti. L'export di tutto il blocco può lasciare fuori delle pagine: se è il " +
								'tuo caso, esporta e carica una sezione alla volta.'
							);
					}
				},
				playbookLabel: 'Leggi come'
			},
			estimate: {
				documentCount: (count) => `${count} ${count === 1 ? 'pagina' : 'pagine'}`,
				timeLabel: 'Tempo',
				estimatedMinutes: (minutes) => `circa ${minutes} minut${minutes === 1 ? 'o' : 'i'}`,
				costLabel: 'Costo',
				paidPages: (count) =>
					count === 1 ? '1 pagina da pagare, a' : `${count} pagine da pagare, ciascuna a`,
				freePages: (count) =>
					count === 1
						? '1 pagina è gratis, una delle prime che il tuo account importa.'
						: `${count} pagine sono gratis, tra le prime che il tuo account importa.`,
				pageRule: 'Una pagina vale fino a 10.000 caratteri.',
				scanRule: 'Una pagina scansionata ne conta 2.500.',
				unchangedDocuments: (count) =>
					count === 1
						? '1 pagina è uguale all’ultima importazione e non viene riletta.'
						: `${count} pagine sono uguali all’ultima importazione e non vengono rilette.`,
				start: 'Avvia l’importazione',
				starting: 'Avvio dell’importazione…'
			},
			errors: {
				costWentUp:
					'Il costo è salito, quindi non è partito niente. Premi di nuovo Avvia per accettare.',
				fewerPages: (pages) =>
					`Ora si possono leggere meno pagine: ${pages}. Non è partito niente: premi di nuovo per accettare.`,
				chooseFile: 'Scegli un file da caricare.',
				tooLarge: (maxMegabytes) =>
					`Il file supera il limite di ${maxMegabytes} MB. Dividi l’export o lascia fuori gli allegati più pesanti.`,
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
				lostUpload: 'Caricamento perso. Riprova.',
				needsLiveModel: (playbookLabel) =>
					`L’importazione ${playbookLabel} richiede un modello live, qui non configurato. Obsidian, Kanka e testo non ne hanno bisogno.`,
				generationOff: (label) =>
					`Il Loremaster è spento in questo mondo, e per leggere ${label} serve un modello.`,
				noDocumentsFound: 'Nel file non c’è niente da leggere.',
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
					jobsQuota: 'Hai raggiunto il limite di importazioni.',
					documentsQuota: 'Troppe pagine per il tuo piano.',
					insufficientCredits: 'Crediti insufficienti per questa importazione.'
				}
			},
			short: {
				over: 'Leggere tutto costa più di quello che hai.',
				canRead: (pages, total) =>
					`Ora ${pages === 1 ? 'si può leggere 1 pagina' : `si possono leggere ${pages} pagine`} su ${total}.`,
				waits: (pages, documents) =>
					`In attesa finché non continui: ${documents} ${documents === 1 ? 'pagina' : 'pagine'}, ${pages} da pagare.`,
				passed: (names, count, more) =>
					count === 1
						? `${names} richiede più crediti di quanti il piano ne dia in un mese, quindi non viene letta.`
						: `${count} pagine richiedono ciascuna più crediti di quanti il piano ne dia in un mese, quindi non vengono lette: ${names}${more > 0 ? ` e altre ${more}` : ''}.`,
				rest: 'Leggere quello che aspetta costa',
				none: 'I crediti non coprono nemmeno la prima pagina.',
				read: (pages) => `Leggi ${pages} pagin${pages === 1 ? 'a' : 'e'}`
			},
			sizeLimit: (maxMegabytes) => `Fino a ${maxMegabytes} MB.`,
			skipped: {
				heading: (count) =>
					count === 1 ? '1 file non si importa' : `${count} file non si importano`,
				why: { empty: 'vuoto', unreadable: 'non si può leggere' }
			},
			dropzone: {
				heading: 'Trascina qui i tuoi appunti',
				hint: 'oppure fai clic per scegliere un file',
				formats: 'Markdown o Obsidian in .zip, Kanka, World Anvil, OneNote, PDF, Word.'
			},
			preview: {
				useFormat: 'Cambia formato',
				cancel: 'Annulla'
			}
		},

		job: {
			headingRunning: 'Importazione in corso',
			headingQueued: 'In attesa di partire',
			waiting: 'In attesa: gira una tua importazione alla volta. Puoi lasciare la pagina.',
			headingTerminal: {
				finished: 'Importazione finita',
				stoppedAtCeiling: 'Importazione in pausa al limite di crediti',
				waiting: 'Importazione in pausa: ci sono pagine in attesa',
				switchedOff: 'Importazione in pausa: il Loremaster è spento',
				cancelled: 'Importazione annullata',
				failed: 'Importazione non riuscita'
			},
			statusWord: {
				queued: 'in coda',
				running: 'in corso',
				finished: 'completata',
				stopped_at_ceiling: 'ferma al limite',
				switched_off: 'in pausa, Loremaster spento',
				cancelled: 'annullata',
				failed: 'non riuscita'
			},
			lost: 'Collegamento con l’importazione perso. Ricarica la pagina.',
			unreachable: 'Il server non risponde. La pagina si aggiorna quando torna.',
			interrupted: {
				resumes:
					'L’importazione si è interrotta e riprende da sola in pochi minuti. Le proposte restano.',
				stops:
					'L’importazione si è interrotta troppe volte e sta per fermarsi. Le proposte restano.'
			},
			reload: 'Ricarica',
			processed: (done, total) =>
				`${done} di ${total} ${total === 1 ? 'pagina letta' : 'pagine lette'}`,
			reading: 'Puoi lasciare la pagina.',
			progressLabel: 'Pagine lette',
			cancel: 'Annulla l’importazione',
			cancelAsk: 'Fermare adesso? Le proposte restano, ma l’importazione non si può riprendere.',
			cancelConfirm: 'Ferma l’importazione',
			keepGoing: 'Continua a importare',
			resume: 'Continua',
			left: (pages) =>
				`Ancora da leggere: ${pages} pagin${pages === 1 ? 'a' : 'e'}. Costano più di quello che hai.`,
			resuming: 'Riprendo…',
			startAgain: 'Ricomincia l’importazione',
			startAgainHint: 'Ricominciando, il file viene riletto dall’inizio.',
			reviewNow: (count) => `Decidi ${count}`,
			tally: {
				entries: (kind, label, count) => {
					const words = {
						character: ['personaggio', 'personaggi'],
						place: ['luogo', 'luoghi'],
						faction: ['fazione', 'fazioni'],
						item: ['oggetto', 'oggetti'],
						event: ['evento', 'eventi'],
						session: ['sessione', 'sessioni']
					}[kind];
					return words ? `${count} ${words[count === 1 ? 0 : 1]}` : `${count} ${label}`;
				},
				updates: (count) => `${count} ${count === 1 ? 'modifica' : 'modifiche'}`,
				links: (count) => `${count} ${count === 1 ? 'legame' : 'legami'}`,
				pictures: (count) => `${count} ${count === 1 ? 'immagine' : 'immagini'}`,
				pages: (count) => (count === 1 ? '1 pagina letta' : `${count} pagine lette`),
				rulesPages: (count) => (count === 1 ? '1 pagina di regole' : `${count} pagine di regole`),
				secrets: (count) => (count === 1 ? '1 segreto' : `${count} segreti`),
				removed: (count) =>
					count === 1 ? '1 frase sulle note, tolta' : `${count} frasi sulle note, tolte`,
				lookalikes: (count) =>
					count === 1 ? '1 nome che sembra doppio' : `${count} nomi che sembrano doppi`
			},
			likeName: (names) => `sembra ${names}`,
			found: 'Trovati',
			nothingIn: 'Niente entra nel mondo finché non lo accetti.',
			notKept: 'Non importato',
			pictureWhy: {
				format: 'formato non supportato: usa PNG, JPEG o WebP',
				too_large: 'troppo grande',
				damaged: 'il file è danneggiato',
				missing: 'una pagina la mostra, ma il file non è nel caricamento',
				web: 'una pagina la mostra da un indirizzo web: salvala nella cartella',
				no_entry: 'dalla sua pagina non è nata nessuna voce',
				unclear: 'la pagina ha più voci e non si capisce di quale sia',
				entry_exists: 'la voce esiste già: aggiungila dalla voce',
				unshown: 'nessuna pagina la mostra',
				not_read: 'la sua pagina non è stata letta',
				rules_page: 'è in una pagina di regole, che non tiene immagini',
				in_pdf: 'le immagini dentro un PDF non si importano: aggiungile dalle voci'
			},
			embeddedPicture: 'immagine scritta nella pagina',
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
						? '1 pagina non è stata letta: il Loremaster è spento.'
						: `${count} pagine non sono state lette: il Loremaster è spento.`
			},
			uncarried: {
				heading: 'Frasi non importate',
				count: (count) => (count === 1 ? '1 frase' : `${count} frasi`),
				saveRules: 'Salva come pagina di regole',
				makeEntry: 'Fanne una voce',
				savedRules: 'Salvata come pagina di regole',
				savedEntry: 'Ora è una voce',
				open: 'Apri',
				more: (count) => (count === 1 ? 'E un’altra.' : `E altre ${count}.`),
				gmOnly: 'Solo per te',
				entries: 'Voci di questa pagina:'
			},
			errors: {
				generationOff:
					'Il Loremaster è spento. Riaccendilo nelle impostazioni del mondo per continuare.',
				notResumable: 'Questa importazione non si può riprendere.',
				fileGone: 'Il file non si legge più. Ricomincia l’importazione con quello.',
				nameTaken: (name) => `C’è già una voce con il nome ${name}.`,
				noCredits: 'Non hai abbastanza crediti per continuare l’importazione.',
				fewerPages: (pages) =>
					`Ora si possono leggere meno pagine: ${pages}. Non è partito niente: premi di nuovo per accettare.`,
				costWentUp:
					'Il costo è salito, quindi non è partito niente. Premi di nuovo Continua per accettare.',
				jobNotFound: 'Importazione non trovata.',
				signInRequired: 'Accesso richiesto.'
			}
		},

		sign: {
			ended: 'Importazione finita.',
			decide: 'Decidi',
			see: 'Apri',
			running: (read, total) => `Importazione ${read}/${total}`,
			waiting: 'Importazione in coda',
			stopped: 'Importazione ferma',
			open: 'Apri l’importazione'
		},
		existing: {
			fileInputLabel: 'File di esportazione',
			jobsHeading: 'Importazioni precedenti',
			jobsEmpty: 'Ancora nessuna importazione.',
			proposals: (count) => (count === 1 ? '1 proposta' : `${count} proposte`),
			openLink: 'Apri',
			viewerNotice: 'Solo un editor o il proprietario può avviare un’importazione.'
		}
	},

	desk: {
		loading: 'Apro il tuo mondo',
		session: (n) => `Sessione ${n}`,
		prepare: {
			stopped: 'Dove eravate',
			first: 'Questa è la prima sessione.',
			hidden: 'Ancora nascosto',
			noHidden: 'Niente da rivelare lì attorno.',
			bring: 'Da portare al tavolo',
			noBring: 'Nessuno per ora.',
			rules: 'Regole a portata di mano',
			start: (n) => `Inizia la sessione ${n}`,
			startRecord: (n) => `Inizia e registra la sessione ${n}`,
			startQuiet: 'Gioca senza registrare',
			session: 'Sessione',
			newSession: (n) => `Nuova sessione ${n}`,
			from: 'Dove iniziate',
			nowhere: 'Ancora in nessun luogo',
			emptyWorld: 'Il tuo mondo non ha ancora voci.',
			writeFirst: 'Scrivi la prima voce',
			closed: 'Sessione chiusa.',
			recap: 'Apri il riepilogo',
			next: (date) => `Prossima sessione: ${date}`,
			note: (text) => `Nota: ${text}`,
			revealed: (names) => `Hai rivelato ${names}`
		},
		header: {
			cover: 'Copri quello che vedi solo tu',
			uncover: 'Tieni premuto per mostrare tutto',
			covered: 'Coperto',
			sound: 'Suono',
			silent: 'Silenzio',
			stop: 'Ferma i suoni',
			volume: 'Volume',
			createSound: (place) => `Crea il suono di ${place}`,
			soundFailed: 'Il suono non è partito.',
			menu: 'Altro',
			tonight: 'In questa sessione',
			close: 'Chiudi la sessione',
			light: 'Chiaro',
			dark: 'Scuro',
			world: 'Torna al mondo',
			offline: 'Senza rete',
			waiting: (n) => `${n} da inviare`,
			queue: 'Non ancora inviato',
			retry: 'Invia di nuovo',
			discard: 'Scarta',
			changePlace: 'Cambia luogo'
		},
		room: {
			heading: 'In scena',
			add: 'Qualcuno',
			improvise: 'Improvvisa',
			hidden: 'I giocatori non sanno',
			part: 'Ne sanno una parte',
			known: 'I giocatori sanno',
			onlyYou: 'Solo per te',
			reveal: 'Rivela',
			hide: 'Nascondi',
			note: (name) => `Nota su ${name}`,
			leave: (name) => `${name} esce`,
			made: 'Di questa sessione'
		},
		side: {
			noPlace: 'Dove sono?',
			choosePlace: 'Scegli un luogo',
			stillHidden: 'Ancora nascosto',
			linked: 'Collegati',
			rules: 'Regole',
			turns: 'Turni',
			next: 'Prossimo',
			endTurns: 'Chiudi i turni',
			fromLore: 'Dal Loremaster',
			scene: 'Scena'
		},
		field: {
			unsaved: (text) => `La riga scritta va tra le note: ${text}`,
			resumeDetail: 'La registrazione riparte per tutti i presenti.',
			rest: 'Apro il resto del mondo',
			label: 'Scrivi un nome, o cosa succede',
			placeholders: [
				'Un nome, o cosa succede',
				'l’ostessa',
				'nota Sennah ha esitato',
				'arriva Corvin',
				'turni Mara 17, Iselde 12',
				'rivela Aldric'
			],
			maybe: 'Adesso',
			try: 'Prova',
			examples: [
				'l’ostessa',
				'nota Sennah ha esitato',
				'arriva Corvin',
				'nome nano',
				'turni Mara 17, Iselde 12',
				'rivela Sennah',
				'2d6+3'
			],
			results: 'Cosa fa Invio',
			mark: 'Segna',
			pause: 'Pausa',
			resume: 'Riprendi',
			undo: 'Annulla',
			log: 'In questa sessione',
			verbs: {
				note: 'Nota',
				go: 'Vai',
				enter: 'Arriva',
				leave: 'Esce',
				reveal: 'Rivela',
				hide: 'Nascondi',
				name: 'Nome',
				person: 'Persona',
				turns: 'Turni',
				dice: 'Tira',
				table: 'Tabella',
				sound: 'Suono',
				time: 'Tempo',
				mark: 'Segna',
				pause: 'Pausa',
				resume: 'Riprendi',
				record: 'Registra',
				cover: 'Copri',
				undo: 'Annulla',
				close: 'Chiudi',
				rule: 'Regola',
				ask: 'Chiedi'
			},
			does: {
				open: 'Apri',
				save: 'Salva',
				go: 'Andate',
				enter: 'In scena',
				leave: 'Esce',
				ask: 'Chiede conferma',
				hide: 'Nascondi',
				use: 'Usa',
				set: 'Imposta',
				roll: 'Tira',
				play: 'Suona',
				stop: 'Ferma',
				forward: 'Avanti',
				mark: 'Segna',
				confirm: 'Conferma',
				write: 'Scrivi',
				undo: 'Annulla',
				cover: 'Copri',
				show: 'Mostra'
			},
			noteOn: (name) => `Nota su ${name}`,
			noteEvening: 'Nota sulla sessione',
			readBy: 'Lo leggono nella loro wiki',
			alreadyHere: 'È già in scena',
			leavesScene: 'Esce di scena, resta nel mondo',
			staysHidden: 'I giocatori smettono di vederla',
			nameHere: 'Qualcuno di queste parti',
			nameOf: (about) => `Dal tuo elenco: ${about}`,
			freePerson: 'Gratis, dal tuo mondo',
			lorePerson: 'Fallo scrivere al Loremaster',
			lorePersonDetail: (role) => (role ? `Una bozza: ${role}` : 'Una bozza adatta a questo posto'),
			turnsOpen: 'Apri i turni',
			turnsSet: 'Imposta l’ordine',
			nextTurn: (name) => `Tocca a ${name}`,
			endTurns: 'Chiudi i turni',
			roll: 'Il risultato resta qui',
			advantage: 'con vantaggio',
			disadvantage: 'con svantaggio',
			tableRows: (n) => `${n} righe`,
			soundOf: (place) => `Suono di ${place}`,
			soundNew: (place) => `Crea il suono di ${place}`,
			hush: 'Ferma tutti i suoni',
			hushDetail: 'La registrazione continua',
			quieter: 'Più piano',
			louder: 'Più forte',
			inWorld: 'Nel mondo',
			markMoment: 'Segna questo momento',
			markDetail: 'Lo ritrovi alla chiusura',
			record: 'Inizia a registrare',
			pauseRecording: 'Metti in pausa la registrazione',
			resumeRecording: 'Riprendi a registrare',
			cover: 'Copri quello che vedi solo tu',
			uncover: 'Mostra di nuovo tutto',
			coverDetail: 'Per uno schermo che i giocatori vedono',
			undoThing: (what) => `Annulla: ${what}`,
			nothingToUndo: 'Niente da annullare',
			close: 'Chiudi la sessione',
			closeDetail: 'I suoni si fermano.',
			closeDetailRecording: 'Suoni e registrazione si fermano.',
			help: 'Cosa puoi scrivere',
			hiddenHere: 'Ancora nascosto qui',
			whoHere: 'Chi è in scena',
			lastTime: 'Dove eravate',
			newPlace: (name) => `Proponi il nuovo luogo ${name}`,
			hold: 'Tieni premuto per confermare',
			ask: 'Chiedi al Loremaster',
			searching: 'Il Loremaster cerca nel tuo mondo…'
		},
		help: [
			['ostessa', 'Trova per nome, ruolo o testo'],
			['nota Aldric mente', 'Nota su Aldric'],
			['andiamo al molo', 'Cambi luogo'],
			['arriva Corvin', 'Entra in scena'],
			['Corvin se ne va', 'Esce di scena'],
			['rivela Sennah', 'Mostra ai giocatori'],
			['nascondi Sennah', 'Toglie ai giocatori'],
			['nome nano', 'Un nome dai tuoi elenchi'],
			['improvvisa un oste', 'Qualcuno di nuovo'],
			['turni Mara 17, Iselde 12', 'Ordine dei turni'],
			['2d6+3, d20 con vantaggio', 'Tira i dadi'],
			['tabella incontri', 'Tira su una tabella'],
			['suono molo, silenzio', 'Suoni'],
			['passano 3 ore', 'Tempo nel mondo'],
			['segna, pausa, copri, annulla', 'Segna, pausa, copri, annulla']
		],
		none: {
			uncoverFirst: 'Scopri lo schermo per rivelare',
			which: (names) => `Quale? ${names}`,
			nobody: (text) => `Niente dice "${text}"`,
			noPlace: (text) => `Nessun luogo si chiama "${text}"`,
			noSentence: 'Nessuna frase nascosta lo dice',
			known: (name) => `I giocatori conoscono già ${name}`,
			onlyYou: (name) => `${name}: solo per te`,
			noNames: 'Nessun nome da proporre: aggiungi un elenco Nomi a una pagina di regole',
			noTurns: 'I turni non sono aperti',
			covered: 'Coperto: cerco solo tra quello che i giocatori sanno'
		},
		peek: {
			playersRead: 'I giocatori leggono',
			notKnown: 'I giocatori non la conoscono.',
			secrets: 'Mostra i segreti',
			hideSecrets: 'Nascondi i segreti',
			open: 'Apri la voce',
			enter: 'Entra in scena',
			leave: 'Esce di scena',
			go: 'Andateci',
			note: 'Nota',
			close: 'Chiudi',
			links: 'Legami',
			covered: 'Coperto. Si vede solo quello che sanno i giocatori.'
		},
		reveal: {
			page: 'La loro pagina',
			lead: 'I giocatori leggeranno questo:',
			nameOnly: 'Il nome, senza altro.',
			loading: 'Controllo cosa leggerebbero',
			hold: 'Tieni premuto per rivelare',
			cancel: 'Non ora',
			offline: 'Senza rete non si può rivelare.',
			done: (name) => `Hai rivelato ${name}`
		},
		first: {
			where: 'Dove siete?',
			who: 'Chi c’è?',
			elsewhere: 'Un altro posto',
			someone: 'Qualcun altro',
			empty: 'Scrivi chi entra in scena, per esempio: arriva Mara.'
		},
		dice: {
			natural: (face) => `${face} naturale`,
			dropped: (kept, dropped) => `${kept}, scartato ${dropped}`
		},
		log: {
			start: 'Sessione iniziata',
			place: (name) => `Ora siete a ${name}`,
			nowhere: 'Lasciato il luogo',
			enters: (name) => `${name} entra in scena`,
			leaves: (name) => `${name} esce di scena`,
			noteOn: (name) => `Nota su ${name}`,
			note: 'Nota salvata',
			mark: (label) => `Hai segnato: ${label}`,
			marked: 'Momento segnato',
			reveal: (name) => `Hai rivelato ${name}`,
			hide: (name) => `Hai nascosto ${name}`,
			made: (name) => `${name} entra in scena`,
			name: (name) => `Nome usato: ${name}`,
			turns: 'Turni impostati',
			turnOf: (name) => `Tocca a ${name}`,
			turnsEnd: 'Turni chiusi',
			roll: (label, total, rolls) =>
				rolls ? `${label}: ${total} (${rolls})` : `${label}: ${total}`,
			time: (words) => `Nel mondo: ${words}`,
			sound: (place) => `Suono di ${place}`,
			hush: 'Suoni fermati',
			undone: (what) => `Hai annullato: ${what}`,
			close: 'Chiusura della sessione',
			reopen: 'Di nuovo in gioco',
			empty: 'Ancora niente.'
		},
		close: {
			waiting: 'In attesa di rete',
			pickDate: 'Scegli la data',
			noDate: 'Senza data',
			covered: 'Schermo coperto: le tue note restano nascoste.',
			title: 'Com’è finita?',
			done: 'Termina',
			back: 'Torna al gioco',
			stopped: 'Una riga, per la prossima volta.',
			stoppedLabel: 'Dove vi siete fermati',
			born: 'Persone nuove',
			keep: 'Tieni',
			same: 'Era già nel mondo',
			no: 'No',
			kept: 'Ora è una voce',
			sameDone: 'C’era già',
			noDone: 'Resta nella sessione',
			knows: 'I giocatori ora sanno',
			nothing: 'In questa sessione non hai rivelato niente.',
			undo: 'Annulla',
			hide: 'Nascondi',
			notes: 'Note e momenti segnati',
			noNotes: 'Nessuna nota in questa sessione.',
			aboutEvening: 'Sulla sessione',
			nextDate: 'Prossima sessione',
			recap: 'Apri il riepilogo',
			recapWaiting: 'Il riepilogo si sta scrivendo.',
			noRecording: 'Le tue note vanno in Da decidere.'
		}
	},
	table: {
		title: 'Tavolo',
		onlyYou: 'Solo per te',
		menu: 'Opzioni del tavolo',
		network: { offline: 'Nessuna connessione.', reason: 'nessuna connessione' },
		onlyYouNamed: (name) => `${name} (solo per te)`,
		entryView: {
			back: 'Torna al tavolo',
			edit: 'Modifica (mostra tutto)',
			closed: 'I segreti non sono mostrati.',
			nothing: 'Niente di nascosto.',
			shown: (count) =>
				count === 1 ? '1 cosa nascosta visibile.' : `${count} cose nascoste visibili.`,
			show: 'Mostra i segreti',
			hide: 'Nascondi i segreti',
			linksLabel: 'Legami e fatti',
			hiddenLinks: 'Legami e fatti tenuti fuori dal tavolo',
			failed: 'Segreti non caricati. Riprova.'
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
			end: 'Chiudi la sessione',
			endWarning:
				'Chiude la sessione per tutti e azzera il luogo. Le proposte della sessione restano in attesa.',
			confirmEnd: 'Chiudi',
			stay: 'Resta al tavolo'
		},

		declareContext: {
			formLabel: 'Dichiara il contesto',
			whereArePlayers: 'Dove si trovano i giocatori?',
			placePlaceholder: 'Scrivi il nome di un luogo...',
			placeCandidatesLabel: 'Luoghi candidati',
			noPlaces: 'Ancora nessun luogo in questo mondo.',
			writePlace: 'Scrivi un luogo',
			noPlaceMatch: (query) => `Nessun luogo corrisponde a "${query}".`,
			sessionLabel: 'Sessione (serve per rivelare)',
			noSessionOption: 'Nessuna sessione dichiarata',
			cancel: 'Annulla',
			declare: 'Dichiara',
			declaring: 'Dichiarazione…'
		},

		brief: {
			missing: 'Ancora nessuna sintesi.',
			mayBeOutdated: 'potrebbe essere superata',
			prepared: 'Scritto dal Loremaster'
		},

		who: {
			heading: 'Chi è qui',
			empty: 'Ancora nessun legame con questo luogo.',
			declaredPlace: 'il luogo dichiarato',
			connected: 'collegato qui',
			read: 'letto',
			derived: 'dedotto',
			saysHeading: (name) => `Cosa dice il canone ${withArticle('di', name)}`,
			more: (count) => `${count} in più`,
			revealed: 'I giocatori lo sanno',
			reveal: (name) => `Rivela ${name} ai giocatori`,
			revealNeedsSession: 'Dichiara una sessione per rivelare qualcosa ai giocatori.',
			confirmReveal: (name) => `Rivelare ${name} ai giocatori?`,
			revealedInPart: 'I giocatori ne conoscono una parte',
			known: (name) => `I giocatori conoscono già ${name}`,
			keptFromPlayers: (name) => `${name}: solo per te`,
			confirmRevealRest: (name) =>
				`I giocatori conoscono una parte ${withArticle('di', name)}. Rivelare il resto?`,
			gets: (things) => `I giocatori leggono subito ${things}.`,
			held: (things) => `Non ricevono ${things}.`,
			addPictures: (count) =>
				count === 1 ? 'Mostra anche la sua immagine' : `Mostra anche le sue ${count} immagini`,
			addMarked: (count) =>
				count === 1
					? 'Includi la frase che può svelare la trama'
					: `Includi le ${count} frasi che possono svelare la trama`,
			choose: 'Scegli nella pagina di rivelazione',
			checking: 'Controllo cosa leggerebbero',
			unreachable: 'Nessuna connessione: non è stato rivelato nulla.',
			revealedToast: (name) => `Rivelato ai giocatori: ${name}.`,
			diaryKept: 'La sessione è solo tua: il diario non ne mostra nulla.',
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
			heading: 'La scena di questa sessione'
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
			disclaimer: 'La decidi dopo la sessione.',
			about: 'Riguardo a',
			note: 'Nota',
			notePlaceholder: 'es. Aldric ha esitato quando ho nominato il registro',
			cancel: 'Annulla',
			saveAsProposal: 'Salva come proposta',
			savingAsProposal: 'Salvataggio come proposta…',
			notSaved: (reason) => `Nota non salvata: ${reason}`,
			tryAgain: 'Riprova',
			thisSession: (name) => `${name} (questa sessione)`
		},
		instantSearch: {
			whoIsThis: 'Chi è?',
			placeholder: 'Chi è? Un nome, una regola',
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
			madeWithAi: 'Suoni creati con AI. Powered by Stability AI.',
			explain: (sounds, perSound) => {
				const read = `Il Loremaster legge la voce del luogo, senza segreti, e crea fino a ${sounds} suoni.`;
				return perSound > 0 ? `${read} Il riuso è gratis.` : `${read} Usano la tua chiave.`;
			},
			create: 'Crea il suono',
			creating: 'Creo il suono…',
			createFailed: 'Suono non creato.',
			someFailed: (count) =>
				count === 1
					? 'Un suono non è riuscito e non è stato addebitato.'
					: `${count} suoni non sono riusciti e non sono stati addebitati.`,
			missing: (count, perSound) => {
				const left = count === 1 ? 'Manca 1 suono.' : `Mancano ${count} suoni.`;
				return perSound > 0 ? `${left} Il riuso è gratis.` : `${left} Usano la tua chiave.`;
			},
			createMissing: 'Completa il suono',
			loopType: { continuous: 'continuo', oneshot: 'una volta', interval: 'a tratti' },
			layerSummary: (count) => `${count} ${count === 1 ? 'suono' : 'suoni'}`,
			play: 'Riproduci',
			stop: 'Ferma',
			starting: 'Avvio…',
			audioPausedByBrowser: 'Il browser ha messo in pausa l’audio.',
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
			empty: 'Ancora niente.',
			noteSaved: (targetName) => `Nota salvata ${withArticle('su', targetName)}`,
			draft: 'Bozza del Loremaster',
			scaffold: 'Scheda vuota, senza modello',
			draftedFrom: (place) => `Scritta dal solo nome ${place}, senza leggerne il testo.`,
			scaffoldFrom: (place) => `Compilata dal solo nome ${place}, senza modello.`,
			characterReady: 'Per questo luogo è pronto un personaggio.',
			showCharacter: 'Mostra il personaggio',
			hideCharacter: 'Nascondi il personaggio',
			characterFailed: 'Non è stato possibile mostrare il personaggio.',
			preparedFrom: (place, quote) => `Scritta a partire dalla voce ${place}: "${quote}"`,
			decideLater: 'Decidila in Da decidere'
		},

		home: {
			noContextDeclared:
				'Mostra chi è nel luogo senza attendere l’IA. Niente entra nel canone finché non decidi.',
			draftingNpc: 'Bozza del PNG in corso…',
			actionFailed: {
				npc: (reason) => `Non è stato possibile creare la bozza del PNG: ${reason}`,
				location: (reason) => `Non è stato possibile creare il luogo figlio: ${reason}`,
				reveal: (reason) => `Non è stato possibile registrare la rivelazione: ${reason}`
			},
			unknownReason: 'motivo sconosciuto',
			savedAsProposal: (via) => `Salvata come proposta (${via})`,
			savedAsProposalScaffold: (via) =>
				`Salvata come proposta (${via}, senza modello: scheda vuota)`,
			markedRevealed: (name) => `Rivelato ai giocatori: ${name}.`,
			revealedOlder: (name) =>
				`I giocatori conoscono già ${name}, ma leggono una versione precedente. Rivela quella nuova dalla sua pagina.`,
			sessionEnded: (proposalCount) =>
				`Sessione terminata. ${proposalCount} proposta${proposalCount === 1 ? '' : 'e'} arrivat${proposalCount === 1 ? 'a' : 'e'} mentre giocavate.`
		},

		server: {
			notFound: 'Non trovato',
			declareBeforeAction: 'dichiara prima un luogo',
			nameLocationBeforeCreating: 'dai prima un nome al luogo',
			unknownActionKind: (kind) => `tipo di azione rapida sconosciuto "${kind}"`,
			noSessionDeclared: 'dichiara prima una sessione',
			placeKept: 'questo luogo è solo tuo: rendilo rivelabile dalla sua pagina',
			askedChanged: (name, things) =>
				things
					? `${name} è cambiata dopo la domanda, quindi non è partito nulla. Ora darebbe ${things}.`
					: `${name} è cambiata dopo la domanda, quindi non è partito nulla.`,
			nothingToGive: (name) => `Non c’è nulla di nuovo ${withArticle('di', name)} da dare.`,
			noteEmpty: 'la nota è vuota',
			noteLabel: (when) => `Nota al tavolo, ${when}`,
			sessionName: (n) => `Sessione ${n}`,
			eveningGone: 'Questa sessione non c’è più.',
			newerEvening: 'Nel frattempo è iniziata un’altra sessione. Riprova per sostituirla.',
			movedSince: 'Nel frattempo il gruppo si è spostato. Riprova per spostarlo di nuovo.',
			pickNoteTarget: 'scegli a quale voce si riferisce questa nota',
			entryNotFound: 'quella voce non esiste in questo mondo',
			gmOnly: (name) => `${name} è solo GM: i giocatori non possono vederla`,
			generationOff: 'in questo mondo il Loremaster è spento',
			soundAiOff: 'Il Loremaster è spento in questo mondo.',
			soundRunning: 'Questo suono è già in creazione. Compare qui quando è pronto.',
			soundNoCredits: 'Crediti insufficienti per creare il suono.',
			soundNoCreditsToStart: 'Crediti insufficienti per iniziare.',
			soundFailed: 'Suono non creato.',
			soundQueueFull: 'Ci sono troppi suoni in coda. Riprova tra poco.',
			placeMoved: 'Il tavolo è passato a un altro luogo: non è stato fatto nulla. Tocca di nuovo.',
			noteProposalFailed: 'proposta della nota non creata',
			nothingIndexedYet: 'ancora niente di indicizzato in questo mondo',
			embeddingFailed: (reason) => `ricerca non riuscita (${reason})`,
			quickNoteRationale: (hadPlaceDeclared) =>
				`Nota rapida presa al tavolo${hadPlaceDeclared ? ', con un luogo dichiarato' : ''}.`,
			npcDraftedRationale: (placeName) => `Proposto con "+ PNG qui" (luogo: ${placeName}).`,
			npcScaffoldRationale: (placeName, unavailableReason) =>
				`Creato con "+ PNG qui" (luogo: ${placeName}). Il Loremaster non era disponibile (${unavailableReason}), quindi la scheda è vuota.`,
			createLocationRationale: (placeName) => `Creato come nuovo luogo dentro ${placeName}.`
		}
	},

	works: {
		types: {
			oneshot: 'One-shot',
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
			workNeedsName: 'Dai un nome.',
			pickWorkType: 'Scegli il tipo.',
			nodeNeedsTitle: 'Dai un titolo.',
			pickNodeKind: 'Scegli che cosa aggiungere.',
			missingBody: 'Testo mancante'
		},
		index: {
			empty: 'Ancora nessuna opera.',
			nameLabel: 'Nome',
			typeLabel: 'Tipo',
			summaryLabel: 'Riassunto',
			summaryOptional: '(facoltativo)',
			createButton: 'Crea campagna',
			creating: 'Creazione…'
		},
		tree: {
			ariaLabel: 'Scene',
			emptyHint: 'Aggiungi un atto o una scena.',
			titleLabel: 'Titolo',
			kindLabel: 'Tipo',
			addNodeButton: 'Aggiungi',
			addingNode: 'Aggiunta…'
		},
		node: {
			moveUp: 'Sposta su',
			moveDown: 'Sposta giù',
			titleSrLabel: 'Titolo',
			save: 'Salva',
			saving: 'Salvataggio…',
			addChildSummary: (nodeTitle) => `Aggiungi sotto ${nodeTitle}`,
			usesHeading: 'Voci nominate qui',
			noUses: 'Ancora nessuna voce citata.',
			changedAt: (when) => `modificata: ${when}`,
			usesHint: 'Apri una voce per vedere cosa è cambiato.'
		}
	},
	map: {
		title: 'Mappa',
		style: { written: 'Scritto', proposed: 'Proposto', derived: 'Dedotto da una regola' },
		legend: { written: 'Scritto', proposed: 'Proposto', derived: 'Da una regola', read: 'Letto' },
		play: 'Scorri le sessioni',
		pause: 'Ferma',
		release: 'Mostra tutte le voci',
		close: 'Chiudi',
		read: 'letto',
		canvasLabel:
			'Mappa dei legami. Le frecce passano da una voce all’altra, Invio la sceglie, Maiusc e frecce spostano la mappa, più e meno cambiano lo zoom, 0 ricentra. L’elenco dice le stesse cose.',
		filterByKind: 'Filtra per tipo',
		filter: (off) => (off ? `Filtra (${off === 1 ? '1 tolto' : `${off} tolti`})` : 'Filtra'),
		howToRead: 'Come si legge',
		inside: (place) => `in ${place}`,
		kindCount: (kind, count) => `${kind}: ${count}`,
		allEntries: 'Tutte le voci',
		stepped: (name, kind, links) =>
			`${name}, ${kind}, ${links === 1 ? '1 legame' : `${links} legami`}`,
		zoomIn: 'Ingrandisci',
		zoomOut: 'Rimpicciolisci',
		recentre: 'Torna al centro',
		whole: 'Tutto il mondo',
		partial: (shown, total) => `${shown} voci su ${total}, intorno al centro.`,
		viewList: 'Elenco',
		find: 'Centra la mappa su una voce',
		findPlaceholder: 'Cerca una voce',
		view: 'Vista',
		viewLinks: 'Legami',
		viewPlaces: 'Luoghi',
		placesLabel:
			'Mappa dei luoghi. Le frecce spostano, più e meno ingrandiscono, 0 ricentra. La lista dice chi è dove.',
		notPlaced: 'Non collocati',
		onlyPlaces: (predicate) => `Solo “${predicate}” colloca una voce.`,
		alsoIn: (places) => `Anche in ${places}`,
		morePlaces: (count) => (count === 1 ? 'Ancora 1 luogo' : `Ancora ${count} luoghi`),
		noPlaces: 'Ancora nessun luogo.',
		addPlace: 'Aggiungi un luogo',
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
		noSentence: 'Nessuna frase per questo legame.',
		decide: 'Decidi',
		loading: 'Caricamento',
		failed: 'Non si è caricato.',
		retry: 'Riprova',
		empty: 'Ancora niente da disegnare',
		emptyExplanation: 'Le voci compaiono quando le scrivi e le colleghi.',
		sessionAt: (ordinal, name) => `Alla sessione ${ordinal}: ${name}`,
		changed: (from, to, count) =>
			count === 0
				? `Dalla sessione ${from} alla ${to} non cambia nessun legame.`
				: `Dalla sessione ${from} alla ${to} ${count === 1 ? 'cambia 1 legame' : `cambiano ${count} legami`}.`,
		appeared: 'Comparsi',
		disappeared: 'Spariti',
		more: (count) => `altri ${count}`
	},
	sessions: {
		title: 'Sessioni',
		campaign: 'Campagna',
		newCampaign: 'Nuova campagna',
		prepareAnother: 'Prepara un\u2019altra',
		play: 'Gioca',
		prepare: 'Prepara',
		backToTable: 'Torna al tavolo',
		first: 'La prima sessione',
		runningSince: 'In corso da',
		restartFrom: 'Riprendi da',
		upcoming: 'In programma',
		played: 'Giocate',
		moveEarlier: (name) => `Sposta ${name} prima`,
		moveLater: (name) => `Sposta ${name} dopo`,
		cannotSwap: (count) =>
			count === 1
				? 'Non si possono scambiare: un fatto inizia o finisce tra queste due sessioni.'
				: `Non si possono scambiare: ${count} fatti iniziano o finiscono tra queste due sessioni.`,
		rowMenu: (name) => `Altro su ${name}`,
		notPlayed: 'Non giocata',
		markedNotPlayed: (name) => `${name}: segnata come non giocata`,
		recapToDecide: 'Riassunto da decidere',
		whatChanged: (count) => `Cosa è cambiato (${count})`,
		added: (name) => `${name} aggiunta`,
		notAdded: 'La sessione non è stata aggiunta.',
		open: 'Apri',
		scenes: 'Scene',
		began: 'Da questa sessione',
		ended: 'Fino a questa sessione',
		revealed: 'I giocatori hanno scoperto',
		quotedFrom: (entryName) => `${withArticle('da', entryName)}`,
		more: (count) => `altre ${count}`,
		read: 'letto',
		bring: 'Porta al tavolo',
		where: 'Dove si trovano i giocatori?',
		pickPlace: 'Scegli un luogo',
		whichSession: 'Quale sessione?',
		declaresNoSession: 'Senza sessione non puoi rivelare nulla.',
		bringFailed: 'Non è stato possibile portarla al tavolo',
		noPlaces: 'Ancora nessun luogo in questo mondo.'
	},

	rules: {
		title: 'Regole',
		description: 'I giocatori non le vedono.',
		newPage: 'Nuova pagina di regole',
		searchPlaceholder: 'Cerca nelle regole',
		searchClear: 'Cancella la ricerca',
		found: (count) => `${count} ${pluralRules('it').select(count) === 'one' ? 'pagina' : 'pagine'}`,
		noMatch: (query) => `Nessuna pagina di regole dice "${query}".`,
		empty: 'Ancora nessuna pagina di regole. Scrivine una o importa i tuoi file.',
		writtenByYou: 'Scritta da te',
		fromFile: (file) => `Da ${file}`,
		fromImport: 'Da un\u2019importazione',
		notForPlayers: 'I giocatori non la vedono.',
		edit: 'Modifica',
		delete: 'Elimina',
		deleteTitle: (title) => `Eliminare ${title}?`,
		deleteBody: 'La pagina e il suo testo vengono eliminati. Non si può tornare indietro.',
		deleteConfirm: 'Elimina la pagina',
		deleteChanged: 'La pagina è cambiata e non è stata eliminata. Rileggila.',
		cancel: 'Annulla',
		newTitle: 'Nuova pagina di regole',
		editTitle: 'Modifica la pagina',
		titleLabel: 'Titolo',
		titlePlaceholder: 'Titolo',
		textLabel: 'Testo della pagina',
		save: 'Salva',
		saving: 'Salvataggio…',
		titleRequired: 'Dai un titolo alla pagina.',
		titleTooLong: (max) =>
			`Un titolo tiene al massimo ${numberFormat('it', { useGrouping: 'always' }).format(max)} caratteri.`,
		bodyTooLong: (max) =>
			`Una pagina di regole tiene al massimo ${numberFormat('it', { useGrouping: 'always' }).format(max)} caratteri.`,
		conflict: 'La pagina è cambiata. Niente è stato salvato e il tuo testo è ancora qui.',
		saveOver: 'Salva il mio testo sopra',
		gone: 'La pagina è stata eliminata. Il tuo testo è ancora qui.',
		saveAsNew: 'Salvala come pagina nuova',
		notFound: 'Questa pagina di regole non c\u2019è. Forse è stata eliminata.',
		tableLabel: 'Tabella'
	},

	universe: {
		nav: {
			decide: 'Da decidere',
			home: 'Mondo',
			entries: 'Voci',
			map: 'Mappa',
			sessions: 'Sessioni',
			players: 'Giocatori',
			settings: 'Impostazioni',
			import: 'Importa'
		},

		sidebar: {
			navAriaLabel: 'Navigazione del mondo',
			primaryNavAriaLabel: 'Principale'
		},

		switcher: {
			heading: 'I tuoi mondi',
			closeLabel: 'Chiudi',
			kind: { homebrew: 'Originale', derived: 'Derivato' },
			switchAriaLabel: 'Cambia mondo',
			derivedBadge: 'derivato',
			derivedFrom: (baseUniverseName) => `derivato ${withArticle('da', baseUniverseName)}`,
			entryCount: (count) => (count === 1 ? '1 voce' : `${count} voci`),
			allUniverses: 'Tutti i mondi',
			newUniverse: 'Nuovo mondo',
			searchLabel: 'Cerca un mondo',
			noMatch: 'Nessun mondo con questo nome.'
		},

		index: {
			derivedNoticeBefore: 'Derivato: legge anche, in sola lettura, il canone di ',
			derivedNoticeAfter: '. Il tuo canone prevale.',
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
				waitingCount: (pending) => `${pending} da decidere`,
				waitingLabel: 'da decidere',
				openMap: 'Apri la mappa',
				waitingFromEntry: (pending, entryName) => `${pending} ${withArticle('da', entryName)}`,
				waitingFromImport: (pending) => `${pending} da un\u2019importazione`,
				waitingFromOther: (pending) => `${pending} da altrove`,
				waitingFromFlags: (pending) =>
					`${pending} ${pending === 1 ? 'contraddizione' : 'contraddizioni'}`,
				decide: 'Decidi',
				nothingWaiting: 'Niente da decidere',
				changedHeading: 'Cambiato di recente',
				activityEmpty: 'Ancora nessuna attività.',
				activityCreated: (entityName) => `Nuova voce: ${entityName}`,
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
				emptyHeading: 'Ancora nessuna voce.',
				startWorld: 'Parti da una frase o dai tuoi appunti',
				writeFirst: 'Scrivi una voce',
				write: 'Scrivi una voce',
				bringIn: 'Importa'
			},
			entries: {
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
				columnChanged: 'Modificata',
				sortBy: (column) => `Ordina per ${column}`,
				sortLabel: 'Ordina',
				sortOption: {
					changed: 'Ultime modifiche',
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
					meta: (kind, when) => `${kind}, modificata ${when}`,
					waiting: (count) =>
						count === 1 ? 'Una proposta aspetta' : `${count} proposte aspettano`,
					decide: 'Decidi',
					playersKnow: 'I giocatori la conoscono',
					playersDont: 'Non rivelata ai giocatori',
					links: (count) => (count === 1 ? '1 legame' : `${count} legami`),
					facts: (count) => (count === 1 ? '1 fatto' : `${count} fatti`),
					moreLinks: (count) => (count === 1 ? 'un altro' : `altri ${count}`),
					noLinks: 'Ancora nessun legame.',
					holdsSecret: 'Contiene anche un segreto.',
					holdsNote: 'Contiene anche una nota del GM nascosta ai giocatori.',
					holdsBoth: 'Contiene anche un segreto e una nota del GM nascosti ai giocatori.',
					noText: 'Ancora niente di scritto.',
					open: 'Apri',
					write: 'Scrivi'
				}
			},
			newEntry: {
				nameLabel: 'Nome della voce',
				namePlaceholder: 'Come si chiama?',
				kindHeading: 'Tipo',
				looksLike: (kind) => `Sembra: ${kind}.`,
				fromName: 'dal nome che le hai dato',
				fromText: 'dal tuo testo',
				fromReading: (entryName) => `letto dal Loremaster ${withArticle('in', entryName)}`,
				confirm: (kind) => `Sì: ${kind}`,
				pickAnother: 'Scegli un altro tipo',
				change: 'Cambia',
				chosen: (kind) => `Tipo: ${kind}`,
				needsName: 'Dalle un nome per salvare.',
				needsKind: 'Conferma il tipo per salvare.',
				exists: (name) => `${name} esiste già.`,
				existsHint: 'Scrivi in quella voce. Tornando indietro ritrovi quello che hai scritto qui.',
				openExisting: (name) => `Apri ${name}`,
				draftPending:
					'Il nome è anche proposto in Da decidere. Salvando qui la proposta resta aperta.',
				earlier: (name) => `Testo non salvato: ${name || 'senza nome'}`,
				startEmpty: 'Ricomincia da vuota',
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
			searchPlaceholder: 'Cerca per nome o testo…',
			searchClear: 'Cancella ricerca',
			searchResultCount: (query, count) => {
				const verb = count === 1 ? '1 voce corrisponde' : `${count} voci corrispondono`;
				return `${verb} a "${query}".`;
			},
			emptyColdMessage: 'Ancora nessuna voce.',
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
			heading: 'I tuoi mondi',
			newUniverse: 'Nuovo mondo'
		},

		ask: {
			failedWithDraftBody:
				'La risposta non è riuscita. La bozza è qui sotto, in attesa della tua decisione.',
			answerReady: 'La risposta è pronta.',
			noCredits: {
				title: 'I crediti di questo periodo sono finiti',
				plans: 'Vedi i piani',
				search: 'Cerca nel canone'
			},
			failedBody: 'Nessuna risposta, e non è stato scritto niente.',
			interruptedBody: 'La risposta si è interrotta e non è stata salvata.',
			retry: 'Riprova',
			askRest: 'Chiedi il resto',
			restQuestion: 'Continua da dove si è fermata l’ultima risposta.',
			proposalLoading: 'Preparo quello che propone…',
			proposalFailed: 'La proposta non si può mostrare qui.',
			idea: {
				offers: {
					flaw: 'Un difetto',
					want: 'Cosa vuole',
					looks: 'L’aspetto',
					senses: 'Cosa si sente',
					passers: 'Chi ci passa',
					secret: 'Un segreto',
					enemy: 'Un nemico',
					symbol: 'Il simbolo',
					price: 'Il prezzo',
					witness: 'Chi c’era',
					trace: 'Cosa resta'
				},
				label: 'Idea nuova',
				add: 'Aggiungi alla bozza',
				writing: 'Sto scrivendo…',
				failed: 'Idea non scritta. Riprova.'
			},
			crumb: (universeName) => `Chiedi · ${universeName}`,
			placeholder: 'Chiedi di questo mondo…',
			placeholderFollowUp: 'Fai una domanda di approfondimento…',
			ask: 'Chiedi',
			asking: 'Invio della domanda…',
			askFailed: 'Richiesta non riuscita.',
			busyMinutes: (minutes) =>
				minutes === 1
					? 'Hai fatto molte domande di fila. Il Loremaster risponde di nuovo tra un minuto.'
					: `Hai fatto molte domande di fila. Il Loremaster risponde di nuovo tra ${minutes} minuti.`,
			busyHours: (hours) =>
				hours === 1
					? 'Hai fatto molte domande oggi. Il Loremaster risponde di nuovo tra un’ora.'
					: `Hai fatto molte domande oggi. Il Loremaster risponde di nuovo tra ${hours} ore.`,
			questionRequired: 'Serve una domanda.',
			methodNotAllowed: 'Invia una domanda con POST.',
			noLiveModel: 'Il Loremaster è spento: queste sono frasi del tuo canone, senza costi.',
			indexedBadge: 'indicizzata',
			rulesPageLabel: 'la tua pagina di regole',
			sourcesEmpty: 'Nessuna voce del tuo mondo in questa risposta.',
			deletedEntry: 'Questa voce è stata eliminata.',
			disclosure:
				'Ogni domanda e risposta resta conservata finché non elimini la conversazione. I giocatori non le vedono. ',
			emptyState: {
				heading: 'Chiedi al Loremaster',
				body: (universeName) => `Chiedi qualsiasi cosa ${withArticle('su', universeName)}.`,
				tryAsking: 'Prova a chiedere:'
			},
			hint: 'Chiedi qualcosa',
			hintMore: 'Chiedi ancora',
			searchHint: 'Cerca nel mondo',
			shorter: 'Più breve',
			deeper: 'Più a fondo',
			copy: 'Copia',
			copied: 'Copiato',
			slow: 'Ci vuole ancora un momento.',
			moreSources: (count) => (count === 1 ? 'Un’altra fonte' : `Altre ${count} fonti`),
			sourcesOutside: 'Fonti',
			openEntry: 'Apri la voce',
			openRules: 'Apri le regole',
			openPage: 'Apri la pagina',
			newEntry: 'Nuova voce',
			change: 'Modifica',
			open: 'Apri',
			acceptedNew: 'Accettata: ora è nel tuo mondo.',
			acceptedChange: 'Accettata: la voce è aggiornata.',
			rejected: 'Rifiutata.',
			onEntry: 'Su questa voce',
			onWorld: 'Sul tuo mondo',
			offline: 'Sei offline.',
			aiOff: 'Il Loremaster è spento.',
			noResults: 'Nessuna voce trovata.',
			sourcesNote: 'Dal tuo mondo',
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
				notice: 'La risposta è stata troncata. Chiedi il resto.',
				proposalsLost: (count) => {
					const n = numberFormat('it', { maximumFractionDigits: 0, useGrouping: 'always' }).format(
						count
					);
					const form = pluralRules('it').select(Math.round(count));
					return form === 'one'
						? 'Anche una proposta è stata troncata e non creata.'
						: `Anche ${n} proposte sono state troncate e non create.`;
				}
			},
			keep: {
				failed: 'Risposta non salvata.',
				historyLink: 'Conversazioni'
			},
			kept: {
				crumb: (universeName) => `Conversazioni · ${universeName}`,
				heading: 'Conversazioni',
				note: 'Restano finché non le elimini. Niente entra in una voce senza il tuo consenso, e i giocatori non le vedono.',
				empty: 'Ancora nessuna conversazione.',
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
				deleteConfirmPrompt: 'Eliminare per sempre questa conversazione?',
				deleteConfirmCancel: 'Annulla',
				deleteFailed: 'Non è stato possibile eliminare questa conversazione.',
				deleteNotFound: 'Questa conversazione non esiste più.'
			},
			talk: {
				conversations: 'Conversazioni',
				search: 'Cerca tra le conversazioni',
				none: 'Nessuna conversazione.',
				newConversation: 'Nuova conversazione',
				close: 'Chiudi',
				rename: 'Rinomina',
				actionsNamed: (name) => `Azioni per ${name}`,
				renameNamed: (name) => `Rinomina “${name}”`,
				delete: 'Elimina',
				deleteNamed: (name) => `Elimina “${name}”`,
				deleted: 'Conversazione eliminata.',
				notDeleted: 'Non eliminata: controlla la connessione.',
				renamed: 'Nome cambiato.',
				today: 'oggi',
				yesterday: 'ieri'
			}
		},

		settings: {
			heading: 'Impostazioni',
			sections: {
				general: 'Generale',
				loremaster: 'Loremaster',
				assistants: 'Assistenti collegati',
				media: 'Immagini e suoni',
				export: 'Esporta',
				delete: 'Elimina il mondo'
			},
			assistants: {
				description: 'Usa Claude, ChatGPT o un altro assistente sul tuo mondo.',
				writingStopped:
					'Il Loremaster è spento: gli assistenti leggono il mondo ma non possono proporre.',
				resumeWriting: 'Riaccendilo in Loremaster',
				switchLabel: (universeName) => `Assistenti ${withArticle('su', universeName)}`,
				on: 'Accesi. Solo chi possiede questo mondo può collegarne uno.',
				off: 'Spenti. Ogni chiamata su questo mondo è rifiutata, anche dagli assistenti già collegati.',
				turnOn: 'Accendi',
				turnOff: 'Spegni',
				ownerOnly: 'Solo chi possiede questo mondo può gestire gli assistenti collegati.',
				guideLink: 'Come collegare Claude o ChatGPT',
				addressLabel: 'Indirizzo da dare all’assistente',
				addressHint: 'Qui accedi e scegli mondi e permessi.',
				copy: 'Copia',
				copied: 'Copiato',
				connectedHeading: 'Chi è collegato',
				refusedWhileOff: 'Spenti: ogni loro chiamata è rifiutata.',
				none: 'Nessun assistente è collegato a questo mondo.',
				noneWhileOff: 'Nessun assistente collegato. Prima accendi gli assistenti.',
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
				revokeTitle: (client) => `Revocare ${client}?`,
				revokeNamed: (client) => `Revoca ${client}`,
				revokeConfirm: (client, universeName) =>
					`Dalla prossima chiamata ${client} non raggiunge più ${universeName}. Per riaverlo va ricollegato.`,
				records: (calls, proposals) =>
					`Di ogni chiamata restano strumento, mondo, ora, durata ed esito, non il testo. Un collegamento può fare ${calls} richieste e ${proposals} proposte al minuto.`,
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
				assistantsStopped: 'Gli assistenti sono spenti: ogni chiamata su questo mondo è rifiutata.',
				manageAssistants: 'Assistenti collegati',
				worldLabel: 'Nome del mondo',
				rename: 'Rinomina',
				nameRequired: 'Dai un nome al mondo.',
				ownerOnly: 'Solo il proprietario può rinominare questo mondo.',
				address: (path) => `L’indirizzo ${path} e il link dei giocatori non cambiano.`,
				contents: (entries, media) =>
					`${entries} ${entries === 1 ? 'voce' : 'voci'}, ${media} ${media === 1 ? 'immagine o suono' : 'immagini e suoni'}`,
				typeLabel: 'Tipo di mondo',
				homebrew: 'Originale',
				derived: (base) => (base ? `Costruito su ${base}` : 'Costruito su un mondo di base'),
				derivedHint: 'Il tuo canone prevale su quello del mondo di base.',
				entryLanguageLabel: 'Lingua delle voci',
				entryLanguage: 'Rilevata voce per voce, al salvataggio',
				entryLanguageHint: 'Canonry non traduce le tue voci.',
				translatedLink: 'Cosa viene tradotto',
				interfaceLabel: 'Lingua dell’interfaccia',
				interfaceHint: 'È del tuo account, uguale in tutti i mondi.',
				changeLanguage: 'Cambia lingua',
				themeLabel: 'Tema',
				themeValue: 'Chiaro, scuro o come il dispositivo',
				openAppearance: 'Apri Aspetto',
				noVoice: 'Il Loremaster non ha ancora un tono.',
				chooseVoice: 'Scegli il tono',
				noStyle: 'Nessuno stile per le immagini.',
				chooseStyle: 'Scegli lo stile'
			},
			sounds: {
				heading: 'Suoni',
				text: 'I suoni si creano e si ascoltano al tavolo, luogo per luogo. Il pulsante indica il costo.',
				openTable: 'Apri il tavolo'
			},
			export: {
				allWorlds: 'Tutti i tuoi mondi',
				download: (universeName) => `Scarica ${universeName}`
			},
			deletion: {
				intro: 'Non si può annullare. Il tuo account e gli altri mondi restano.',
				goes: (universeName) => `Eliminati con ${universeName}:`,
				entries: (count) => `${count} ${count === 1 ? 'voce' : 'voci'}, con la cronologia`,
				proposals: (count) =>
					`${count} ${count === 1 ? 'proposta ancora' : 'proposte ancora'} da decidere`,
				media: (count) => `${count} ${count === 1 ? 'immagine o suono' : 'immagini e suoni'}`,
				conversations: (count) =>
					`${count} ${count === 1 ? 'risposta conservata' : 'risposte conservate'} del Loremaster`,
				players: (path) => `Le pagine dei giocatori a ${path}`,
				rules: (count) => `${count} ${count === 1 ? 'pagina di regole' : 'pagine di regole'}`,
				deleted: (name) => `Hai eliminato ${name}`,
				imports: 'Le importazioni in corso (fermate) e i file caricati',
				copyFirst: 'Prima tienine una copia.',
				exportLink: 'Esporta',
				confirmLabel: (universeName) => `Scrivi ${universeName} per confermare`,
				button: (universeName) => `Elimina ${universeName}`,
				deleting: 'Eliminazione…',
				mismatch: (universeName) => `Scrivi il nome del mondo, ${universeName}, esattamente.`,
				ownerOnly: 'Solo l’account che possiede questo mondo può eliminarlo.',
				derived: (names) => `Non si può eliminare: su questo mondo si basano ${names}.`
			},
			unsetMark: 'Da fare',
			aiToggle: {
				heading: 'Loremaster',
				description:
					'Serve per proposte (anche degli assistenti), risposte, immagini e preparazione. Da spento, la ricerca resta gratis.',
				stopWriting: 'Spegni il Loremaster',
				resumeWriting: 'Accendi il Loremaster',
				offNotice: (universeName) =>
					`Il Loremaster è spento ${withArticle('in', universeName)}. Ricerca e suggerimenti di menzione restano gratis.`,
				waiting: (entries) =>
					`${entries === 1 ? '1 voce non è ancora stata letta' : `${entries} voci non sono ancora state lette`}. Quando lo accendi ${entries === 1 ? 'viene letta' : 'vengono lette'}; ogni 40 frasi di una voce costano`
			},
			propagationCap: {
				heading: 'Voci per salvataggio',
				description: (ownTextKeys) =>
					`Voci proposte a ogni salvataggio. Ogni bozza si paga${ownTextKeys ? ', salvo con la tua chiave' : ''}:`,
				capLabel: 'Limite',
				noLimitLabel: 'Nessun limite',
				save: 'Salva',
				capNotice: (cap) => {
					const form = pluralRules('it').select(cap);
					return {
						prefix: 'Un salvataggio propone al massimo ',
						suffix: form === 'one' ? ' voce.' : ' voci.'
					};
				},
				noLimitNotice:
					'Può essere proposta ogni voce collegata. Le bozze si pagano solo quando confermi, e mai con la tua chiave.',
				invalidCapError: 'Inserisci un numero maggiore o uguale a 1, oppure disattiva il limite.'
			},
			imageStyle: {
				heading: 'Stile delle immagini',
				description: (universeName) => `Vale per le immagini ${withArticle('in', universeName)}.`,
				none: 'Nessuno stile',
				noneDescription: 'Ogni immagine parte solo dalla voce.',
				selectedLabel: 'Selezionato',
				previous: 'Il tuo stile di prima',
				previousDescription: 'Resta finché non ne scegli un altro.',
				examples: (style) => `Esempi: ${style}`,
				pickError: 'Stile non impostato. Riprova.'
			},
			narration: {
				heading: 'Tono del Loremaster',
				description: (universeName) =>
					`Come il Loremaster formula risposte e bozze ${withArticle('in', universeName)}.`,
				pickerLegend: 'Scegli un tono',
				selectedLabel: 'Selezionato',
				customCard: {
					label: 'Tono personalizzato',
					hint: 'Dai un nome e descrivi come deve parlare.'
				},
				nameLabel: 'Nome',
				promptClauseLabel: 'Come deve parlare',
				save: 'Salva',
				nameRequiredError: 'Dai un nome al tono.',
				promptClauseRequiredError: 'Descrivi come deve parlare con questo tono.',
				pickError: 'Tono non impostato. Riprova.'
			},
			loremasterConversations: {
				text: (provider, search, reranker, mayKeep, ownTextKeys) =>
					`Domande e risposte restano qui finché non le elimini, e i giocatori non le vedono. La domanda, i turni precedenti e i passi trovati, anche quelli nascosti, vanno tramite Vercel a ${provider ?? 'chi fornisce il modello'}, che risponde. Per cercare, ${search} indicizza il testo e ${reranker} mette in ordine i risultati. A tutti chiediamo di non usarli per addestrare modelli${
						mayKeep.length === 0
							? ' e di non conservarli.'
							: ` e di non conservarli, tranne a ${mayKeep.join(' e a ')}, a cui non si può chiedere di cancellarli.`
					}${ownTextKeys ? ' Con una tua chiave decide il tuo accordo con quel provider.' : ''}`,
				link: 'Leggi la pagina privacy'
			},
			bringIn: {
				heading: 'Importa i tuoi appunti',
				description: (universeName) =>
					`Ciò che importi ${withArticle('in', universeName)} arriva come proposte.`
			},
			precedence: {
				heading: 'Precedenza',
				description: (universeName) =>
					`Il tuo canone prevale. Una pagina sorgente sostituita resta, ma non viene più usata ${withArticle('in', universeName)}.`,
				empty: 'Nessuna sostituzione ancora.',
				supersededBadge: 'sostituita',
				remove: 'Rimuovi',
				removed: 'Sostituzione rimossa',
				entryPlaceholder: 'Scegli una voce',
				baseSourcePlaceholder: 'Scegli una fonte',
				declareHeading: 'Dichiara una sostituzione',
				entryLabel: 'La tua voce',
				baseSourceLabel: 'Fonte di base',
				sourceUrlLabel: 'Url della pagina sorgente',
				noteLabel: 'Nota',
				optional: '(facoltativo)',
				submit: 'Sostituisci',
				onlyDerivedError: 'Solo un mondo derivato può sostituire una pagina sorgente.',
				pickEntryError: 'Scegli quale voce sostituisce la pagina.',
				pickSourceError: 'Scegli a quale fonte appartiene la pagina.',
				sourceUrlRequiredError: 'Alla pagina sorgente serve un url.',
				alreadySupersededError: 'Questa pagina è già stata sostituita.',
				missingIdError: 'Id della sostituzione mancante.'
			}
		},
		// LOR-1230: il catalogo dei tipi di voce, `/w/[universe]/kinds`, accanto a quello delle
		// relazioni.
		kinds: {
			close: 'Chiudi',
			title: 'Tipi di voce',
			description: (universeName) =>
				`I tipi di voce ${withArticle('di', universeName)}. Un tipo che aggiungi si comporta come quello sotto cui sta.`,
			shippedHeading: 'Tipi di serie',
			shippedDescription: 'Ogni mondo ha questi sei. Non si possono modificare.',
			ownHeading: 'I tipi di questo mondo',
			ownDescription: 'Per esempio una taverna sotto luogo, una divinità sotto personaggio.',
			emptyOwn: 'Ancora nessun tipo tuo.',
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
				trigger: 'Nuovo tipo di voce',
				dialogTitle: 'Nuovo tipo di voce',
				dialogDescription: 'Le sue voci si comportano come il tipo sotto cui sta.',
				labelField: 'Nome',
				parentField: 'Sta sotto',
				translationsHeading: 'In altre lingue',
				translationsHint: 'Una lingua vuota mostra il nome qui sopra.',
				submit: 'Aggiungi',
				labelRequiredError: 'Dai un nome al tipo.',
				parentRequiredError: 'Scegli il tipo sotto cui sta.',
				conflictError: 'Questo mondo ha già un tipo con quel nome.',
				shippedKeyError: 'Quel nome è già uno dei tipi forniti da Canonry.',
				unknownParentError: 'Il tipo sotto cui dovrebbe stare non esiste in questo mondo.',
				done: (name) => `Tipo di voce “${name}” aggiunto`
			},
			edit: {
				trigger: 'Modifica',
				dialogTitle: (label) => `Modifica ${label}`,
				dialogDescription: 'Le voci restano dello stesso tipo.',
				labelField: 'Nome',
				translationsHeading: 'In altre lingue',
				translationsHint: 'Una lingua vuota mostra il nome qui sopra.',
				submit: 'Salva',
				labelRequiredError: 'Dai un nome al tipo.',
				conflictError: 'Questo mondo ha già un tipo con quel nome.',
				notOwnedError: 'Questo tipo non appartiene a questo mondo.',
				done: 'Tipo salvato'
			},
			remove: {
				heading: 'Elimina questo tipo',
				description: 'Non si può annullare.',
				blockedDescription: (entries, kinds, relationTypes, proposals) => {
					const parts: string[] = [];
					if (entries > 0) parts.push(`${entries} ${entries === 1 ? 'voce' : 'voci'}`);
					if (kinds > 0) parts.push(`${kinds} ${kinds === 1 ? 'tipo' : 'tipi'} sotto di esso`);
					if (relationTypes > 0) {
						parts.push(
							`${relationTypes} ${relationTypes === 1 ? 'tipo di legame' : 'tipi di legame'}`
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
					`Ancora in uso: ${entries} voci, ${kinds} tipi sotto di esso, ${relationTypes} tipi di legame, ${proposals} proposte in sospeso.`,
				notOwnedError: 'Questo tipo non appartiene a questo mondo.',
				confirmTitle: (name) => `Eliminare ${name}?`,
				done: (name) => `Hai eliminato ${name}`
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
				`I tipi di legame ${withArticle('di', universeName)}. I tuoi puoi rinominarli, ampliarli, tradurli o unirli.`,
			shippedHeading: 'Catalogo di serie',
			shippedDescription: 'Ogni mondo ha questi. Non si possono modificare.',
			ownHeading: 'I tipi di questo mondo',
			ownDescription: 'Aggiunti da te o con una proposta di importazione accettata.',
			emptyOwn: 'Ancora nessun tipo di legame tuo.',
			anyEntry: 'qualsiasi voce',
			anySummary: (inverseLabel, cardinality) =>
				`Inversa “${inverseLabel}”. Collega qualsiasi voce${cardinality ? `, ${cardinality}` : ''}.`,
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
				actions: 'Azioni',
				more: (label) => `Altre azioni per ${label}`
			},
			rename: {
				trigger: 'Modifica',
				dialogTitle: (label) => `Modifica "${label}"`,
				labelField: 'Etichetta',
				inverseLabelField: 'Etichetta inversa',
				submit: 'Salva',
				labelRequiredError: "L'etichetta non può essere vuota.",
				inverseLabelRequiredError: "L'etichetta inversa non può essere vuota.",
				conflictError: 'Questo mondo ha già un tipo con quell’etichetta.',
				notOwnedError: 'Puoi rinominare solo un tipo creato in questo mondo.'
			},
			widen: {
				trigger: 'Amplia',
				dialogTitle: (label) => `Amplia "${label}"`,
				dialogDescription:
					'Aggiungi i tipi di voce che il legame può collegare. Poi non si possono togliere.',
				fromHeading: 'Da',
				toHeading: 'A',
				currentlyAdmits: 'Ammette già',
				addOption: (typeLabel) => `Aggiungi ${typeLabel}`,
				submit: 'Amplia',
				noChangeError: 'Seleziona almeno un tipo da aggiungere.',
				notOwnedError: 'Puoi ampliare solo un tipo creato in questo mondo.',
				literalRangeError:
					'Un tipo di legame che contiene un valore non ha un codominio da ampliare.'
			},
			fork: {
				trigger: 'Aggiungi la tua versione',
				dialogTitle: (label) => `La tua versione di "${label}"`,
				dialogDescription:
					'I tipi di serie non si modificano, quindi questo mondo ne riceve una copia. Il legame aspetta ancora che tu lo accetti.',
				fromHeading: 'Da',
				toHeading: 'A',
				shippedAdmits: 'Il tipo di serie collega',
				addOption: (typeLabel) => `Aggiungi ${typeLabel}`,
				submit: 'Aggiungi la mia versione',
				noChangeError: 'Seleziona almeno un tipo da aggiungere.',
				notShippedError: 'Questo tipo è già di questo mondo: amplialo.',
				conflictError: 'Questo mondo ha già la sua versione. Amplia quella.',
				createdNotice: (label) =>
					`Ora questo mondo ha il suo "${label}". Torna alla revisione dell’importazione e accetta il legame.`
			},
			translate: {
				heading: 'In altre lingue',
				dialogDescription: 'Una lingua vuota mostra l’etichetta come l’hai scritta.',
				labelField: 'Etichetta',
				inverseLabelField: 'Etichetta inversa',
				incompletePairError:
					'Compila entrambi i campi per una lingua, oppure lasciali entrambi vuoti.'
			},
			merge: {
				trigger: 'Unisci',
				dialogTitle: 'Unisci due tipi di legame',
				dialogDescription: 'I legami del primo tipo passano al secondo e il primo viene rimosso.',
				fromLabel: 'Unisci questo tipo',
				intoLabel: 'In questo tipo',
				pickFromPlaceholder: 'Scegli un tuo tipo',
				pickIntoPlaceholder: 'Scegli il tipo in cui unirlo',
				countWarning: (count, fromLabel, intoLabel) => {
					const form = pluralRules('it').select(count);
					const uses = form === 'one' ? 'legame usa' : 'legami usano';
					const moves = form === 'one' ? 'lo sposta' : 'li sposta';
					return `${count} ${uses} "${fromLabel}". L’unione ${moves} su "${intoLabel}" e rimuove "${fromLabel}".`;
				},
				countWarningZero: (fromLabel, intoLabel) =>
					`"${fromLabel}" non ha legami. L’unione lo rimuove e lascia "${intoLabel}" com’è.`,
				sameTypeError: 'Scegli due tipi diversi.',
				notOwnedError: 'Puoi unire e rimuovere solo un tipo creato in questo mondo.',
				notAdmittedError: (count, intoLabel) =>
					`${count} ${count === 1 ? 'legame collega voci che "' + intoLabel + '" non ammette' : 'legami collegano voci che "' + intoLabel + '" non ammette'}. Amplia prima "${intoLabel}". Non è stato spostato nulla.`,
				submit: 'Unisci',
				movedToast: (count, intoLabel) => {
					if (count === 0) return `Unito in "${intoLabel}".`;
					const suffix = count === 1 ? 'o' : 'i';
					const noun = count === 1 ? 'legame' : 'legami';
					return `Spostat${suffix} ${count} ${noun} in "${intoLabel}".`;
				}
			},
			remove: {
				trigger: 'Elimina',
				title: (name) => `Eliminare ${name}?`,
				body: 'Nessun legame lo usa. Non si può annullare.',
				submit: 'Elimina il tipo',
				done: (name) => `Hai eliminato ${name}`,
				inUseError:
					'Un legame ritirato o una proposta in attesa lo nomina ancora: uniscilo a un altro tipo.',
				notOwnedError: 'Puoi eliminare solo un tipo creato in questo mondo.'
			},
			predicate: {
				newTrigger: 'Nuovo tipo di legame',
				traitsColumn: 'Caratteristiche',
				traitsLabel: (label) => `Caratteristiche di ${label}`,
				noTraits: 'Nessuna',
				flag: {
					symmetric: {
						label: 'Vale in entrambi i versi',
						hint: 'Se A è legato a B, B è legato ad A allo stesso modo.'
					},
					transitive: {
						label: 'Si concatena',
						hint: 'Se A è legato a B e B a C, allora A è legato a C.'
					},
					functional: {
						label: 'Uno solo alla volta',
						hint: 'Un soggetto ha un solo valore alla volta.'
					},
					temporal: {
						label: 'Vale per un periodo',
						hint: 'Vale da una sessione a un’altra.'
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
				dialogTitle: 'Nuovo tipo di legame',
				dialogDescription: 'Come si legge tra due voci, nei due versi.',
				labelPlaceholder: 'es. serve',
				inverseLabelPlaceholder: 'es. è servito da',
				advanced: 'Avanzate',
				done: (label) => `Tipo di legame "${label}" aggiunto`,
				labelField: 'Si legge',
				inverseLabelField: 'Al contrario',
				inverseLabelSameHint:
					'Un tipo simmetrico si legge uguale nei due sensi e tiene la sua etichetta.',
				cardinalityField: 'Quanti',
				objectHeading: 'A cosa punta',
				objectEntity: 'Un\u2019altra voce',
				objectLiteral: 'Un valore (come uno stato o un titolo)',
				valueTypeField: 'Tipo di valore',
				domainHeading: 'Da quali tipi',
				domainHint: 'Un tipo include quelli sotto di sé: un luogo include una taverna.',
				rangeHeading: 'A quali tipi',
				rangeHint: 'Stessa regola.',
				rangeLiteralNone: 'Un valore non punta a nessun tipo.',
				traitsHeading: 'Caratteristiche',
				inverseField: 'Tipo di legame inverso',
				inverseNone: "Nessuno, l'etichetta inversa è solo una formulazione",
				inverseSymmetricNote: 'Un tipo simmetrico è il proprio inverso.',
				submit: 'Aggiungi',
				violation: {
					domainEmpty: 'Scegli almeno un tipo a cui si applica.',
					rangeEmpty: 'Scegli almeno un tipo a cui può puntare.',
					unknownKind: 'Un tipo scelto non esiste in questo mondo.',
					literalNeedsValueType: 'Scegli il tipo di valore.',
					entityHasValueType: 'Un tipo di legame che punta a una voce non ha un tipo di valore.',
					literalHasRange: 'Un valore non punta a nessun tipo.',
					literalCardinality: 'Un valore è di un soggetto o di più soggetti.',
					literalSymmetric: 'Un valore non può essere simmetrico.',
					literalTransitive: 'Un valore non può essere transitivo.',
					literalInverse: 'Un valore non ha un inverso.',
					symmetricInverseOther: 'Un tipo simmetrico è il proprio inverso.',
					symmetricCardinality: 'Un tipo di legame simmetrico è uno a uno o molti a molti.',
					symmetricEnds: 'Un tipo di legame simmetrico ha gli stessi tipi ai due capi.',
					functionalCardinality: 'Un tipo di legame funzionale è uno a uno o molti a uno.',
					transitiveEnds:
						'Per concatenarsi serve un tipo presente sia alla partenza sia all’arrivo.',
					inverseEnds: 'L’inverso scambia partenza e arrivo.',
					inverseCardinality: 'Un inverso inverte la cardinalità: uno a molti diventa molti a uno.'
				},
				labelRequiredError: "L'etichetta non può essere vuota.",
				inverseLabelRequiredError: "L'etichetta inversa non può essere vuota.",
				conflictError: 'Questo mondo ha già un tipo con quell’etichetta.',
				pendingError: 'Un tipo con quell’etichetta è già proposto.',
				inverseUnavailableError:
					'L’inverso deve essere un tipo di questo mondo, puntare a una voce e non avere già un inverso.',
				notAllowedError: 'Questa combinazione di caratteristiche non è ammessa.'
			}
		},
		players: {
			heading: 'Giocatori',
			olderHeading: 'Voci cambiate dopo la rivelazione',
			wikiLinkLabel: 'La wiki dei giocatori',
			openWikiLink: 'Apri la wiki dei giocatori',
			// Issue #791: nome accessibile della pillola dell'indirizzo, dato che l'etichetta
			// visibile è il testo dell'indirizzo stesso.
			copyAddressLabel: (address) => `Copia l'indirizzo della wiki, ${address}`,
			addressCopiedLabel: 'Indirizzo copiato',
			whoCanRead: 'Chiunque abbia l’indirizzo può leggerla.',
			firstSeenHeading: 'La prima cosa che vedono',
			firstSeenEmpty: 'Un diario ancora vuoto.',
			revealedHeading: 'Rivelato',
			openInWiki: (entityName) => `Apri ${entityName} nella wiki dei giocatori`,
			revealedEmpty: 'Ancora niente di rivelato.',
			revealedEmptyAction: 'Apri il tavolo',
			kindLabel: { entity: 'Voce', fact: 'Fatto', relation: 'Legame' },
			sessionUnknown: 'una sessione non tracciata',
			hiddenHeading: 'Ancora nascosto',
			hiddenEmpty: 'Ogni voce ha la sua pagina sulla wiki.',
			noEntries: 'Ancora nessuna voce da rivelare.',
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
			browserTitle: 'Modelli',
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
				import: 'Importazione - lettura dei documenti importati',
				transcription: 'Trascrizione - la sessione registrata, messa per iscritto'
			},
			saved: 'Salvato. Ha effetto immediatamente.',
			indexingIntroPre:
				'Cambiare lo scopo embedding sostituisce la collezione che tutto il prodotto legge, e il worker se ne accorge da solo: da quel momento ogni mondo ha in sospeso un recupero. Con quale frequenza rinunciano, e quanta parte torna a posto senza che nessuno chieda nulla, sta in',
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
			browserTitle: 'Metriche',
			heading: 'Metriche',
			intro:
				'I due numeri che decidono se il copilota funziona, più i tre che dicono se il resto del prodotto funziona. Solo per lo staff, e volutamente non mostrati al GM - un GM che ottimizza il proprio tasso di accettazione è un incentivo strano per entrambe le parti del rapporto.',
			table: {
				produced: 'Prodotte',
				accepted: 'Accettate',
				rejected: 'Respinte',
				rate: 'Tasso',
				universe: 'Mondo',
				noDataYet: 'nessun dato ancora'
			},
			noUniversesYet: 'Nessun mondo ancora.',
			accept: {
				heading: 'Tasso di accettazione',
				intro: (windowDays) =>
					`<code class="text-meta">proposal.outcome</code>, \`superseded\` e \`pending\` esclusi dal denominatore - calcolato dalla funzione <code class="text-meta">acceptRate</code> di <code class="text-meta">@canonry/eval</code>, la stessa che valuta il corpus di propagazione per le modifiche a prompt e modello. Finestra: ultimi ${windowDays} giorni.`,
				noProposalsYet: 'Ancora nessuna proposta.',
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
					"Dall'inizio di un import alla sua prima proposta accettata, per mondo, come distribuzione: un singolo valore anomalo e lento è di per sé un rischio di churn, e una media nasconderebbe esattamente quell'anomalia.",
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
					"Voci aggiornate dopo una sessione rispetto a quelle create in preparazione, per mondo - la metrica che dice se l'entropia del canone è stata davvero risolta o se questo è solo un altro posto dove annotarla.",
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
				noFlagsYet: 'Ancora nessuna segnalazione.'
			}
		},

		pricing: {
			browserTitle: 'Prezzi delle operazioni',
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
			browserTitle: 'Recuperi di indicizzazione',
			title: 'Recuperi di indicizzazione',
			intro1:
				'Un mondo le cui voci non hanno un punto nella propria collezione ha in sospeso un recupero: il worker elenca ciò che manca e programma un lavoro di sola indicizzazione per ogni voce. Tre situazioni lo richiedono: voci salvate mentre <code class="text-meta">model_config</code> non aveva una riga <b class="text-ink">embedding</b> attiva, la sostituzione di quella riga, e un recupero che ha rinunciato e a cui la scansione offre un altro tentativo.',
			intro2:
				"Un recupero che non riduce l'arretrato rinuncia dopo qualche passaggio, poi la scansione offre a quel mondo un altro tentativo a un intervallo che raddoppia ogni volta, da un'ora fino a una settimana: qui nulla aspetta che qualcuno prema un pulsante. Un nuovo tentativo serve solo dopo che qualcuno ha risolto la causa: fino a quel momento rinuncia di nuovo, ogni volta più tardi. Questa pagina mostra ciò che il meccanismo ha registrato su di sé, mai che l'indice di un mondo corrisponda al suo canone.",
			noneYet:
				"Nessun recupero registrato. Un mondo compare qui la prima volta che il worker trova sue voci senza punto nell'indice, cosa che in un'installazione con un modello di embedding sempre configurato può non succedere mai.",
			now: {
				heading: 'In questo momento',
				universesGivenUp: 'Mondi che hanno rinunciato',
				entriesMissing: "Voci senza punto nell'indice",
				entriesMissingNote:
					'Questa cifra è quella che ciascuno di quei mondi ha registrato nel momento in cui ha rinunciato, non una nuova lettura della collezione. Cambia al recupero successivo, non quando una voce viene indicizzata.',
				inFlight: 'Recuperi in coda o in corso',
				universesEver: 'Mondi che ne hanno avuto uno'
			},
			frequency: {
				heading: 'Con quale frequenza succede',
				intro:
					"La domanda per cui questa pagina esiste. Una finestra conta un recupero dove è finito e un nuovo tentativo dove è stato offerto, quindi l'ultima colonna è la parte dei problemi che si è risolta da sola.",
				window: 'Periodo',
				windowLabel: (days) => `Ultimi ${days} giorni`,
				allTime: 'Da sempre',
				deadLetters: 'Hanno rinunciato',
				universesAffected: 'Mondi coinvolti',
				retries: 'Tentativi offerti',
				recoveries: 'Risolti da soli'
			},
			byUniverse: {
				heading: 'Per mondo',
				intro:
					'Una riga per ogni mondo che ha avuto un recupero in sospeso, con lo stato del più recente. Un mondo che ha rinunciato compare in cima.',
				universe: 'Mondo',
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
			browserTitle: 'Guide',
			title: 'Guide',
			importTitle: 'Importare i tuoi appunti',
			importText: 'Cosa esportare da ogni strumento.',
			assistantsTitle: 'Collegare un assistente',
			assistantsText:
				'Usa Claude o ChatGPT su un mondo che possiedi: i passi, i permessi, come fermarlo.',
			languagesTitle: 'Lingue',
			languagesText: 'Cosa traduce Canonry, e cosa resta nella lingua in cui l\u2019hai scritto.',
			privacyTitle: 'Privacy',
			privacyText: 'Chi legge i testi della tua campagna e cosa è pubblico.'
		},
		importIndex: {
			title: "Guide all'importazione",
			intro:
				'Canonry riconosce ciò che carichi e ti chiede conferma. Qui trovi cosa esportare da ogni strumento e cosa viene letto.',
			sourcesHeading: 'Fonti'
		},
		importGuide: {
			browserTitle: (guideLabel) => `Guida all'importazione da ${guideLabel}`
		},
		privacy: {
			title: 'Dove vanno le parole della tua campagna'
		}
	},
	recording: {
		label: 'Registrazione',
		start: 'Registra',
		live: 'Registro',
		paused: 'In pausa',
		consentBand: 'Qualcuno ha risposto',
		resume: 'Riprendi',
		pause: 'Pausa',
		mark: 'Segna',
		marked: 'Segnato',
		more: 'Altro sulla registrazione',
		joined: 'È arrivato qualcuno',
		finish: 'Termina la registrazione',
		discard: 'Scarta la registrazione',
		discardTitle: 'Scartare la registrazione?',
		discardBody: 'L’audio registrato finora viene cancellato.',
		ending: 'Invio le ultime parti',
		silent: (seconds) => `Nessun suono da ${seconds} s`,
		nothingHeard: 'Nessun suono',
		silentHint: 'Controlla il microfono.',
		muted: 'Microfono occupato',
		mutedHint: 'Il sistema ha preso il microfono. Torna su questa pagina.',
		unplugged: 'Microfono scollegato',
		permission: 'Microfono bloccato',
		permissionHint: 'Consenti il microfono accanto all’indirizzo.',
		retry: 'Riprova',
		storage: 'Memoria piena: libera spazio',
		offline: (minutes) => `Senza rete: ${minutes} min salvati qui`,
		signedOut: 'Accedi di nuovo',
		slept: (minutes) => `Buco di ${minutes} min`,
		switched: 'Microfono cambiato',
		callEnded: 'La chiamata non si sente',
		shareAgain: 'Condividi di nuovo la chiamata',
		closed: 'Chiusa dal server',
		taken: 'Sta registrando un altro dispositivo',
		asleep: 'Tieni acceso il computer',
		battery: (percent) => `Batteria al ${percent}%`,
		phone: 'Il telefono deve restare acceso, con Canonry aperto.',
		dismiss: 'Chiudi',
		left: 'Registrazione aperta',
		otherTab: 'Sta registrando un’altra scheda',
		goOn: 'Continua',
		endLeft: 'Termina e invia',
		elsewhere: 'Sta registrando un altro dispositivo',
		takeOver: 'Continua qui',
		endElsewhere: 'Termina',
		endElsewhereTitle: 'Terminare la registrazione?',
		endElsewhereBody: 'L’audio che l’altro dispositivo non ha ancora inviato si perde.',
		discarding: 'Si scarta al ritorno della rete',
		unsent: (minutes) => `${minutes} min non inviati`,
		unsentWhy: {
			signedOut: 'Accedi di nuovo per inviarli.',
			aiOff: 'L’IA è spenta in questo mondo.',
			full: 'Il server non ha posto per altro audio.',
			damaged: 'Arrivano danneggiati.',
			server: 'Il server non riesce a riceverli.',
			off: 'La registrazione è spenta.'
		},
		sendAgain: 'Riprova a inviare',
		signIn: 'Accedi',
		deleteUnsent: 'Elimina l’audio non inviato',
		deleteUnsentTitle: 'Eliminare l’audio non inviato?',
		deleteUnsentBody: 'È solo su questo dispositivo: eliminandolo si perde.',
		sign: (state, time) => `${state}, ${time}`,
		backToDesk: 'Vai al tavolo',
		leaveTitle: 'Una registrazione non è ancora inviata',
		leaveBody: 'Uscendo, l’audio rimasto su questo dispositivo viene cancellato.',
		leaveSend: 'Invia ed esci',
		leaveDelete: 'Elimina ed esci',
		leaveCancel: 'Annulla',
		leaveFailed: 'Invio incompleto. Controlla la rete e riprova.',
		recapReady: 'Il riassunto è pronto',
		recapNames: 'Indica chi parla',
		recapWriting: 'Riassunto in preparazione',
		recapFailed: 'Il riassunto non è riuscito',
		open: 'Apri',
		failed: 'Operazione non riuscita. Riprova.',
		sheet: {
			title: 'Registra la sessione',
			how: 'Come registri?',
			room: 'Attorno al tavolo',
			roomHint: 'Il microfono di questo dispositivo',
			call: 'Una chiamata nel browser',
			callHint: 'La scheda della chiamata e il tuo microfono',
			file: 'Un file già registrato',
			fileHint: 'Audio, tracce Craig o trascrizione',
			microphone: 'Microfono',
			defaultMicrophone: 'Quello predefinito',
			speak: 'Parla per provare il microfono. L’audio resta qui finché non inizi.',
			heardAll: (names) => `Hanno risposto tutti quelli che si sentiranno: ${names}.`,
			earlier: (time, names) => `Risposte delle ${time}: ${names}.`,
			useEarlier: 'Usa queste risposte',
			askAgainAll: 'Chiedi di nuovo',
			shareTab: 'Scegli la scheda della chiamata',
			sharedTab: 'L’audio della scheda arriva.',
			noTabAudio: 'Senza audio: scegli la scheda e attiva Condividi audio.',
			chooseFile: 'Scegli il file',
			perHour: 'per ora iniziata',
			priceWhat: 'Trascrizione e riassunto, per ogni ora iniziata',
			next: 'Avanti',
			back: 'Indietro',
			micRefused: 'Il browser blocca il microfono. Consentilo accanto all’indirizzo.',
			micNone: 'Nessun microfono trovato.',
			who: 'Chi è al tavolo',
			whoFile: 'Chi parla nel file',
			scan: 'Ognuno inquadra il codice e risponde dal suo telefono.',
			qr: 'Codice per rispondere dal telefono',
			copyLink: 'Copia il link',
			copied: 'Link copiato',
			aloud: 'Leggi ad alta voce',
			speaker: 'Chi parla',
			noPhone: 'Chi non ha il telefono',
			name: 'Nome',
			saidYes: 'Ha detto sì',
			saidNo: 'Ha detto no',
			yes: 'ha detto sì',
			no: 'ha detto no',
			nobody: 'Ancora nessuna risposta.',
			askAgain: 'da richiedere',
			refused: (name) => `${name} ha detto no: la sessione non si registra.`,
			removeAnswer: 'Non è al tavolo: togli la risposta',
			giveUp: 'Non registrare',
			go: 'Inizia a registrare',
			upload: 'Carica il file',
			uploading: (percent) => `Carico: ${percent}%`,
			close: 'Chiudi',
			wrongFile: 'Scegli un audio, uno zip di Craig o una trascrizione TXT, VTT, SRT o DOCX.'
		},
		recap: {
			title: 'La sessione',
			meta: (duration, people) => `${duration} · ${people} ${people === 1 ? 'persona' : 'persone'}`,
			duration: (hours, minutes) => (hours ? `${hours} h ${minutes} min` : `${minutes} min`),
			toPlayers: 'Per i giocatori',
			open: 'La registrazione è ancora aperta.',
			openDesk: 'Vai al tavolo',
			writing: 'Riassunto in preparazione',
			writingEta: (minutes) => `Circa ${minutes} min.`,
			leave: 'Puoi chiudere la pagina: il riassunto resta qui.',
			sending: 'Il dispositivo sta ancora inviando l’audio.',
			waitingDevice: 'Il dispositivo ha smesso di inviare. L’audio si cancella dopo 7 giorni.',
			writeNow: 'Scrivi con l’audio arrivato',
			failed: 'Il riassunto non è riuscito',
			retry: 'Riprova',
			nothing: 'Non si è sentito niente.',
			expired: 'L’audio non è stato trascritto in tempo ed è cancellato.',
			discarded: 'La registrazione è stata scartata.',
			names: 'Chi parla?',
			voice: (n) => `Voce ${n}`,
			who: 'Chi è?',
			whoOf: (name) => `Quale voce è di ${name}?`,
			namesDone: 'Scrivi il riassunto',
			namesSkip: 'Scrivilo senza nomi',
			noWords: 'Nessuna',
			confirm: 'Conferma',
			heldRefused: (name) => `${name} ha detto no. Non si trascrive finché non decidi.`,
			heldDelete: (name) => `${name} chiede di cancellare la sessione.`,
			heldChanged: 'I modelli sono cambiati dopo il sì. Richiedilo prima di inviare qualcosa.',
			agreedAgain: (name) => `${name} ha detto di nuovo sì`,
			evening: 'La sessione',
			recap: 'Riassunto',
			keep: 'Tieni il riassunto',
			correct: 'Correggi',
			save: 'Salva',
			cancel: 'Annulla',
			kept: 'Salvato nella voce della sessione',
			dropped: 'Riassunto scartato',
			undo: 'Annulla',
			more: 'Altro sul riassunto',
			oneSentenceEach: 'Una frase per riga.',
			note: 'La tua nota',
			mark: 'Momento segnato',
			gap: (minutes) => `${minutes} min non registrati`,
			pausedFor: (minutes) => `In pausa per ${minutes} min`,
			quotes: (time) => `Parole alle ${time}`,
			newEntry: (kind) => `Nuova voce: ${kind}`,
			change: (name) => `Cambia ${name}`,
			same: (name) => `È ${name}?`,
			isHim: 'Sì, è la stessa',
			another: 'È un’altra',
			nobody: 'Non è canone',
			accept: 'Accetta',
			reject: 'No',
			accepted: 'Nel mondo',
			rejected: 'Scartato',
			onlyYou: 'Solo tu',
			gmOnly: 'Solo per te',
			gmOnlyHint: 'I giocatori non l’hanno sentito.',
			learned: 'Cosa hanno scoperto i giocatori',
			learnedHint: 'Niente è rivelato finché non lo scegli.',
			revealFrom: (name) => `Rivela da ${name}`,
			players: 'Per i giocatori',
			playersHint: 'Leggeranno questo.',
			playersFirst: 'Prima tieni il riassunto.',
			playersHidden: 'Hai nascosto la sessione ai giocatori.',
			openEntry: 'Apri la voce',
			playersRead: 'I giocatori leggono già il riassunto.',
			plot: (count) =>
				count === 1
					? '1 frase che può svelare la trama resta fuori.'
					: `${count} frasi che possono svelare la trama restano fuori.`,
			chooseSentences: 'Scegli le frasi',
			publish: 'Pubblica per i giocatori',
			published: 'Ora i giocatori lo leggono.',
			publishChanged: 'La voce è cambiata. Rileggila prima di pubblicare.',
			deleteTranscript: 'Cancella la trascrizione',
			deleteTranscriptTitle: 'Cancellare la trascrizione?',
			deleteTranscriptBody:
				'Il testo trascritto si perde. Le frasi già citate nelle proposte restano.',
			deleteRecording: 'Cancella la registrazione',
			deleteRecordingTitle: 'Cancellare la registrazione?',
			deleteRecordingBody:
				'Audio, trascrizione e proposte in attesa vengono cancellati. Le proposte accettate restano.',
			keepQuotes: 'Tieni le frasi citate nelle voci accettate',
			delete: 'Cancella'
		}
	},
	errorPage: {
		code: (status) => `Errore ${status}`,
		notFoundHeading: 'Pagina non trovata',
		notFoundBody: 'La pagina non esiste.',
		serverErrorHeading: 'La pagina non si è caricata',
		serverErrorBody: 'Riprova oppure torna indietro.',
		requestTooLarge: 'Questa richiesta è troppo grande.',
		uploadStalled: 'Il caricamento si è interrotto. Riprova.',
		uploadBusy: 'È in arrivo un altro caricamento. Riprova tra un momento.',
		worldHomeAction: 'Vai alla home del mondo',
		entriesAction: 'Sfoglia le voci',
		allUniversesAction: 'Vai ai tuoi mondi',
		homeAction: 'Vai a Canonry',
		searchAction: 'Cerca',
		retryAction: 'Riprova'
	}
};
