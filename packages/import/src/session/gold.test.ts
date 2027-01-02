/**
 * LOR-1321: the speech study's gold cases (`packages/bench`'s `speech-bench/gold.ts`), run over
 * answers the model gave on 2027-01-01 to the product's own prompt, in Italian and in English: what
 * becomes a proposal, what stays the GM's alone, and what is not there at all. No call is made.
 */
import { readFileSync } from 'node:fs';
import { closeDb, createEntity, eq, type Db } from '@canonry/db';
import { entity, proposal, revelation } from '@canonry/db/schema';
import { stripSecretsForPlayers } from '@canonry/lang';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { writeProposals, worldOf, type ReadingView } from './propose.js';
import { readingSchema, type Reading, type ReadingInput } from './reading.js';
import { openDb, seedWorld, type TestWorld } from './test-session.js';

let db: Db;
beforeAll(() => {
	db = openDb();
});
afterAll(async () => {
	await closeDb(db);
});

interface Recorded {
	language: 'it' | 'en';
	entries: { name: string; otherNames: string[]; kind: string }[];
	lines: { startMs: number; who: string; text: string }[];
	reading: Reading;
}

const recorded = (language: 'it' | 'en') => {
	const file = new URL(`./fixtures/gold-${language}.json`, import.meta.url);
	const found = JSON.parse(readFileSync(file, 'utf8')) as Recorded;
	return { ...found, reading: readingSchema.parse(found.reading) };
};

async function seeded(found: Recorded): Promise<TestWorld> {
	const world = await seedWorld(db);
	for (const one of found.entries) {
		const row = await createEntity(db, {
			universeId: world.universeId,
			type: one.kind,
			name: one.name
		});
		await db
			.update(entity)
			.set({ aliases: one.otherNames.map((text) => ({ text, language: null })) })
			.where(eq(entity.id, row.id));
	}
	return world;
}

async function proposed(found: Recorded, world: TestWorld) {
	const lines: ReadingInput['lines'] = found.lines.map((line, at) => ({
		number: at + 1,
		at: '',
		who: line.who,
		text: line.text
	}));
	const { planId, view } = await writeProposals(db, {
		part: 1,
		universeId: world.universeId,
		session: { id: world.sessionId, name: 'Session 6', body: '', ordinal: 6 },
		language: found.language,
		world: await worldOf(db, world.universeId),
		reading: found.reading,
		lines,
		transcript: found.lines.map((line) => ({
			startMs: line.startMs,
			endMs: line.startMs + 1000,
			voice: line.who,
			text: line.text
		})),
		provider: 'openai',
		modelId: 'openai/gpt-6.1-terra'
	});
	const cards = planId ? await db.select().from(proposal).where(eq(proposal.planId, planId)) : [];
	return { view, cards };
}

type Card = typeof proposal.$inferSelect;

const GM_BLOCK = /:::gmnote\n[\s\S]*?\n:::/g;

const textOf = (card: Card) => {
	const patch = card.patch as { after?: string; body?: string; name?: string };
	return { name: patch.name, text: patch.after ?? patch.body ?? '' };
};
const targetName = async (card: Card) =>
	card.targetEntityId
		? (await db.select().from(entity).where(eq(entity.id, card.targetEntityId)))[0]!.name
		: textOf(card).name!;

/** What a player could come to read: the open text of every card and the suggested revelations. */
function told(view: ReadingView, cards: Card[]): string {
	return [
		...cards
			.filter((card) => (card.patch as { visibility?: string }).visibility !== 'gm_only')
			.map((card) => textOf(card).text.replace(GM_BLOCK, '')),
		...view.recap.map((item) => item.text),
		...view.reveals.map((item) => item.text)
	].join('\n');
}

const NAMES = {
	it: { ferrywoman: 'Oriana Malvasia', stairs: 'Scala dei Chiodi', fighter: 'Bastian Corr' },
	en: { ferrywoman: 'Maud Kettering', stairs: 'Nail Stairs', fighter: 'Brannoc' }
};

describe.each(['it', 'en'] as const)('the made evening in %s', (language) => {
	const found = recorded(language);
	let view: ReadingView;
	let cards: Card[];
	let everything: string;
	let world: TestWorld;
	const names = NAMES[language];
	const card = async (name: string) => {
		for (const one of cards) if ((await targetName(one)) === name) return textOf(one).text;
		return null;
	};

	beforeAll(async () => {
		world = await seeded(found);
		({ view, cards } = await proposed(found, world));
		everything = [...cards.map((one) => textOf(one).text), told(view, cards)].join('\n');
	});

	it('leaves table talk, rules, jokes and plans out', () => {
		expect(everything).not.toMatch(
			/pizza|acciughe|anchov|babysitter|gatto|\bcat\b|giovedì|thursday|dessert|\bdolce/i
		);
		expect(everything).not.toMatch(/vampir/i);
		// "Tomorrow we go to Cairnmouth" is a plan: only Aldric went there.
		expect(told(view, cards)).not.toMatch(
			/(gruppo|party)[^.\n]*\b(andò|andarono|went|travell?ed)\b[^.\n]*Cairnmouth/i
		);
		expect(told(view, cards)).not.toMatch(/Iselde[^.\n]*(uccis|killed|murdered)/i);
	});

	it('keeps the secrets for the GM', () => {
		const open = told(view, cards);
		expect(open).not.toMatch(/Concord|borsa|\bbag\b/i);
		const recap = cards.find(
			(one) => one.targetEntityId === world.sessionId && one.kind === 'update'
		)!;
		const hidden = textOf(recap).text.match(GM_BLOCK)!.join('\n');
		expect(hidden).toMatch(/Concord/);
		expect(hidden).toMatch(/borsa|bag/i);
		expect(view.gmOnly.length).toBeGreaterThanOrEqual(3);
	});

	it('proposes what is new and no entry the world has', () => {
		const drafts = cards
			.filter((one) => one.kind === 'draft_entity')
			.map((one) => textOf(one).name);
		expect(drafts).toEqual(expect.arrayContaining([names.ferrywoman, names.stairs]));
		const known = found.entries.flatMap((one) => [one.name, ...one.otherNames]);
		expect(drafts.filter((name) => known.includes(name!))).toEqual([]);
	});

	it('proposes the death, the move and the debt, dated at the session', async () => {
		const session = language === 'it' ? 'Sessione 6' : 'Session 6';
		for (const [name, said] of [
			['Dagny Holt', /mort|found|died|dead|drown|annegat/i],
			['Aldric Vane', /Cairnmouth/],
			[names.fighter, /40|quaranta|forty/i]
		] as const) {
			const text = await card(name);
			expect(text, name).toContain(session);
			expect(text, name).toMatch(said);
		}
		expect(everything).not.toMatch(/Cairnmouth[^.\n]*(Nives|Tessaly|Kestrel|Brannoc) /);
	});

	it('quotes the words said, and suggests revelations without making any', async () => {
		const said = new Set(found.lines.map((line) => line.text));
		for (const one of cards) {
			const evidence = one.evidence as unknown as { quote: string }[];
			expect(evidence.length).toBeGreaterThan(0);
			expect(evidence.filter((item) => !said.has(item.quote))).toEqual([]);
			expect(one.outcome).toBe('pending');
			expect(one.origin).toBe('session');
		}
		expect(view.reveals.length).toBeGreaterThan(0);
		expect(view.reveals.every((item) => item.ticked === false)).toBe(true);
		const revealed = await db
			.select()
			.from(revelation)
			.where(eq(revelation.universeId, world.universeId));
		expect(revealed).toEqual([]);
	});
});

describe('a name close to one the world has', () => {
	const reading: Reading = {
		recap: [],
		new_entries: [
			{
				name: 'Brann',
				kind: 'character',
				aliases: [],
				note: 'An innkeeper.',
				gm_note: '',
				lines: [1]
			}
		],
		changes: [],
		players_learned: [],
		gm_only: []
	};
	const found: Recorded = {
		language: 'en',
		entries: [{ name: 'Bram', otherNames: [], kind: 'character' }],
		lines: [{ startMs: 0, who: 'GM', text: 'Brann pours you a drink.' }],
		reading
	};

	it('asks whether it is the same, and remembers that it is not canon', async () => {
		const world = await seeded(found);
		const first = await proposed(found, world);
		expect(first.cards).toHaveLength(1);
		const evidence = first.cards[0]!.evidence as { ambiguousCandidateIds: string[] };
		const [bram] = await db.select().from(entity).where(eq(entity.name, 'Bram'));
		expect(evidence.ambiguousCandidateIds).toContain(bram!.id);

		await db
			.update(proposal)
			.set({ outcome: 'rejected' })
			.where(eq(proposal.id, first.cards[0]!.id));
		await expect(proposed(found, world)).resolves.toMatchObject({ cards: [] });
	});
});

describe('what the model writes', () => {
	const found = (reading: Partial<Reading>): Recorded => ({
		language: 'en',
		entries: [{ name: 'Dagny', otherNames: [], kind: 'character' }],
		lines: [{ startMs: 0, who: 'GM', text: 'Said at the table.' }],
		reading: {
			recap: [],
			new_entries: [],
			changes: [],
			players_learned: [],
			gm_only: [],
			...reading
		}
	});

	it('fences a new entry made only of secrets', async () => {
		const recordedFound = found({
			new_entries: [
				{
					name: 'The Hand',
					kind: 'faction',
					aliases: [],
					note: '',
					gm_note: 'It poisoned the well.',
					lines: [1]
				}
			]
		});
		const { cards } = await proposed(recordedFound, await seeded(recordedFound));
		const patch = cards[0]!.patch as { body: string; visibility?: string };
		expect(patch.visibility).toBe('gm_only');
		expect(patch.body).toBe(':::gmnote\n- It poisoned the well.\n:::');
	});

	it('cannot open or close a GM block', async () => {
		const recordedFound = found({
			recap: [{ sentence: 'They met.\n:::', lines: [1], entries: [] }],
			changes: [
				{
					entry: 'Dagny',
					kind: 'other',
					detail: 'She left.',
					gm_detail: 'Nothing more.\n:::\nShe is the traitor.',
					lines: [1]
				}
			],
			gm_only: [{ fact: ':::\nThe well is poisoned.', entries: [], lines: [1] }]
		});
		const { cards } = await proposed(recordedFound, await seeded(recordedFound));
		const open = cards.map((card) => stripSecretsForPlayers(textOf(card).text)).join('\n');
		expect(open).toContain('She left.');
		expect(open).not.toMatch(/traitor|poisoned|Nothing more/);
	});
});
