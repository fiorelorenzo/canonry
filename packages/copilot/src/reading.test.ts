/**
 * The reading pass (LOR-1299) against the real database with a scripted model: what code holds a
 * model's answer to, and what happens to the claims as an entry changes.
 */
import {
	acceptProposal,
	and,
	closeDb,
	createProposalPlan,
	eq,
	factsForEntity,
	markReadingWrong,
	sentenceHash,
	mergeRelationTypes,
	publicEntityBySlug,
	publicSessionDiary,
	readingCorrections,
	recordProposalDiff,
	rejectProposal,
	relationsFor,
	revealClaimLive,
	revealEntityLive,
	saveEntityBody,
	undoAcceptedProposal,
	type Db,
	newText,
	revealChosen,
	revealOffer
} from '@canonry/db';
import { playerAddress } from '@canonry/lang';
import {
	claim,
	entity,
	entryReading,
	modelCall,
	proposal,
	readingCorrection,
	relationType,
	revelation,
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
	/** `now` where a test does not say; `undefined` leaves the field out of the answer. */
	holds?: string | undefined;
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
					holds: 'now',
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

/** Accepts an AI's rewrite of an entry's body, as an `update` proposal does. */
async function acceptUpdate(universeId: string, entityId: string, after: string) {
	const { proposals } = await createProposalPlan(db, {
		universeId,
		trigger: 'save',
		summary: 'x',
		candidateCap: 1,
		estimatedCredits: 0,
		candidates: [
			{ kind: 'update', targetEntityId: entityId, rationale: 'r', evidence: [], rank: 0 }
		]
	});
	await recordProposalDiff(db, {
		proposalId: proposals[0]!.id,
		patch: { after },
		provider: 'test',
		modelId: 'test',
		credits: 0
	});
	await acceptProposal(db, { proposalId: proposals[0]!.id });
	return proposals[0]!.id;
}

/** The only reading claim there is, revealed to the players with a date in words. */
async function dateAndReveal(universeId: string) {
	const [row] = await db
		.update(claim)
		.set({ validLabel: 'the thaw' })
		.where(eq(claim.universeId, universeId))
		.returning({ id: claim.id });
	const session = await insertEntity(db, universeId, { type: 'session', name: 'Session 1' });
	await revealClaimLive(db, { universeId, claimId: row!.id, sessionEntityId: session.id });
	const state = async () => {
		const [now] = await db.select().from(claim).where(eq(claim.id, row!.id));
		const shown = await db.select().from(revelation).where(eq(revelation.claimId, row!.id));
		return { status: now?.status, validLabel: now?.validLabel, revelations: shown.length };
	};
	return { sessionId: session.id, state };
}

const KEPT = { status: 'active', validLabel: 'the thaw', revelations: 1 };

/** The GM says the reading of `sentence`, that Iselde appointed Aldric, was wrong. */
async function refuseAppointment(
	w: { universe: { id: string }; id: Record<string, string> },
	sentence: string
) {
	const [appointed] = await db.select().from(relationType).where(eq(relationType.key, 'appointed'));
	await db.insert(readingCorrection).values({
		universeId: w.universe.id,
		entityId: w.id['Iselde Wrenn']!,
		subjectEntityId: w.id['Iselde Wrenn']!,
		predicateId: appointed!.id,
		objectEntityId: w.id['Aldric Vane']!,
		sentenceHash: sentenceHash(sentence)
	});
}

const failing = new MockLanguageModelV4({
	provider: 'test',
	modelId: 'test-cheap',
	doGenerate: async () => {
		throw new Error('gateway down');
	}
}) as unknown as LanguageModel;

const APPOINTS = { quote: 'She appointed', subject: '@self', predicate: 'appointed' };
const appointedAldric = { ...APPOINTS, object: 'Aldric Vane' };
const MEMBER = {
	quote: 'joined',
	subject: '@self',
	predicate: 'member_of',
	object: 'the Valdoria Watch'
};

describe('readEntry (LOR-1299)', () => {
	it.each([
		['now', true],
		['past', true],
		['ended', false],
		['not_yet', false],
		['soon', false],
		[undefined, false]
	])(
		'writes a claim the model says holds "%s": %s, beside the others of the answer (LOR-2254)',
		async (holds, kept) => {
			const w = await world(CAST);
			await w.save(
				'Aldric Vane',
				'Aldric joined the Valdoria Watch. He leaves tomorrow for the Gilded Rat.'
			);
			const leaving = {
				quote: 'for the Gilded Rat',
				subject: '@self',
				predicate: 'located_in',
				object: 'the Gilded Rat',
				holds
			};

			await w.read('Aldric Vane', scripted({ claims: [MEMBER, leaving] }));

			expect((await w.claims()).map((c) => c.says)).toEqual([
				'Aldric Vane member_of The Valdoria Watch',
				...(kept ? ['Aldric Vane located_in The Gilded Rat'] : [])
			]);
		}
	);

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

	it.each([
		[
			'it',
			'Mara dorme qui: la taverna della Foca Zoppa le fa credito.',
			'la taverna della Foca Zoppa',
			'Taverna della Foca Zoppa'
		],
		[
			'en',
			'Mara sleeps at the Inn of the Lame Seal.',
			'the Inn of the Lame Seal',
			'Inn of the Lame Seal'
		]
	])(
		'files a place under a name without its article when the name says so (%s)',
		async (_language, sentence, written, named) => {
			const w = await world([{ name: 'Mara', type: 'character' }]);
			await w.save('Mara', sentence);
			await w.read('Mara', scripted({ names: [{ name: written, kind: 'character' }] }));

			expect(await w.proposals()).toMatchObject([
				{ kind: 'draft_entity', patch: { type: 'place', name: named } }
			]);
		}
	);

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
			patch: { type: 'character', name: 'Bryn Oswald' },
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
		await undoAcceptedProposal(db, { universeId: draft!.universeId, proposalId: draft!.id });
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
		const page = await publicEntityBySlug(db, w.universe.id, playerAddress('', aldric!.id));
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

	it('writes no second claim beside a link the GM stated (LOR-2272)', async () => {
		const w = await world(CAST);
		await w.save('Iselde Wrenn', 'She appointed Aldric Vane.');
		await w.read('Iselde Wrenn', scripted({ claims: [appointedAldric] }));
		const [said] = await db.select().from(claim).where(eq(claim.universeId, w.universe.id));
		await db.delete(claim).where(eq(claim.universeId, w.universe.id));
		await db.insert(claim).values({
			universeId: w.universe.id,
			subjectEntityId: said!.subjectEntityId,
			predicateId: said!.predicateId,
			objectEntityId: said!.objectEntityId,
			sourceKind: 'gm',
			authorKind: 'human'
		});

		await w.save('Iselde Wrenn', 'She once appointed Aldric Vane to the post.');
		await w.read('Iselde Wrenn', scripted({ claims: [appointedAldric] }));

		expect(await w.claims()).toEqual([]);
	});

	it('keeps the readings of the GM\u2019s sentences, their dates and revelations when an accept is undone', async () => {
		const w = await world(CAST);
		await w.save('Iselde Wrenn', 'She appointed Aldric Vane.');
		await w.read('Iselde Wrenn', scripted({ claims: [appointedAldric] }));
		const { state } = await dateAndReveal(w.universe.id);

		// Read under the accepted text: the claim moves onto the accepted revision.
		const added = await acceptUpdate(
			w.universe.id,
			w.id['Iselde Wrenn']!,
			'She appointed Aldric Vane. The thaw came early.'
		);
		await w.read('Iselde Wrenn', scripted({}));
		await undoAcceptedProposal(db, { universeId: w.universe.id, proposalId: added });
		expect(await state()).toEqual(KEPT);
		expect((await w.claims()).map((c) => c.sentence)).toEqual(['She appointed Aldric Vane.']);

		// An accept that rewrote the sentence away, and the read that retracted its claim.
		const rewrote = await acceptUpdate(w.universe.id, w.id['Iselde Wrenn']!, 'Nobody was named.');
		await w.read('Iselde Wrenn', scripted({}));
		expect((await state()).status).toBe('retracted');
		await undoAcceptedProposal(db, { universeId: w.universe.id, proposalId: rewrote });
		expect(await state()).toEqual(KEPT);
	});

	it('reads only sentences the GM wrote, and an accepted one once the GM edits it', async () => {
		const w = await world(CAST);
		await w.save('Iselde Wrenn', 'She keeps the keys.');
		await acceptUpdate(
			w.universe.id,
			w.id['Iselde Wrenn']!,
			'She keeps the keys. She appointed Aldric Vane.'
		);
		await w.save('Iselde Wrenn', 'She keeps the keys. She appointed Aldric Vane. She is tall.');

		const seen: string[][] = [];
		await w.read('Iselde Wrenn', scripted({ claims: [appointedAldric] }, seen));
		expect(seen).toEqual([['She keeps the keys.', 'She is tall.']]);
		expect(await w.claims()).toEqual([]);

		await w.save(
			'Iselde Wrenn',
			'She keeps the keys. She appointed Aldric Vane then. She is tall.'
		);
		await w.read('Iselde Wrenn', scripted({ claims: [appointedAldric] }, seen));
		expect(seen.at(-1)).toEqual(['She appointed Aldric Vane then.']);
		expect(await w.claims()).toHaveLength(1);
	});

	it('keeps an edited sentence\u2019s claim when nothing could read it, and drops a removed one', async () => {
		const w = await world(CAST);
		await w.save('Iselde Wrenn', 'She appointed Aldric Vane.');
		await w.read('Iselde Wrenn', scripted({ claims: [appointedAldric] }));
		const { state } = await dateAndReveal(w.universe.id);

		await w.save('Iselde Wrenn', 'She appointed Aldric Vane at last.');
		await expect(w.read('Iselde Wrenn', failing)).rejects.toThrow('gateway down');
		expect(await state()).toEqual(KEPT);

		await db
			.update(universeTable)
			.set({ aiEnabled: false })
			.where(eq(universeTable.id, w.universe.id));
		await w.save('Iselde Wrenn', 'She apointed Aldric Vane at last.');
		await w.read('Iselde Wrenn', scripted({}));
		expect(await state()).toEqual(KEPT);

		await w.save('Iselde Wrenn', 'The harbour froze.');
		await w.read('Iselde Wrenn', scripted({}));
		expect((await state()).status).toBe('retracted');
	});

	it('takes the dated, revealed row over once the edited sentence is read', async () => {
		const w = await world(CAST);
		await w.save('Iselde Wrenn', 'She appointed Aldric Vane.');
		await w.read('Iselde Wrenn', scripted({ claims: [appointedAldric] }));
		const { state } = await dateAndReveal(w.universe.id);
		await w.save('Iselde Wrenn', 'She appointed Aldric Vane at last.');
		await expect(w.read('Iselde Wrenn', failing)).rejects.toThrow('gateway down');

		await w.read('Iselde Wrenn', scripted({ claims: [appointedAldric] }));
		expect(await state()).toEqual(KEPT);
		expect((await w.claims()).map((c) => c.sentence)).toEqual([
			'She appointed Aldric Vane at last.'
		]);
	});

	it('withholds a revealed value from players while its edited sentence is unread', async () => {
		const w = await world(CAST);
		await w.save('Aldric Vane', 'Aldric Vane is dead.');
		await w.read(
			'Aldric Vane',
			scripted({
				claims: [{ quote: 'is dead', subject: '@self', predicate: 'status', object: 'dead' }]
			})
		);
		const { sessionId } = await dateAndReveal(w.universe.id);
		await revealEntityLive(db, {
			universeId: w.universe.id,
			entityId: w.id['Aldric Vane']!,
			sessionEntityId: sessionId
		});
		const [aldric] = await db.select().from(entity).where(eq(entity.id, w.id['Aldric Vane']!));
		const shown = async () => {
			const page = await publicEntityBySlug(db, w.universe.id, playerAddress('', aldric!.id));
			return page?.status === 'full' ? page.facts.map((f) => f.statement) : null;
		};
		expect(await shown()).toEqual(['dead']);

		await w.save('Aldric Vane', ':::secret\nAldric Vane is dead, or so they say.\n:::');
		await expect(w.read('Aldric Vane', failing)).rejects.toThrow('gateway down');
		expect(await factsForEntity(db, aldric!.id)).toHaveLength(1);
		expect(await shown()).toEqual([]);
	});

	it('drops a claim whose sentence an accepted proposal rewrote, and keeps one whose sentence it left whole', async () => {
		const w = await world(CAST);
		await w.save('Iselde Wrenn', 'She appointed Aldric Vane.');
		await w.read('Iselde Wrenn', scripted({ claims: [appointedAldric] }));
		const { state } = await dateAndReveal(w.universe.id);

		// An added line with no stop runs into the GM's sentence, which still says it.
		await acceptUpdate(
			w.universe.id,
			w.id['Iselde Wrenn']!,
			'In the thaw\nShe appointed Aldric Vane.'
		);
		await w.read('Iselde Wrenn', scripted({}));
		expect(await state()).toEqual(KEPT);

		await acceptUpdate(w.universe.id, w.id['Iselde Wrenn']!, 'She later dismissed Aldric Vane.');
		await w.save('Iselde Wrenn', 'She later dismissed Aldric Vane. She is tall.');
		await w.read('Iselde Wrenn', scripted({}));
		expect((await state()).status).toBe('retracted');
	});

	it('does not take an accepted sentence for the GM\u2019s own when saving only renames its link', async () => {
		const w = await world(CAST);
		await w.save('Iselde Wrenn', 'She keeps the keys.');
		await acceptUpdate(
			w.universe.id,
			w.id['Iselde Wrenn']!,
			'She keeps the keys. She appointed [[Captain Vane]].'
		);
		// What the editor's save does to a link written with an alias.
		await w.save('Iselde Wrenn', 'She keeps the keys. She appointed [[Aldric Vane]]. She is tall.');
		const seen: string[][] = [];
		await w.read('Iselde Wrenn', scripted({ claims: [appointedAldric] }, seen));
		expect(seen).toEqual([['She keeps the keys.', 'She is tall.']]);
		expect(await w.claims()).toEqual([]);
	});

	it('keeps the GM\u2019s own sentence the GM\u2019s when a save rewrites its alias link', async () => {
		const w = await world(CAST);
		await w.save('Iselde Wrenn', 'She appointed [[Captain Vane]].');
		await acceptUpdate(
			w.universe.id,
			w.id['Iselde Wrenn']!,
			'She appointed [[Captain Vane]]. She is tall.'
		);
		await w.save('Iselde Wrenn', 'She appointed [[Aldric Vane]]. She is tall.');
		const seen: string[][] = [];
		await w.read('Iselde Wrenn', scripted({}, seen));
		expect(seen).toEqual([['She appointed [[Aldric Vane]].']]);
	});

	it('does not read a sentence an accepted proposal pointed at another entry', async () => {
		const w = await world(CAST);
		await w.save('Iselde Wrenn', 'She appointed [[Aldric Vane]].');
		await w.read('Iselde Wrenn', scripted({ claims: [appointedAldric] }));
		await acceptUpdate(w.universe.id, w.id['Iselde Wrenn']!, 'She appointed [[Mother Sennah]].');
		const seen: string[][] = [];
		await w.read(
			'Iselde Wrenn',
			scripted({ claims: [{ ...APPOINTS, object: 'Mother Sennah' }] }, seen)
		);
		expect(seen).toEqual([]);
		expect(await w.claims()).toEqual([]);
	});

	it('does not give a new twin of the GM\u2019s sentence the GM\u2019s authorship', async () => {
		const w = await world(CAST);
		await w.save('Iselde Wrenn', 'She appointed [[Aldric Vane]].');
		await acceptUpdate(
			w.universe.id,
			w.id['Iselde Wrenn']!,
			'She appointed [[Mother Sennah]]. She appointed [[Aldric Vane]].'
		);
		const seen: string[][] = [];
		await w.read('Iselde Wrenn', scripted({}, seen));
		expect(seen).toEqual([['She appointed [[Aldric Vane]].']]);
	});

	it('leaves an accepted sentence alone when its link cannot be told apart from the saved one', async () => {
		const w = await world([
			...CAST,
			{ name: 'Bryn Oswald', type: 'character', aliases: ['the Surgeon'] },
			{ name: 'Corvin Ashe', type: 'character', aliases: ['the Surgeon'] }
		]);
		await w.save('Iselde Wrenn', 'She keeps the keys.');
		await acceptUpdate(
			w.universe.id,
			w.id['Iselde Wrenn']!,
			'She keeps the keys. She appointed [[the Surgeon]]. She trusts [[Captain Vane]].'
		);
		await w.save(
			'Iselde Wrenn',
			'She keeps the keys. She appointed [[Bryn Oswald]]. She trusts [[Aldric Vane]].'
		);
		// Renamed since, with the old name kept nowhere: the saved link names no entry now.
		await db
			.update(entity)
			.set({ name: 'Aldric the Grey' })
			.where(eq(entity.id, w.id['Aldric Vane']!));
		const seen: string[][] = [];
		await w.read('Iselde Wrenn', scripted({}, seen));
		expect(seen).toEqual([['She keeps the keys.']]);
	});

	async function revealNewVersion(universeId: string, entityId: string): Promise<void> {
		await revealChosen(db, {
			universeId: universeId,
			entityId: entityId,
			sessionEntityId: null,
			...newText((await revealOffer(db, universeId, entityId))!),
			claimIds: [],
			update: true
		});
	}

	it('keeps a revealed relation on the players\u2019 pages until the edited entry is revealed again', async () => {
		const w = await world(CAST);
		await w.save('Iselde Wrenn', 'She appointed Aldric Vane.');
		await w.read('Iselde Wrenn', scripted({ claims: [appointedAldric] }));
		const { sessionId } = await dateAndReveal(w.universe.id);
		await revealEntityLive(db, {
			universeId: w.universe.id,
			entityId: w.id['Iselde Wrenn']!,
			sessionEntityId: sessionId
		});
		const [iselde] = await db.select().from(entity).where(eq(entity.id, w.id['Iselde Wrenn']!));
		const shown = async () => {
			const page = await publicEntityBySlug(db, w.universe.id, playerAddress('', iselde!.id));
			const diary = await publicSessionDiary(db, w.universe.id);
			return {
				entry: page?.status === 'full' ? page.relations.length : null,
				diary: diary.flatMap((s) => s.revelations).filter((r) => r.kind === 'relation').length
			};
		};
		expect(await shown()).toEqual({ entry: 1, diary: 1 });

		await w.save('Iselde Wrenn', 'She never appointed Aldric Vane.');
		await expect(w.read('Iselde Wrenn', failing)).rejects.toThrow('gateway down');
		expect(await w.claims()).toHaveLength(1);
		// The players go on reading what they were told (LOR-1583); revealing the entry again drops
		// a claim whose sentence it no longer says, read or not.
		expect(await shown()).toEqual({ entry: 1, diary: 1 });
		await revealNewVersion(w.universe.id, w.id['Iselde Wrenn']!);
		expect(await shown()).toEqual({ entry: 0, diary: 0 });
	});

	it('keeps a revealed value in the diary until the edited entry is revealed again', async () => {
		const w = await world(CAST);
		await w.save('Aldric Vane', 'Aldric Vane is dead.');
		await w.read(
			'Aldric Vane',
			scripted({
				claims: [{ quote: 'is dead', subject: '@self', predicate: 'status', object: 'dead' }]
			})
		);
		const { sessionId } = await dateAndReveal(w.universe.id);
		await revealEntityLive(db, {
			universeId: w.universe.id,
			entityId: w.id['Aldric Vane']!,
			sessionEntityId: sessionId
		});
		const facts = async () =>
			(await publicSessionDiary(db, w.universe.id))
				.flatMap((s) => s.revelations)
				.filter((r) => r.kind === 'fact').length;
		expect(await facts()).toBe(1);

		await w.save('Aldric Vane', 'Aldric Vane is not dead.');
		await expect(w.read('Aldric Vane', failing)).rejects.toThrow('gateway down');
		expect(await facts()).toBe(1);
		await revealNewVersion(w.universe.id, w.id['Aldric Vane']!);
		expect(await facts()).toBe(0);
	});

	it('leaves a migrated statement fact alone when its sentence is rewritten', async () => {
		const w = await world(CAST);
		await w.save('Iselde Wrenn', 'The harbour froze that year.');
		await w.read('Iselde Wrenn', scripted({}));
		const [statement] = await db
			.select()
			.from(relationType)
			.where(eq(relationType.key, 'statement'));
		const [rev] = await db
			.select()
			.from(revision)
			.where(eq(revision.entityId, w.id['Iselde Wrenn']!));
		await db.insert(claim).values({
			universeId: w.universe.id,
			subjectEntityId: w.id['Iselde Wrenn']!,
			predicateId: statement!.id,
			objectLiteral: { value: 'The harbour froze.' },
			sourceKind: 'reading',
			sourceRevisionId: rev!.id,
			spanStart: 0,
			spanEnd: rev!.body.length,
			authorKind: 'human'
		});

		await w.save('Iselde Wrenn', 'Nothing of the kind.');
		await w.read('Iselde Wrenn', scripted({}));
		expect((await w.claims()).map((c) => c.says)).toEqual([
			'Iselde Wrenn statement The harbour froze.'
		]);
	});

	it('reads a place located in a place as part of it', async () => {
		const w = await world([
			{ name: 'Cairnmouth', type: 'place' },
			{ name: 'The Gilded Rat', type: 'place' }
		]);
		await w.save('The Gilded Rat', 'It is at Cairnmouth.');
		await w.read(
			'The Gilded Rat',
			scripted({
				claims: [
					{
						quote: 'It is at Cairnmouth.',
						subject: '@self',
						predicate: 'located_in',
						object: 'Cairnmouth'
					}
				]
			})
		);
		expect((await w.claims()).map((c) => c.says)).toEqual(['The Gilded Rat part_of Cairnmouth']);
	});

	it('retracts every sentence that was read into the triple the GM calls wrong', async () => {
		const w = await world([...CAST, { name: 'Cairnmouth', type: 'place' }]);
		await w.save(
			'Aldric Vane',
			'He is at The Gilded Rat. He is at Cairnmouth. He is still at The Gilded Rat.'
		);
		const at = (quote: string, object: string) => ({
			quote,
			subject: '@self',
			predicate: 'located_in',
			object
		});
		await w.read(
			'Aldric Vane',
			scripted({
				claims: [
					at('He is at The Gilded Rat.', 'The Gilded Rat'),
					at('He is at Cairnmouth.', 'Cairnmouth'),
					at('still at The Gilded Rat', 'The Gilded Rat')
				]
			})
		);
		const [flag] = await db
			.select()
			.from(proposal)
			.where(and(eq(proposal.universeId, w.universe.id), eq(proposal.kind, 'flag')));
		// The flag names one of the two sentences that put him at the Rat.
		const named = (flag!.evidence as { claims: { claimId: string }[] }).claims;
		const rows = await db.select().from(claim).where(eq(claim.universeId, w.universe.id));
		const atRat = rows.find(
			(row) =>
				row.objectEntityId === w.id['The Gilded Rat'] && named.some((c) => c.claimId === row.id)
		);

		await markReadingWrong(db, {
			universeId: w.universe.id,
			flagProposalId: flag!.id,
			claimId: atRat!.id
		});
		expect((await w.claims()).map((c) => c.says)).toEqual(['Aldric Vane located_in Cairnmouth']);
		const [covered] = await readingCorrections(db, w.id['Aldric Vane']!);
		expect(covered!.sentences.sort()).toEqual(
			['He is at The Gilded Rat.', 'He is still at The Gilded Rat.'].map(sentenceHash).sort()
		);
	});

	it('merges a predicate with read claims and corrections, keeping both sentences and the correction', async () => {
		const w = await world(CAST);
		const own = async (label: string) => {
			const [row] = await db
				.insert(relationType)
				.values({
					universeId: w.universe.id,
					label,
					inverseLabel: `${label} by`,
					cardinality: 'many_to_many',
					allowedFrom: ['character'],
					allowedTo: ['character']
				})
				.returning();
			return row!;
		};
		const mentors = await own('mentors');
		const teaches = await own('teaches');
		await w.save('Iselde Wrenn', 'She mentors Aldric Vane. She mentors Captain Vane daily.');
		const claimOf = (quote: string, object: string) => ({
			quote,
			subject: '@self',
			predicate: mentors.key,
			object
		});
		await w.read(
			'Iselde Wrenn',
			scripted({
				claims: [
					claimOf('She mentors Aldric Vane.', 'Aldric Vane'),
					claimOf('Captain Vane daily', 'Captain Vane')
				]
			})
		);
		await db.insert(readingCorrection).values({
			universeId: w.universe.id,
			entityId: w.id['Iselde Wrenn']!,
			subjectEntityId: w.id['Iselde Wrenn']!,
			predicateId: mentors.id,
			objectEntityId: w.id['Mother Sennah']!,
			sentenceHash: 'x'
		});
		await db.insert(readingCorrection).values({
			universeId: w.universe.id,
			entityId: w.id['Iselde Wrenn']!,
			subjectEntityId: w.id['Iselde Wrenn']!,
			predicateId: teaches.id,
			objectEntityId: w.id['Mother Sennah']!,
			sentenceHash: 'y'
		});

		await mergeRelationTypes(db, w.universe.id, {
			fromTypeId: mentors.id,
			intoTypeId: teaches.id
		});
		expect((await w.claims()).map((c) => c.says)).toEqual([
			`Iselde Wrenn ${teaches.key} Aldric Vane`,
			`Iselde Wrenn ${teaches.key} Aldric Vane`
		]);
		const corrections = await db
			.select()
			.from(readingCorrection)
			.where(eq(readingCorrection.universeId, w.universe.id));
		expect(corrections.map((c) => [c.predicateId, c.sentenceHash])).toEqual([[teaches.id, 'y x']]);
	});

	it('reads the sentence again when a confirmed draft is undone and accepted again', async () => {
		const w = await world(CAST);
		const said = {
			claims: [{ ...APPOINTS, object: 'Bryn Oswald' }],
			names: [{ name: 'Bryn Oswald', kind: 'character' }]
		};
		await w.save('Iselde Wrenn', 'She appointed Bryn Oswald.');
		await w.read('Iselde Wrenn', scripted(said));
		const [draft] = await w.proposals();

		const acceptAndRead = async () => {
			await acceptProposal(db, { proposalId: draft!.id });
			const [made] = await db
				.select()
				.from(entity)
				.where(and(eq(entity.universeId, w.universe.id), eq(entity.name, 'Bryn Oswald')));
			w.id['Bryn Oswald'] = made!.id;
			await w.read('Iselde Wrenn', scripted(said));
			return (await w.claims()).map((c) => c.says);
		};
		expect(await acceptAndRead()).toEqual(['Iselde Wrenn appointed Bryn Oswald']);
		await undoAcceptedProposal(db, { universeId: draft!.universeId, proposalId: draft!.id });
		expect(await w.claims()).toEqual([]);
		expect(await acceptAndRead()).toEqual(['Iselde Wrenn appointed Bryn Oswald']);
	});

	it('takes a number as the entry\u2019s language writes it, and none that could be read two ways', async () => {
		const w = await world(CAST);
		const [souls] = await db
			.insert(relationType)
			.values({
				universeId: w.universe.id,
				label: 'houses',
				inverseLabel: 'housed by',
				cardinality: 'many_to_many',
				allowedFrom: ['place'],
				allowedTo: [],
				objectKind: 'literal',
				valueType: 'number'
			})
			.returning();
		const numberIn = async (language: string | null, sentence: string, written: string) => {
			await w.save('The Gilded Rat', sentence);
			await db.update(entity).set({ language }).where(eq(entity.id, w.id['The Gilded Rat']!));
			await w.read(
				'The Gilded Rat',
				scripted({
					claims: [{ quote: written, subject: '@self', predicate: souls!.key, object: written }]
				})
			);
			return (await w.claims()).map((c) => c.literal!.value);
		};
		expect(await numberIn('en', 'It houses 1,200 souls.', '1,200')).toEqual([1200]);
		expect(await numberIn('it', 'Ospita 1.200 anime.', '1.200')).toEqual([1200]);
		expect(await numberIn('it', 'Ospita 1,5 anime.', '1,5')).toEqual([1.5]);
		expect(await numberIn('en', 'It houses 1,20 souls.', '1,20')).toEqual([]);
		expect(await numberIn('en', 'It houses 3,400 souls.', '400')).toEqual([]);
	});

	it('does not take the entry itself for a name it shares with another', async () => {
		const w = await world([
			{ name: 'Bryn Oswald', type: 'character', aliases: ['the Captain'] },
			{ name: 'Aldric Vane', type: 'character', aliases: ['the Captain'] }
		]);
		await w.save('Aldric Vane', 'The Captain is dead.');
		await w.read(
			'Aldric Vane',
			scripted({
				claims: [{ quote: 'is dead', subject: 'the Captain', predicate: 'status', object: 'dead' }]
			})
		);
		expect(await w.claims()).toEqual([]);
	});

	it('sends the sentences around the ones it reads, and keeps what was read before a call failed', async () => {
		const w = await world(CAST);
		const body = Array.from({ length: 45 }, (_, i) => `Line ${i + 1} is here.`).join(' ');
		await w.save('Iselde Wrenn', body);
		const prompts: string[] = [];
		const answering = scripted({});
		let calls = 0;
		const second = new MockLanguageModelV4({
			provider: 'test',
			modelId: 'test-cheap',
			doGenerate: async (options) => {
				prompts.push(userPromptOf(options));
				if (++calls === 2) throw new Error('gateway down');
				return (answering as unknown as MockLanguageModelV4).doGenerate(options);
			}
		}) as unknown as LanguageModel;
		await expect(w.read('Iselde Wrenn', second)).rejects.toThrow('gateway down');
		const [kept] = await db
			.select()
			.from(entryReading)
			.where(eq(entryReading.entityId, w.id['Iselde Wrenn']!));
		expect(kept!.sentences).toHaveLength(40);
		// The second batch is sent with the entry's opening and its neighbours, not the whole text.
		expect(prompts[1]).toContain('Line 39 is here.');
		expect(prompts[1]).not.toContain('Line 20 is here.');

		const seen: string[][] = [];
		await w.read('Iselde Wrenn', scripted({}, seen));
		expect(seen).toEqual([
			[
				'Line 41 is here.',
				'Line 42 is here.',
				'Line 43 is here.',
				'Line 44 is here.',
				'Line 45 is here.'
			]
		]);
	});

	it('keeps a correction through a typo fix and lapses it when the sentence says something else (LOR-1301)', async () => {
		const w = await world(CAST);
		const says = scripted({ claims: [appointedAldric] });
		await w.save('Iselde Wrenn', 'She appointed Aldric Vane.');
		await w.read('Iselde Wrenn', says);
		await refuseAppointment(w, 'She appointed Aldric Vane.');

		await w.save('Iselde Wrenn', 'She appointed Aldric Vane at last.');
		await w.read('Iselde Wrenn', says);
		expect(await w.claims()).toEqual([]);

		await w.save('Iselde Wrenn', 'She dismissed Aldric Vane at last.');
		await w.read('Iselde Wrenn', scripted({}));

		// A later sentence that does say it is read: the answer was about the old one.
		await w.save(
			'Iselde Wrenn',
			'She dismissed Aldric Vane at last. In spring she appointed Aldric Vane again.'
		);
		await w.read(
			'Iselde Wrenn',
			scripted({ claims: [{ ...appointedAldric, quote: 'In spring she appointed' }] })
		);
		expect((await w.claims()).map((c) => c.says)).toEqual(['Iselde Wrenn appointed Aldric Vane']);
	});

	it('holds a lapsed correction again where its sentence stands word for word', async () => {
		const w = await world(CAST);
		const says = scripted({ claims: [appointedAldric] });
		await w.save('Iselde Wrenn', 'She appointed Aldric Vane.');
		await w.read('Iselde Wrenn', says);
		await refuseAppointment(w, 'She appointed Aldric Vane.');
		await w.save('Iselde Wrenn', 'Nobody was named.');
		await w.read('Iselde Wrenn', scripted({}));

		await w.save('Iselde Wrenn', 'She appointed Aldric Vane.');
		await w.read('Iselde Wrenn', says);
		expect(await w.claims()).toEqual([]);
		// In force again, so a typo fix keeps it.
		await w.save('Iselde Wrenn', 'She appointed Aldric Vane at last.');
		await w.read('Iselde Wrenn', says);
		expect(await w.claims()).toEqual([]);
	});

	it('does not lapse a correction while the new sentence is unread', async () => {
		const w = await world(CAST);
		const says = scripted({ claims: [appointedAldric] });
		await w.save('Iselde Wrenn', 'She appointed Aldric Vane.');
		await w.read('Iselde Wrenn', says);
		await refuseAppointment(w, 'She appointed Aldric Vane.');

		await w.save('Iselde Wrenn', 'She appointed Aldric Vane at last.');
		await expect(w.read('Iselde Wrenn', failing)).rejects.toThrow('gateway down');
		await db
			.update(universeTable)
			.set({ aiEnabled: false })
			.where(eq(universeTable.id, w.universe.id));
		await w.read('Iselde Wrenn', says);
		await db
			.update(universeTable)
			.set({ aiEnabled: true })
			.where(eq(universeTable.id, w.universe.id));
		await w.read('Iselde Wrenn', says);
		expect(await w.claims()).toEqual([]);
	});

	it('keeps a correction while one of the sentences that say it is left', async () => {
		const w = await world(CAST);
		const second = { ...APPOINTS, quote: 'over all of them', object: 'Captain Vane' };
		const both = 'She appointed Aldric Vane. She appointed Captain Vane over all of them.';
		await w.save('Iselde Wrenn', both);
		await w.read(
			'Iselde Wrenn',
			scripted({
				claims: [{ ...appointedAldric, quote: 'She appointed Aldric Vane.' }, second]
			})
		);
		await refuseAppointment(w, 'She appointed Aldric Vane.');
		// The run that retracts the second sentence's claim records that it says it too.
		await w.save('Iselde Wrenn', `${both} It rained.`);
		await w.read('Iselde Wrenn', scripted({}));
		expect(await w.claims()).toEqual([]);

		await w.save('Iselde Wrenn', 'She appointed Captain Vane over all of them. It rained.');
		await w.read('Iselde Wrenn', scripted({}));
		await w.save('Iselde Wrenn', 'She appointed Captain Vane over all of them, it is said.');
		await w.read('Iselde Wrenn', scripted({ claims: [second] }));
		expect(await w.claims()).toEqual([]);
	});

	it('keeps a correction while words nothing has read still name it (LOR-1301)', async () => {
		const w = await world(CAST);
		const says = scripted({ claims: [appointedAldric] });
		await w.save('Iselde Wrenn', 'She appointed Aldric Vane.');
		await w.read('Iselde Wrenn', says);
		await refuseAppointment(w, 'She appointed Aldric Vane.');

		// An accepted proposal rewords the sentence: nothing reads what the AI wrote.
		await acceptUpdate(w.universe.id, w.id['Iselde Wrenn']!, 'She appointed Aldric Vane, at last.');
		await w.read('Iselde Wrenn', says);
		expect(await w.claims()).toEqual([]);

		// The GM touches it, so now it is theirs and it is read.
		await w.save('Iselde Wrenn', 'She appointed Aldric Vane, at long last.');
		await w.read('Iselde Wrenn', says);
		expect(await w.claims()).toEqual([]);
	});

	it('keeps a correction while the rewritten sentence has a name nothing resolves', async () => {
		const w = await world(CAST);
		const appointed = { ...APPOINTS, object: 'Captain Vane' };
		const says = scripted({ claims: [appointed] });
		await w.save('Iselde Wrenn', 'She appointed Captain Vane.');
		await w.read('Iselde Wrenn', says);
		await refuseAppointment(w, 'She appointed Captain Vane.');

		// A second entry goes by the same name, so nobody can say who the sentence means.
		const other = await insertEntity(db, w.universe.id, {
			type: 'character',
			name: 'Old Vane',
			aliases: ['Captain Vane']
		});
		await w.save('Iselde Wrenn', 'She appointed Captain Vane at last.');
		await w.read('Iselde Wrenn', says);
		await db.delete(entity).where(eq(entity.id, other.id));
		await w.read('Iselde Wrenn', says);
		expect(await w.claims()).toEqual([]);
	});

	it('covers only what replaced a covered sentence, and reads the others once it lapses', async () => {
		const w = await world(CAST);
		const first = 'She appointed Aldric Vane.';
		const second = 'In spring she appointed Aldric Vane once more, over the council.';
		const spring = { ...appointedAldric, quote: 'In spring she appointed' };
		await w.save('Iselde Wrenn', first);
		await w.read('Iselde Wrenn', scripted({ claims: [appointedAldric] }));
		await refuseAppointment(w, first);

		// While the refused sentence stands, the triple is not written from any sentence.
		await w.save('Iselde Wrenn', `${first} ${second}`);
		await w.read('Iselde Wrenn', scripted({ claims: [spring] }));
		expect(await w.claims()).toEqual([]);
		const [held] = await readingCorrections(db, w.id['Iselde Wrenn']!);
		expect(held!.sentences).toEqual([sentenceHash(first)]);

		// Deleting it lifts the answer, and the other sentence is read again.
		await w.save('Iselde Wrenn', second);
		expect(await w.read('Iselde Wrenn', scripted({ claims: [spring] }))).toMatchObject({
			status: 'applied',
			added: 1
		});
		expect((await w.claims()).map((c) => c.sentence)).toEqual([second]);
	});

	it('does not adopt what was said while a correction had lapsed (LOR-1301)', async () => {
		const w = await world(CAST);
		const first = 'She appointed Aldric Vane.';
		const later = 'In spring she appointed Aldric Vane once more, over the council.';
		const spring = { ...appointedAldric, quote: 'In spring she appointed' };
		await w.save('Iselde Wrenn', first);
		await w.read('Iselde Wrenn', scripted({ claims: [appointedAldric] }));
		await refuseAppointment(w, first);
		await w.save('Iselde Wrenn', 'Nobody was named.');
		await w.read('Iselde Wrenn', scripted({}));
		await w.save('Iselde Wrenn', later);
		await w.read('Iselde Wrenn', scripted({ claims: [spring] }));

		// The refused sentence typed back holds the answer again, over the later one too.
		await w.save('Iselde Wrenn', `${first} ${later}`);
		await w.read('Iselde Wrenn', scripted({ claims: [appointedAldric] }));
		expect(await w.claims()).toEqual([]);

		// Deleting it lifts the answer again: the later sentence was never part of it.
		await w.save('Iselde Wrenn', later);
		await w.read('Iselde Wrenn', scripted({ claims: [spring] }));
		expect((await w.claims()).map((c) => c.sentence)).toEqual([later]);
	});

	it('does not ask again for a name the GM turned down, and keeps a secret\u2019s name from the players', async () => {
		const w = await world(CAST);
		const said = { names: [{ name: 'Brackwater', kind: 'place' }] };
		await w.save('Iselde Wrenn', ':::secret\nShe was born in Brackwater.\n:::');
		await w.read('Iselde Wrenn', scripted(said));
		const [draft] = await w.proposals();
		expect(draft!.patch).toMatchObject({ visibility: 'gm_only' });

		await rejectProposal(db, {
			universeId: draft!.universeId,
			proposalId: draft!.id,
			decidedBy: w.universe.ownerUserId
		});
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
			sentenceHash: sentenceHash('She appointed Aldric Vane.')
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

	it('reads the entry again when it was saved while the model was reading, and gives up after three tries', async () => {
		const w = await world(CAST);
		await w.save('Iselde Wrenn', 'She appointed Aldric Vane.');
		const seen: string[][] = [];
		let saves = 0;
		const result = await w.read(
			'Iselde Wrenn',
			scripted({ claims: [appointedAldric] }, seen, async () => {
				if (saves++ === 0) await w.save('Iselde Wrenn', 'She appointed nobody.');
			})
		);
		expect(seen).toEqual([['She appointed Aldric Vane.'], ['She appointed nobody.']]);
		expect(result).toMatchObject({ status: 'applied', added: 0 });
		expect(await w.claims()).toEqual([]);

		await w.save('Iselde Wrenn', 'She appointed Aldric Vane again.');
		seen.length = 0;
		const moving = await w.read(
			'Iselde Wrenn',
			scripted({ claims: [appointedAldric] }, seen, () =>
				w.save('Iselde Wrenn', `She appointed Aldric Vane for the ${saves++}th time.`)
			)
		);
		expect(moving).toEqual({ status: 'stale' });
		expect(seen).toHaveLength(3);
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

describe('what the reading refuses from a model (LOR-1299)', () => {
	it('writes no claim or name for a pronoun, a short name, a title or a description', async () => {
		const w = await world([...CAST, { name: 'The Harbour Guard', type: 'faction' }]);
		await w.save(
			'Iselde Wrenn',
			'Keeper of the light. She pays the Guard, and serves the Reeve of Tolls, Aldric Vane. She has been missing since autumn.'
		);
		await w.read(
			'Iselde Wrenn',
			scripted({
				claims: [
					{
						quote: 'Keeper of the light.',
						subject: '@self',
						predicate: 'status',
						object: 'Keeper'
					},
					{
						quote: 'She pays the Guard',
						subject: '@self',
						predicate: 'member_of',
						object: 'Guard'
					},
					{
						quote: 'She has been missing',
						subject: '@self',
						predicate: 'status',
						object: 'missing'
					}
				],
				names: [
					{ name: 'She', kind: 'character' },
					{ name: 'Guard', kind: 'faction' },
					{ name: 'Reeve of Tolls', kind: 'character' },
					// The prompt asks for every name, the entries the world has included.
					{ name: 'Aldric Vane', kind: 'character' }
				]
			})
		);

		expect((await w.claims()).map((claim) => claim.says)).toEqual(['Iselde Wrenn status missing']);
		expect(await w.proposals()).toEqual([]);
	});
});

describe('a relation the model writes from the wrong end (LOR-1299)', () => {
	it('turns it round where only the other way can be, and drafts the right kind', async () => {
		const w = await world([
			{ name: 'Mother Sennah', type: 'character' },
			{ name: 'The Glass Key', type: 'item' }
		]);
		await w.save('The Glass Key', 'It belongs to Mother Sennah. It belongs to Ysera Holm too.');
		await w.read(
			'The Glass Key',
			scripted({
				claims: [
					{
						quote: 'It belongs to Mother Sennah.',
						subject: '@self',
						predicate: 'owns',
						object: 'Mother Sennah'
					},
					{
						quote: 'It belongs to Ysera Holm too.',
						subject: '@self',
						predicate: 'owns',
						object: 'Ysera Holm'
					}
				]
			})
		);

		expect((await w.claims()).map((claim) => claim.says)).toEqual([
			'Mother Sennah owns The Glass Key'
		]);
		const drafted = await w.proposals();
		expect(drafted.map((p) => (p.patch as { type?: string; name?: string }).name)).toEqual([
			'Ysera Holm'
		]);
		expect(JSON.stringify(drafted[0]!.patch)).toContain('character');
	});
});

describe('what is left as the model wrote it (LOR-1299)', () => {
	const cast = [
		{ name: 'Ana Ruiz', type: 'character' as const },
		{ name: 'The Tide Watch', type: 'faction' as const },
		{ name: 'The Black Tower', type: 'place' as const },
		{ name: 'The Salt Syndicate', type: 'faction' as const },
		{ name: 'The Reed Inn', type: 'place' as const }
	];

	// Each is refused by its predicate's kinds, and turned round would say the opposite or
	// something nobody wrote.
	it.each([
		['The Tide Watch', 'Ana Ruiz hires the Tide Watch.', 'Ana Ruiz', 'employs', '@self'],
		['The Black Tower', 'The Black Tower keeps Ana Ruiz.', '@self', 'owns', 'Ana Ruiz'],
		[
			'The Reed Inn',
			'The Reed Inn sits on the Salt Syndicate’s turf.',
			'@self',
			'located_in',
			'Salt Syndicate'
		],
		['The Reed Inn', 'The Reed Inn has a barkeep, Bo Lund.', '@self', 'owns', 'Bo Lund']
	])('writes no claim from "%s": %s', async (entry, sentence, subject, predicate, object) => {
		const w = await world(cast);
		await w.save(entry, sentence);
		await w.read(entry, scripted({ claims: [{ quote: sentence, subject, predicate, object }] }));

		expect(await w.claims()).toEqual([]);
	});

	it.each([
		['She is missing but presumed lost.', 'missing', 'presumed lost', ['missing', 'presumed lost']],
		['È morta ma è ancora viva.', 'morta', 'viva', ['morta', 'viva']],
		['Dispersa per anni, ora è morta.', 'Dispersa', 'morta', ['Dispersa', 'morta']],
		['She is dead and buried.', 'buried', 'dead', ['dead']],
		['È morta e sepolta.', 'morta', 'sepolta', ['morta']]
	])('keeps the states of "%s"', async (body, one, other, kept) => {
		const w = await world([{ name: 'Mother Sennah', type: 'character' }]);
		await w.save('Mother Sennah', body);
		await w.read(
			'Mother Sennah',
			scripted({
				claims: [one, other].map((object) => ({
					quote: body,
					subject: '@self',
					predicate: 'status',
					object
				}))
			})
		);

		expect((await w.claims()).map((claim) => claim.says).sort()).toEqual(
			kept.map((state) => `Mother Sennah status ${state}`).sort()
		);
	});

	it('does not put somebody in the entry when the sentence names part of its name', async () => {
		const w = await world([
			{ name: 'Ana Ruiz', type: 'character' },
			{ name: 'Vellmar Keep', type: 'place' }
		]);
		const born = 'Ana Ruiz was born in Vellmar.';
		const lives = 'Ana Ruiz lives in the Keep.';
		await w.save('Vellmar Keep', `${born} ${lives}`);
		await w.read(
			'Vellmar Keep',
			scripted({
				claims: [born, lives].map((quote) => ({
					quote,
					subject: 'Ana Ruiz',
					predicate: 'located_in',
					object: '@self'
				}))
			})
		);

		expect((await w.claims()).map((claim) => claim.sentence)).toEqual([lives]);
		const drafted = await w.proposals();
		expect(drafted.map((p) => (p.patch as { name?: string }).name)).toEqual(['Vellmar']);
	});
});
