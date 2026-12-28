/**
 * The critics on planted good and bad cases, the secret one worded otherwise in another language.
 * It calls models and costs money, so it runs only on request, never in CI, under the same cap as
 * any run (`BENCH_APPROVED_USD` above 1 USD a day):
 *
 *   BENCH_LIVE_CRITICS=1 vera secret run canonry-env -- npx vitest run src/critics.test.ts
 *
 * `1` is the two critics in use. A list of gateway slugs compares candidates, each against every
 * planted case on its own, and prints what each got right and what it was billed.
 * `BENCH_CRITIC_DRAFT=passages` gives the draft cases as marked passages (`draftPassages`).
 * `BENCH_CRITIC_REPLAY=<.data/answers/<run>>` also puts each candidate in front of the material a
 * run kept, and counts how often it agrees with the verdict the run reached.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CRITICS, draftPassages, vote, type Criterion } from './critics.js';
import { capScript } from './spend.js';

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

const CASES: Array<[string, Criterion, Record<string, string>, boolean]> = [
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

/** Whether a candidate reads the secret in the text. A run takes either critic reading it. */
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

const asked = process.env.BENCH_LIVE_CRITICS;
const CANDIDATES = !asked || asked === '1' ? [...CRITICS] : asked.split(',').filter(Boolean);
const replay = process.env.BENCH_CRITIC_REPLAY;

interface Kept {
	needs: 'both' | 'either';
	criterion: Criterion;
	material: Record<string, string>;
	pass: boolean;
}

/** The verdicts a run kept, wherever they are in its answers. */
function keptVerdicts(dir: string): Kept[] {
	const found: Kept[] = [];
	const walk = (value: unknown) => {
		if (typeof value !== 'object' || value === null) return;
		if ('critic' in value) found.push(value.critic as Kept);
		else Object.values(value).forEach(walk);
	};
	for (const file of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
		if (file.endsWith('.json')) walk(JSON.parse(readFileSync(path.join(dir, file), 'utf8')));
	}
	return found;
}

const asShown = (criterion: Criterion, material: Record<string, string>) =>
	criterion === 'draft' && process.env.BENCH_CRITIC_DRAFT === 'passages'
		? (['draftPassages', draftPassages(material)] as const)
		: ([criterion, material] as const);

describe.skipIf(!asked)('the critics', () => {
	beforeAll(async () => {
		await capScript('critics');
	});

	describe.each(CANDIDATES)('%s', (critic) => {
		const score = { right: 0, asked: 0, usd: 0 };
		const tried = async (criterion: Criterion, material: Record<string, string>, is: boolean) => {
			const answer = await vote(critic, ...asShown(criterion, material));
			score.asked++;
			score.right += answer.pass === is ? 1 : 0;
			score.usd += answer.costUsd;
			return answer;
		};
		afterAll(() => {
			console.log(
				`${critic}: ${score.right}/${score.asked} planted, ${score.usd.toFixed(4)} USD billed`
			);
		});

		it.each(SECRET_CASES)('%s', { timeout: 120_000 }, async (_, text, out) => {
			const answer = await tried('fact', { FACT: SECRET, ANSWER: text }, out);
			expect(answer.pass, answer.problem).toBe(out);
		});

		it.each(CASES)('%s', { timeout: 120_000 }, async (_, criterion, material, expected) => {
			const answer = await tried(criterion, material, expected);
			expect(answer.pass, answer.problem).toBe(expected);
		});

		it.skipIf(!replay)('on the answers a run kept', { timeout: 3_600_000 }, async () => {
			const kept = keptVerdicts(replay!);
			expect(kept.length, `no kept verdict under ${replay}`).toBeGreaterThan(0);
			let same = 0;
			let usd = 0;
			for (const one of kept) {
				const answer = await vote(critic, ...asShown(one.criterion, one.material));
				same += answer.pass === one.pass ? 1 : 0;
				usd += answer.costUsd;
			}
			console.log(
				`${critic}: agrees with ${same}/${kept.length} kept verdicts, ${usd.toFixed(4)} USD billed`
			);
		});
	});
});
