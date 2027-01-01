/**
 * The terms of service of the product at app.canonry.io. They say only what the product does:
 * plans and credits follow `pricing.ts`, renewal, cancelling and changing plan follow the app's
 * billing page, deletion its account and world pages, backups the retention of
 * `scripts/deploy/backup-postgres.sh`, the purchase Stripe's "Sold through Link" terms. If one
 * of those changes, this changes with it, and so does `updated`.
 */
import { APP_PRIVACY_URL } from '#lib/app.ts';
import type { Locale } from '#lib/i18n.ts';

type Inline = string | { text: string; href: string };
export type TermsBlock = { p: Inline[] } | { items: string[] };
export type TermsSection = { id: string; heading: string; blocks: TermsBlock[] };

const SUPPORT: Inline = { text: 'support@canonry.io', href: 'mailto:support@canonry.io' };
const SOURCE = 'https://github.com/fiorelorenzo/canonry';
const LINK_TERMS = 'https://link.com/terms#sold-through-link-terms';
const LINK_SUPPORT = 'https://support.link.com/topics/sold-through-link';

const en = {
	title: 'Terms of service: Canonry',
	description:
		'The agreement between you and Rebase S.r.l. when you use Canonry: your texts, the AI, plans, withdrawal and how an account ends.',
	heading: 'Terms of service',
	updated: 'In force since 1 January 2027.',
	lead: 'These terms are the agreement between you and us when you use Canonry at app.canonry.io. You accept them when you create an account.',
	tocLabel: 'On this page',
	sections: [
		{
			id: 'who',
			heading: 'Who we are',
			blocks: [
				{
					p: [
						'Canonry is run by Rebase S.r.l., Via Podgora 11, 20122 Milano, Italy, VAT number and tax code 14971460960, REA MI-2819107. In these terms "we" is Rebase S.r.l. For anything about Canonry, users and public authorities can write to ',
						SUPPORT,
						', in Italian or in English.'
					]
				},
				{
					p: [
						'What happens to your personal data, and which companies receive the text you send to the AI, is on the ',
						{ text: 'privacy page', href: APP_PRIVACY_URL },
						'.'
					]
				}
			]
		},
		{
			id: 'account',
			heading: 'Your account',
			blocks: [
				{
					p: [
						'You must be at least 16 to have an account, and an adult to buy a paid plan. Give an email address you can read, keep your password to yourself, and tell us if you think somebody else is using your account. You are responsible for what is done with it, unless it was used without your fault. Pictures are drawn by models of other companies. Meta’s, the one normally used, asks that the people who use it be at least 18.'
					]
				}
			]
		},
		{
			id: 'content',
			heading: 'What you write stays yours',
			blocks: [
				{
					p: [
						'Your worlds, texts, images and files belong to you, or to whoever you had them from. We claim no ownership of them. You allow us to do only what running Canonry for you takes: store them, back up the database that holds your texts, index them for search, send the parts a request needs to the AI providers named on the privacy page, and show them to the people you choose. Not every one of those calls yet rules out that the provider trains its models on what it receives: the privacy page says which do. This permission is free, lasts as long as the content is on Canonry, and ends when you delete it. Copies of what is in the database stay in our nightly backups for about two weeks; images, sounds and uploaded files are not in those backups.'
					]
				},
				{
					p: [
						'Upload only what you have the right to use. Owning a published adventure or a rulebook does not by itself let you show its text to other people.'
					]
				}
			]
		},
		{
			id: 'ai',
			heading: 'What the AI does, and what it gets wrong',
			blocks: [
				{
					p: [
						'The Loremaster proposes and you decide. Its texts enter an entry only when you accept them, and its history keeps that the AI wrote them. With generation on for a world, Canonry also reads what you save, to note the relations and facts your own words state. It shows the sentence each one came from, and you can correct it.'
					]
				},
				{
					p: [
						'An AI makes mistakes: it can misread a text, invent something, or miss a contradiction. Canonry points at what may not add up. It never certifies that a world has no contradictions. Read what it proposes before you accept it.'
					]
				},
				{
					p: [
						'We claim no rights over the texts, images and sounds you generate, and you may use them as you like within the law. In many countries what an AI makes may not be protected by copyright, and somebody else may get something similar.'
					]
				}
			]
		},
		{
			id: 'sharing',
			heading: 'What other people can see',
			blocks: [
				{
					p: [
						'What you write in a world is private until you reveal it. What you reveal appears on the world’s players’ pages, which anyone with the address can read without an account. That address is made from the first name you gave the world, and shows its name even before you reveal anything. You choose what to reveal, so you are responsible for it. If you connect an AI assistant from another company, what it reads goes to that company, under your agreement with them.'
					]
				}
			]
		},
		{
			id: 'rules',
			heading: 'What is not allowed',
			blocks: [
				{ p: ['A story can hold villains, violence and dark themes. Do not use Canonry to:'] },
				{
					items: [
						'break the law, or publish what infringes somebody’s copyright or other rights',
						'create or share sexual content involving minors, in any form, invented characters included',
						'threaten, harass or incite hatred against real people',
						'publish personal data of real people without a right to do so',
						'get into accounts or data that are not yours, overload the service, or get around credits and limits',
						'resell access to the service, or open many accounts to collect free credits'
					]
				}
			]
		},
		{
			id: 'reports',
			heading: 'Reporting something, and what we do',
			blocks: [
				{
					p: [
						'To report content on a public page, write to ',
						SUPPORT,
						' with its address, why you think it is illegal or breaks these terms, and your name and email, which you can leave out if you report sexual abuse of children. If we have your email, we confirm that we received it. A person reads every report, and we use no automated tools to moderate. We tell you what we decided and how to contest it.'
					]
				},
				{
					p: [
						'If content or an account breaks these terms or the law, we may hide or remove the content, or suspend or close the account, in proportion to what happened. We write to the account’s owner with what we did, the facts it rests on, the rule or law we applied and how to contest it, unless the law forbids it. To contest a decision, answer that email within six months: a person looks at it again. You can also go to a court.'
					]
				}
			]
		},
		{
			id: 'plans',
			heading: 'Plans and credits',
			blocks: [
				{
					p: [
						'Reading and exporting your worlds are free, and with generation off so is writing by hand. Generating uses credits, and so do the check of an entry you save while generation is on and importing files beyond the first 200 pages of your account. Work that runs on a provider key of your own uses none. What each plan includes and what each operation costs is on the ',
						{ text: 'pricing page', href: '/pricing' },
						'. Included credits start again every period, and unused ones are not carried over. Credits are not money: they cannot be transferred or exchanged for cash. When they run out, what costs credits stops until the next period, and your worlds stay where they are.'
					]
				}
			]
		},
		{
			id: 'payment',
			heading: 'Paying, renewing and cancelling',
			blocks: [
				{
					p: [
						'Paid plans are sold through Link, a service of Stripe, which takes the payment, collects the VAT and sends the receipt. ',
						{ text: 'Link’s terms', href: LINK_TERMS },
						' apply to the purchase. We remain responsible for Canonry itself.'
					]
				},
				{
					items: [
						'A paid plan renews every month, at the price you saw, VAT included, until you cancel it.',
						'You cancel from Billing, in your settings. The plan stays until the end of the month you paid for, or ends at once if the last payment failed. Then the account goes to Free, and nothing you wrote is deleted.',
						'Moving to a higher plan charges the difference for the rest of the period at once. Moving to a lower one starts at the next renewal.',
						'If a payment fails, it is tried again. If every attempt fails, the paid plan ends and the account goes to Free.'
					]
				},
				{
					p: [
						'We change the price of a plan only if our costs, the taxes or what the plan includes change. We write to you at least 30 days before. The new price applies from the first renewal after that, and you can cancel before it does.'
					]
				}
			]
		},
		{
			id: 'withdrawal',
			heading: 'Changing your mind within 14 days',
			blocks: [
				{
					p: [
						'If you are a consumer in the European Union or the United Kingdom, you can withdraw from the purchase of a paid plan within 14 days of getting access to it, without giving a reason. Press "Withdraw from contract here" in Billing, or write to ',
						SUPPORT,
						' that you withdraw, from the address of your account, or ask ',
						{ text: 'Link’s support', href: LINK_SUPPORT },
						', giving "cooling off period" as the reason. If you use the button or write to us, we confirm by email that we received it. You get back everything you paid for that purchase, with the same payment method, within 14 days.'
					]
				},
				{
					p: [
						'After a withdrawal the same account cannot buy a paid plan for 12 months, so that the credits of a month are not used and refunded again and again. This never delays or lowers the refund, and the account keeps the Free plan. If you think this should not apply to you, write to us.'
					]
				},
				{ p: ['You can use this form, but you do not have to:'] },
				{
					items: [
						'To Rebase S.r.l., Via Podgora 11, 20122 Milano, support@canonry.io',
						'I hereby give notice that I withdraw from my contract for the following service:',
						'Ordered on:',
						'Name of consumer:',
						'Address of consumer:',
						'Signature (only if sent on paper) and date:'
					]
				},
				{
					p: [
						'After those 14 days a period already started is not refunded, except where these terms, the law or Link’s refund policy say so, or if the service did not work as it should.'
					]
				}
			]
		},
		{
			id: 'service',
			heading: 'The service, and how it changes',
			blocks: [
				{
					p: [
						'We work to keep Canonry running and your worlds safe, but we cannot promise that it never stops or loses something. Export your worlds now and then: it works on every plan, and gives you your entries and rules pages as Markdown files. Images, sounds, uploaded files, relations, version history and Loremaster conversations are not in it.'
					]
				},
				{
					p: [
						'We add, change and remove features, to improve the service, keep it safe, follow the law, or because a provider changes. If a change makes the service worse for you in more than a minor way, we write to you at least 30 days before, and you can end the plan and get back the part you paid for and did not use. If we ever close Canonry, we tell you at least 60 days before, so that you can export your entries and rules pages and ask us for the other things you uploaded or created, and we refund the unused part of paid plans.'
					]
				},
				{
					p: [
						'If you are a consumer, the legal guarantee that a digital service conforms to the contract applies in full.'
					]
				},
				{
					p: [
						'Canonry’s ',
						{ text: 'source code', href: SOURCE },
						' is open, and its own licences apply to it. These terms are about the service we run, not about a copy you run yourself.'
					]
				}
			]
		},
		{
			id: 'leaving',
			heading: 'Leaving Canonry',
			blocks: [
				{
					p: [
						'You can delete a world, or your whole account, from the settings whenever you want. It cannot be undone, so export first, and if you want back your images, sounds or other things the export does not hold, ask us before you delete. Deleting the account ends a paid plan at once, and the rest of the period is not refunded: to use what you paid for, cancel the plan first. Your right to withdraw within 14 days stays.'
					]
				},
				{
					p: [
						'We may close an account that seriously or repeatedly breaks these terms. Where we can, we warn you first and leave you the time to export your worlds. If we end the agreement for a reason that is not your fault, we give you at least 60 days and refund the unused part of a paid plan.'
					]
				}
			]
		},
		{
			id: 'liability',
			heading: 'What we answer for',
			blocks: [
				{
					p: [
						'Nothing here limits our liability for intent or gross negligence, for harm to a person, or for anything else the law does not let us limit, nor the rights you have as a consumer.'
					]
				},
				{
					p: [
						'Beyond that, we answer for damage that our breach of these terms causes directly and that could be foreseen. An AI can be wrong, as said above, and a mistake of its own is not by itself a breach of these terms. We do not answer for what you or other users publish, beyond what the law requires of us, or for events outside our control. If you use Canonry for your business, we do not answer for lost profit, and the total we may owe you is what you paid for Canonry in the 12 months before the event.'
					]
				}
			]
		},
		{
			id: 'changes',
			heading: 'When these terms change',
			blocks: [
				{
					p: [
						'We change these terms only to follow the law or a decision of an authority, to describe a new or changed feature, to stop an abuse or a security risk, or because a provider or our costs change. If a change affects you, we write to you at least 30 days before, saying what changes and why. A change never applies to the past. If you do not agree, you can close your account before it takes effect, and we refund the unused part of a paid plan.'
					]
				}
			]
		},
		{
			id: 'law',
			heading: 'Law and courts',
			blocks: [
				{
					p: [
						'Italian law applies. If you are a consumer, you keep the protections of the law of the country you live in, you can go to the courts of the place where you live, and we can only bring a case against you there. For businesses, the courts of Milan decide. Write to us first: most problems end there.'
					]
				},
				{
					p: [
						'These terms exist in Italian and in English. If the two say different things, the Italian text counts, unless the English one is better for you as a consumer.'
					]
				}
			]
		}
	] satisfies TermsSection[] as TermsSection[]
};

const it: typeof en = {
	title: 'Termini di servizio: Canonry',
	description:
		'L’accordo tra te e Rebase S.r.l. quando usi Canonry: i tuoi testi, l’AI, i piani, il recesso e come si chiude un account.',
	heading: 'Termini di servizio',
	updated: 'In vigore dal 1° gennaio 2027.',
	lead: 'Questi termini sono l’accordo tra te e noi quando usi Canonry su app.canonry.io. Li accetti quando crei un account.',
	tocLabel: 'In questa pagina',
	sections: [
		{
			id: 'who',
			heading: 'Chi siamo',
			blocks: [
				{
					p: [
						'Canonry è gestito da Rebase S.r.l., Via Podgora 11, 20122 Milano, P.IVA e codice fiscale 14971460960, REA MI-2819107. In questi termini "noi" è Rebase S.r.l. Per qualsiasi cosa su Canonry, utenti e autorità pubbliche possono scrivere a ',
						SUPPORT,
						', in italiano o in inglese.'
					]
				},
				{
					p: [
						'Che cosa succede ai tuoi dati personali, e quali aziende ricevono il testo che mandi all’AI, è scritto nella ',
						{ text: 'pagina sulla privacy', href: APP_PRIVACY_URL },
						'.'
					]
				}
			]
		},
		{
			id: 'account',
			heading: 'Il tuo account',
			blocks: [
				{
					p: [
						'Per avere un account devi avere almeno 16 anni, e per comprare un piano a pagamento devi essere maggiorenne. Dai un indirizzo email che puoi leggere, tieni per te la password e avvisaci se pensi che qualcun altro stia usando il tuo account. Rispondi di quello che ci viene fatto, a meno che sia stato usato senza colpa tua. Le immagini sono disegnate da modelli di altre società. Quello di Meta, usato di norma, chiede che chi lo usa abbia almeno 18 anni.'
					]
				}
			]
		},
		{
			id: 'content',
			heading: 'Quello che scrivi resta tuo',
			blocks: [
				{
					p: [
						'I tuoi mondi, testi, immagini e file appartengono a te, o a chi te li ha dati. Noi non ne rivendichiamo la proprietà. Ci permetti di fare solo quello che serve a far funzionare Canonry per te: conservarli, fare il backup del database che contiene i tuoi testi, indicizzarli per la ricerca, mandare le parti che una richiesta richiede ai fornitori di AI indicati nella pagina sulla privacy, e mostrarli alle persone che scegli. Non tutte queste chiamate escludono già che il fornitore addestri i suoi modelli su quello che riceve: la pagina sulla privacy dice quali lo escludono. Questo permesso è gratuito, dura finché il contenuto è su Canonry e finisce quando lo elimini. Una copia di quello che sta nel database resta nei nostri backup notturni per circa due settimane; immagini, suoni e file caricati non sono in quei backup.'
					]
				},
				{
					p: [
						'Carica solo quello che hai il diritto di usare. Possedere un’avventura pubblicata o un manuale non ti permette, da solo, di mostrarne il testo ad altri.'
					]
				}
			]
		},
		{
			id: 'ai',
			heading: 'Che cosa fa l’AI, e che cosa sbaglia',
			blocks: [
				{
					p: [
						'Il Loremaster propone e tu decidi. I suoi testi entrano in una voce solo quando li accetti, e la sua storia conserva che li ha scritti l’AI. Con la generazione accesa per un mondo, Canonry legge anche quello che salvi, per annotare le relazioni e i fatti che le tue parole affermano. Ti mostra la frase da cui viene ciascuno, e puoi correggerlo.'
					]
				},
				{
					p: [
						'Un’AI sbaglia: può leggere male un testo, inventare qualcosa o non vedere una contraddizione. Canonry ti indica che cosa potrebbe non tornare. Non certifica mai che un mondo sia senza contraddizioni. Leggi quello che propone prima di accettarlo.'
					]
				},
				{
					p: [
						'Non rivendichiamo diritti sui testi, le immagini e i suoni che generi, e puoi usarli come vuoi entro la legge. In molti Paesi quello che fa un’AI può non essere protetto dal diritto d’autore, e qualcun altro può ottenere qualcosa di simile.'
					]
				}
			]
		},
		{
			id: 'sharing',
			heading: 'Che cosa vedono gli altri',
			blocks: [
				{
					p: [
						'Quello che scrivi in un mondo è privato finché non lo riveli. Quello che riveli compare nelle pagine dei giocatori di quel mondo, che chiunque abbia l’indirizzo può leggere senza un account. L’indirizzo è ricavato dal primo nome che hai dato al mondo, e ne mostra il nome anche prima che tu riveli qualcosa. Scegli tu che cosa rivelare, quindi ne rispondi tu. Se colleghi un assistente AI di un’altra azienda, quello che legge va a quell’azienda, secondo il tuo accordo con lei.'
					]
				}
			]
		},
		{
			id: 'rules',
			heading: 'Che cosa non è permesso',
			blocks: [
				{
					p: ['Una storia può avere cattivi, violenza e temi cupi. Non usare Canonry per:']
				},
				{
					items: [
						'violare la legge, o pubblicare ciò che viola il diritto d’autore o altri diritti di qualcuno',
						'creare o condividere contenuti sessuali che coinvolgono minori, in qualsiasi forma, personaggi inventati compresi',
						'minacciare, molestare o incitare all’odio contro persone reali',
						'pubblicare dati personali di persone reali senza averne il diritto',
						'entrare in account o dati non tuoi, sovraccaricare il servizio, o aggirare crediti e limiti',
						'rivendere l’accesso al servizio, o aprire molti account per raccogliere crediti gratuiti'
					]
				}
			]
		},
		{
			id: 'reports',
			heading: 'Segnalare qualcosa, e che cosa facciamo',
			blocks: [
				{
					p: [
						'Per segnalare un contenuto su una pagina pubblica scrivi a ',
						SUPPORT,
						' con l’indirizzo della pagina, il motivo per cui pensi che sia illegale o contrario a questi termini, il tuo nome e la tua email, che puoi non dare se segnali abusi sessuali su minori. Se abbiamo la tua email, ti confermiamo di aver ricevuto la segnalazione. Ogni segnalazione la legge una persona, e non usiamo strumenti automatici di moderazione. Ti diciamo che cosa abbiamo deciso e come contestarlo.'
					]
				},
				{
					p: [
						'Se un contenuto o un account viola questi termini o la legge, possiamo nascondere o rimuovere il contenuto, oppure sospendere o chiudere l’account, in proporzione a quello che è successo. Scriviamo a chi ha l’account che cosa abbiamo fatto, su quali fatti, quale regola o legge abbiamo applicato e come contestare, salvo che la legge lo vieti. Per contestare una decisione rispondi a quella email entro sei mesi: una persona la riesamina. Puoi anche rivolgerti a un giudice.'
					]
				}
			]
		},
		{
			id: 'plans',
			heading: 'Piani e crediti',
			blocks: [
				{
					p: [
						'Leggere ed esportare i tuoi mondi è gratis e, a generazione spenta, lo è anche scrivere a mano. Generare consuma crediti, e così il controllo di una voce che salvi a generazione accesa e l’importazione di file oltre le prime 200 pagine del tuo account. Il lavoro che gira su una tua chiave di un fornitore non ne consuma. Che cosa comprende ogni piano e quanto costa ogni operazione è nella ',
						{ text: 'pagina dei prezzi', href: '/it/pricing' },
						'. I crediti inclusi ripartono a ogni periodo, e quelli non usati non si sommano. I crediti non sono denaro: non si possono cedere né convertire in soldi. Quando finiscono, quello che costa crediti si ferma fino al periodo successivo, e i tuoi mondi restano dove sono.'
					]
				}
			]
		},
		{
			id: 'payment',
			heading: 'Pagare, rinnovare e disdire',
			blocks: [
				{
					p: [
						'I piani a pagamento sono venduti tramite Link, un servizio di Stripe, che incassa il pagamento, riscuote l’IVA e manda la ricevuta. All’acquisto si applicano i ',
						{ text: 'termini di Link', href: LINK_TERMS },
						'. Di Canonry continuiamo a rispondere noi.'
					]
				},
				{
					items: [
						'Un piano a pagamento si rinnova ogni mese, al prezzo che hai visto, IVA inclusa, finché non lo disdici.',
						'Si disdice da Fatturazione, nelle impostazioni. Il piano resta fino alla fine del mese che hai pagato, o finisce subito se l’ultimo pagamento non è riuscito. Poi l’account passa a Free, e niente di quello che hai scritto viene eliminato.',
						'Passando a un piano più alto paghi subito la differenza per il resto del periodo. Passando a uno più basso il cambio parte dal rinnovo successivo.',
						'Se un pagamento non riesce, viene ritentato. Se falliscono tutti i tentativi, il piano a pagamento finisce e l’account passa a Free.'
					]
				},
				{
					p: [
						'Cambiamo il prezzo di un piano solo se cambiano i nostri costi, le imposte o quello che il piano comprende. Ti scriviamo almeno 30 giorni prima. Il nuovo prezzo vale dal primo rinnovo successivo, e puoi disdire prima.'
					]
				}
			]
		},
		{
			id: 'withdrawal',
			heading: 'Se cambi idea entro 14 giorni',
			blocks: [
				{
					p: [
						'Se sei un consumatore nell’Unione europea o nel Regno Unito, puoi recedere dall’acquisto di un piano a pagamento entro 14 giorni da quando ne hai avuto accesso, senza dare un motivo. Premi "Recedere dal contratto qui" in Fatturazione, oppure scrivi a ',
						SUPPORT,
						' che vuoi recedere, dall’indirizzo del tuo account, oppure chiedilo all’',
						{ text: 'assistenza di Link', href: LINK_SUPPORT },
						', indicando come motivo "cooling off period". Se usi il pulsante o scrivi a noi, ti confermiamo per email di averlo ricevuto. Ti viene restituito tutto quello che hai pagato per quell’acquisto, con lo stesso metodo di pagamento, entro 14 giorni.'
					]
				},
				{
					p: [
						'Dopo un recesso lo stesso account non può acquistare un piano a pagamento per 12 mesi, perché i crediti di un mese non vengano usati e rimborsati più volte. Il rimborso non cambia e non ritarda, e l’account tiene il piano Free. Se pensi che nel tuo caso non debba valere, scrivici.'
					]
				},
				{ p: ['Puoi usare questo modulo, ma non sei obbligato:'] },
				{
					items: [
						'A Rebase S.r.l., Via Podgora 11, 20122 Milano, support@canonry.io',
						'Con la presente notifico il recesso dal mio contratto relativo al seguente servizio:',
						'Ordinato il:',
						'Nome del consumatore:',
						'Indirizzo del consumatore:',
						'Firma (solo se il modulo è inviato su carta) e data:'
					]
				},
				{
					p: [
						'Dopo quei 14 giorni un periodo già iniziato non viene rimborsato, salvo dove lo dicono questi termini, la legge o la politica di rimborso di Link, o se il servizio non ha funzionato come doveva.'
					]
				}
			]
		},
		{
			id: 'service',
			heading: 'Il servizio, e come cambia',
			blocks: [
				{
					p: [
						'Lavoriamo perché Canonry funzioni e i tuoi mondi siano al sicuro, ma non possiamo promettere che non si fermi mai o che non perda mai qualcosa. Esporta ogni tanto i tuoi mondi: si può fare con ogni piano, e ottieni le voci e le pagine di regole come file Markdown. Immagini, suoni, file caricati, relazioni, cronologia delle versioni e conversazioni con il Loremaster non ci sono.'
					]
				},
				{
					p: [
						'Aggiungiamo, cambiamo e togliamo funzioni, per migliorare il servizio, tenerlo sicuro, rispettare la legge, o perché cambia un fornitore. Se una modifica peggiora il servizio per te in modo più che trascurabile, ti scriviamo almeno 30 giorni prima, e puoi chiudere il piano e riavere la parte che hai pagato e non usato. Se mai chiudessimo Canonry, te lo diciamo almeno 60 giorni prima, così puoi esportare le voci e le pagine di regole e chiederci le altre cose che hai caricato o creato, e rimborsiamo la parte non usata dei piani a pagamento.'
					]
				},
				{
					p: [
						'Se sei un consumatore, la garanzia legale di conformità dei servizi digitali vale per intero.'
					]
				},
				{
					p: [
						'Il ',
						{ text: 'codice sorgente', href: SOURCE },
						' di Canonry è aperto, e ha le sue licenze. Questi termini riguardano il servizio che gestiamo noi, non una copia che fai girare tu.'
					]
				}
			]
		},
		{
			id: 'leaving',
			heading: 'Lasciare Canonry',
			blocks: [
				{
					p: [
						'Puoi eliminare un mondo, o tutto l’account, dalle impostazioni quando vuoi. Non si può annullare, quindi prima esporta, e se vuoi riavere immagini, suoni o altro che l’esportazione non contiene, chiedicelo prima di eliminare. Eliminare l’account chiude subito un piano a pagamento, e il resto del periodo non viene rimborsato: per usare quello che hai pagato, prima disdici il piano. Il diritto di recedere entro 14 giorni resta.'
					]
				},
				{
					p: [
						'Possiamo chiudere un account che viola questi termini in modo grave o ripetuto. Quando possiamo, prima ti avvisiamo e ti lasciamo il tempo di esportare i tuoi mondi. Se chiudiamo l’accordo per un motivo che non dipende da te, ti diamo almeno 60 giorni e rimborsiamo la parte non usata di un piano a pagamento.'
					]
				}
			]
		},
		{
			id: 'liability',
			heading: 'Di che cosa rispondiamo',
			blocks: [
				{
					p: [
						'Niente qui limita la nostra responsabilità per dolo o colpa grave, per danni alle persone, o per qualsiasi altra cosa che la legge non permette di limitare, né i diritti che hai come consumatore.'
					]
				},
				{
					p: [
						'Oltre a questo, rispondiamo dei danni causati direttamente da una nostra violazione di questi termini e che si potevano prevedere. Un’AI può sbagliare, come detto sopra, e un suo errore non è di per sé una violazione di questi termini. Non rispondiamo di quello che tu o altri utenti pubblicate, oltre a quanto la legge ci impone, né di eventi fuori dal nostro controllo. Se usi Canonry per la tua attività, non rispondiamo del mancato guadagno, e in totale ti possiamo dovere al massimo quanto hai pagato per Canonry nei 12 mesi precedenti al fatto.'
					]
				}
			]
		},
		{
			id: 'changes',
			heading: 'Quando questi termini cambiano',
			blocks: [
				{
					p: [
						'Cambiamo questi termini solo per rispettare la legge o una decisione di un’autorità, per descrivere una funzione nuova o cambiata, per fermare un abuso o un rischio per la sicurezza, o perché cambiano un fornitore o i nostri costi. Se una modifica ti riguarda, ti scriviamo almeno 30 giorni prima, dicendo che cosa cambia e perché. Una modifica non vale mai per il passato. Se non sei d’accordo puoi chiudere l’account prima che entri in vigore, e rimborsiamo la parte non usata di un piano a pagamento.'
					]
				}
			]
		},
		{
			id: 'law',
			heading: 'Legge e giudice',
			blocks: [
				{
					p: [
						'Si applica la legge italiana. Se sei un consumatore conservi le tutele della legge del Paese in cui vivi, puoi rivolgerti al giudice del luogo in cui vivi, e noi possiamo agire contro di te solo lì. Per le imprese decide il foro di Milano. Prima scrivici: quasi sempre si risolve così.'
					]
				},
				{
					p: [
						'Questi termini esistono in italiano e in inglese. Se i due testi dicono cose diverse vale quello italiano, a meno che quello inglese sia più favorevole a te come consumatore.'
					]
				}
			]
		}
	]
};

export const TERMS: Record<Locale, typeof en> = { en, it };
