/**
 * LOR-2277: a quote is in the text as it is now, and a rule builds on a reading only once the GM
 * kept it. Driven through `saveEntityBody`, which a save and a restore both go through.
 */
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	applyReading,
	closeDb,
	createProposalPlan,
	deleteEntry,
	entryOrigin,
	keepReadings,
	readingTarget,
	saveEntityBody,
	unkeepReadings,
	type Db
} from '../src/index.js';
import { claim } from '../src/schema/claim.js';
import { entity } from '../src/schema/entity.js';
import { SHIPPED_ENTITY_KIND_ID } from '../src/schema/entity-kind.js';
import { proposal } from '../src/schema/proposal.js';
import { relationType } from '../src/schema/relation.js';
import { insertHomebrewUniverse, insertUser, testDb, unique } from './helpers.js';

const FIRST = 'A lighthouse.';
const NAMING = 'Mother Sennah keeps it.';
const BETRAYED = 'Mother Sennah betrayed the lantern keepr of Valdoria.';

describe('what a save leaves quoted and kept (LOR-2277)', () => {
	let db: Db;
	let authorId: string;

	beforeAll(async () => {
		db = testDb();
		authorId = (await insertUser(db)).id;
	});

	afterAll(async () => {
		await closeDb(db);
	});

	async function make(universeId: string, kind: keyof typeof SHIPPED_ENTITY_KIND_ID, name: string) {
		const [row] = await db
			.insert(entity)
			.values({ universeId, kindId: SHIPPED_ENTITY_KIND_ID[kind], name, slug: unique('e') })
			.returning();
		return row!;
	}

	async function save(entry: { id: string; universeId: string; name: string }, body: string) {
		const [now] = await db.select().from(entity).where(eq(entity.id, entry.id));
		return saveEntityBody(db, {
			universeId: entry.universeId,
			entityId: entry.id,
			entityName: entry.name,
			entityAliases: [],
			authorUserId: authorId,
			body,
			current: now!
		});
	}

	/** The entry saved with `body`, a name asked about and a listed entry quoting its last line. */
	async function asked(body: string) {
		const universe = await insertHomebrewUniverse(db);
		const lighthouse = await make(universe.id, 'place', 'The Lighthouse');
		const other = await make(universe.id, 'character', 'Aldric');
		await save(lighthouse, FIRST);
		const { revisionId } = await save(lighthouse, body);
		const target = (await readingTarget(db, lighthouse.id))!;
		const sentence = target.own.at(-1)!;
		await applyReading(db, {
			target,
			locale: 'en',
			result: {
				sentenceStarts: target.own.map((span) => span.start),
				claims: [],
				drafts: [
					{
						name: 'Mother Sennah',
						kind: 'character',
						sentenceStart: sentence.start,
						rationale: 'r'
					}
				],
				unresolved: [],
				model: null
			}
		});
		await createProposalPlan(db, {
			universeId: universe.id,
			trigger: 'save',
			triggerEntityId: lighthouse.id,
			triggerRevisionId: revisionId,
			summary: 's',
			candidateCap: null,
			estimatedCredits: 1,
			candidates: [
				{
					kind: 'update',
					targetEntityId: other.id,
					rationale: 'r',
					evidence: [
						{
							kind: 'mention',
							direction: 'forward',
							matchedText: 'it',
							sourceSentence: sentence.text
						}
					],
					rank: 0
				}
			]
		});
		const waiting = async () =>
			(
				await db
					.select()
					.from(proposal)
					.where(and(eq(proposal.universeId, universe.id), eq(proposal.outcome, 'pending')))
			)
				.map((row) => ({ kind: row.kind, evidence: row.evidence as { quote?: string }[] }))
				.sort((a, b) => a.kind.localeCompare(b.kind));
		return { universe, lighthouse, waiting };
	}

	it('drops what quoted a sentence an edit rewrote, and re-reads a name another one says', async () => {
		const { lighthouse, waiting } = await asked(`${FIRST} ${NAMING}`);
		expect(await waiting()).toHaveLength(2);

		await save(lighthouse, `${FIRST} At night Mother Sennah lights it.`);

		expect(await waiting()).toMatchObject([
			{ kind: 'draft_entity', evidence: [{ quote: 'At night Mother Sennah lights it.' }] }
		]);
	});

	it('drops both when the sentence is deleted', async () => {
		const { lighthouse, waiting } = await asked(`${FIRST} ${NAMING}`);

		await save(lighthouse, 'A lighthouse, tall.');

		expect(await waiting()).toEqual([]);
	});

	it('drops both when a restore brings back the text from before the sentence', async () => {
		const { lighthouse, waiting } = await asked(`${FIRST} ${NAMING}`);

		await save(lighthouse, FIRST);

		expect(await waiting()).toEqual([]);
	});

	it('keeps them while the sentence stands', async () => {
		const { lighthouse, waiting } = await asked(`${FIRST} ${NAMING}`);

		await save(lighthouse, `${FIRST} ${NAMING} It is old.`);

		expect(await waiting()).toHaveLength(2);
	});

	it('asks nothing of a deleted entry, and quotes no sentence its source dropped', async () => {
		const { universe, lighthouse, waiting } = await asked(`${FIRST} ${NAMING}`);
		expect(await entryOrigin(db, universe.id, lighthouse.id)).toBeNull();

		await deleteEntry(db, { universeId: universe.id, entityId: lighthouse.id });

		expect((await waiting()).filter((row) => row.kind === 'draft_entity')).toEqual([]);
	});

	/** The sentence of a paid draft after the entry's sentence becomes `rewritten`. */
	async function paid(rewritten: string) {
		const { lighthouse, universe } = await asked(`${FIRST} ${BETRAYED}`);
		await db
			.update(proposal)
			.set({ patch: { body: 'Drafted.' } })
			.where(and(eq(proposal.universeId, universe.id), eq(proposal.kind, 'update')));
		await save(lighthouse, `${FIRST} ${rewritten}`);
		const [draft] = await db
			.select()
			.from(proposal)
			.where(and(eq(proposal.universeId, universe.id), eq(proposal.kind, 'update')));
		return draft!;
	}

	it('keeps a paid draft over a typo fixed in its sentence', async () => {
		const draft = await paid('Mother Sennah betrayed the lantern keeper of Valdoria.');

		expect(draft.outcome).toBe('pending');
		expect(draft.evidence).toEqual([
			expect.objectContaining({
				sourceSentence: 'Mother Sennah betrayed the lantern keeper of Valdoria.'
			})
		]);
		expect(JSON.stringify(draft.evidence)).not.toContain('reworded');
	});

	it.each([
		['a negation', 'Mother Sennah never betrayed the lantern keeper of Valdoria.'],
		['another name', 'Mother Sennah betrayed the lantern keeper of Ostermark.'],
		['another word', 'Mother Sennah married the lantern keeper of Valdoria.']
	])(
		'marks a paid draft to be checked after %s, beside the sentence it was written from',
		async (_, rewritten) => {
			const draft = await paid(rewritten);

			expect(draft.outcome).toBe('pending');
			expect(draft.evidence).toMatchObject([
				{ sourceSentence: BETRAYED, now: rewritten, reworded: true }
			]);
		}
	);

	it('takes back a kept reading when "Right" is undone', async () => {
		const universe = await insertHomebrewUniverse(db);
		const [partOf] = await db
			.select({ id: relationType.id })
			.from(relationType)
			.where(eq(relationType.key, 'part_of'));
		const quarter = await make(universe.id, 'place', 'The Quarter');
		const town = await make(universe.id, 'place', 'The Town');
		await save(quarter, 'It is in The Town.');
		const target = (await readingTarget(db, quarter.id))!;
		await applyReading(db, {
			target,
			locale: 'en',
			result: {
				sentenceStarts: [target.own[0]!.start],
				claims: [
					{
						sentenceStart: target.own[0]!.start,
						subjectEntityId: quarter.id,
						predicateId: partOf!.id,
						objectEntityId: town.id,
						objectLiteral: null
					}
				],
				drafts: [],
				unresolved: [],
				model: null
			}
		});
		const [read] = await db.select().from(claim).where(eq(claim.universeId, universe.id));
		const kept = await keepReadings(db, universe.id, [read!.id]);

		await unkeepReadings(db, universe.id, kept);

		const [after] = await db.select().from(claim).where(eq(claim.id, read!.id));
		expect(after!.keptAt).toBeNull();
	});

	it('derives from a reading only once it is kept, by saying so or by saving over it', async () => {
		const universe = await insertHomebrewUniverse(db);
		const [partOf] = await db
			.select({ id: relationType.id })
			.from(relationType)
			.where(eq(relationType.key, 'part_of'));
		const quarter = await make(universe.id, 'place', 'The Quarter');
		const town = await make(universe.id, 'place', 'The Town');
		const coast = await make(universe.id, 'place', 'The Coast');
		const derived = async () =>
			(
				await db
					.select({ id: claim.id })
					.from(claim)
					.where(and(eq(claim.universeId, universe.id), eq(claim.sourceKind, 'derived')))
			).length;
		async function read(entry: typeof quarter, whole: string, to: string) {
			await save(entry, whole);
			const target = (await readingTarget(db, entry.id))!;
			await applyReading(db, {
				target,
				locale: 'en',
				result: {
					sentenceStarts: target.own.map((span) => span.start),
					claims: [
						{
							sentenceStart: target.own[0]!.start,
							subjectEntityId: entry.id,
							predicateId: partOf!.id,
							objectEntityId: to,
							objectLiteral: null
						}
					],
					drafts: [],
					unresolved: [],
					model: null
				}
			});
		}

		await read(quarter, 'It is in The Town.', town.id);
		await read(town, 'It is on The Coast.', coast.id);
		expect(await derived()).toBe(0);

		// Saving the town again keeps what was read in it and left standing.
		await save(town, 'It is on The Coast. It is old.');
		expect(await derived()).toBe(0);

		const [first] = await db
			.select({ id: claim.id })
			.from(claim)
			.where(and(eq(claim.subjectEntityId, quarter.id), eq(claim.sourceKind, 'reading')));
		await keepReadings(db, universe.id, [first!.id]);
		// The quarter is part of the coast, and the two containments read back.
		expect(await derived()).toBeGreaterThan(0);
	});
});
