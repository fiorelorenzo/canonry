/** Brackwater Mire as an Italian GM writes it, and written in both languages. */
import { brackwaterMire } from '../brackwater-mire.js';
import { twinOf } from './twin.js';

const WARDENS_IT =
	'Nessuno li ha autorizzati, ma riscuotono il pedaggio sulla Strada Sommersa da tre generazioni.';
const BRANT_IT =
	'Capitano della [[Carta Annegata]]. Conosce il passaggio sicuro della [[Strada Sommersa]] meglio dei Custodi, ed è su quello che si regge tutto il suo commercio.';
const TAVEY_IT =
	'Un’alchimista con una capanna ai margini dell’[[Approdo Salmastro]], che scambia rimedi e non vuole monete. C’era già prima dell’[[Alluvione delle Canne]] e conta di sopravvivere anche alla prossima.';

export const brackwaterMireItalian = twinOf(brackwaterMire, {
	id: 'brackwater-mire-it',
	name: 'La palude di Acquasalmastra',
	entries: {
		'ysolt-corr': {
			aliases: ['la Gabelliera'],
			body: 'Tiene il registro del pedaggio all’[[Approdo Salmastro]] per conto dei [[Custodi del Pedaggio]]. Non ha mai sbagliato un conto, e per questo i contrabbandieri la odiano più di quanto odino la palude.'
		},
		'brant-kessel': { aliases: ['Brant'], body: BRANT_IT },
		'old-tavey': { name: 'La Vecchia Tavey', aliases: ['Tavey'], body: TAVEY_IT },
		'brackwater-landing': {
			name: 'L’Approdo Salmastro',
			aliases: ['Approdo Salmastro'],
			body: 'Un emporio su palafitte sopra la palude. Ogni carro diretto alla via costiera passa per la [[Strada Sommersa]] per arrivarci.'
		},
		'the-sunken-road': {
			name: 'La Strada Sommersa',
			aliases: ['Strada Sommersa'],
			body: 'Una massicciata mezza annegata, percorribile solo con l’acqua bassa. I [[Custodi del Pedaggio]] segnano le pietre sicure; gli altri tirano a indovinare.'
		},
		'the-toll-wardens': {
			name: 'I Custodi del Pedaggio',
			aliases: ['Custodi del Pedaggio', 'i Custodi'],
			body: WARDENS_IT
		},
		'the-drowned-chart': {
			name: 'La Carta Annegata',
			aliases: ['Carta Annegata'],
			body: 'Un giro di contrabbandieri che fa passare sale, e peggio, girando intorno al pedaggio invece di pagarlo.'
		},
		'the-ledger-stone': {
			name: 'La Pietra Mastra',
			aliases: ['Pietra Mastra'],
			body: 'Una pietra custodita all’[[Approdo Salmastro]] che registra ogni pedaggio mai riscosso dai [[Custodi del Pedaggio]]; un segno inciso non si cambia più.'
		},
		'the-flood-of-reeds': {
			name: 'L’Alluvione delle Canne',
			aliases: ['Alluvione delle Canne'],
			body: 'L’anno in cui la palude salì e si prese il vecchio approdo, tre stagioni prima che si costruisse quello di oggi.'
		}
	},
	cases: {
		'ledger-stone-erased': {
			editSummary:
				'I Custodi del Pedaggio: Ysolt Corr ha trovato cancellata una parte della Pietra Mastra, la prima alterazione in tre generazioni.',
			editedBody: `${WARDENS_IT}\n\nQuesta settimana Ysolt Corr ha trovato cancellata una parte della [[Pietra Mastra]], la prima alterazione in tre generazioni.`
		},
		'brant-bribes-toll-keeper': {
			editSummary:
				'Brant Kessel: ha cominciato a pagare Ysolt Corr perché chiuda un occhio al guado della Strada Sommersa.',
			editedBody: `${BRANT_IT}\n\nHa preso a pagare di persona [[Ysolt Corr]] perché al passaggio chiuda un occhio.`
		},
		'tavey-trades-for-tokens': {
			editSummary:
				'La Vecchia Tavey: ora scambia i suoi rimedi con i gettoni di passaggio, che solo i Custodi del Pedaggio rilasciano.',
			editedBody: `${TAVEY_IT}\n\nDa qualche tempo non vuole monete per i suoi rimedi ma gettoni di passaggio, che solo i [[Custodi del Pedaggio]] rilasciano.`
		}
	}
});

const WARDENS_MIXED =
	'Licensed da nessuno in particolare, riscuotono il toll sulla Sunken Road anyway, da tre generazioni.';
const BRANT_MIXED =
	'Capitano del [[Drowned Chart]]. Conosce la safe path per la [[Sunken Road]] meglio dei Wardens, which is the whole business model.';
const TAVEY_MIXED =
	'Un’alchemist con una hut ai margini di [[Brackwater Landing]], trades cures e non vuole monete. C’era prima del [[Flood of Reeds]].';

export const brackwaterMireMixed = twinOf(brackwaterMire, {
	id: 'brackwater-mire-mixed',
	name: 'Brackwater Mire, mixed',
	entries: {
		'ysolt-corr': {
			body: 'Tiene il toll book a [[Brackwater Landing]] per i [[Toll Wardens]]. Mai un errore di conto, ed è per questo che gli smugglers la odiano.'
		},
		'brant-kessel': { body: BRANT_MIXED },
		'old-tavey': { body: TAVEY_MIXED },
		'brackwater-landing': {
			body: 'Un trading post su palafitte. Ogni cart per la coast road passa dalla [[Sunken Road]].'
		},
		'the-sunken-road': {
			body: 'A half-drowned causeway, si passa solo con l’acqua bassa. I [[Toll Wardens]] segnano le pietre sicure.'
		},
		'the-toll-wardens': { body: WARDENS_MIXED },
		'the-drowned-chart': {
			body: 'A smuggling ring che muove salt e peggio girando intorno al toll.'
		},
		'the-ledger-stone': {
			body: 'Una pietra a [[Brackwater Landing]] che registra ogni toll mai riscosso dai [[Toll Wardens]], and cannot be altered.'
		},
		'the-flood-of-reeds': {
			body: 'L’anno in cui la mire salì e inghiottì il vecchio landing.'
		}
	},
	cases: {
		'ledger-stone-erased': {
			editSummary: 'The Toll Wardens: Ysolt ha trovato una sezione della Ledger Stone cancellata.',
			editedBody: `${WARDENS_MIXED}\n\nQuesta settimana Ysolt Corr ha trovato erased una sezione della [[Ledger Stone]].`
		},
		'brant-bribes-toll-keeper': {
			editSummary: 'Brant Kessel paga Ysolt Corr per un blind eye al crossing.',
			editedBody: `${BRANT_MIXED}\n\nHa cominciato a pagare [[Ysolt Corr]] directly perché chiuda un occhio al crossing.`
		},
		'tavey-trades-for-tokens': {
			editSummary: 'Old Tavey ora vuole passage tokens invece di monete.',
			editedBody: `${TAVEY_MIXED}\n\nHa iniziato a scambiare le sue cures per passage tokens, che solo i [[Toll Wardens]] rilasciano.`
		}
	}
});
