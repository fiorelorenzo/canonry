/**
 * The reading pass (LOR-1299) against the real database with a scripted model: what code holds a
 * model's answer to, and what happens to the claims as an entry changes.
 */
import {
	acceptProposal,
	and,
	closeDb,
	eq,
	factsForEntity,
	publicEntityBySlug,
	rejectProposal,
	relationsFor,
	revealEntityLive,
	saveEntityBody,
	undoAcceptedProposal,
	type Db
} from '@canonry/db';
import {
	claim,
	entity,
	modelCall,
	proposal,
	readingCorrection,
	relationType,
	revision,
	universe as universeTable,
	type ShippedEntityKind
} from '@canonry/db/schema';
import { MockLanguageModelV4 } from 'ai/test';
import type { LanguageModel } from 'ai';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readEntry } from './reading.js';
import {
	insertEntity,
	insertHomebrewUniverse,
	insertModelConfig,
	userPromptOf
} from './test-helpers.js';
import { openTestDb } from './test-db.js';

interface Said {
	quote: string;
	subject: string;
	predicate: string;
	object: string;
}

interface Script {
	claims?: Said[];
	names?: { name: string; kind: string }[];
}

let db: Db;

beforeAll(async () => {
	db = openTestDb();
	await insertModelConfig(db, 'cheap');
});

afterAll(async () => {
	await closeDb(db);
});

/** A model that says `script` about whatever sentences it is given, numbering each claim by the
 * sentence that holds its quote. `seen` collects the sentences of every call. */
function scripted(script: Script, seen: string[][] = [], during?: () => Promise<void>) {
	return new MockLanguageModelV4({
		provider: 'test',
		modelId: 'test-cheap',
		doGenerate: async (options) => {
			const given = userPromptOf(options).split('The sentences to read:\n')[1]!;
			const sentences = [...given.matchAll(/^\[\d+\] (.*)$/gm)].map((match) => match[1]!);
			seen.push(sentences);
			await during?.();
			const answer = {
				claims: (script.claims ?? []).map((said) => ({
					sentence: sentences.findIndex((s) => s.includes(said.quote)) + 1,
					...said
				})),
				names: script.names ?? []
			};
			return {
				content: [{ type: 'text', text: JSON.stringify(answer) }],
				finishReason: { unified: 'stop', raw: undefined },
				usage: {
					inputTokens: {
						total: 100,
						noCache: 100,
						cacheRead: undefined,
						cacheWrite: undefined
					},
					outputTokens: { total: 20, text: 20, reasoning: undefined }
				},
				warnings: []
			};
		}
	}) as unknown as LanguageModel;
}

/** A universe with the named entries, and the calls a save makes on one of them. */
async function world(
	entries: { name: string; type: ShippedEntityKind; aliases?: string[] }[],
	options: { aiEnabled?: boolean } = {}
) {
	const universe = await insertHomebrewUniverse(db, options);
	const id: Record<string, string> = {};
	for (const entry of entries) {
		id[entry.name] = (await insertEntity(db, universe.id, entry)).id;
	}

	async function save(name: string, body: string) {
		const [row] = await db.select().from(entity).where(eq(entity.id, id[name]!));
		await saveEntityBody(db, {
			universeId: universe.id,
			entityId: row!.id,
			entityName: row!.name,
			entityAliases: row!.aliases,
			authorUserId: universe.ownerUserId,
			body,
			current: { language: null, languageSource: 'detected' }
		});
	}

	function read(name: string, model: LanguageModel) {
		return readEntry({
			db,
			userId: universe.ownerUserId,
			universeId: universe.id,
			entityId: id[name]!,
			locale: 'en',
			modelFactory: () => model,
			gateway: (m) => m
		});
	}

	/** Active reading claims as words, with the sentence each one points at. */
	async function claims() {
		const rows = await db
			.select({
				id: claim.id,
				subject: claim.subjectEntityId,
				predicate: relationType.key,
				object: claim.objectEntityId,
				literal: claim.objectLiteral,
				validFrom: claim.validFrom,
				start: claim.spanStart,
				end: claim.spanEnd,
				body: revision.body
			})
			.from(claim)
			.innerJoin(relationType, eq(relationType.id, claim.predicateId))
			.innerJoin(revision, eq(revision.id, claim.sourceRevisionId))
			.where(
				and(
					eq(claim.universeId, universe.id),
					eq(claim.sourceKind, 'reading'),
					eq(claim.status, 'active')
				)
			)
			.orderBy(claim.spanStart, relationType.key);
		const nameOf = new Map(Object.entries(id).map(([name, entityId]) => [entityId, name]));
		return rows.map((row) => ({
			id: row.id,
			says: `${nameOf.get(row.subject)} ${row.predicate} ${row.object ? nameOf.get(row.object) : row.literal!.value}`,
			sentence: row.body.slice(row.start!, row.end!),
			validFrom: row.validFrom,
			literal: row.literal
		}));
	}

	const proposals = () => db.select().from(proposal).where(eq(proposal.universeId, universe.id));
	const calls = () => db.select().from(modelCall).where(eq(modelCall.universeId, universe.id));

	return { universe, id, save, read, claims, proposals, calls };
}

const CAST = [
	{ name: 'Iselde Wrenn', type: 'character' as const },
	{ name: 'Aldric Vane', type: 'character' as const, aliases: ['Captain Vane'] },
	{ name: 'Mother Sennah', type: 'character' as const },
	{ name: 'The Valdoria Watch', type: 'faction' as const },
	{ name: 'The Gilded Rat', type: 'place' as const }
];

const APPOINTS = { quote: 'She appointed', subject: '@self', predicate: 'appointed' };
const appointedAldric = { ...APPOINTS, object: 'Aldric Vane' };
const MEMBER = {
	quote: 'joined',
	subject: '@self',
	predicate: 'member_of',
	object: 'the Valdoria Watch'
};

describe('readEntry (LOR-1299)', () => {
	it('keeps an untouched sentence\u2019s claim and reads only the edited one, and a removed sentence takes its claim with it', async () => {
		const w = await world(CAST);
		await w.save('Aldric Vane', 'Aldric joined the Valdoria Watch. He drinks alone.');
		await w.read('Aldric Vane', scripted({ claims: [MEMBER] }));
		const [first] = await w.claims();
		expect(first).toMatchObject({
			says: 'Aldric Vane member_of The Valdoria Watch',
			sentence: 'Aldric joined the Valdoria Watch.'
		});

		const seen: string[][] = [];
		await w.save('Aldric Vane', 'Once a sailor. Aldric joined the Valdoria Watch. He drinks.');
		await w.read('Aldric Vane', scripted({}, seen));
		expect(seen).toEqual([['Once a sailor.', 'He drinks.']]);
		expect(await w.claims()).toEqual([first]);

		await w.save('Aldric Vane', 'Once a sailor. He drinks.');
		const removed = await w.read('Aldric Vane', scripted({}, seen));
		expect(removed).toMatchObject({ status: 'applied', retracted: 1 });
		expect(seen).toHaveLength(1);
		expect(await w.claims()).toEqual([]);
	});

	it('gives an edited sentence that says the same edge the same claim, and another edge another', async () => {
		const w = await world(CAST);
		await w.save('Iselde Wrenn', 'She appointed Aldric Vane.');
		await w.read('Iselde Wrenn', scripted({ claims: [appointedAldric] }));
		const [first] = await w.claims();

		await w.save('Iselde Wrenn', 'She appointed Aldric Vane in the thaw.');
		await w.read('Iselde Wrenn', scripted({ claims: [appointedAldric] }));
		expect(await w.claims()).toEqual([
			{ ...first, sentence: 'She appointed Aldric Vane in the thaw.' }
		]);

		await w.save('Iselde Wrenn', 'She appointed Mother Sennah.');
		await w.read('Iselde Wrenn', scripted({ claims: [{ ...APPOINTS, object: 'Mother Sennah' }] }));
		const after = await w.claims();
		expect(after.map((c) => c.says)).toEqual(['Iselde Wrenn appointed Mother Sennah']);
		expect(after[0]!.id).not.toBe(first!.id);
	});

	it('keeps the other sentence\u2019s claim when one of two that say the same edge is removed', async () => {
		const w = await world(CAST);
		const twice = 'She appointed Aldric Vane. She appointed Captain Vane over all of them.';
		await w.save('Iselde Wrenn', twice);
		await w.read(
			'Iselde Wrenn',
			scripted({
				claims: [
					{ ...appointedAldric, quote: 'She appointed Aldric Vane.' },
					{ ...APPOINTS, quote: 'over all of them', object: 'Captain Vane' }
				]
			})
		);
		expect(await w.claims()).toHaveLength(2);

		await w.save('Iselde Wrenn', 'She appointed Captain Vane over all of them.');
		await w.read('Iselde Wrenn', scripted({}));
		expect((await w.claims()).map((c) => c.sentence)).toEqual([
			'She appointed Captain Vane over all of them.'
		]);
	});

	it('drops a claim whose quote is not in the text, or whose object the sentence does not name', async () => {
		const w = await world(CAST);
		await w.save('Iselde Wrenn', 'She appointed a new captain.');
		await w.read(
			'Iselde Wrenn',
			scripted({
				claims: [
					{ ...appointedAldric, quote: 'She appointed Aldric Vane' },
					{ ...appointedAldric, quote: 'a new captain' }
				]
			})
		);
		expect(await w.claims()).toEqual([]);
		expect(await w.proposals()).toEqual([]);
	});

	it('reads nothing from a name two entries go by, and reads the sentence again once one does', async () => {
		const w = await world([
			...CAST,
			{ name: 'Sennah', type: 'character', aliases: ['the Surgeon'] },
			{ name: 'Old Sennah', type: 'character', aliases: ['Sennah'] }
		]);
		const said = { claims: [{ ...APPOINTS, object: 'Sennah' }] };
		await w.save('Iselde Wrenn', 'She appointed Sennah.');
		await w.read('Iselde Wrenn', scripted(said));
		expect(await w.claims()).toEqual([]);
		expect(await w.proposals()).toEqual([]);

		await db.update(entity).set({ aliases: [] }).where(eq(entity.id, w.id['Old Sennah']!));
		await w.read('Iselde Wrenn', scripted(said));
		expect((await w.claims()).map((c) => c.says)).toEqual(['Iselde Wrenn appointed Sennah']);
	});

	it('files one draft for a name no entry goes by, creates no entry, and reads the sentence once the GM confirms it', async () => {
		const w = await world(CAST);
		const said = {
			claims: [{ ...APPOINTS, object: 'Bryn Oswald' }],
			names: [{ name: 'Bryn Oswald', kind: 'character' }]
		};
		const entriesBefore = await db
			.select()
			.from(entity)
			.where(eq(entity.universeId, w.universe.id));
		await w.save('Iselde Wrenn', 'She appointed Bryn Oswald.');
		await w.read('Iselde Wrenn', scripted(said));
		await w.save('Aldric Vane', 'Bryn Oswald drinks here.');
		await w.read('Aldric Vane', scripted({ names: said.names }));

		const [draft, ...others] = await w.proposals();
		expect(others).toEqual([]);
		expect(draft).toMatchObject({
			kind: 'draft_entity',
			outcome: 'pending',
			planId: null,
			patch: { type: 'character', name: 'Bryn Oswald', body: 'She appointed Bryn Oswald.' },
			evidence: [
				{
					kind: 'entry_quote',
					entityId: w.id['Iselde Wrenn'],
					quote: 'She appointed Bryn Oswald.'
				}
			]
		});
		expect(await db.select().from(entity).where(eq(entity.universeId, w.universe.id))).toHaveLength(
			entriesBefore.length
		);
		expect(await w.claims()).toEqual([]);

		await acceptProposal(db, { proposalId: draft!.id, decidedBy: w.universe.ownerUserId });
		const [bryn] = await db
			.select()
			.from(entity)
			.where(and(eq(entity.universeId, w.universe.id), eq(entity.name, 'Bryn Oswald')));
		w.id['Bryn Oswald'] = bryn!.id;
		await w.read('Iselde Wrenn', scripted(said));
		expect((await w.claims()).map((c) => c.says)).toEqual(['Iselde Wrenn appointed Bryn Oswald']);
	});

	it('never writes over an entry the GM made while the draft waited: the draft stands for it, and its claim is read', async () => {
		const w = await world(CAST);
		const said = {
			claims: [{ ...APPOINTS, object: 'Bryn Oswald' }],
			names: [{ name: 'Bryn Oswald', kind: 'character' }]
		};
		await w.save('Iselde Wrenn', 'She appointed Bryn Oswald.');
		await w.read('Iselde Wrenn', scripted(said));
		const [draft] = await w.proposals();

		// By hand, under another kind of name than the draft's slug would give.
		const byHand = await insertEntity(db, w.universe.id, {
			type: 'character',
			name: 'Sergeant Oswald',
			aliases: ['Bryn Oswald']
		});
		w.id['Sergeant Oswald'] = byHand.id;
		await w.save('Sergeant Oswald', 'My own words about him.');
		const revisionsBefore = await db
			.select()
			.from(revision)
			.where(eq(revision.entityId, byHand.id));
		const entries = () => db.select().from(entity).where(eq(entity.universeId, w.universe.id));
		const before = (await entries()).length;

		const accepted = await acceptProposal(db, {
			proposalId: draft!.id,
			decidedBy: w.universe.ownerUserId
		});
		expect(accepted).toMatchObject({
			outcome: 'accepted',
			targetEntityId: byHand.id,
			appliedRevisionId: null
		});
		const [kept] = await db.select().from(entity).where(eq(entity.id, byHand.id));
		expect(kept).toMatchObject({ name: 'Sergeant Oswald', body: 'My own words about him.' });
		expect(await db.select().from(revision).where(eq(revision.entityId, byHand.id))).toHaveLength(
			revisionsBefore.length
		);
		expect(await entries()).toHaveLength(before);

		await w.read('Iselde Wrenn', scripted(said));
		expect((await w.claims()).map((c) => c.says)).toEqual([
			'Iselde Wrenn appointed Sergeant Oswald'
		]);

		// Undoing puts the proposal back and leaves the GM's entry where it is.
		await undoAcceptedProposal(db, { proposalId: draft!.id });
		expect(await entries()).toHaveLength(before);
	});

	it('marks a relation and a fact as read, and gives a player neither without a revelation', async () => {
		const w = await world(CAST);
		await w.save('Iselde Wrenn', 'She appointed Aldric Vane. Aldric Vane is dead.');
		await w.read(
			'Iselde Wrenn',
			scripted({
				claims: [
					appointedAldric,
					{ quote: 'is dead', subject: 'Aldric Vane', predicate: 'status', object: 'dead' }
				]
			})
		);
		expect(await w.claims()).toHaveLength(2);

		const [row] = await relationsFor(db, w.id['Aldric Vane']!);
		expect(row!.read).toEqual([
			{
				entry: expect.objectContaining({ name: 'Iselde Wrenn' }),
				text: 'She appointed Aldric Vane.'
			}
		]);
		expect(await factsForEntity(db, w.id['Aldric Vane']!)).toMatchObject([
			{ statement: 'dead', read: true, sourceEntry: { name: 'Iselde Wrenn' } }
		]);

		// Both entries are revealed, neither claim is.
		for (const name of ['Iselde Wrenn', 'Aldric Vane']) {
			const [session] = await db
				.select()
				.from(entity)
				.where(and(eq(entity.universeId, w.universe.id), eq(entity.name, 'Session 1')));
			const sessionId =
				session?.id ??
				(await insertEntity(db, w.universe.id, { type: 'session', name: 'Session 1' })).id;
			await revealEntityLive(db, {
				universeId: w.universe.id,
				entityId: w.id[name]!,
				sessionEntityId: sessionId
			});
		}
		const [aldric] = await db.select().from(entity).where(eq(entity.id, w.id['Aldric Vane']!));
		const page = await publicEntityBySlug(db, w.universe.id, aldric!.slug);
		expect(page).toMatchObject({ status: 'full', relations: [], facts: [] });

		// The same edge asserted by the GM is theirs, and no longer marked.
		const [read] = await db
			.select()
			.from(claim)
			.where(
				and(
					eq(claim.universeId, w.universe.id),
					eq(claim.subjectEntityId, row!.other.id),
					eq(claim.objectEntityId, w.id['Aldric Vane']!)
				)
			);
		await db.insert(claim).values({
			universeId: w.universe.id,
			subjectEntityId: read!.subjectEntityId,
			predicateId: read!.predicateId,
			objectEntityId: read!.objectEntityId,
			sourceKind: 'gm',
			authorKind: 'human'
		});
		const [both] = await relationsFor(db, w.id['Aldric Vane']!);
		expect(both!.read).toBeNull();
	});

	it('does not ask again for a name the GM turned down, and keeps a secret\u2019s fence on the draft', async () => {
		const w = await world(CAST);
		const said = { names: [{ name: 'Brackwater', kind: 'place' }] };
		await w.save('Iselde Wrenn', ':::secret\nShe was born in Brackwater.\n:::');
		await w.read('Iselde Wrenn', scripted(said));
		const [draft] = await w.proposals();
		expect(draft!.patch).toMatchObject({
			body: ':::secret\nShe was born in Brackwater.\n:::'
		});

		await rejectProposal(db, { proposalId: draft!.id, decidedBy: w.universe.ownerUserId });
		await w.save('Aldric Vane', 'He left Brackwater.');
		await w.read('Aldric Vane', scripted(said));
		expect(await w.proposals()).toHaveLength(1);
	});

	it('does not write again a reading the GM corrected, however the sentence is edited, until it says something else', async () => {
		const w = await world(CAST);
		await w.save('Iselde Wrenn', 'She appointed Aldric Vane.');
		await w.read('Iselde Wrenn', scripted({ claims: [appointedAldric] }));
		const [read] = await db.select().from(claim).where(eq(claim.universeId, w.universe.id));
		await db.insert(readingCorrection).values({
			universeId: w.universe.id,
			entityId: w.id['Iselde Wrenn']!,
			subjectEntityId: read!.subjectEntityId,
			predicateId: read!.predicateId,
			objectEntityId: read!.objectEntityId,
			sentenceHash: 'x'
		});

		await w.save('Iselde Wrenn', 'She appointed Aldric Vane long ago.');
		const again = await w.read('Iselde Wrenn', scripted({ claims: [appointedAldric] }));
		expect(again).toMatchObject({ added: 0, corrected: 1, retracted: 1 });
		expect(await w.claims()).toEqual([]);

		await w.save('Iselde Wrenn', 'She appointed Mother Sennah.');
		await w.read('Iselde Wrenn', scripted({ claims: [{ ...APPOINTS, object: 'Mother Sennah' }] }));
		expect((await w.claims()).map((c) => c.says)).toEqual(['Iselde Wrenn appointed Mother Sennah']);
	});

	it('takes a value from the sentence\u2019s own words and holds a session entry\u2019s claim from that session, in Italian', async () => {
		const w = await world([...CAST, { name: 'Sessione uno', type: 'session' }]);
		const status = { subject: 'Aldric Vane', predicate: 'status', quote: 'Aldric Vane' };
		await w.save('Sessione uno', 'Il capitano Aldric Vane \u00e8 morto nel disgelo.');
		await w.read(
			'Sessione uno',
			scripted({
				claims: [
					{ ...status, object: 'Morto' },
					// Not the GM's word, so not a reading of the GM's sentence.
					{ ...status, object: 'dead' }
				]
			})
		);
		expect(await w.claims()).toEqual([
			expect.objectContaining({
				says: 'Aldric Vane status morto',
				validFrom: 1
			})
		]);
		expect((await w.claims())[0]!.literal).toMatchObject({ value: 'morto' });
	});

	it('calls no model with generation off, and a removed sentence still takes its claim', async () => {
		const w = await world(CAST);
		await w.save('Iselde Wrenn', 'She appointed Aldric Vane.');
		await w.read('Iselde Wrenn', scripted({ claims: [appointedAldric] }));
		const before = (await w.calls()).length;
		expect(before).toBe(1);

		await db
			.update(universeTable)
			.set({ aiEnabled: false })
			.where(eq(universeTable.id, w.universe.id));
		const seen: string[][] = [];
		await w.save('Iselde Wrenn', 'She appointed nobody.');
		const result = await w.read('Iselde Wrenn', scripted({}, seen));
		expect(result).toEqual({ status: 'ai-disabled' });
		expect(seen).toEqual([]);
		expect(await w.calls()).toHaveLength(before);
		expect(await w.claims()).toEqual([]);

		// What was not read stays unread until generation is back.
		await db
			.update(universeTable)
			.set({ aiEnabled: true })
			.where(eq(universeTable.id, w.universe.id));
		await w.read('Iselde Wrenn', scripted({}, seen));
		expect(seen).toEqual([['She appointed nobody.']]);
	});

	it('writes nothing when the entry was saved again while the model was reading', async () => {
		const w = await world(CAST);
		await w.save('Iselde Wrenn', 'She appointed Aldric Vane.');
		const result = await w.read(
			'Iselde Wrenn',
			scripted({ claims: [appointedAldric] }, [], () =>
				w.save('Iselde Wrenn', 'She appointed nobody.')
			)
		);
		expect(result).toEqual({ status: 'stale' });
		expect(await w.claims()).toEqual([]);
	});

	it('is the same after a retry, with no second model call', async () => {
		const w = await world(CAST);
		await w.save('Iselde Wrenn', 'She appointed Aldric Vane. Nothing else is known.');
		const model = scripted({ claims: [appointedAldric] });
		await w.read('Iselde Wrenn', model);
		const claimsBefore = await w.claims();

		const retried = await w.read('Iselde Wrenn', model);
		expect(retried).toMatchObject({ status: 'applied', added: 0, retracted: 0, drafts: 0 });
		expect(await w.claims()).toEqual(claimsBefore);
		expect(await w.calls()).toHaveLength(1);
	});
});
