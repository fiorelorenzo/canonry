/**
 * LOR-2249: Undo after an accept that touched a link type. It puts the type back as it was and
 * withdraws the links the accept queued, or refuses and changes nothing.
 */
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	acceptProposal,
	acceptRelationTypeProposal,
	closeDb,
	createImportJob,
	createProposalPlan,
	proposeRelationTypeVocabulary,
	rejectProposal,
	renameRelationType,
	undoAcceptedProposal,
	UndoNotPossibleError,
	type Db,
	type RelationTypeVocabResolutionInput
} from '../src/index.js';
import { claim } from '../src/schema/claim.js';
import { entity } from '../src/schema/entity.js';
import { SHIPPED_ENTITY_KIND_ID } from '../src/schema/entity-kind.js';
import { proposal } from '../src/schema/proposal.js';
import { readingCorrection } from '../src/schema/reading-correction.js';
import { relationType, relationTypeLabel } from '../src/schema/relation.js';
import { insertHomebrewUniverse, insertUser, testDb, unique } from './helpers.js';

describe('undo of an accept that touched a link type', () => {
	let db: Db;

	beforeAll(() => {
		db = testDb();
	});

	afterAll(async () => {
		await closeDb(db);
	});

	async function setup() {
		const user = await insertUser(db);
		const universe = await insertHomebrewUniverse(db, { ownerUserId: user.id });
		const job = await createImportJob(db, {
			universeId: universe.id,
			createdBy: user.id,
			sourceType: 'onenote',
			playbook: 'onenote',
			playbookVersion: 1,
			artefactPath: '/dev/null',
			artefactBytes: 1024,
			artefactSha256: unique('sha'),
			documentCount: 1,
			budgetCredits: 100
		});
		const make = async (kind: 'character' | 'faction' | 'place') => {
			const [row] = await db
				.insert(entity)
				.values({
					universeId: universe.id,
					kindId: SHIPPED_ENTITY_KIND_ID[kind],
					name: unique(kind),
					slug: unique(kind),
					body: ''
				})
				.returning();
			return row!.id;
		};
		const [type] = await db
			.insert(relationType)
			.values({
				universeId: universe.id,
				label: unique('guards'),
				inverseLabel: unique('guarded by'),
				cardinality: 'many_to_many',
				allowedFrom: ['character'],
				allowedTo: ['place']
			})
			.returning();
		return {
			universeId: universe.id,
			jobId: job.id,
			typeId: type!.id,
			hero: await make('character'),
			guild: await make('faction'),
			town: await make('place'),
			make
		};
	}
	type World = Awaited<ReturnType<typeof setup>>;

	/** Asks one vocabulary question with one link waiting on it. */
	async function ask(
		world: World,
		resolution: RelationTypeVocabResolutionInput,
		from: string,
		to: string
	) {
		const { proposalId } = await proposeRelationTypeVocabulary(db, {
			universeId: world.universeId,
			importJobId: world.jobId,
			resolution,
			relation: {
				fromEntityId: from,
				toEntityId: to,
				rationale: 'the page says so',
				evidence: { documentId: unique('doc') }
			},
			provider: 'import',
			modelId: 'test'
		});
		return proposalId!;
	}

	async function answer(
		world: World,
		resolution: RelationTypeVocabResolutionInput,
		from: string,
		to: string
	) {
		const id = await ask(world, resolution, from, to);
		const accepted = await acceptRelationTypeProposal(db, { proposalId: id });
		return { id, linkId: accepted.unblockedProposalIds[0]!, ...accepted };
	}

	const reuse = (world: World, proposedLabel: string) => ({
		kind: 'relation_type_reuse' as const,
		existingTypeId: world.typeId,
		proposedLabel,
		why: 'the same thing'
	});

	const widen = (
		world: World,
		add: { from?: 'faction'; to?: 'faction' },
		from: string,
		to: string
	) =>
		answer(
			world,
			{
				kind: 'relation_type_widen',
				existingTypeId: world.typeId,
				addFrom: add.from ?? null,
				addTo: add.to ?? null,
				why: 'a faction guards too'
			},
			from,
			to
		);

	const typeOf = async (id: string) =>
		(await db.select().from(relationType).where(eq(relationType.id, id)))[0];
	const cardOf = async (id: string) =>
		(await db.select().from(proposal).where(eq(proposal.id, id)))[0];
	const undo = (world: World, proposalId: string) =>
		undoAcceptedProposal(db, { universeId: world.universeId, proposalId });
	const refused = (world: World, proposalId: string) =>
		expect(undo(world, proposalId)).rejects.toMatchObject({ reason: 'typeInUse' });

	/** A link written on the type by a second proposal, accepted after. */
	async function laterLink(world: World, from: string, to: string, options = {}) {
		const { proposals } = await createProposalPlan(db, {
			universeId: world.universeId,
			trigger: 'save',
			candidateCap: 1,
			candidates: [
				{
					kind: 'relation',
					targetEntityId: from,
					relationTypeId: world.typeId,
					relatedEntityId: to,
					rationale: 'said later',
					evidence: {},
					rank: 1
				}
			],
			estimatedCredits: 0,
			summary: 'a link'
		});
		await acceptProposal(db, { proposalId: proposals[0]!.id, ...options });
		return proposals[0]!.id;
	}

	it('takes a widening back, with the link it queued', async () => {
		const world = await setup();
		const before = await typeOf(world.typeId);
		const asked = await widen(world, { from: 'faction' }, world.guild, world.town);

		const undone = await undo(world, asked.id);

		expect(undone.outcome).toBe('pending');
		expect(undone.patch).not.toHaveProperty('applied');
		expect(await typeOf(world.typeId)).toEqual(before);
		expect(await cardOf(asked.linkId)).toBeUndefined();
		// Accepting again queues it again.
		const again = await acceptRelationTypeProposal(db, { proposalId: asked.id });
		expect(again.unblockedProposalIds).toHaveLength(1);
	});

	it('refuses a widening a later link stands on, changing nothing', async () => {
		const world = await setup();
		const asked = await widen(world, { from: 'faction' }, world.guild, world.town);
		await laterLink(world, await world.make('faction'), world.town);
		const widened = await typeOf(world.typeId);

		await refused(world, asked.id);

		expect(await typeOf(world.typeId)).toEqual(widened);
		expect((await cardOf(asked.id))!.outcome).toBe('accepted');
		expect((await cardOf(asked.linkId))!.outcome).toBe('pending');
	});

	it('takes a widening back under a later link the old type admits', async () => {
		const world = await setup();
		const asked = await widen(world, { from: 'faction' }, world.guild, world.town);
		await laterLink(world, world.hero, world.town);

		await undo(world, asked.id);

		expect((await typeOf(world.typeId))!.allowedFrom).toEqual(['character']);
	});

	it('refuses a reuse whose queued link was accepted', async () => {
		const world = await setup();
		const asked = await answer(world, reuse(world, 'watches'), world.hero, world.town);
		await acceptProposal(db, { proposalId: asked.linkId });

		await refused(world, asked.id);

		expect(await db.select().from(claim).where(eq(claim.proposalId, asked.linkId))).toHaveLength(1);
	});

	it('takes a reuse back, keeping a turned-down link turned down', async () => {
		const world = await setup();
		const asked = await answer(world, reuse(world, 'watches'), world.hero, world.town);
		await rejectProposal(db, { universeId: world.universeId, proposalId: asked.linkId });

		await undo(world, asked.id);

		expect((await cardOf(asked.linkId))!.outcome).toBe('rejected');
		const again = await acceptRelationTypeProposal(db, { proposalId: asked.id });
		expect(again.unblockedProposalIds).toEqual([]);
	});

	const newType = (world: World) =>
		answer(
			world,
			{
				kind: 'relation_type_new',
				label: unique('sworn to'),
				inverseLabel: unique('holds the oath of'),
				cardinality: 'many_to_many',
				fromType: 'character',
				toType: 'faction',
				why: 'nothing says this'
			},
			world.hero,
			world.guild
		);

	it('removes a new type and the link it queued', async () => {
		const world = await setup();
		const asked = await newType(world);

		await undo(world, asked.id);

		expect(await typeOf(asked.relationTypeId)).toBeUndefined();
		expect(await cardOf(asked.linkId)).toBeUndefined();
		expect((await cardOf(asked.id))!.outcome).toBe('pending');
	});

	it('keeps a new type that a link was accepted on', async () => {
		const world = await setup();
		const asked = await newType(world);
		await acceptProposal(db, { proposalId: asked.linkId });

		await refused(world, asked.id);

		expect(await typeOf(asked.relationTypeId)).toBeDefined();
	});

	it('undoes two widenings newest first, and refuses the older one while the newer stands', async () => {
		const world = await setup();
		const before = await typeOf(world.typeId);
		const first = await widen(world, { from: 'faction' }, world.guild, world.town);
		const second = await widen(world, { to: 'faction' }, world.hero, world.guild);

		await refused(world, first.id);
		await undo(world, second.id);
		await undo(world, first.id);

		expect(await typeOf(world.typeId)).toEqual(before);
	});

	it('takes the widening of "widen and accept" back with the link', async () => {
		const world = await setup();
		const before = await typeOf(world.typeId);
		const id = await laterLink(world, world.guild, world.town, { widen: true });
		expect((await typeOf(world.typeId))!.allowedFrom).toEqual(['character', 'faction']);

		await undo(world, id);

		expect(await typeOf(world.typeId)).toEqual(before);
		expect(await db.select().from(claim).where(eq(claim.proposalId, id))).toEqual([]);
		expect((await cardOf(id))!.patch).not.toHaveProperty('applied');
	});

	it('keeps the link too when the widening it came with is used', async () => {
		const world = await setup();
		const id = await laterLink(world, world.guild, world.town, { widen: true });
		await laterLink(world, await world.make('faction'), world.town);

		await refused(world, id);

		expect(
			await db
				.select()
				.from(claim)
				.where(and(eq(claim.proposalId, id), eq(claim.status, 'active')))
		).toHaveLength(1);
	});

	it('does not undo a flag, which no accept offers', async () => {
		const world = await setup();
		const [flag] = await db
			.insert(proposal)
			.values({
				universeId: world.universeId,
				trigger: 'audit',
				kind: 'flag',
				patch: {},
				outcome: 'accepted'
			})
			.returning();

		await expect(undo(world, flag!.id)).rejects.toThrow(UndoNotPossibleError);
		expect((await cardOf(flag!.id))!.outcome).toBe('accepted');
	});

	it('keeps a queued link that a second question leans on', async () => {
		const world = await setup();
		const first = await answer(world, reuse(world, 'watches'), world.hero, world.town);
		const second = await answer(world, reuse(world, 'protects'), world.hero, world.town);
		expect(second.unblockedProposalIds).toEqual([]);

		await refused(world, first.id);

		expect((await cardOf(first.linkId))!.outcome).toBe('pending');
	});

	it('asks to try again while a queued link is being written', async () => {
		const world = await setup();
		const asked = await answer(world, reuse(world, 'watches'), world.hero, world.town);
		const other = testDb();
		const held = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const writing = other.transaction(async (tx) => {
			await tx.select().from(proposal).where(eq(proposal.id, asked.linkId)).for('update');
			held.resolve();
			await release.promise;
		});
		await held.promise;
		try {
			await expect(undo(world, asked.id)).rejects.toMatchObject({ reason: 'busy' });
			expect((await cardOf(asked.id))!.outcome).toBe('accepted');
		} finally {
			release.resolve();
			await writing;
			await closeDb(other);
		}
		expect((await undo(world, asked.id)).outcome).toBe('pending');
	});

	it('unpairs the type a new inverse was paired with, and drops what it derived', async () => {
		const world = await setup();
		const before = await typeOf(world.typeId);
		// A link on the older type, from which the pair derives one on the new.
		await laterLink(world, await world.make('character'), world.town);
		const id = await ask(
			world,
			{
				kind: 'relation_type_new',
				label: unique('guarded from'),
				inverseLabel: unique('keeps'),
				cardinality: 'many_to_many',
				fromType: 'place',
				toType: 'character',
				why: 'the other way round'
			},
			world.town,
			world.hero
		);
		const card = (await cardOf(id))!;
		await db
			.update(proposal)
			.set({ patch: { ...(card.patch as object), inverseOfTypeId: world.typeId } })
			.where(eq(proposal.id, id));
		const { relationTypeId } = await acceptRelationTypeProposal(db, { proposalId: id });
		expect((await typeOf(world.typeId))!.inverseOf).toBe(relationTypeId);
		expect(await db.select().from(claim).where(eq(claim.predicateId, relationTypeId))).not.toEqual(
			[]
		);

		await undo(world, id);

		expect(await typeOf(world.typeId)).toEqual(before);
		expect(await typeOf(relationTypeId)).toBeUndefined();
		expect(await db.select().from(claim).where(eq(claim.predicateId, relationTypeId))).toEqual([]);
	});

	it.each<[string, (world: World, typeId: string) => Promise<unknown>]>([
		[
			'translated',
			(_, typeId) =>
				db.insert(relationTypeLabel).values({
					relationTypeId: typeId,
					locale: 'it',
					label: 'giura a',
					inverseLabel: 'ha il giuramento di',
					authorKind: 'human'
				})
		],
		[
			'renamed',
			(world, typeId) =>
				renameRelationType(db, world.universeId, typeId, {
					label: unique('bound to'),
					inverseLabel: unique('binds')
				})
		],
		[
			'used by a correction',
			(world, typeId) =>
				db.insert(readingCorrection).values({
					universeId: world.universeId,
					entityId: world.hero,
					subjectEntityId: world.hero,
					predicateId: typeId,
					objectEntityId: world.guild,
					sentenceHash: unique('hash')
				})
		],
		[
			'named by a waiting proposal',
			(world, typeId) =>
				db.insert(proposal).values({
					universeId: world.universeId,
					trigger: 'save',
					kind: 'relation',
					targetEntityId: world.hero,
					relationTypeId: typeId,
					relatedEntityId: world.guild,
					patch: {}
				})
		]
	])('keeps a new type that was %s', async (_, use) => {
		const world = await setup();
		const asked = await newType(world);
		await use(world, asked.relationTypeId);

		await refused(world, asked.id);

		expect(await typeOf(asked.relationTypeId)).toBeDefined();
		expect(await cardOf(asked.linkId)).toBeDefined();
	});

	it('cannot undo a question accepted before the accept was recorded', async () => {
		const world = await setup();
		const asked = await answer(world, reuse(world, 'watches'), world.hero, world.town);
		const { applied: _, ...patch } = (await cardOf(asked.id))!.patch as Record<string, unknown>;
		await db.update(proposal).set({ patch }).where(eq(proposal.id, asked.id));

		await expect(undo(world, asked.id)).rejects.toMatchObject({ reason: 'cannotUndo' });
		expect((await cardOf(asked.linkId))!.outcome).toBe('pending');
	});
});
