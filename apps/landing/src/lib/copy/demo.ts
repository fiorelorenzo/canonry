/**
 * The home page demo: one sentence of Valdoria Reach, the entries each version of it
 * touches and the proposals written for them in advance. Nothing here calls a model, and the
 * page says so. Entity names are the same in both languages, as they are in the product.
 */
import type { IconName } from '#lib/components/Icon.svelte';
import type { Locale } from '#lib/i18n.ts';

export type NodeKey =
	'watch' | 'ledger' | 'gilded' | 'iselde' | 'sennah' | 'valdoria' | 'scene' | 'cairn';

/** Where each entry sits in the chart, and the icon of its kind. Aldric is at the centre. */
export const NODES: Record<NodeKey, { icon: IconName; x: number; y: number }> = {
	watch: { icon: 'flag', x: 200, y: 40 },
	ledger: { icon: 'flag', x: 332, y: 90 },
	gilded: { icon: 'map-pin', x: 68, y: 90 },
	iselde: { icon: 'user', x: 346, y: 210 },
	sennah: { icon: 'user', x: 58, y: 210 },
	valdoria: { icon: 'map-pin', x: 302, y: 320 },
	scene: { icon: 'scroll-text', x: 90, y: 320 },
	cairn: { icon: 'map-pin', x: 200, y: 332 }
};

/** What the canon already links to Aldric before the sentence changes. */
export const LINKED: NodeKey[] = ['gilded', 'watch', 'iselde', 'sennah', 'valdoria', 'scene'];

export interface Part {
	text: string;
	change?: 'removed' | 'proposed';
}

export interface Proposal {
	key: NodeKey;
	diff: Part[];
}

export interface Variant {
	label: string;
	sentence: string;
	/** The words of the sentence each proposal quotes as its evidence. */
	quote: string;
	touched: NodeKey[];
	proposals: Proposal[];
}

const NAMES: Record<NodeKey, string> = {
	watch: 'Valdoria Watch',
	ledger: 'Ashen Ledger',
	gilded: 'The Gilded Rat',
	iselde: 'Iselde Wrenn',
	sennah: 'Mother Sennah',
	valdoria: 'Valdoria',
	scene: 'Act 2, scene 3',
	cairn: 'Cairnmouth'
};

const enVariants: Variant[] = [
	{
		label: 'He stays captain of the watch',
		sentence: 'Captain of the Valdoria Watch, forty sworn under him in the Lantern Quarter.',
		quote: '',
		touched: [],
		proposals: []
	},
	{
		label: 'He is dismissed',
		sentence:
			'Dismissed from the watch in the thaw after the Sable Winter, he now answers to the Ashen Ledger.',
		quote: 'Dismissed from the watch in the thaw after the Sable Winter',
		touched: ['gilded', 'watch', 'ledger', 'iselde', 'valdoria', 'sennah', 'scene'],
		proposals: [
			{
				key: 'gilded',
				diff: [
					{ text: 'He drinks unbothered, ' },
					{ text: 'because the watch is his.', change: 'removed' },
					{ text: ' ' },
					{ text: 'at the corner table, though the watch is no longer his.', change: 'proposed' }
				]
			},
			{
				key: 'watch',
				diff: [
					{ text: 'It is led by ' },
					{ text: 'Captain Aldric Vane.', change: 'removed' },
					{ text: ' ' },
					{ text: 'a captain not yet appointed.', change: 'proposed' }
				]
			},
			{
				key: 'iselde',
				diff: [
					{ text: 'She appointed Aldric Vane captain' },
					{ text: ', and he has since been dismissed from the watch.', change: 'proposed' }
				]
			}
		]
	},
	{
		label: 'He dies at Cairnmouth',
		sentence: 'He died at Cairnmouth in the second frost, with the watch still under his command.',
		quote: 'He died at Cairnmouth in the second frost',
		touched: ['sennah', 'watch', 'cairn', 'gilded', 'iselde'],
		proposals: [
			{
				key: 'sennah',
				diff: [
					{ text: 'For Aldric she ' },
					{ text: 'chalks up the tab and never presents it.', change: 'removed' },
					{ text: ' ' },
					{ text: 'still keeps the tab open, and will not wipe it.', change: 'proposed' }
				]
			},
			{
				key: 'watch',
				diff: [
					{ text: 'It is led by ' },
					{ text: 'Captain Aldric Vane.', change: 'removed' },
					{ text: ' ' },
					{ text: 'a new captain, after Vane’s death at Cairnmouth.', change: 'proposed' }
				]
			},
			{
				key: 'cairn',
				diff: [{ text: 'Aldric Vane died here, in the second frost.', change: 'proposed' }]
			}
		]
	}
];

const itVariants: Variant[] = [
	{
		label: 'Resta capitano della guardia',
		sentence:
			'Capitano della Valdoria Watch, quaranta uomini a lui giurati nel quartiere della Lanterna.',
		quote: '',
		touched: [],
		proposals: []
	},
	{
		label: 'Viene congedato',
		sentence:
			'Congedato dalla guardia nel disgelo dopo il Sable Winter, ora risponde all’Ashen Ledger.',
		quote: 'Congedato dalla guardia nel disgelo dopo il Sable Winter',
		touched: enVariants[1]!.touched,
		proposals: [
			{
				key: 'gilded',
				diff: [
					{ text: 'Beve indisturbato, ' },
					{ text: 'perché la guardia è sua.', change: 'removed' },
					{ text: ' ' },
					{ text: 'al tavolo d’angolo, anche se la guardia non è più sua.', change: 'proposed' }
				]
			},
			{
				key: 'watch',
				diff: [
					{ text: 'La guida ' },
					{ text: 'il capitano Aldric Vane.', change: 'removed' },
					{ text: ' ' },
					{ text: 'un capitano che non è ancora stato nominato.', change: 'proposed' }
				]
			},
			{
				key: 'iselde',
				diff: [
					{ text: 'Ha nominato Aldric Vane capitano' },
					{ text: ', e da allora lui è stato congedato dalla guardia.', change: 'proposed' }
				]
			}
		]
	},
	{
		label: 'Muore a Cairnmouth',
		sentence: 'È morto a Cairnmouth nella seconda gelata, con la guardia ancora al suo comando.',
		quote: 'È morto a Cairnmouth nella seconda gelata',
		touched: enVariants[2]!.touched,
		proposals: [
			{
				key: 'sennah',
				diff: [
					{ text: 'Ad Aldric ' },
					{ text: 'segna il conto e non glielo presenta mai.', change: 'removed' },
					{ text: ' ' },
					{ text: 'tiene ancora aperto il conto, e non lo cancella.', change: 'proposed' }
				]
			},
			{
				key: 'watch',
				diff: [
					{ text: 'La guida ' },
					{ text: 'il capitano Aldric Vane.', change: 'removed' },
					{ text: ' ' },
					{ text: 'un nuovo capitano, dopo la morte di Vane a Cairnmouth.', change: 'proposed' }
				]
			},
			{
				key: 'cairn',
				diff: [{ text: 'Qui è morto Aldric Vane, nella seconda gelata.', change: 'proposed' }]
			}
		]
	}
];

const en = {
	chooseHeading: 'Change a sentence',
	chartHeading: 'See what it touches',
	decideHeading: 'You decide',
	entryKind: 'A character of Valdoria Reach',
	rest: 'He was a methodical man: he counted the exits of a room before sitting down.',
	question: 'What happens to Aldric?',
	names: NAMES,
	chartLabel: (linked: string, proposed: string) =>
		proposed
			? `Aldric Vane’s links. In the canon: ${linked}. Proposed: ${proposed}.`
			: `Aldric Vane’s links, all in the canon: ${linked}.`,
	legendCanon: 'In the canon',
	legendProposed: 'Proposed',
	idleHead: 'Waiting for you.',
	idleText: 'Choose what happens to Aldric and I’ll show you which entries it touches.',
	touches: (count: number) => `The change touches ${count} entries.`,
	oneByOne: 'You decide, one at a time.',
	nextHead: 'Next entry.',
	nextText: 'It has its own sentence and its own decision.',
	enoughHead: 'That is enough for now.',
	enoughText: 'The rest can wait.',
	acceptedHead: 'Done.',
	acceptedText: (name: string) => `${name} is now in the canon, with the sentence it came from.`,
	rejectedHead: 'Left as it was.',
	rejectedText: (name: string) => `Nothing changes in ${name}.`,
	undoneHead: 'Waiting for you.',
	undoneText: 'Accept it, discard it, or leave everything as it is.',
	position: (at: number, of: number) => `${at} of ${of}`,
	removed: 'Removed:',
	added: 'Proposed:',
	from: 'from Aldric Vane, the sentence you changed',
	accept: 'Accept',
	reject: 'Discard',
	accepted: 'Accepted',
	rejected: 'Discarded',
	next: 'Next',
	undo: 'Undo',
	remaining: (count: number) => `The other ${count} are waiting for you.`,
	remainingText:
		'In your world you find them under To decide, each with its sentence. Until you accept them, the canon stays as it is.',
	signUp: 'Create your account',
	restart: 'Start again',
	footnote:
		'An example on Valdoria Reach. No model runs here: the proposals on this page were written beforehand.',
	variants: enVariants
};

const it: typeof en = {
	chooseHeading: 'Cambia una frase',
	chartHeading: 'Guarda cosa tocca',
	decideHeading: 'Decidi tu',
	entryKind: 'Personaggio di Valdoria Reach',
	rest: 'Era un uomo metodico: contava le uscite di una stanza prima di sedersi.',
	question: 'Che cosa succede ad Aldric?',
	names: { ...NAMES, scene: 'Atto 2, scena 3' },
	chartLabel: (linked: string, proposed: string) =>
		proposed
			? `I legami di Aldric Vane. Nel canone: ${linked}. Proposti: ${proposed}.`
			: `I legami di Aldric Vane, tutti nel canone: ${linked}.`,
	legendCanon: 'Nel canone',
	legendProposed: 'Proposto',
	idleHead: 'Ti aspetto.',
	idleText: 'Scegli cosa succede ad Aldric e ti mostro quali voci ne risentono.',
	touches: (count: number) => `La modifica tocca ${count} voci.`,
	oneByOne: 'Decidi tu, una alla volta.',
	nextHead: 'Prossima voce.',
	nextText: 'Ha la sua frase e la sua decisione.',
	enoughHead: 'Per ora basta così.',
	enoughText: 'Il resto aspetta.',
	acceptedHead: 'Fatto.',
	acceptedText: (name: string) => `${name} ora è nel canone, con la frase da cui viene.`,
	rejectedHead: 'Lasciata com’era.',
	rejectedText: (name: string) => `Di ${name} non cambia niente.`,
	undoneHead: 'Ti aspetto.',
	undoneText: 'Accetta, scarta, oppure lascia tutto com’è.',
	position: (at: number, of: number) => `${at} di ${of}`,
	removed: 'Rimosso:',
	added: 'Proposto:',
	from: 'da Aldric Vane, la frase che hai cambiato',
	accept: 'Accetta',
	reject: 'Scarta',
	accepted: 'Accettata',
	rejected: 'Scartata',
	next: 'Avanti',
	undo: 'Annulla',
	remaining: (count: number) => `Le altre ${count} ti aspettano.`,
	remainingText:
		'Nel tuo mondo le trovi in Da decidere, ognuna con la sua frase. Finché non le accetti, il canone resta com’è.',
	signUp: 'Crea il tuo account',
	restart: 'Ricomincia',
	footnote:
		'Esempio su Valdoria Reach. Qui non gira nessun modello: le proposte di questa pagina sono scritte prima.',
	variants: itVariants
};

export type DemoCopy = typeof en;
export const DEMO: Record<Locale, DemoCopy> = { en, it };
