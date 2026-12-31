/**
 * The home page's example world, invented for it: a corner of Valdoria, six sessions long.
 * Nothing here calls a server or a model, and the proposals are written in advance.
 */
import type { Locale } from '#lib/i18n.ts';

export type DemoKind = 'character' | 'place' | 'faction' | 'event' | 'item';

export interface DemoEntry {
	id: string;
	kind: DemoKind;
	name: Record<Locale, string>;
	/** The first session the entry is heard of. */
	since: number;
	/** Where it is, from that session on: `[session, place]`, in order. */
	stays: [number, string][];
}

function entry(
	id: string,
	kind: DemoKind,
	en: string,
	it: string,
	since = 1,
	stays: [number, string][] | string = []
): DemoEntry {
	return {
		id,
		kind,
		name: { en, it },
		since,
		stays: typeof stays === 'string' ? [[since, stays]] : stays
	};
}

export const ENTRIES: DemoEntry[] = [
	entry('valdoria', 'place', 'Valdoria', 'Valdoria'),
	entry('lantern', 'place', 'Lantern Quarter', 'Lanterna'),
	entry('rat', 'place', 'The Gilded Rat', 'Il Ratto Dorato'),
	entry('barracks', 'place', 'Barracks', 'Caserma'),
	entry('dock', 'place', 'Old Dock', 'Molo Vecchio'),
	entry('market', 'place', 'High Market', 'Mercato Alto'),
	entry('cairn', 'place', 'Cairnmouth', 'Cairnmouth'),
	entry('lighthouse', 'place', 'The lighthouse', 'Il faro'),
	entry('crypt', 'place', 'Salt crypt', 'Cripta di sale'),
	entry('sable', 'place', 'Sable Lands', 'Terre di Sable'),
	entry('tower', 'place', 'Tower of winds', 'Torre dei venti', 3),
	entry('brina', 'place', 'Brina', 'Brina'),
	entry('aldric', 'character', 'Aldric Vane', 'Aldric Vane', 1, [
		[1, 'barracks'],
		[2, 'dock'],
		[3, 'barracks'],
		[4, 'rat'],
		[5, 'crypt'],
		[6, 'lighthouse']
	]),
	entry('iselde', 'character', 'Iselde Wrenn', 'Iselde Wrenn', 1, [
		[1, 'market'],
		[4, 'barracks']
	]),
	entry('corvin', 'character', 'Corvin Ashe', 'Corvin Ashe', 1, [
		[1, 'crypt'],
		[3, 'market'],
		[5, 'crypt']
	]),
	entry('sennah', 'character', 'Mother Sennah', 'Madre Sennah', 1, [
		[1, 'rat'],
		[6, 'lighthouse']
	]),
	entry('tavey', 'character', 'Old Tavey', 'Vecchio Tavey', 1, 'dock'),
	entry('rook', 'character', 'Rook Adair', 'Rook Adair', 2, [
		[2, 'market'],
		[3, 'tower']
	]),
	entry('ysolt', 'character', 'Ysolt Corr', 'Ysolt Corr', 1, [
		[1, 'dock'],
		[2, 'lighthouse'],
		[4, 'dock']
	]),
	entry('bram', 'character', 'Bram', 'Bram', 1, [
		[1, 'lighthouse'],
		[3, 'brina'],
		[5, 'lighthouse']
	]),
	entry('odile', 'character', 'Odile', 'Odile', 3, [
		[3, 'brina'],
		[4, 'tower']
	]),
	entry('fenn', 'character', 'Fenn', 'Fenn', 1, [
		[1, 'market'],
		[2, 'rat'],
		[5, 'market']
	]),
	entry('maelis', 'character', 'Maelis', 'Maelis', 4, [
		[4, 'brina'],
		[5, 'lantern']
	]),
	entry('torvald', 'character', 'Torvald', 'Torvald', 1, [
		[1, 'barracks'],
		[5, 'dock']
	]),
	entry('nives', 'character', 'Nives', 'Nives', 2, 'rat'),
	entry('ruggero', 'character', 'Ruggero', 'Ruggero', 3, [
		[3, 'market'],
		[6, 'barracks']
	]),
	entry('watch', 'faction', 'Valdoria Watch', 'Guardia di Valdoria', 1, 'barracks'),
	entry('merchants', 'faction', 'House of Merchants', 'Casa dei Mercanti', 1, 'market'),
	entry('ledger', 'faction', 'Ashen Ledger', 'Registro di Cenere', 1, 'crypt'),
	entry('concord', 'faction', 'Drowned Concord', 'Concordia Annegata', 2, 'dock'),
	entry('cartographers', 'faction', 'Cartographers', 'Cartografi', 3, 'tower'),
	entry('drowning', 'event', 'The drowning', 'L’annegamento', 2, 'dock'),
	entry('winter', 'event', 'Black winter', 'Inverno Nero', 3, 'brina'),
	entry('dismissal', 'event', 'The dismissal', 'Il congedo', 4, 'barracks'),
	entry('debts', 'item', 'Ledger of debts', 'Libro dei debiti', 1, [
		[1, 'rat'],
		[5, 'crypt']
	]),
	entry('astrolabe', 'item', 'Broken astrolabe', 'Astrolabio rotto', 3, 'tower'),
	entry('key', 'item', 'Salt key', 'Chiave di sale', 2, [
		[2, 'dock'],
		[4, 'crypt']
	]),
	entry('bell', 'item', 'Silent bell', 'Campana muta', 1, 'dock')
];

/** Which places are inside which. */
export const WITHIN: [string, string][] = [
	['lantern', 'valdoria'],
	['rat', 'lantern'],
	['barracks', 'lantern'],
	['dock', 'valdoria'],
	['market', 'valdoria'],
	['lighthouse', 'cairn'],
	['crypt', 'cairn'],
	['tower', 'sable'],
	['brina', 'sable']
];

/** The other links: `[from, to, since, English, Italian]`. */
export const LINKS: [string, string, number, string, string][] = [
	['aldric', 'watch', 1, 'commands', 'comanda'],
	['aldric', 'dismissal', 4, 'is dismissed at', 'è congedato in'],
	['dismissal', 'watch', 4, 'concerns', 'riguarda'],
	['ledger', 'aldric', 5, 'employs', 'impiega'],
	['iselde', 'watch', 4, 'commands', 'comanda'],
	['iselde', 'aldric', 1, 'appointed', 'nomina'],
	['sennah', 'aldric', 1, 'shields', 'protegge'],
	['aldric', 'rat', 1, 'drinks at', 'beve a'],
	['sennah', 'rat', 1, 'runs', 'tiene'],
	['corvin', 'ledger', 1, 'leads', 'guida'],
	['corvin', 'merchants', 3, 'owes money to', 'deve soldi a'],
	['debts', 'corvin', 5, 'implicates', 'incrimina'],
	['debts', 'rat', 1, 'is kept at', 'si trova in'],
	['fenn', 'merchants', 1, 'works for', 'lavora per'],
	['ruggero', 'merchants', 3, 'leads', 'guida'],
	['tavey', 'drowning', 2, 'saw', 'ha visto'],
	['concord', 'drowning', 2, 'claims', 'rivendica'],
	['ysolt', 'tavey', 1, 'is the sister of', 'è sorella di'],
	['ysolt', 'concord', 2, 'belongs to', 'fa parte di'],
	['key', 'crypt', 2, 'opens', 'apre'],
	['ysolt', 'key', 2, 'carries', 'porta'],
	['bram', 'lighthouse', 1, 'keeps', 'custodisce'],
	['bram', 'sennah', 6, 'ferries', 'traghetta'],
	['winter', 'tower', 3, 'cuts off', 'isola'],
	['odile', 'cartographers', 3, 'belongs to', 'fa parte di'],
	['rook', 'astrolabe', 3, 'looks for', 'cerca'],
	['rook', 'cartographers', 3, 'belongs to', 'fa parte di'],
	['torvald', 'watch', 1, 'serves in', 'fa parte di'],
	['torvald', 'aldric', 1, 'is a friend of', 'è amico di'],
	['nives', 'sennah', 2, 'is the daughter of', 'è figlia di'],
	['maelis', 'winter', 4, 'flees', 'fugge da'],
	['maelis', 'sennah', 5, 'is a guest of', 'è ospite di'],
	['aldric', 'lighthouse', 6, 'dies at', 'muore al']
];

export const SESSIONS: Record<Locale, string[]> = {
	en: [
		'Aldric commands the watch',
		'A body at the Old Dock',
		'Black winter arrives',
		'Aldric is dismissed',
		'Corvin hires Aldric',
		'Aldric dies at the lighthouse'
	],
	it: [
		'Aldric comanda la Guardia',
		'Un corpo al Molo Vecchio',
		'Arriva l’Inverno Nero',
		'Aldric viene congedato',
		'Corvin assolda Aldric',
		'Aldric muore al faro'
	]
};

/** The session the opening shows the world at. */
export const OPENING_SESSION = 5;

/** The entries of the opening's map, and the fewer of a narrow screen. */
export const OPENING = [
	'aldric',
	'iselde',
	'corvin',
	'sennah',
	'torvald',
	'nives',
	'tavey',
	'ysolt',
	'maelis',
	'watch',
	'merchants',
	'ledger',
	'rat',
	'lantern',
	'barracks',
	'crypt',
	'dock',
	'drowning',
	'dismissal',
	'winter',
	'debts',
	'key'
];
export const OPENING_NARROW = [
	'aldric',
	'iselde',
	'corvin',
	'sennah',
	'torvald',
	'nives',
	'watch',
	'ledger',
	'rat',
	'lantern',
	'barracks',
	'debts',
	'dismissal'
];

export type ChangeKey = 'death' | 'fire' | 'betrayal';

export interface Change {
	key: ChangeKey;
	/** The entry the change is made to. */
	from: string;
	label: Record<Locale, string>;
	/** The entries it reaches, all within two links of `from`. */
	touched: string[];
	/** The sentence of an entry, and the one proposed in its place. */
	proposals: { entry: string; en: [string, string]; it: [string, string] }[];
}

export const CHANGES: Change[] = [
	{
		key: 'death',
		from: 'aldric',
		label: { en: 'Aldric dies', it: 'Aldric muore' },
		touched: ['sennah', 'ledger', 'rat', 'torvald', 'nives', 'corvin'],
		proposals: [
			{
				entry: 'sennah',
				en: ['She shields Aldric.', 'She buried Aldric.'],
				it: ['Protegge Aldric.', 'Ha sepolto Aldric.']
			},
			{
				entry: 'ledger',
				en: ['It employs Aldric Vane.', 'It lost its man at the lighthouse.'],
				it: ['Impiega Aldric Vane.', 'Ha perso il suo uomo al faro.']
			},
			{
				entry: 'rat',
				en: ['Aldric drinks at the corner table.', 'The corner table is empty.'],
				it: ['Aldric beve all’angolo.', 'Il posto all’angolo è vuoto.']
			}
		]
	},
	{
		key: 'fire',
		from: 'rat',
		label: { en: 'The Rat burns', it: 'Il Ratto brucia' },
		touched: ['aldric', 'sennah', 'nives', 'debts', 'lantern', 'maelis'],
		proposals: [
			{
				entry: 'debts',
				en: ['It lies under the counter.', 'It burned with the counter.'],
				it: ['Sta sotto il bancone.', 'È bruciato con il bancone.']
			},
			{
				entry: 'sennah',
				en: ['She runs the inn.', 'She sleeps at the barracks.'],
				it: ['Tiene la locanda.', 'Dorme alla caserma.']
			},
			{
				entry: 'lantern',
				en: ['An inn and the barracks.', 'Only the barracks is left.'],
				it: ['Una locanda e la caserma.', 'Resta solo la caserma.']
			}
		]
	},
	{
		key: 'betrayal',
		from: 'iselde',
		label: { en: 'Iselde betrays', it: 'Iselde tradisce' },
		touched: ['watch', 'aldric', 'barracks', 'torvald', 'dismissal'],
		proposals: [
			{
				entry: 'watch',
				en: ['Iselde Wrenn commands it.', 'It has no commander.'],
				it: ['La comanda Iselde Wrenn.', 'Non ha un comandante.']
			},
			{
				entry: 'torvald',
				en: ['He takes orders from Iselde.', 'He is looking for Aldric.'],
				it: ['Obbedisce a Iselde.', 'Cerca Aldric.']
			},
			{
				entry: 'barracks',
				en: ['Open day and night.', 'The doors are barred.'],
				it: ['Aperta giorno e notte.', 'Le porte sono sbarrate.']
			}
		]
	}
];

const BY_ID = new Map(ENTRIES.map((each) => [each.id, each]));
export const entryOf = (id: string): DemoEntry => BY_ID.get(id)!;

/** The place an entry is at, at a session. */
export function placeAt(of: DemoEntry, session: number): string | undefined {
	return of.stays.findLast(([from]) => from <= session)?.[1];
}
