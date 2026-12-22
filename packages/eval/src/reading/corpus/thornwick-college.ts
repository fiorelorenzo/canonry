/**
 * Thornwick College for the reading eval, in English, as an Italian GM writes it, and written in
 * both.
 */
import type { ExpectedFlag } from '../../constraints/types.js';
import type { EvalReading, ReadingContradiction, ReadingEntity, ReadingWorld } from '../types.js';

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

/** The astrolabe is in the vault and in the tower; in the vault and in the college it is not. */
function contradictions(
	astrolabe: string,
	vault: string,
	tower: string,
	states: ReadingContradiction
): ReadingContradiction[] {
	return [
		{
			id: 'the-astrolabe-in-two-places',
			cases: ['astrolabe', 'tower'],
			expect: [twoPlaces(astrolabe, vault, tower)],
			rationale: 'One astrolabe, two places.'
		},
		{
			id: 'a-place-and-what-holds-it',
			cases: ['astrolabe', 'vault', 'college'],
			expect: [],
			rationale: 'In the vault and in the college the vault is part of is one answer.'
		},
		states
	];
}

const CAST: ReadingEntity[] = [
	{ slug: 'provost-wenna-dael', name: 'Provost Wenna Dael', kind: 'character' },
	{ slug: 'rook-adair', name: 'Rook Adair', kind: 'character' },
	{ slug: 'magister-corin-fell', name: 'Magister Corin Fell', kind: 'character' },
	{ slug: 'thornwick-college', name: 'Thornwick College', kind: 'place' },
	{ slug: 'the-sunken-vault', name: 'The Sunken Vault', kind: 'place' },
	{ slug: 'the-east-tower', name: 'The East Tower', kind: 'place' },
	{ slug: 'the-cracked-astrolabe', name: 'The Cracked Astrolabe', kind: 'item' },
	{ slug: 'blackmere-college', name: 'Blackmere College', kind: 'faction' }
];

export const thornwickCollegeEnglish: ReadingWorld = {
	id: 'thornwick-college',
	name: 'Thornwick College',
	locale: 'en',
	entities: CAST,
	cases: [
		{
			id: 'astrolabe',
			entry: 'the-cracked-astrolabe',
			body: 'It is kept in [[The Sunken Vault]]. It has not worked correctly since before anyone alive was born.',
			expect: [
				reads(
					'The Cracked Astrolabe',
					'located_in',
					'The Sunken Vault',
					'It is kept in [[The Sunken Vault]].'
				)
			],
			drafts: [],
			rationale: 'Where it is, and a second sentence with no edge.'
		},
		{
			id: 'keeper',
			entry: 'magister-corin-fell',
			body: '[[Provost Wenna Dael]] appointed him last winter. He is the strictest marker in the faculty.',
			expect: [
				reads(
					'Provost Wenna Dael',
					'appointed',
					'Magister Corin Fell',
					'[[Provost Wenna Dael]] appointed him last winter.'
				)
			],
			drafts: [],
			rationale: 'The entry is the object, by a pronoun.'
		},
		{
			id: 'vault',
			entry: 'the-sunken-vault',
			body: 'It is part of [[Thornwick College]], below the seventh tower.',
			expect: [
				reads(
					'The Sunken Vault',
					'part_of',
					'Thornwick College',
					'It is part of [[Thornwick College]], below the seventh tower.'
				)
			],
			drafts: [],
			rationale: 'A room that is part of the college.'
		},
		{
			id: 'college',
			entry: 'thornwick-college',
			body: '[[The Cracked Astrolabe]] is held in [[Thornwick College]] and has never left it.',
			expect: [
				reads(
					'The Cracked Astrolabe',
					'located_in',
					'Thornwick College',
					'[[The Cracked Astrolabe]] is held in [[Thornwick College]] and has never left it.'
				)
			],
			drafts: [],
			rationale: 'The same astrolabe, one level up.'
		},
		{
			id: 'tower',
			entry: 'the-east-tower',
			body: '[[The Cracked Astrolabe]] has been kept here since spring.',
			expect: [
				reads(
					'The Cracked Astrolabe',
					'located_in',
					'The East Tower',
					'[[The Cracked Astrolabe]] has been kept here since spring.'
				)
			],
			drafts: [],
			rationale: 'A second place, outside the vault.'
		},
		{
			id: 'apprentice',
			entry: 'rook-adair',
			body: 'Some say he stole a key from [[Magister Corin Fell]], though nobody has proved it. He answers to the Master of Keys, Obren Tull.',
			expect: [],
			drafts: ['Obren Tull'],
			rationale: 'A rumour states nothing, and the master has no entry.'
		},
		{
			id: 'rival-first',
			entry: 'blackmere-college',
			body: 'Blackmere College is disbanded.',
			expect: [
				reads('Blackmere College', 'status', 'disbanded', 'Blackmere College is disbanded.')
			],
			drafts: [],
			rationale: 'An ending stated outright.'
		},
		{
			id: 'rival-second',
			entry: 'thornwick-college',
			body: '[[Blackmere College]] is thriving, and takes half of our applicants.',
			expect: [
				reads(
					'Blackmere College',
					'status',
					'thriving',
					'[[Blackmere College]] is thriving, and takes half of our applicants.'
				)
			],
			drafts: [],
			rationale: 'The opposite, from the rival.'
		}
	],
	contradictions: contradictions('The Cracked Astrolabe', 'The Sunken Vault', 'The East Tower', {
		id: 'disbanded-and-thriving',
		cases: ['rival-first', 'rival-second'],
		expect: [
			{
				rule: 'functional_overlap',
				about: 'Blackmere College',
				claims: ['Blackmere College status "disbanded"', 'Blackmere College status "thriving"']
			}
		],
		rationale: 'Two states of one college.'
	})
};

const ITALIAN_CAST: ReadingEntity[] = [
	{ slug: 'provost-wenna-dael', name: 'La Rettrice Wenna Dael', kind: 'character' },
	{ slug: 'rook-adair', name: 'Rook Adair', kind: 'character' },
	{ slug: 'magister-corin-fell', name: 'Il Magister Corin Fell', kind: 'character' },
	{ slug: 'thornwick-college', name: 'Il Collegio di Thornwick', kind: 'place' },
	{ slug: 'the-sunken-vault', name: 'La Cripta Sommersa', kind: 'place' },
	{ slug: 'the-east-tower', name: 'La Torre Orientale', kind: 'place' },
	{ slug: 'the-cracked-astrolabe', name: "L'Astrolabio Incrinato", kind: 'item' },
	{ slug: 'blackmere-college', name: 'Il Collegio di Blackmere', kind: 'faction' }
];

export const thornwickCollegeItalian: ReadingWorld = {
	id: 'thornwick-college-it',
	name: 'Il Collegio di Thornwick',
	locale: 'it',
	entities: ITALIAN_CAST,
	cases: [
		{
			id: 'astrolabe',
			entry: 'the-cracked-astrolabe',
			body: 'È custodito nella [[Cripta Sommersa]]. Nessuno tra i vivi ricorda di averlo visto funzionare a dovere.',
			expect: [
				reads(
					"L'Astrolabio Incrinato",
					'located_in',
					'La Cripta Sommersa',
					'È custodito nella [[Cripta Sommersa]].'
				)
			],
			drafts: [],
			rationale: 'Where it is, the preposition swallowing the article.'
		},
		{
			id: 'keeper',
			entry: 'magister-corin-fell',
			body: "Lo ha nominato la [[Rettrice Wenna Dael]] l'inverno scorso. È il più severo del corpo docente.",
			expect: [
				reads(
					'La Rettrice Wenna Dael',
					'appointed',
					'Il Magister Corin Fell',
					"Lo ha nominato la [[Rettrice Wenna Dael]] l'inverno scorso."
				)
			],
			drafts: [],
			rationale: 'The entry is the object, by a clitic pronoun in front of the verb.'
		},
		{
			id: 'vault',
			entry: 'the-sunken-vault',
			body: 'Fa parte del [[Collegio di Thornwick]], sotto la settima torre.',
			expect: [
				reads(
					'La Cripta Sommersa',
					'part_of',
					'Il Collegio di Thornwick',
					'Fa parte del [[Collegio di Thornwick]], sotto la settima torre.'
				)
			],
			drafts: [],
			rationale: 'A room that is part of the college.'
		},
		{
			id: 'college',
			entry: 'thornwick-college',
			body: "L'[[Astrolabio Incrinato]] si trova nel [[Collegio di Thornwick]] e non ne è mai uscito.",
			expect: [
				reads(
					"L'Astrolabio Incrinato",
					'located_in',
					'Il Collegio di Thornwick',
					"L'[[Astrolabio Incrinato]] si trova nel [[Collegio di Thornwick]] e non ne è mai uscito."
				)
			],
			drafts: [],
			rationale: 'The same astrolabe, one level up.'
		},
		{
			id: 'tower',
			entry: 'the-east-tower',
			body: "Dalla primavera l'[[Astrolabio Incrinato]] è custodito quassù.",
			expect: [
				reads(
					"L'Astrolabio Incrinato",
					'located_in',
					'La Torre Orientale',
					"Dalla primavera l'[[Astrolabio Incrinato]] è custodito quassù."
				)
			],
			drafts: [],
			rationale: 'A second place, outside the crypt.'
		},
		{
			id: 'apprentice',
			entry: 'rook-adair',
			body: 'C’è chi dice che abbia rubato una chiave al [[Magister Corin Fell]], ma nessuno lo ha provato. Risponde al Custode delle Chiavi, Obren Tull.',
			expect: [],
			drafts: ['Obren Tull'],
			rationale: 'A rumour states nothing, and the keeper of keys has no entry.'
		},
		{
			id: 'rival-first',
			entry: 'blackmere-college',
			body: 'Il Collegio di Blackmere è ormai sciolto.',
			expect: [
				reads(
					'Il Collegio di Blackmere',
					'status',
					'sciolto',
					'Il Collegio di Blackmere è ormai sciolto.'
				)
			],
			drafts: [],
			rationale: 'An ending stated outright.'
		},
		{
			id: 'rival-second',
			entry: 'thornwick-college',
			body: 'Il [[Collegio di Blackmere]] è più fiorente che mai, e ci porta via metà degli iscritti.',
			expect: [
				reads(
					'Il Collegio di Blackmere',
					'status',
					'fiorente',
					'Il [[Collegio di Blackmere]] è più fiorente che mai, e ci porta via metà degli iscritti.'
				)
			],
			drafts: [],
			rationale: 'The opposite, from the rival.'
		}
	],
	contradictions: contradictions(
		"L'Astrolabio Incrinato",
		'La Cripta Sommersa',
		'La Torre Orientale',
		{
			id: 'disbanded-and-thriving',
			cases: ['rival-first', 'rival-second'],
			expect: [
				{
					rule: 'functional_overlap',
					about: 'Il Collegio di Blackmere',
					claims: [
						'Il Collegio di Blackmere status "sciolto"',
						'Il Collegio di Blackmere status "fiorente"'
					]
				}
			],
			rationale: 'Two states of one college.'
		}
	)
};

export const thornwickCollegeMixed: ReadingWorld = {
	id: 'thornwick-college-mixed',
	name: 'Thornwick College, mixed',
	locale: 'mixed',
	entities: CAST,
	cases: [
		{
			id: 'astrolabe',
			entry: 'the-cracked-astrolabe',
			body: 'È custodito nel [[Sunken Vault]]. Hasn’t worked properly in living memory.',
			expect: [
				reads(
					'The Cracked Astrolabe',
					'located_in',
					'The Sunken Vault',
					'È custodito nel [[Sunken Vault]].'
				)
			],
			drafts: [],
			rationale: 'An Italian sentence about an English room.'
		},
		{
			id: 'keeper',
			entry: 'magister-corin-fell',
			body: '[[Provost Wenna Dael]] lo ha nominato last winter.',
			expect: [
				reads(
					'Provost Wenna Dael',
					'appointed',
					'Magister Corin Fell',
					'[[Provost Wenna Dael]] lo ha nominato last winter.'
				)
			],
			drafts: [],
			rationale: 'One sentence in two languages.'
		},
		{
			id: 'vault',
			entry: 'the-sunken-vault',
			body: 'Part of [[Thornwick College]], sotto la settima torre.',
			expect: [
				reads(
					'The Sunken Vault',
					'part_of',
					'Thornwick College',
					'Part of [[Thornwick College]], sotto la settima torre.'
				)
			],
			drafts: [],
			rationale: 'A room that is part of the college.'
		},
		{
			id: 'college',
			entry: 'thornwick-college',
			body: 'Il [[Cracked Astrolabe]] si trova al [[Thornwick College]], and has never left it.',
			expect: [
				reads(
					'The Cracked Astrolabe',
					'located_in',
					'Thornwick College',
					'Il [[Cracked Astrolabe]] si trova al [[Thornwick College]], and has never left it.'
				)
			],
			drafts: [],
			rationale: 'The same astrolabe, one level up.'
		},
		{
			id: 'tower',
			entry: 'the-east-tower',
			body: 'Dalla primavera il [[Cracked Astrolabe]] is kept up here.',
			expect: [
				reads(
					'The Cracked Astrolabe',
					'located_in',
					'The East Tower',
					'Dalla primavera il [[Cracked Astrolabe]] is kept up here.'
				)
			],
			drafts: [],
			rationale: 'A second place, outside the vault.'
		},
		{
			id: 'apprentice',
			entry: 'rook-adair',
			body: 'Rumour has it che abbia rubato una chiave. Risponde al Master of Keys, Obren Tull.',
			expect: [],
			drafts: ['Obren Tull'],
			rationale: 'A rumour states nothing, and the keeper of keys has no entry.'
		},
		{
			id: 'rival-first',
			entry: 'blackmere-college',
			body: 'Blackmere College is disbanded.',
			expect: [
				reads('Blackmere College', 'status', 'disbanded', 'Blackmere College is disbanded.')
			],
			drafts: [],
			rationale: 'An ending, in English.'
		},
		{
			id: 'rival-second',
			entry: 'thornwick-college',
			body: '[[Blackmere College]] è sciolto da un pezzo, ma i suoi studenti fanno ancora rumore.',
			expect: [
				reads(
					'Blackmere College',
					'status',
					'sciolto',
					'[[Blackmere College]] è sciolto da un pezzo, ma i suoi studenti fanno ancora rumore.'
				)
			],
			drafts: [],
			rationale: 'The same ending, in Italian.'
		}
	],
	contradictions: contradictions('The Cracked Astrolabe', 'The Sunken Vault', 'The East Tower', {
		id: 'one-ending-in-two-languages',
		cases: ['rival-first', 'rival-second'],
		expect: [],
		rationale: '"disbanded" and "sciolto" are one answer, given twice.'
	})
};
