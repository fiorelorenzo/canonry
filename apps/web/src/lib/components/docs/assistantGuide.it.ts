/** The Italian of `assistantGuide.ts`, block for block: a change to one is a change to both. */
import { code, p, warn } from './importGuides.ts';
import type { AssistantGuide, AssistantGuideFacts } from './assistantGuide.ts';

export function assistantGuideIt({
	address,
	calls,
	proposals
}: AssistantGuideFacts): AssistantGuide {
	return {
		title: 'Collegare Claude o ChatGPT',
		intro:
			'Usa il tuo assistente su un mondo che possiedi. Può solo suggerire: ogni proposta aspetta in Da decidere finché non la accetti.',
		sections: [
			{
				heading: 'Prima di cominciare',
				blocks: [
					{
						kind: 'list',
						ordered: true,
						items: [
							'Nel tuo mondo apri Impostazioni, poi Assistenti collegati. Solo il proprietario può collegarne uno.',
							'Accendi gli assistenti. Sono spenti all’inizio.',
							'Copia l’indirizzo mostrato lì, quello qui sotto.'
						]
					},
					code(address),
					warn(
						'Ciò che l’assistente legge va al suo fornitore (Anthropic per Claude, OpenAI per ChatGPT), alle sue condizioni e non a quelle di Canonry. I loro server raggiungono Canonry da internet sulla porta HTTPS: un Canonry su rete privata richiede il loro tunnel (Secure MCP Tunnel, o MCP tunnel su Claude Enterprise), che qui non è trattato.'
					)
				]
			},
			{
				heading: 'Claude',
				blocks: [
					p(
						'La pagina di aiuto di Claude offre i connettori personalizzati nei piani Free, Pro, Max, Ultra, Team ed Enterprise, su Claude nel web, Claude Desktop e Cowork. Un account Free può averne uno.'
					),
					p('Sul tuo account (la pagina di aiuto scrive questi passi per Pro e Max):'),
					{
						kind: 'list',
						ordered: true,
						items: [
							'Apri la pagina dei connettori, claude.ai/customize/connectors.',
							'Scegli “+ Add”, poi “Add custom connector”.',
							'Incolla l’indirizzo qui sopra, scegli “Continue” e controlla il nome che Claude ha compilato.',
							'In “Sign-in method” scegli “OAuth”. Se chiede come Claude si identifica, scegli “Claude’s OAuth client (CIMD)”: Canonry non registra i client in automatico (DCR).',
							'Scegli “Add”. Quando ti manda su Canonry, accedi e rispondi alla pagina descritta più sotto; se non lo fa, apri il connettore e scegli “Connect”.',
							'In una conversazione apri il pulsante “+” in basso a sinistra, poi “Connectors”, e attiva Canonry.'
						]
					},
					p(
						'Su Team ed Enterprise, prima un Owner o Primary Owner dell’organizzazione aggiunge il connettore in Organization settings, Connectors: “Add”, poi “Custom” e “Web”, l’indirizzo, “OAuth” (e “Claude’s OAuth client (CIMD)” se chiede come Claude si identifica) e “Add”. Su Enterprise può farlo anche un ruolo personalizzato con “Manage access to Libraries”. Ogni membro lo trova poi nella sua pagina dei connettori e sceglie “Connect”. Canonry lascia comunque approvare l’accesso a un mondo solo a chi lo possiede.'
					)
				]
			},
			{
				heading: 'ChatGPT',
				blocks: [
					p(
						'La pagina di aiuto di OpenAI dice che i server MCP personalizzati sono disponibili su ChatGPT Business, Enterprise ed Edu, solo sul web, non nelle app per telefono. Non elenca i piani Free, Plus e Pro. In un workspace Business solo admin e owner possono aggiungerne; in Enterprise ed Edu admin, owner e i membri che loro autorizzano.'
					),
					{
						kind: 'list',
						ordered: true,
						items: [
							'Apri chatgpt.com/plugins.',
							'Scegli il pulsante più, poi “Add custom MCP server”.',
							'Dagli un nome, per esempio Canonry. In “Connection” incolla l’indirizzo qui sopra come URL del server.',
							'Per l’autenticazione scegli “OAuth”. Se chiede come registrarsi, scegli CIMD (Client ID Metadata Documents). Non c’è nessun client ID o secret da scrivere.',
							'Leggi l’avviso sui rischi, spunta “I understand and want to continue”, poi scegli “Create as a plugin”.',
							'Installa il plugin. Quando ChatGPT ti manda su Canonry, accedi e rispondi alla pagina descritta più sotto.',
							'In una conversazione scrivi @ e scegli il plugin.'
						]
					},
					p(
						'ChatGPT ti chiede conferma prima di usare uno strumento che può scrivere, suggerimenti di Canonry compresi.'
					)
				]
			},
			{
				heading: 'La pagina che ti mostra Canonry',
				blocks: [
					p(
						'L’assistente ti manda su Canonry, che ti fa accedere e mostra chi chiede e dove va la risposta. Il nome lo sceglie l’assistente, l’indirizzo sotto no.'
					),
					{
						kind: 'list',
						items: [
							'Cosa può fare: togli la spunta ai permessi che non vuoi.',
							'Quali mondi: spuntane almeno uno. I mondi con gli assistenti spenti non si possono spuntare.',
							'“Consenti” lo collega, “Nega” no.'
						]
					}
				]
			},
			{
				heading: 'Cosa fa ogni permesso',
				blocks: [
					{
						kind: 'list',
						items: [
							'Leggere il canone: tutto nei mondi spuntati, con voci, legami, segreti, note del GM, voci solo GM, proposte in attesa e segnalazioni.',
							'Suggerire modifiche e voci nuove: proposte con le prove, segnate con il nome dell’assistente, in attesa in Da decidere.',
							'Inviare trascrizioni di sessione: nessuno strumento lo usa ancora.'
						]
					},
					p(
						`Un assistente non può accettare per te, scrivere nel tuo canone, né rivelare o pubblicare qualcosa ai giocatori. Limite per collegamento: ${calls} chiamate e ${proposals} proposte al minuto. Di ogni chiamata si salvano strumento, mondo, ora, durata ed esito, mai il testo.`
					)
				]
			},
			{
				heading: 'Fermarlo',
				blocks: [
					{
						kind: 'list',
						items: [
							'“Ferma la scrittura” (Impostazioni, poi Loremaster): i suggerimenti sono rifiutati, la lettura resta.',
							'L’interruttore in Assistenti collegati: spento, ogni chiamata su quel mondo è rifiutata.',
							'Un solo assistente: sotto “Chi è collegato” scegli “Revoca”. Vale dalla chiamata successiva.'
						]
					},
					p(
						'Ciò che l’assistente ha già letto non si può ritirare. In Claude puoi anche scegliere “Remove” nel menu con i tre puntini del connettore. Le pagine di ChatGPT non dicono come rimuoverlo.'
					)
				]
			}
		],
		sourcesHeading: 'Da dove vengono i passi',
		sourcesNote:
			'I passi e i piani di Claude e ChatGPT vengono da queste pagine, lette il 22 dicembre 2026. Schermate e piani cambiano; dove una pagina e questa guida non coincidono, la pagina è la più recente.'
	};
}
