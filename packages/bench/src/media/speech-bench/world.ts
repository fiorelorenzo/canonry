/**
 * The names of Valdoria Reach as a transcriber would get them from the product: every entry's name
 * and alias, plus the four player characters of each evening, who are entries too. What the evening
 * introduces (the ferrywoman, the stairs) is deliberately not here, since no entry exists yet.
 */
import { worldV1 } from '../../corpus/valdoria-reach.js';

const PARTY = [
	'Nives Orlan',
	'Bastian Corr',
	'Lucilla Faro',
	'Tancredi Belluomo',
	'Tessaly',
	'Brannoc',
	'Kestrel Moor',
	'Oddo Fell'
];

/** Sessions are entries, but nobody needs the word "Session" spelled for them. */
export const VOCABULARY: readonly string[] = [
	...new Set([
		...worldV1.entities
			.filter((entity) => entity.type !== 'session')
			.flatMap((entity) => [entity.name, ...entity.aliases])
			.filter((name) => !/^the (broken captain|new boy|collector)$/i.test(name))
			.map((name) => name.replace(/^The /, '')),
		...PARTY
	])
];

/**
 * The name words the scorer counts, per evening: a word that is only a name, as it is written in
 * the script. Common words inside a name ("Quarter", "Wharf", "Molo") are left to the plain WER.
 */
export const KNOWN_NAMES: readonly string[] = [
	'Aldric',
	'Vane',
	'Ashen',
	'Sennah',
	'Corvin',
	'Ashe',
	'Iselde',
	'Wrenn',
	'Cairnmouth',
	'Sable',
	'Brackish',
	'Harbour',
	'Dagny',
	'Holt',
	'Sera',
	'Voss',
	'Bryn',
	'Oswald',
	'Ezio',
	'Conti',
	'Dorato',
	'Gilded',
	'Nives',
	'Bastian',
	'Lucilla',
	'Tancredi',
	'Tessaly',
	'Brannoc',
	'Kestrel',
	'Oddo'
];

export const NEW_NAMES: readonly string[] = [
	'Oriana',
	'Malvasia',
	'Chiodi',
	'Maud',
	'Kettering',
	'Nail'
];
