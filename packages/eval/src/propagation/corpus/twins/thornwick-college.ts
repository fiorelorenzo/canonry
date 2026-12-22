/** Thornwick College as an Italian GM writes it, and written in both languages. */
import { thornwickCollege } from '../thornwick-college.js';
import { twinOf } from './twin.js';

const ASTROLABE_IT =
	'È custodito nella [[Cripta Sommersa]]. Nessuno tra i vivi ricorda di averlo visto funzionare a dovere, e la crepa non l’ha mai trovata nessuno.';
const PROVOST_IT =
	'Rettrice del [[Collegio di Thornwick]] da undici anni, l’ultima che apre ancora il portone con le sue mani le mattine d’esame.';
const EXAM_IT =
	'L’esame che ogni rettore fondatore del [[Collegio di Thornwick]] doveva superare di persona. Da quattro generazioni nessuno lo pretende più.';

export const thornwickCollegeItalian = twinOf(thornwickCollege, {
	id: 'thornwick-college-it',
	name: 'Il Collegio di Thornwick',
	entries: {
		'provost-wenna-dael': {
			name: 'La Rettrice Wenna Dael',
			aliases: ['Wenna Dael', 'Rettrice Wenna Dael'],
			body: PROVOST_IT
		},
		'rook-adair': {
			body: 'Terzo anno al [[Collegio di Thornwick]], apprendista del [[Magister Corin Fell]] da quando il suo primo maestro fu cacciato.'
		},
		'magister-corin-fell': {
			name: 'Il Magister Corin Fell',
			aliases: ['Magister Corin Fell', 'Magister Fell'],
			body: 'Custode della [[Cripta Sommersa]] e il più severo del corpo docente. Risponde solo alla [[Rettrice Wenna Dael]].'
		},
		'thornwick-college': {
			name: 'Il Collegio di Thornwick',
			aliases: ['Collegio di Thornwick'],
			body: 'Un collegio di sette torri scavato nella scogliera. Metà della biblioteca è più vecchia del regno che la finanzia.\n\n## La rivalità\n\nA ogni sessione d’esami torna la vecchia ruggine col [[Collegio di Blackmere]], anche se nessuno ricorda com’è cominciata.'
		},
		'the-sunken-vault': {
			name: 'La Cripta Sommersa',
			aliases: ['Cripta Sommersa'],
			body: 'La stanza più bassa del [[Collegio di Thornwick]], dove finisce tutto quello che è troppo pericoloso per stare sugli scaffali.'
		},
		'the-cracked-astrolabe': {
			name: 'L’Astrolabio Incrinato',
			aliases: ['Astrolabio Incrinato'],
			body: ASTROLABE_IT
		},
		'blackmere-college': {
			name: 'Il Collegio di Blackmere',
			aliases: ['Collegio di Blackmere'],
			body: 'Il rivale di Thornwick oltre lo stretto. I suoi studenti affrontano la stessa commissione d’esame dei nostri, e ogni anno ci ridono su, comunque sia andata.'
		},
		'the-founding-exam': {
			name: 'L’Esame di Fondazione',
			aliases: ['Esame di Fondazione'],
			body: EXAM_IT
		}
	},
	cases: {
		'astrolabe-second-crack': {
			editSummary:
				'L’Astrolabio Incrinato: di notte Rook Adair ha trovato una seconda crepa, in una stanza di cui non doveva avere la chiave.',
			editedBody: `${ASTROLABE_IT}\n\nStanotte [[Rook Adair]] ha trovato una seconda crepa, in una stanza di cui non avrebbe dovuto avere la chiave.`
		},
		'provost-summons-fell': {
			editSummary:
				'La Rettrice Wenna Dael: questa settimana ha convocato il Magister Corin Fell per le irregolarità nel registro della Cripta.',
			editedBody: `${PROVOST_IT}\n\nQuesta settimana ha convocato il [[Magister Corin Fell]] perché spieghi alcune irregolarità nel registro della Cripta.`
		},
		'founding-exam-scandal-uncovered': {
			editSummary:
				'L’Esame di Fondazione: un verbale ritrovato dice che fu abolito di nascosto dopo che un rettore era stato bocciato davanti a tutto il collegio.',
			editedBody: `${EXAM_IT}\n\nUn verbale ritrovato mostra che l’esame fu abolito di nascosto dopo che un rettore era stato bocciato davanti a tutto il collegio.`
		}
	}
});

const ASTROLABE_MIXED =
	'Held in [[The Sunken Vault]]. Non funziona come si deve since before anyone alive was born.';
const PROVOST_MIXED =
	'Provost di [[Thornwick College]] da undici anni, the last one che apre ancora il portone le mattine d’esame.';
const EXAM_MIXED =
	'The exam che ogni founding provost di [[Thornwick College]] doveva passare di persona. Nessuno lo chiede più.';

export const thornwickCollegeMixed = twinOf(thornwickCollege, {
	id: 'thornwick-college-mixed',
	name: 'Thornwick College, mixed',
	entries: {
		'provost-wenna-dael': { body: PROVOST_MIXED },
		'rook-adair': {
			body: 'Third-year al [[Thornwick College]], apprentice di [[Magister Corin Fell]] da quando il primo mentor fu cacciato.'
		},
		'magister-corin-fell': {
			body: 'Keeper del [[Sunken Vault]] e il marker più severo della faculty. Risponde solo a [[Provost Wenna Dael]].'
		},
		'thornwick-college': {
			body: 'Un college di sette torri sulla cliff. Half its library è più vecchia del regno.\n\n## Rivalry\n\nLa rivalità con [[Blackmere College]] torna every exam season.'
		},
		'the-sunken-vault': {
			body: 'La stanza più bassa di [[Thornwick College]], dove si tiene ciò che è too dangerous to shelve.'
		},
		'the-cracked-astrolabe': { body: ASTROLABE_MIXED },
		'blackmere-college': {
			body: 'Il rival di Thornwick across the strait. Stessa exam board, e ogni anno ridono del risultato.'
		},
		'the-founding-exam': { body: EXAM_MIXED }
	},
	cases: {
		'astrolabe-second-crack': {
			editSummary: 'Rook Adair ha trovato una second crack nel Cracked Astrolabe.',
			editedBody: `${ASTROLABE_MIXED}\n\nStanotte [[Rook Adair]] ha trovato una second crack, in a room he should not have had a key to.`
		},
		'provost-summons-fell': {
			editSummary: 'La Provost convoca il Magister Fell per il Vault ledger.',
			editedBody: `${PROVOST_MIXED}\n\nQuesta settimana ha summoned [[Magister Corin Fell]] per irregolarità nel Vault ledger.`
		},
		'founding-exam-scandal-uncovered': {
			editSummary: 'The Founding Exam: abolito dopo che un provost fu bocciato.',
			editedBody: `${EXAM_MIXED}\n\nA newly found minute mostra che the exam fu abolito in silenzio dopo che un provost had failed it davanti a tutti.`
		}
	}
});
