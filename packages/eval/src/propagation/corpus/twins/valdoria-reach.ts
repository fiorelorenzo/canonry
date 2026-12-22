/** Valdoria Reach as an Italian GM writes it, and written in both languages. */
import { valdoriaReach } from '../valdoria-reach.js';
import { twinOf } from './twin.js';

const ALDRIC_IT = `Cacciato dalla ronda nel disgelo dopo [[L’Inverno Nero]], oggi prende ordini da [[Il Registro Cenere]]. Beve ancora al [[Ratto Dorato]], al tavolo d’angolo che nessuno osa togliergli.

## Il suo posto in città

Trecentoquaranta giurati pendevano dalle sue labbra. Quaranta lo farebbero ancora, ed è per quel numero che [[Corvin Ashe]] paga.`;

const SENNAH_IT =
	'La padrona del [[Ratto Dorato]]. Faceva il chirurgo di campo durante [[L’Inverno Nero]] e non ne parla, che a suo modo è già parlarne.';

const RAT_IT =
	'Una locanda del Quartiere della Lanterna. La tiene [[Madre Sennah]], e si sa che il posto d’angolo vicino alle scale è di qualcuno.';

const WINTER_IT = 'L’anno 1247, quando lo stretto gelò e [[Cairnmouth]] morì di fame.';

const LEDGER_IT =
	'Una banca di mercanti che presta col coltello alla gola e tiene i conti meglio del magistrato.';

const CASA_IT =
	'La Casa dei Mercanti tiene i suoi registri nel Quartiere della Lanterna, non lontano dal porto di [[Valdoria]]. Nessuno entra senza un debito da saldare o una lettera di credito da mostrare, e il vecchio Contabile non dimentica mai un nome.\n\n## Il libro nero\n\nOgni prestito che la Casa concede viene scritto due volte: una per il debitore, una per la cassa. Per la Casa [[Il Registro Cenere]] è un concorrente, mai un alleato, e i loro uomini non bevono mai allo stesso tavolo.';

export const valdoriaReachItalian = twinOf(valdoriaReach, {
	id: 'valdoria-reach-it',
	name: 'Valdoria Reach, in italiano',
	entries: {
		'aldric-vane': { aliases: ['Capitano Vane', 'il capitano caduto'], body: ALDRIC_IT },
		'mother-sennah': {
			name: 'Madre Sennah',
			aliases: ['la Chirurga d’Inverno'],
			body: SENNAH_IT
		},
		'corvin-ashe': {
			body: 'Fattore di [[Il Registro Cenere]]. Ha in mano quasi tutti i debiti del Quartiere della Lanterna e nemmeno un briciolo del suo affetto.'
		},
		'iselde-wrenn': {
			body: 'Magistrata del porto. È stata lei a nominare [[Aldric Vane]], poi lo ha rovinato, e non ha mai detto di quale delle due cose si penta.'
		},
		valdoria: {
			body: 'Porto franco di sei quartieri. Il Quartiere della Lanterna è il più povero e il più rumoroso.\n\n## La ronda\n\nTrecentoquaranta giurati, pagati male e oggi senza un capitano.'
		},
		'the-gilded-rat': {
			name: 'Il Ratto Dorato',
			aliases: ['Ratto Dorato', 'Locanda del Ratto'],
			body: RAT_IT
		},
		cairnmouth: {
			body: 'Paese di pescatori a due giorni di navigazione verso nord. Un terzo morì di fame durante [[L’Inverno Nero]], quando [[The Sable Reach]] gelò, e gli altri ricordano benissimo chi non venne. Il Capitano Vane guidò la ronda nella seconda gelata, l’inverno dopo il disgelo.'
		},
		'the-ashen-ledger': { name: 'Il Registro Cenere', aliases: ['il Registro'], body: LEDGER_IT },
		'the-valdoria-watch': {
			name: 'La Ronda di Valdoria',
			aliases: ['la Ronda'],
			body: 'Trecentoquaranta giurati, pagati male e fieri lo stesso.'
		},
		'the-sable-winter': {
			name: 'L’Inverno Nero',
			aliases: ['Inverno Nero'],
			body: WINTER_IT
		},
		'la-casa-dei-mercanti': { aliases: ['la Casa'], body: CASA_IT },
		'smugglers-ledger': {
			name: 'Il Libro dei Contrabbandieri',
			aliases: ['Libro dei Contrabbandieri'],
			body: 'Un registro che al tavolo nessuno ha ancora letto, tenuto da chi quella settimana fa girare la merce nel Quartiere della Lanterna. La grafia cambia più spesso del carico, e nessuno ha mai ammesso che sia suo.\n\nIl carico di questa settimana non è passato dal molo ma dalla porta sul retro della locanda, dove nessuno guarda due volte. Chi scrive non firma mai col suo nome, e non è un caso.\n\nMetà delle voci sono cancellate, e l’altra metà non torna con quello che è uscito davvero dal porto quella notte. Chi l’ha tenuto dopo che [[Aldric Vane]] ha smesso di scriverci ha tutta un’altra mano, ma la stessa abitudine di dire meno di quel che sa.'
		}
	},
	cases: {
		'aldric-appointment-review': {
			editSummary:
				'Aldric Vane: aggiunto che Iselde Wrenn sta riesaminando tutte le nomine fatte prima della gelata.',
			editedBody: `${ALDRIC_IT}\n\nGli è arrivata voce che [[Iselde Wrenn]] sta riesaminando tutte le nomine fatte prima della gelata, la sua compresa.`
		},
		'gilded-rat-turns-away-collectors': {
			editSummary:
				'Il Ratto Dorato: Madre Sennah ha cominciato a respingere alla porta gli esattori del Registro Cenere.',
			editedBody: `${RAT_IT}\n\nSennah ha preso a lasciare fuori dalla porta gli esattori di [[Il Registro Cenere]].`
		},
		'sable-winter-timeline-revision': {
			editSummary:
				'L’Inverno Nero: ora gli storici mettono il peggio della gelata in una sola settimana di Cuorinverno.',
			editedBody: `${WINTER_IT} Oggi gli storici mettono il peggio della gelata in una sola settimana di Cuorinverno, non in tutta la stagione.`
		},
		'mercanti-buys-ashen-ledger-debt': {
			editSummary:
				'La Casa dei Mercanti: da quest’inverno rileva i debiti che il Registro Cenere non riesce più a riscuotere.',
			editedBody: `${CASA_IT}\n\nDa quest’inverno la Casa compra i debiti che [[Il Registro Cenere]] non riesce più a riscuotere, pagando in argento e chiedendo in cambio il silenzio.`
		},
		'ashen-ledger-undercuts-mercanti': {
			editSummary:
				'Il Registro Cenere: in questa stagione fa prezzi più bassi della Casa dei Mercanti su ogni prestito.',
			editedBody: `${LEDGER_IT} In questa stagione ha cominciato a offrire condizioni migliori di La Casa dei Mercanti su ogni prestito del Quartiere della Lanterna, tasso in argento compreso.`
		}
	}
});

const ALDRIC_MIXED = `Cacciato dalla watch nel disgelo dopo [[The Sable Winter]], he now answers to [[The Ashen Ledger]]. Beve ancora al [[The Gilded Rat]], nel posto d’angolo che nessuno gli chiede di lasciare.

## Standing in the city

Trecentoquaranta sworn prendevano la sua parola. Forty of them still would, ed è il numero per cui [[Corvin Ashe]] sta pagando.`;

const SENNAH_MIXED =
	'Tiene il [[The Gilded Rat]]. Era field surgeon during [[The Sable Winter]] e non ne parla, which is its own kind of talking about it.';

const RAT_MIXED =
	'Una inn nel Lantern Quarter. [[Mother Sennah]] la gestisce, and the corner seat by the stair è di qualcuno.';

const WINTER_MIXED = 'The year 1247, quando lo strait gelò e [[Cairnmouth]] morì di fame.';

const LEDGER_MIXED =
	'Una merchant bank che presta col coltello alla gola and keeps better records than the magistrate.';

const CASA_MIXED =
	'La Casa dei Mercanti tiene i suoi registri nel Quartiere della Lanterna, not far from the harbour of [[Valdoria]]. Nessuno entra senza un debito o una lettera di credito.\n\n## Il libro nero\n\nEvery loan viene scritto due volte. [[The Ashen Ledger]] è una rival, mai un’alleata.';

export const valdoriaReachMixed = twinOf(valdoriaReach, {
	id: 'valdoria-reach-mixed',
	name: 'Valdoria Reach, mixed',
	entries: {
		'aldric-vane': { body: ALDRIC_MIXED },
		'mother-sennah': { body: SENNAH_MIXED },
		'corvin-ashe': {
			body: 'Factor di [[The Ashen Ledger]]. Ha in mano most of the Lantern Quarter’s debt e nessuna simpatia.'
		},
		'iselde-wrenn': {
			body: 'Harbour magistrate. È stata lei a nominare [[Aldric Vane]], and then broke him, e non ha mai spiegato quale delle due rimpiange.'
		},
		valdoria: {
			body: 'Un free port di sei quartieri. Il Lantern Quarter è il più povero and the loudest.\n\n## The Watch\n\nTrecentoquaranta sworn, pagati male, currently senza capitano.'
		},
		'the-gilded-rat': { body: RAT_MIXED },
		cairnmouth: {
			body: 'Fishing town due giorni up the coast. Un terzo morì di fame in [[The Sable Winter]] quando [[The Sable Reach]] gelò. Captain Vane guidò la watch durante il secondo freeze, the winter after the thaw.'
		},
		'the-ashen-ledger': { body: LEDGER_MIXED },
		'the-valdoria-watch': { body: 'Trecentoquaranta sworn, pagati male and proud of it anyway.' },
		'the-sable-winter': { body: WINTER_MIXED },
		'la-casa-dei-mercanti': { body: CASA_MIXED },
		'smugglers-ledger': {
			body: 'A ledger che nessuno al tavolo ha letto, kept by whoever fa girare la merce nel Lantern Quarter quella settimana.\n\nIl carico di questa settimana non è passato dal molo, ma dalla back door della locanda.\n\nWhoever kept it dopo che [[Aldric Vane]] ha smesso di scrivere ha un’altra mano, but the same habit of saying less than they know.'
		}
	},
	cases: {
		'aldric-appointment-review': {
			editSummary: 'Aldric Vane: aggiunto che Iselde Wrenn is reviewing her appointments.',
			editedBody: `${ALDRIC_MIXED}\n\nGli è arrivata voce that [[Iselde Wrenn]] sta riesaminando every appointment prima della gelata, including his.`
		},
		'gilded-rat-turns-away-collectors': {
			editSummary: 'The Gilded Rat: Sennah turns away i collectors del Ledger.',
			editedBody: `${RAT_MIXED}\n\nSennah ha cominciato a mandare via i collectors di [[The Ashen Ledger]] alla porta.`
		},
		'sable-winter-timeline-revision': {
			editSummary: 'The Sable Winter: il peggio del freeze in una sola settimana.',
			editedBody: `${WINTER_MIXED} Gli storici ora datano the worst of the freeze a una sola settimana di Deepwinter.`
		},
		'mercanti-buys-ashen-ledger-debt': {
			editSummary: 'La Casa compra i debts che l’Ashen Ledger non riscuote.',
			editedBody: `${CASA_MIXED}\n\nDa quest’inverno la Casa buys up the debts che [[The Ashen Ledger]] non riesce più a riscuotere.`
		},
		'ashen-ledger-undercuts-mercanti': {
			editSummary: 'The Ashen Ledger undercuts La Casa dei Mercanti su ogni prestito.',
			editedBody: `${LEDGER_MIXED} Questa stagione fa prezzi più bassi di La Casa dei Mercanti on every loan del Lantern Quarter.`
		}
	}
});
