/**
 * Sample-world entries (`packages/db`'s seed) for the reading eval: the world in English as
 * seeded, the same world as an Italian GM writes it, and the same world written in both.
 */
import type { EvalReading, ReadingContradiction, ReadingEntity, ReadingWorld } from '../types.js';

const reads = (
	subject: string,
	predicate: string,
	object: string,
	sentence: string
): EvalReading => ({ subject, predicate, object, sentence });

/** The same two places, the same two statuses, whatever the language names them. */
function contradictions(
	captain: string,
	inn: string,
	village: string,
	first: string,
	second: string
): ReadingContradiction[] {
	return [
		{
			id: 'two-homes',
			cases: ['lodging', 'village'],
			expect: [
				{
					rule: 'two_places',
					about: captain,
					claims: [`${captain} located_in ${inn}`, `${captain} located_in ${village}`]
				}
			],
			rationale: 'He cannot live at the inn and at the village at once.'
		},
		{
			id: 'two-states',
			cases: ['status-first', 'status-second'],
			expect: [
				{
					rule: 'functional_overlap',
					about: captain,
					claims: [`${captain} status "${first}"`, `${captain} status "${second}"`]
				}
			],
			rationale: 'Two different states of one man, neither with an end.'
		}
	];
}

const CAST: ReadingEntity[] = [
	{ slug: 'aldric-vane', name: 'Aldric Vane', kind: 'character', aliases: ['Captain Vane'] },
	{ slug: 'mother-sennah', name: 'Mother Sennah', kind: 'character' },
	{ slug: 'iselde-wrenn', name: 'Iselde Wrenn', kind: 'character' },
	{ slug: 'the-gilded-rat', name: 'The Gilded Rat', kind: 'place', aliases: ['Il Ratto Dorato'] },
	{ slug: 'cairnmouth', name: 'Cairnmouth', kind: 'place' },
	{ slug: 'the-ashen-ledger', name: 'The Ashen Ledger', kind: 'faction' },
	{ slug: 'la-casa-dei-mercanti', name: 'La Casa dei Mercanti', kind: 'faction' }
];

const HOUSE_EN = 'The House and [[The Ashen Ledger]] are rivals, never allies.';

export const valdoriaReachEnglish: ReadingWorld = {
	id: 'valdoria-reach',
	name: 'Valdoria Reach',
	locale: 'en',
	entities: CAST,
	cases: [
		{
			id: 'gilded-rat',
			entry: 'the-gilded-rat',
			body: 'An inn in the Lantern Quarter. [[Mother Sennah]] keeps it, and the corner seat by the stair is understood to belong to somebody.',
			expect: [
				reads(
					'Mother Sennah',
					'owns',
					'The Gilded Rat',
					'[[Mother Sennah]] keeps it, and the corner seat by the stair is understood to belong to somebody.'
				)
			],
			drafts: ['Lantern Quarter'],
			rationale:
				'The entry is the object of its own sentence through a pronoun, and the quarter it is in has no entry yet.'
		},
		{
			id: 'magistrate',
			entry: 'iselde-wrenn',
			body: 'Harbour magistrate. She appointed [[Aldric Vane]], and then broke him, and has never explained which of the two she regrets.',
			expect: [
				reads(
					'Iselde Wrenn',
					'appointed',
					'Aldric Vane',
					'She appointed [[Aldric Vane]], and then broke him, and has never explained which of the two she regrets.'
				)
			],
			drafts: [],
			rationale: 'A stated appointment, by a subject the sentence only calls "she".'
		},
		{
			id: 'no-ally',
			entry: 'la-casa-dei-mercanti',
			body: HOUSE_EN,
			expect: [],
			drafts: [],
			rationale: 'A denied alliance is not a claim of one.'
		},
		{
			id: 'lodging',
			entry: 'aldric-vane',
			body: 'He lives at [[The Gilded Rat]], in the room above the stair.',
			expect: [
				reads(
					'Aldric Vane',
					'located_in',
					'The Gilded Rat',
					'He lives at [[The Gilded Rat]], in the room above the stair.'
				)
			],
			drafts: [],
			rationale: 'Where the captain lives.'
		},
		{
			id: 'village',
			entry: 'cairnmouth',
			body: 'A fishing village north of the strait. [[Aldric Vane]] has lived here since the thaw.',
			expect: [
				reads(
					'Aldric Vane',
					'located_in',
					'Cairnmouth',
					'[[Aldric Vane]] has lived here since the thaw.'
				)
			],
			drafts: [],
			rationale: 'The second home, said from the place.'
		},
		{
			id: 'status-first',
			entry: 'aldric-vane',
			body: 'Captain Vane is dead, whatever the taproom says.',
			expect: [
				reads('Aldric Vane', 'status', 'dead', 'Captain Vane is dead, whatever the taproom says.')
			],
			drafts: [],
			rationale: 'A death the entry states outright.'
		},
		{
			id: 'status-second',
			entry: 'mother-sennah',
			body: 'She will tell anyone that [[Captain Vane]] is retired and drinks too much.',
			expect: [],
			drafts: [],
			rationale: 'What a character says is not what the entry states.'
		}
	],
	contradictions: [
		contradictions('Aldric Vane', 'The Gilded Rat', 'Cairnmouth', 'dead', 'retired')[0]!,
		{
			id: 'hearsay-raises-nothing',
			cases: ['status-first', 'status-second'],
			expect: [],
			rationale: 'A rumour is no claim, so it cannot disagree with the death.'
		}
	]
};

const ITALIAN_CAST: ReadingEntity[] = [
	{ slug: 'aldric-vane', name: 'Aldric Vane', kind: 'character', aliases: ['Capitano Vane'] },
	{ slug: 'mother-sennah', name: 'Madre Sennah', kind: 'character' },
	{ slug: 'iselde-wrenn', name: 'Iselde Wrenn', kind: 'character' },
	{ slug: 'the-gilded-rat', name: 'Il Ratto Dorato', kind: 'place' },
	{ slug: 'cairnmouth', name: 'Cairnmouth', kind: 'place' },
	{ slug: 'the-ashen-ledger', name: 'Il Registro Cenere', kind: 'faction' },
	{ slug: 'la-casa-dei-mercanti', name: 'La Casa dei Mercanti', kind: 'faction' }
];

export const valdoriaReachItalian: ReadingWorld = {
	id: 'valdoria-reach-it',
	name: 'Valdoria Reach, in italiano',
	locale: 'it',
	entities: ITALIAN_CAST,
	cases: [
		{
			id: 'gilded-rat',
			entry: 'the-gilded-rat',
			body: "Locanda del Quartiere della Lanterna. La tiene aperta [[Madre Sennah]] da quando è tornata dalla guerra, e il posto d'angolo vicino alle scale non si tocca.",
			expect: [
				reads(
					'Madre Sennah',
					'owns',
					'Il Ratto Dorato',
					"La tiene aperta [[Madre Sennah]] da quando è tornata dalla guerra, e il posto d'angolo vicino alle scale non si tocca."
				)
			],
			drafts: ['Quartiere della Lanterna'],
			rationale: 'Said from the place, with the keeper as subject and a quarter with no entry.'
		},
		{
			id: 'magistrate',
			entry: 'iselde-wrenn',
			body: 'Magistrata del porto. È stata lei a nominare [[Aldric Vane]] capitano, ed è stata lei a rovinarlo.',
			expect: [
				reads(
					'Iselde Wrenn',
					'appointed',
					'Aldric Vane',
					'È stata lei a nominare [[Aldric Vane]] capitano, ed è stata lei a rovinarlo.'
				)
			],
			drafts: [],
			rationale: 'A cleft sentence, the subject only a pronoun.'
		},
		{
			id: 'no-ally',
			entry: 'la-casa-dei-mercanti',
			body: "Con [[Il Registro Cenere]] non c'è mai stata nessuna alleanza, e non ci sarà.",
			expect: [],
			drafts: [],
			rationale: 'A denial, as a GM would write it.'
		},
		{
			id: 'lodging',
			entry: 'aldric-vane',
			body: 'Dorme in una stanza sopra [[Il Ratto Dorato]], che paga quando si ricorda.',
			expect: [
				reads(
					'Aldric Vane',
					'located_in',
					'Il Ratto Dorato',
					'Dorme in una stanza sopra [[Il Ratto Dorato]], che paga quando si ricorda.'
				)
			],
			drafts: [],
			rationale: 'Where the captain lives.'
		},
		{
			id: 'village',
			entry: 'cairnmouth',
			body: 'Villaggio di pescatori a nord dello stretto. Qui vive [[Aldric Vane]] dal disgelo.',
			expect: [
				reads('Aldric Vane', 'located_in', 'Cairnmouth', 'Qui vive [[Aldric Vane]] dal disgelo.')
			],
			drafts: [],
			rationale: 'The second home, the subject after the verb.'
		},
		{
			id: 'status-first',
			entry: 'aldric-vane',
			body: 'Il Capitano Vane è morto, checché se ne dica in taverna.',
			expect: [
				reads(
					'Aldric Vane',
					'status',
					'morto',
					'Il Capitano Vane è morto, checché se ne dica in taverna.'
				)
			],
			drafts: [],
			rationale: 'The death, with the word an Italian entry writes.'
		},
		{
			id: 'status-second',
			entry: 'cairnmouth',
			body: 'Il [[Capitano Vane]] è vivo, e ogni mattina rammenda le reti sul molo.',
			expect: [
				reads(
					'Aldric Vane',
					'status',
					'vivo',
					'Il [[Capitano Vane]] è vivo, e ogni mattina rammenda le reti sul molo.'
				)
			],
			drafts: [],
			rationale: 'The opposite, stated as plainly from another entry.'
		}
	],
	contradictions: contradictions('Aldric Vane', 'Il Ratto Dorato', 'Cairnmouth', 'morto', 'vivo')
};

export const valdoriaReachMixed: ReadingWorld = {
	id: 'valdoria-reach-mixed',
	name: 'Valdoria Reach, mixed',
	locale: 'mixed',
	entities: CAST,
	cases: [
		{
			id: 'gilded-rat',
			entry: 'the-gilded-rat',
			body: 'Locanda nel Lantern Quarter. [[Mother Sennah]] è la padrona, and nobody sits in the corner seat.',
			expect: [
				reads(
					'Mother Sennah',
					'owns',
					'The Gilded Rat',
					'[[Mother Sennah]] è la padrona, and nobody sits in the corner seat.'
				)
			],
			drafts: ['Lantern Quarter'],
			rationale: 'One sentence in two languages, the names in English.'
		},
		{
			id: 'magistrate',
			entry: 'iselde-wrenn',
			body: 'Harbour magistrate. Ha nominato lei [[Aldric Vane]] a capo della Watch.',
			expect: [
				reads(
					'Iselde Wrenn',
					'appointed',
					'Aldric Vane',
					'Ha nominato lei [[Aldric Vane]] a capo della Watch.'
				)
			],
			drafts: ['Watch'],
			rationale: 'An Italian sentence naming an English thing that has no entry yet.'
		},
		{
			id: 'no-ally',
			entry: 'la-casa-dei-mercanti',
			body: 'La Casa e [[The Ashen Ledger]] non sono alleati, never have been.',
			expect: [],
			drafts: [],
			rationale: 'A denial said twice, once in each language.'
		},
		{
			id: 'lodging',
			entry: 'aldric-vane',
			body: 'Vive al [[The Gilded Rat]], in the room above the stair.',
			expect: [
				reads(
					'Aldric Vane',
					'located_in',
					'The Gilded Rat',
					'Vive al [[The Gilded Rat]], in the room above the stair.'
				)
			],
			drafts: [],
			rationale: 'Where the captain lives.'
		},
		{
			id: 'village',
			entry: 'cairnmouth',
			body: 'A fishing village north of the strait. Il [[Captain Vane]] abita qui dal disgelo.',
			expect: [
				reads(
					'Aldric Vane',
					'located_in',
					'Cairnmouth',
					'Il [[Captain Vane]] abita qui dal disgelo.'
				)
			],
			drafts: [],
			rationale: 'The second home, by his English title in an Italian sentence.'
		},
		{
			id: 'status-first',
			entry: 'aldric-vane',
			body: 'Captain Vane is dead, qualunque cosa dicano in taverna.',
			expect: [
				reads(
					'Aldric Vane',
					'status',
					'dead',
					'Captain Vane is dead, qualunque cosa dicano in taverna.'
				)
			],
			drafts: [],
			rationale: 'The death, in English.'
		},
		{
			id: 'status-second',
			entry: 'cairnmouth',
			body: 'Il [[Captain Vane]] è morto durante il disgelo.',
			expect: [
				reads('Aldric Vane', 'status', 'morto', 'Il [[Captain Vane]] è morto durante il disgelo.')
			],
			drafts: [],
			rationale: 'The same death, in Italian.'
		}
	],
	contradictions: [
		contradictions('Aldric Vane', 'The Gilded Rat', 'Cairnmouth', 'dead', 'morto')[0]!,
		{
			id: 'one-death-in-two-languages',
			cases: ['status-first', 'status-second'],
			expect: [],
			rationale: '"dead" and "morto" are one answer, given twice.'
		}
	]
};
