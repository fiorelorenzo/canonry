/**
 * Brackwater Mire for the reading eval, in English, as an Italian GM writes it, and written in
 * both.
 */
import type { ExpectedFlag } from '../../constraints/types.js';
import type { EvalReading, ReadingEntity, ReadingWorld } from '../types.js';

const reads = (
	subject: string,
	predicate: string,
	object: string,
	sentence: string
): EvalReading => ({ subject, predicate, object, sentence });

const twoPlaces = (item: string, first: string, second: string): ExpectedFlag => ({
	rule: 'two_places',
	about: item,
	claims: [`${item} located_in ${first}`, `${item} located_in ${second}`]
});

const twoStates = (who: string, first: string, second: string): ExpectedFlag => ({
	rule: 'functional_overlap',
	about: who,
	claims: [`${who} status "${first}"`, `${who} status "${second}"`]
});

const CAST: ReadingEntity[] = [
	{ slug: 'ysolt-corr', name: 'Ysolt Corr', kind: 'character', aliases: ['the Toll-Keeper'] },
	{ slug: 'brant-kessel', name: 'Brant Kessel', kind: 'character', aliases: ['Brant'] },
	{ slug: 'old-tavey', name: 'Old Tavey', kind: 'character' },
	{ slug: 'brackwater-landing', name: 'Brackwater Landing', kind: 'place' },
	{ slug: 'the-sunken-road', name: 'The Sunken Road', kind: 'place' },
	{ slug: 'taveys-hut', name: "Tavey's Hut", kind: 'place' },
	{ slug: 'the-toll-wardens', name: 'The Toll Wardens', kind: 'faction' },
	{ slug: 'the-drowned-chart', name: 'The Drowned Chart', kind: 'faction' },
	{ slug: 'the-ledger-stone', name: 'The Ledger Stone', kind: 'item' }
];

export const brackwaterMireEnglish: ReadingWorld = {
	id: 'brackwater-mire',
	name: 'Brackwater Mire',
	locale: 'en',
	entities: CAST,
	cases: [
		{
			id: 'toll-keeper',
			entry: 'ysolt-corr',
			body: 'She is a member of [[The Toll Wardens]]. She has never once miscounted, which is why smugglers hate her.',
			expect: [
				reads(
					'Ysolt Corr',
					'member_of',
					'The Toll Wardens',
					'She is a member of [[The Toll Wardens]].'
				)
			],
			drafts: [],
			rationale: 'A stated membership, and a second sentence that states no edge.'
		},
		{
			id: 'captain',
			entry: 'brant-kessel',
			body: 'He commands [[The Drowned Chart]]. People say he once drowned a Warden, but nobody has proved it.',
			expect: [
				reads('Brant Kessel', 'commands', 'The Drowned Chart', 'He commands [[The Drowned Chart]].')
			],
			drafts: [],
			rationale: 'The command is stated, the drowning is a rumour.'
		},
		{
			id: 'stone',
			entry: 'the-ledger-stone',
			body: 'It stands at [[Brackwater Landing]] and records every toll. The Grey Ferry carries the stonecutters out to it each spring.',
			expect: [
				reads(
					'The Ledger Stone',
					'located_in',
					'Brackwater Landing',
					'It stands at [[Brackwater Landing]] and records every toll.'
				)
			],
			drafts: ['Grey Ferry'],
			rationale: 'Where the stone is, and a ferry with no entry.'
		},
		{
			id: 'hut',
			entry: 'taveys-hut',
			body: '[[The Ledger Stone]] has been hidden here since the last market.',
			expect: [
				reads(
					'The Ledger Stone',
					'located_in',
					"Tavey's Hut",
					'[[The Ledger Stone]] has been hidden here since the last market.'
				),
				reads(
					'The Ledger Stone',
					'status',
					'hidden',
					'[[The Ledger Stone]] has been hidden here since the last market.'
				)
			],
			drafts: [],
			rationale: 'A second place for the same stone.'
		},
		{
			id: 'status-first',
			entry: 'brant-kessel',
			body: 'Brant Kessel is dead.',
			expect: [reads('Brant Kessel', 'status', 'dead', 'Brant Kessel is dead.')],
			drafts: [],
			rationale: 'A death stated outright.'
		},
		{
			id: 'status-second',
			entry: 'ysolt-corr',
			body: 'Old Tavey swears that [[Brant Kessel]] is still alive, and Old Tavey has been wrong before.',
			expect: [],
			drafts: [],
			rationale: 'One character swearing to something is not the entry stating it.'
		},
		{
			id: 'status-alive',
			entry: 'the-drowned-chart',
			body: '[[Brant]] is alive and runs salt past the toll most nights.',
			expect: [
				reads(
					'Brant Kessel',
					'status',
					'alive',
					'[[Brant]] is alive and runs salt past the toll most nights.'
				)
			],
			drafts: [],
			rationale: 'The same man, alive, said by the ring he runs.'
		}
	],
	contradictions: [
		{
			id: 'the-stone-in-two-places',
			cases: ['stone', 'hut'],
			expect: [twoPlaces('The Ledger Stone', 'Brackwater Landing', "Tavey's Hut")],
			rationale: 'One stone, two places.'
		},
		{
			id: 'dead-and-alive',
			cases: ['status-first', 'status-alive'],
			expect: [twoStates('Brant Kessel', 'dead', 'alive')],
			rationale: 'Two states of one man.'
		},
		{
			id: 'hearsay-raises-nothing',
			cases: ['status-first', 'status-second'],
			expect: [],
			rationale: 'What Old Tavey swears is no claim.'
		}
	]
};

const ITALIAN_CAST: ReadingEntity[] = [
	{ slug: 'ysolt-corr', name: 'Ysolt Corr', kind: 'character', aliases: ['la Gabelliera'] },
	{ slug: 'brant-kessel', name: 'Brant Kessel', kind: 'character', aliases: ['Brant'] },
	{ slug: 'old-tavey', name: 'La Vecchia Tavey', kind: 'character' },
	{ slug: 'brackwater-landing', name: "L'Approdo Salmastro", kind: 'place' },
	{ slug: 'the-sunken-road', name: 'La Strada Sommersa', kind: 'place' },
	{ slug: 'taveys-hut', name: 'La Capanna di Tavey', kind: 'place' },
	{ slug: 'the-toll-wardens', name: 'I Custodi del Pedaggio', kind: 'faction' },
	{ slug: 'the-drowned-chart', name: 'La Carta Annegata', kind: 'faction' },
	{ slug: 'the-ledger-stone', name: 'La Pietra Mastra', kind: 'item' }
];

export const brackwaterMireItalian: ReadingWorld = {
	id: 'brackwater-mire-it',
	name: 'La palude di Acquasalmastra',
	locale: 'it',
	entities: ITALIAN_CAST,
	cases: [
		{
			id: 'toll-keeper',
			entry: 'ysolt-corr',
			body: 'Fa parte dei [[Custodi del Pedaggio]]. In tanti anni non ha sbagliato un conto, e i contrabbandieri la odiano per questo.',
			expect: [
				reads(
					'Ysolt Corr',
					'member_of',
					'I Custodi del Pedaggio',
					'Fa parte dei [[Custodi del Pedaggio]].'
				)
			],
			drafts: [],
			rationale: 'Membership as Italian says it, "fa parte di".'
		},
		{
			id: 'captain',
			entry: 'brant-kessel',
			body: 'Comanda lui la [[Carta Annegata]]. Si mormora che abbia affogato un Custode, ma nessuno lo ha mai dimostrato.',
			expect: [
				reads('Brant Kessel', 'commands', 'La Carta Annegata', 'Comanda lui la [[Carta Annegata]].')
			],
			drafts: [],
			rationale: 'A command stated with the subject after the verb, and a rumour.'
		},
		{
			id: 'stone',
			entry: 'the-ledger-stone',
			body: "Si trova all'[[Approdo Salmastro]] e registra ogni pedaggio. Ogni primavera il Traghetto Grigio porta gli scalpellini a ripulirla.",
			expect: [
				reads(
					'La Pietra Mastra',
					'located_in',
					"L'Approdo Salmastro",
					"Si trova all'[[Approdo Salmastro]] e registra ogni pedaggio."
				)
			],
			drafts: ['Traghetto Grigio'],
			rationale: 'An elided article in front of the name, and a ferry with no entry.'
		},
		{
			id: 'hut',
			entry: 'taveys-hut',
			body: "Dall'ultimo mercato la [[Pietra Mastra]] è nascosta qui, sotto le assi del pavimento.",
			expect: [
				reads(
					'La Pietra Mastra',
					'located_in',
					'La Capanna di Tavey',
					"Dall'ultimo mercato la [[Pietra Mastra]] è nascosta qui, sotto le assi del pavimento."
				),
				reads(
					'La Pietra Mastra',
					'status',
					'nascosta',
					"Dall'ultimo mercato la [[Pietra Mastra]] è nascosta qui, sotto le assi del pavimento."
				)
			],
			drafts: [],
			rationale: 'A second place for the same stone.'
		},
		{
			id: 'status-first',
			entry: 'brant-kessel',
			body: 'Brant Kessel è morto.',
			expect: [reads('Brant Kessel', 'status', 'morto', 'Brant Kessel è morto.')],
			drafts: [],
			rationale: 'A death stated outright.'
		},
		{
			id: 'status-second',
			entry: 'ysolt-corr',
			body: 'La Vecchia Tavey giura che [[Brant Kessel]] sia ancora vivo, e non sarebbe la prima volta che si sbaglia.',
			expect: [],
			drafts: [],
			rationale: 'A sworn belief in the subjunctive is not a statement.'
		},
		{
			id: 'status-alive',
			entry: 'the-drowned-chart',
			body: '[[Brant]] è vivo e quasi ogni notte fa passare il sale sotto il naso dei Custodi.',
			expect: [
				reads(
					'Brant Kessel',
					'status',
					'vivo',
					'[[Brant]] è vivo e quasi ogni notte fa passare il sale sotto il naso dei Custodi.'
				)
			],
			drafts: [],
			rationale: 'The same man, alive.'
		}
	],
	contradictions: [
		{
			id: 'the-stone-in-two-places',
			cases: ['stone', 'hut'],
			expect: [twoPlaces('La Pietra Mastra', "L'Approdo Salmastro", 'La Capanna di Tavey')],
			rationale: 'One stone, two places.'
		},
		{
			id: 'dead-and-alive',
			cases: ['status-first', 'status-alive'],
			expect: [twoStates('Brant Kessel', 'morto', 'vivo')],
			rationale: 'Two states of one man.'
		},
		{
			id: 'hearsay-raises-nothing',
			cases: ['status-first', 'status-second'],
			expect: [],
			rationale: 'What is sworn is no claim.'
		}
	]
};

export const brackwaterMireMixed: ReadingWorld = {
	id: 'brackwater-mire-mixed',
	name: 'Brackwater Mire, mixed',
	locale: 'mixed',
	entities: CAST,
	cases: [
		{
			id: 'toll-keeper',
			entry: 'ysolt-corr',
			body: 'Fa parte dei [[Toll Wardens]] da anni. Never miscounted, not once.',
			expect: [
				reads(
					'Ysolt Corr',
					'member_of',
					'The Toll Wardens',
					'Fa parte dei [[Toll Wardens]] da anni.'
				)
			],
			drafts: [],
			rationale: 'An Italian sentence about an English faction.'
		},
		{
			id: 'captain',
			entry: 'brant-kessel',
			body: 'He commands [[The Drowned Chart]], e nessuno nella palude lo discute.',
			expect: [
				reads(
					'Brant Kessel',
					'commands',
					'The Drowned Chart',
					'He commands [[The Drowned Chart]], e nessuno nella palude lo discute.'
				)
			],
			drafts: [],
			rationale: 'One sentence in two languages.'
		},
		{
			id: 'stone',
			entry: 'the-ledger-stone',
			body: 'Sta a [[Brackwater Landing]] e segna ogni pedaggio. Gli scalpellini arrivano col Grey Ferry.',
			expect: [
				reads(
					'The Ledger Stone',
					'located_in',
					'Brackwater Landing',
					'Sta a [[Brackwater Landing]] e segna ogni pedaggio.'
				)
			],
			drafts: ['Grey Ferry'],
			rationale: 'Where the stone is, and an English ferry named in Italian.'
		},
		{
			id: 'hut',
			entry: 'taveys-hut',
			body: '[[The Ledger Stone]] has been hidden here, sotto le assi, dall’ultimo mercato.',
			expect: [
				reads(
					'The Ledger Stone',
					'located_in',
					"Tavey's Hut",
					'[[The Ledger Stone]] has been hidden here, sotto le assi, dall’ultimo mercato.'
				),
				reads(
					'The Ledger Stone',
					'status',
					'hidden',
					'[[The Ledger Stone]] has been hidden here, sotto le assi, dall’ultimo mercato.'
				)
			],
			drafts: [],
			rationale: 'A second place for the same stone.'
		},
		{
			id: 'status-first',
			entry: 'brant-kessel',
			body: 'Brant Kessel is dead.',
			expect: [reads('Brant Kessel', 'status', 'dead', 'Brant Kessel is dead.')],
			drafts: [],
			rationale: 'A death, in English.'
		},
		{
			id: 'status-second',
			entry: 'the-drowned-chart',
			body: '[[Brant]] è morto e sepolto, e il Chart non ha ancora un capo.',
			expect: [
				reads(
					'Brant Kessel',
					'status',
					'morto',
					'[[Brant]] è morto e sepolto, e il Chart non ha ancora un capo.'
				)
			],
			drafts: [],
			rationale: 'The same death, in Italian.'
		}
	],
	contradictions: [
		{
			id: 'the-stone-in-two-places',
			cases: ['stone', 'hut'],
			expect: [twoPlaces('The Ledger Stone', 'Brackwater Landing', "Tavey's Hut")],
			rationale: 'One stone, two places.'
		},
		{
			id: 'one-death-in-two-languages',
			cases: ['status-first', 'status-second'],
			expect: [],
			rationale: '"dead" and "morto" are one answer, given twice.'
		}
	]
};
