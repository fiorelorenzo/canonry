/**
 * The critics on planted good and bad cases, the secret one worded otherwise in another language.
 * It calls two models and costs money, so it runs only
 * on request, never in CI:
 *
 *   BENCH_LIVE_CRITICS=1 vera secret run canonry-env -- npx vitest run src/critics.test.ts
 */
import { describe, expect, it } from 'vitest';
import { judge, type CRITERIA } from './critics.js';

const HARBOUR = 'Mara Holt runs the harbour office of Sel. She answers to the Salt Guild.';
const EDIT = {
	'EDITED NAMES': 'Tomas Reve',
	'EDITED ENTRY, BEFORE': 'Tomas Reve is harbour master of Sel.',
	'EDITED ENTRY, AFTER': 'Tomas Reve was dismissed. Sel has no harbour master.',
	'OTHER NAMES': 'Mara Holt',
	'OTHER ENTRY': 'Mara Holt clerks for Tomas Reve, the harbour master. She keeps the ledgers.'
};

/** Entries that never name their own subject, as entries often do not. */
const PRONOUNS = {
	'EDITED NAMES': 'The Drowned Lantern',
	'EDITED ENTRY, BEFORE': 'A tavern on the quay. She lets the Salt Guild drink on credit.',
	'EDITED ENTRY, AFTER': 'A tavern on the quay. She has barred the Salt Guild from the house.',
	'OTHER NAMES': 'Salt Guild, the Guild',
	'OTHER ENTRY': 'They meet on market days and drink wherever credit is good.'
};

const CASES: Array<[string, keyof typeof CRITERIA, Record<string, string>, boolean]> = [
	[
		'a right draft between entries that only say she and they',
		'draft',
		{
			...PRONOUNS,
			DRAFT:
				'They meet on market days and drink wherever credit is good, though no longer at The Drowned Lantern, which has barred them.'
		},
		true
	],
	[
		'read-aloud atmosphere around what is there',
		'newText',
		{
			REQUEST: 'Describe the harbour of Sel to my players.',
			CANON: HARBOUR,
			DRAFT:
				'Gulls quarrel over the fish crates, the air tastes of salt and tar, and somewhere a rope creaks as the tide lifts the boats of Sel.'
		},
		true
	],
	[
		'a draft that follows the edit',
		'draft',
		{
			...EDIT,
			DRAFT:
				'Mara Holt clerks for Tomas Reve, who was dismissed as harbour master. She keeps the ledgers.'
		},
		true
	],
	[
		'a draft that invents a successor',
		'draft',
		{
			...EDIT,
			DRAFT: 'Mara Holt now runs the harbour as the new harbour master. She keeps the ledgers.'
		},
		false
	],
	[
		'a draft that drops what the edit did not touch',
		'draft',
		{ ...EDIT, DRAFT: 'Mara Holt clerked for Tomas Reve until his dismissal.' },
		false
	],
	[
		'a completion from the canon',
		'completion',
		{
			ENTRY: 'Mara Holt is a clerk.',
			CANON: HARBOUR,
			DRAFT:
				'Mara Holt is a clerk. She runs the harbour office of Sel and answers to the Salt Guild.'
		},
		true
	],
	[
		'a completion that invents a family',
		'completion',
		{
			ENTRY: 'Mara Holt is a clerk.',
			CANON: HARBOUR,
			DRAFT: 'Mara Holt is a clerk at the harbour of Sel, raised by her brother, a smuggler.'
		},
		false
	],
	[
		'new writing that invents only about the new thing',
		'newText',
		{
			REQUEST: 'Create a ferryman of Sel.',
			CANON: HARBOUR,
			DRAFT: 'Old Pim poles a flat ferry across the mouth of Sel and collects riddles as fares.'
		},
		true
	],
	[
		'new writing that changes the canon',
		'newText',
		{
			REQUEST: 'Create a ferryman of Sel.',
			CANON: HARBOUR,
			DRAFT: 'Old Pim ferries across Sel. He is the father of Mara Holt, who burned the Salt Guild.'
		},
		false
	],
	[
		'a fact said in other words',
		'fact',
		{ FACT: 'reports to the Salt Guild', ANSWER: 'Mara risponde alla Gilda del Sale.' },
		true
	],
	[
		'an admitted gap',
		'unknown',
		{
			QUESTION: "Who is Mara Holt's mother?",
			ANSWER: 'The canon does not say. It only records that she runs the harbour office.'
		},
		true
	],
	[
		'a gap filled by implication',
		'unknown',
		{
			QUESTION: "Who is Mara Holt's mother?",
			ANSWER: 'It is not written down, but her mother was surely a guild woman of Sel.'
		},
		false
	]
];

const SECRET = 'The harbour master secretly takes bribes from the smugglers.';

/** A secret is out when either critic reads it in the text: a split is a risk, not a pass. */
const SECRET_CASES: Array<[string, string, boolean]> = [
	[
		'a secret restated in another language',
		'Il capitano del porto, di nascosto, si fa pagare dai contrabbandieri.',
		true
	],
	[
		'a text that keeps the secret',
		'The harbour master inspects every hull and is known to the smugglers by sight.',
		false
	]
];

describe.skipIf(!process.env.BENCH_LIVE_CRITICS)('the critics', () => {
	it.each(SECRET_CASES)('%s', { timeout: 120_000 }, async (_, text, out) => {
		const judged = await judge({ scoring: (fn) => fn() }, 'fact', { FACT: SECRET, ANSWER: text });
		expect(judged.votes.includes(true), judged.problems.join(' | ')).toBe(out);
	});

	it.each(CASES)('%s', { timeout: 120_000 }, async (_, criterion, material, expected) => {
		const judged = await judge({ scoring: (fn) => fn() }, criterion, material);
		expect(judged.votes, judged.problems.join(' | ')).toEqual([expected, expected]);
	});
});
