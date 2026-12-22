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
			'Usa un assistente che hai già su un mondo che possiedi. Legge quello che gli lasci leggere e può solo suggerire: ogni suggerimento aspetta nella tua coda di revisione finché non lo accetti.',
		sections: [
			{
				heading: 'Prima di cominciare',
				blocks: [
					{
						kind: 'list',
						ordered: true,
						items: [
							'Apri il mondo che possiedi e vai in Impostazioni, poi Assistenti collegati. Solo chi possiede un mondo può collegargli un assistente.',
							'Accendi l’interruttore degli assistenti su questo mondo. Parte spento.',
							'Copia l’indirizzo mostrato lì. Su questo Canonry è quello qui sotto.'
						]
					},
					code(address),
					warn(
						'Quello che l’assistente legge passa al suo fornitore (Anthropic per Claude, OpenAI per ChatGPT), alle condizioni che hai con lui e non a quelle di Canonry. I loro server chiamano Canonry da internet, sulla porta HTTPS standard, quindi per un Canonry sul tuo computer o su una rete privata serve uno dei loro tunnel (il Secure MCP Tunnel di OpenAI, o l’MCP tunnel di Claude su Enterprise), che questa guida non copre.'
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
						'L’assistente manda il browser su Canonry, che ti fa accedere se non lo hai già fatto e poi mostra chi chiede e dove va la risposta. Il nome è quello che l’assistente si dà; l’indirizzo sotto è la parte che non ha potuto scegliere.'
					),
					{
						kind: 'list',
						items: [
							'Cosa può fare: i permessi che ha chiesto, già spuntati. Togli la spunta a quelli che non vuoi.',
							'Quali mondi: nessuno è spuntato. Spuntane almeno uno. Un mondo con l’interruttore spento non si può spuntare.',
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
							'Leggere il canone: tutto quello che c’è nei mondi che spunti, voci e legami, segreti e note del GM, voci solo GM, proposte che aspettano te e segnalazioni.',
							'Suggerire modifiche e voci nuove: l’assistente deposita proposte, ognuna con le sue prove. Aspettano nella tua coda di revisione, segnate con il suo nome, finché non le accetti o le rifiuti.',
							'Inviare trascrizioni di sessione: nessuno strumento lo usa ancora, quindi consentirlo oggi non cambia nulla.'
						]
					},
					p(
						`Qualunque cosa tu consenta, un assistente collegato non può accettare al posto tuo, scrivere nel tuo canone, né rivelare o pubblicare qualcosa ai giocatori. Un collegamento può fare ${calls} richieste e ${proposals} proposte al minuto. Di ogni chiamata Canonry conserva strumento, mondo, ora, durata ed esito, mai il testo letto o inviato.`
					)
				]
			},
			{
				heading: 'Fermarlo',
				blocks: [
					{
						kind: 'list',
						items: [
							'“Ferma la scrittura” (Impostazioni, poi Loremaster): Canonry rifiuta ogni suggerimento degli assistenti collegati. Possono ancora leggere.',
							'L’interruttore in Assistenti collegati: spento, Canonry rifiuta ogni chiamata su quel mondo, anche da assistenti collegati prima. Riaccendilo e tornano a funzionare.',
							'Revocare un assistente: in Assistenti collegati, sotto “Chi è collegato”, scegli “Revoca” e conferma. Vale dalla sua chiamata successiva. Per riaverlo va ricollegato.'
						]
					},
					p(
						'Nessuna di queste si riprende quello che un assistente ha già letto. Puoi anche togliere il collegamento dal lato dell’assistente: in Claude, dal menu con i tre puntini del connettore scegli “Remove”. Le pagine di ChatGPT che abbiamo letto non descrivono come toglierlo.'
					)
				]
			}
		],
		sourcesHeading: 'Da dove vengono i passi',
		sourcesNote:
			'I passi e i piani di Claude e ChatGPT vengono da queste pagine, lette il 22 dicembre 2026. Schermate e piani cambiano; dove una pagina e questa guida non coincidono, la pagina è la più recente.'
	};
}
