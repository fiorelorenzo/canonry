/**
 * Sample-world entries (`packages/db`'s seed) for the reading eval: the English text as seeded and
 * an Italian twin of it, the same facts and the same things that must not be read.
 */
import type { ReadingWorld } from '../types.js';

const HOUSE_EN = 'The House and [[The Ashen Ledger]] are rivals, never allies.';
const HOUSE_IT = "[[The Ashen Ledger]] considera la Casa una concorrente, mai un'alleata.";

export const valdoriaReachReading: ReadingWorld = {
	id: 'valdoria-reach',
	name: 'Valdoria Reach',
	entities: [
		{ slug: 'aldric-vane', name: 'Aldric Vane', kind: 'character', aliases: ['Captain Vane'] },
		{ slug: 'mother-sennah', name: 'Mother Sennah', kind: 'character' },
		{ slug: 'iselde-wrenn', name: 'Iselde Wrenn', kind: 'character' },
		{
			slug: 'the-gilded-rat',
			name: 'The Gilded Rat',
			kind: 'place',
			aliases: ['Il Ratto Dorato']
		},
		{ slug: 'the-ashen-ledger', name: 'The Ashen Ledger', kind: 'faction' },
		{ slug: 'la-casa-dei-mercanti', name: 'La Casa dei Mercanti', kind: 'faction' }
	],
	cases: [
		{
			id: 'gilded-rat-en',
			locale: 'en',
			entry: 'the-gilded-rat',
			body: 'An inn in the Lantern Quarter. [[Mother Sennah]] keeps it, and the corner seat by the stair is understood to belong to somebody.',
			expect: [
				{
					subject: 'Mother Sennah',
					predicate: 'owns',
					object: 'The Gilded Rat',
					sentence:
						'[[Mother Sennah]] keeps it, and the corner seat by the stair is understood to belong to somebody.'
				}
			],
			drafts: ['Lantern Quarter'],
			rationale:
				'The entry is the object of its own sentence through a pronoun, and the quarter it is in has no entry yet.'
		},
		{
			id: 'gilded-rat-it',
			locale: 'it',
			entry: 'the-gilded-rat',
			body: "Una locanda nel Quartiere della Lanterna. La gestisce [[Mother Sennah]], e il posto d'angolo vicino alle scale si sa che appartiene a qualcuno.",
			expect: [
				{
					subject: 'Mother Sennah',
					predicate: 'owns',
					object: 'The Gilded Rat',
					sentence:
						"La gestisce [[Mother Sennah]], e il posto d'angolo vicino alle scale si sa che appartiene a qualcuno."
				}
			],
			drafts: ['Quartiere della Lanterna'],
			rationale:
				'The Italian twin: the same claim between the same entries, and the new name as the Italian text writes it.'
		},
		{
			id: 'iselde-wrenn-en',
			locale: 'en',
			entry: 'iselde-wrenn',
			body: 'Harbour magistrate. She appointed [[Aldric Vane]], and then broke him, and has never explained which of the two she regrets.',
			expect: [
				{
					subject: 'Iselde Wrenn',
					predicate: 'appointed',
					object: 'Aldric Vane',
					sentence:
						'She appointed [[Aldric Vane]], and then broke him, and has never explained which of the two she regrets.'
				}
			],
			drafts: [],
			rationale: 'A stated appointment, by a subject the sentence only calls "she".'
		},
		{
			id: 'iselde-wrenn-it',
			locale: 'it',
			entry: 'iselde-wrenn',
			body: 'Magistrata del porto. Ha nominato [[Aldric Vane]], poi lo ha rovinato, e non ha mai spiegato di quale delle due cose si pente.',
			expect: [
				{
					subject: 'Iselde Wrenn',
					predicate: 'appointed',
					object: 'Aldric Vane',
					sentence:
						'Ha nominato [[Aldric Vane]], poi lo ha rovinato, e non ha mai spiegato di quale delle due cose si pente.'
				}
			],
			drafts: [],
			rationale: 'The Italian twin, with an implied subject.'
		},
		{
			id: 'the-house-is-no-ally-en',
			locale: 'en',
			entry: 'la-casa-dei-mercanti',
			body: HOUSE_EN,
			expect: [],
			drafts: [],
			rationale: 'A denied alliance is not a claim of one.'
		},
		{
			id: 'the-house-is-no-ally-it',
			locale: 'it',
			entry: 'la-casa-dei-mercanti',
			body: HOUSE_IT,
			expect: [],
			drafts: [],
			rationale: 'The same denial in Italian, as the sample world writes it.'
		}
	]
};
