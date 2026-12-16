/**
 * LOR-1230: `entity_kind` replaces the six-value `entity_type` enum. What this file holds
 * that no type check can: the six shipped rows are exactly what `SHIPPED_ENTITY_KINDS`
 * says (the constant a seed or a fixture writes by), a universe's own kind sits under an
 * existing one and its entries read, filter and count through the hierarchy, a kind can
 * never leak across universes or take a shipped key, and a relation type that admits
 * `place` admits a tavern.
 */
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	acceptProposal,
	clearEntityKindLabel,
	closeDb,
	createEntity,
	createEntityKind,
	createProposalPlan,
	deriveEntityKindKey,
	pendingProposalCountsByKind,
	ProposalEntityKindMissingError,
	ProposalNotFoundError,
	recordProposalDiff,
	deleteEntityKind,
	entityBrowserPage,
	entityCountsByType,
	entityKindIndexForUniverse,
	EntityKindInUseError,
	EntityKindLabelConflictError,
	EntityKindNotOwnedError,
	EntityKindShippedKeyError,
	listEntitiesForUniverse,
	listEntityKindsForUniverse,
	listPublicEntities,
	publicEntityBySlug,
	revealEntityLive,
	revealClaimLive,
	renameEntityKind,
	setEntityKindLabel,
	UnknownEntityKindError,
	type Db
} from '../src/index.js';
import { entity } from '../src/schema/entity.js';
import {
	entityKind,
	entityKindAdmitted,
	SHIPPED_ENTITY_KINDS,
	SHIPPED_ENTITY_KIND_ID
} from '../src/schema/entity-kind.js';
import { entityKindLabel } from '../src/schema/entity-kind.js';
import { claim } from '../src/schema/claim.js';
import { relationType } from '../src/schema/relation.js';
import { expectConstraintViolation, insertHomebrewUniverse, testDb, unique } from './helpers.js';

describe('entity_kind (LOR-1230)', () => {
	let db: Db;

	beforeAll(() => {
		db = testDb();
	});

	afterAll(async () => {
		await closeDb(db);
	});

	it('ships exactly the six kinds SHIPPED_ENTITY_KINDS names, under the ids it names', async () => {
		const rows = await db.select().from(entityKind).where(isNull(entityKind.universeId));
		expect(
			rows
				.map((row) => ({ key: row.key, id: row.id, label: row.label, parentId: row.parentId }))
				.sort((a, b) => a.key.localeCompare(b.key))
		).toEqual(
			SHIPPED_ENTITY_KINDS.map((kind) => ({
				key: kind.key,
				id: kind.id,
				label: kind.label,
				parentId: null
			})).sort((a, b) => a.key.localeCompare(b.key))
		);
	});

	describe('adding a kind under an existing one', () => {
		it('derives a stable key, keeps it through a rename, and lists it under its parent', async () => {
			const u = await insertHomebrewUniverse(db);
			const tavern = await createEntityKind(db, u.id, { label: 'Tavern', parentKey: 'place' });
			expect(tavern.key).toBe('tavern');
			expect(tavern.parentId).toBe(SHIPPED_ENTITY_KIND_ID.place);

			const hostelry = await createEntityKind(db, u.id, {
				label: 'Hostelry',
				parentKey: 'tavern'
			});
			expect(hostelry.parentId).toBe(tavern.id);

			const renamed = await renameEntityKind(db, u.id, tavern.id, 'Taproom');
			expect(renamed.key).toBe('tavern');
			expect(renamed.label).toBe('Taproom');

			const catalogue = await listEntityKindsForUniverse(db, u.id);
			expect(catalogue.map((row) => `${row.key}>${row.parentKey ?? ''}:${row.rootKey}`)).toEqual([
				'character>:character',
				'place>:place',
				// Tree order: a kind directly after its parent, then the next shipped root.
				'tavern>place:place',
				'hostelry>tavern:place',
				'faction>:faction',
				'item>:item',
				'event>:event',
				'session>:session'
			]);
		});

		it('writes the per-locale readings with it, and revises or clears one without a duplicate', async () => {
			const u = await insertHomebrewUniverse(db);
			const kind = await createEntityKind(db, u.id, {
				label: 'Tavern',
				parentKey: 'place',
				labels: { it: 'Taverna', fr: '   ' }
			});
			await setEntityKindLabel(db, u.id, kind.id, {
				locale: 'it',
				label: 'Locanda',
				authorKind: 'human'
			});
			const stored = await db
				.select()
				.from(entityKindLabel)
				.where(eq(entityKindLabel.entityKindId, kind.id));
			expect(stored.map((row) => [row.locale, row.label])).toEqual([['it', 'Locanda']]);

			const [row] = (await listEntityKindsForUniverse(db, u.id)).filter((k) => k.key === 'tavern');
			expect(row?.labels).toEqual({ it: { label: 'Locanda', authorKind: 'human' } });

			await clearEntityKindLabel(db, u.id, kind.id, 'it');
			await clearEntityKindLabel(db, u.id, kind.id, 'it');
			const [after] = (await listEntityKindsForUniverse(db, u.id)).filter(
				(k) => k.key === 'tavern'
			);
			expect(after?.labels).toBeNull();
		});

		it('refuses a label the universe already has, a key a shipped kind owns, and an unknown parent', async () => {
			const u = await insertHomebrewUniverse(db);
			await createEntityKind(db, u.id, { label: 'Tavern', parentKey: 'place' });
			await expect(
				createEntityKind(db, u.id, { label: 'Tavern', parentKey: 'place' })
			).rejects.toBeInstanceOf(EntityKindLabelConflictError);
			// "Inn!" and "Inn" derive the same key even though the labels differ.
			await createEntityKind(db, u.id, { label: 'Inn', parentKey: 'place' });
			await expect(
				createEntityKind(db, u.id, { label: 'Inn!', parentKey: 'place' })
			).rejects.toBeInstanceOf(EntityKindLabelConflictError);
			await expect(
				createEntityKind(db, u.id, { label: 'Place', parentKey: 'item' })
			).rejects.toBeInstanceOf(EntityKindShippedKeyError);
			await expect(
				createEntityKind(db, u.id, { label: 'Ghost', parentKey: 'no-such-kind' })
			).rejects.toBeInstanceOf(UnknownEntityKindError);
		});

		it('keeps two universes apart: the same label is fine, another universe parent is not', async () => {
			const u1 = await insertHomebrewUniverse(db);
			const u2 = await insertHomebrewUniverse(db);
			const own = await createEntityKind(db, u1.id, { label: 'Tavern', parentKey: 'place' });
			await createEntityKind(db, u2.id, { label: 'Tavern', parentKey: 'place' });

			await expect(
				createEntityKind(db, u2.id, { label: 'Snug', parentKey: 'tavern' })
			).resolves.toMatchObject({ parentId: expect.not.stringMatching(own.id) });

			// The trigger is the second guard behind the key lookup, for a caller that
			// reaches the table directly.
			await expect(
				db.insert(entityKind).values({ universeId: u2.id, parentId: own.id, label: 'Alcove' })
			).rejects.toThrow();
			await expect(
				db.insert(entity).values({
					universeId: u2.id,
					kindId: own.id,
					name: 'Leak',
					slug: unique('leak')
				})
			).rejects.toThrow();
		});

		it('is never writable for a shipped row, and a kind needs a parent or to be shipped', async () => {
			const u = await insertHomebrewUniverse(db);
			await expect(
				renameEntityKind(db, u.id, SHIPPED_ENTITY_KIND_ID.place, 'Spot')
			).rejects.toBeInstanceOf(EntityKindNotOwnedError);
			await expect(
				setEntityKindLabel(db, u.id, SHIPPED_ENTITY_KIND_ID.place, {
					locale: 'it',
					label: 'Luogo',
					authorKind: 'human'
				})
			).rejects.toBeInstanceOf(EntityKindNotOwnedError);
			await expect(deleteEntityKind(db, u.id, SHIPPED_ENTITY_KIND_ID.place)).rejects.toBeInstanceOf(
				EntityKindNotOwnedError
			);
			// The trigger behind the query shape: a shipped row cannot gain a translation.
			await expect(
				db.insert(entityKindLabel).values({
					entityKindId: SHIPPED_ENTITY_KIND_ID.place,
					locale: 'it',
					label: 'Luogo',
					authorKind: 'human'
				})
			).rejects.toThrow();
			await expectConstraintViolation(
				db.insert(entityKind).values({ universeId: u.id, key: 'orphan', label: 'Orphan' }),
				'entity_kind_own_has_parent'
			);
		});

		it('never moves a kind to another parent, which is what makes a cycle impossible', async () => {
			const u = await insertHomebrewUniverse(db);
			const a = await createEntityKind(db, u.id, { label: 'Alpha', parentKey: 'place' });
			const b = await createEntityKind(db, u.id, { label: 'Beta', parentKey: 'alpha' });
			await expect(
				db.update(entityKind).set({ parentId: b.id }).where(eq(entityKind.id, a.id))
			).rejects.toThrow();
		});
	});

	describe('entries of a kind of the universe own', () => {
		async function world() {
			const u = await insertHomebrewUniverse(db);
			await createEntityKind(db, u.id, { label: 'Tavern', parentKey: 'place' });
			const rat = await createEntity(db, {
				universeId: u.id,
				type: 'tavern',
				name: 'The Gilded Rat'
			});
			const port = await createEntity(db, { universeId: u.id, type: 'place', name: 'Valdoria' });
			const mother = await createEntity(db, {
				universeId: u.id,
				type: 'character',
				name: 'Sennah'
			});
			return { u, rat, port, mother };
		}

		it('files an entry under the key, and refuses a key the universe cannot see', async () => {
			const { u, rat } = await world();
			const other = await insertHomebrewUniverse(db);
			expect(rat.kindId).not.toBe(SHIPPED_ENTITY_KIND_ID.place);
			await expect(
				createEntity(db, { universeId: other.id, type: 'tavern', name: 'Nowhere' })
			).rejects.toBeInstanceOf(UnknownEntityKindError);
			await expect(
				createEntity(db, { universeId: u.id, type: 'dragon', name: 'Nowhere' })
			).rejects.toBeInstanceOf(UnknownEntityKindError);
		});

		it('lists and pages them by their key, and filtering by place includes a tavern', async () => {
			const { u } = await world();
			const all = await listEntitiesForUniverse(db, u.id);
			expect(all.map((row) => [row.name, row.type]).sort()).toEqual([
				['Sennah', 'character'],
				['The Gilded Rat', 'tavern'],
				['Valdoria', 'place']
			]);

			const places = await entityBrowserPage(db, u.id, { type: 'place' });
			expect(places.rows.map((row) => row.name).sort()).toEqual(['The Gilded Rat', 'Valdoria']);
			expect(places.total).toBe(2);

			const taverns = await entityBrowserPage(db, u.id, { type: 'tavern' });
			expect(taverns.rows.map((row) => row.name)).toEqual(['The Gilded Rat']);
			expect(taverns.total).toBe(1);

			expect(
				(await listEntitiesForUniverse(db, u.id, { type: 'tavern' })).map((r) => r.name)
			).toEqual(['The Gilded Rat']);
		});

		it('counts exactly per key, leaving the roll-up through the hierarchy to the caller', async () => {
			const { u } = await world();
			expect(await entityCountsByType(db, u.id)).toEqual({ tavern: 1, place: 1, character: 1 });
			const index = await entityKindIndexForUniverse(db, u.id);
			expect(index.rootKey('tavern')).toBe('place');
			expect(index.isUnder('tavern', 'place')).toBe(true);
			expect(index.isUnder('place', 'tavern')).toBe(false);
			expect(index.subtree('place').sort()).toEqual(['place', 'tavern']);
		});

		it('treats a kind under session as a session, so the players index and the diary skip it', async () => {
			const u = await insertHomebrewUniverse(db);
			await createEntityKind(db, u.id, { label: 'Recap', parentKey: 'session' });
			const recap = await createEntity(db, { universeId: u.id, type: 'recap', name: 'Night one' });
			await db.update(entity).set({ visibility: 'revealable' }).where(eq(entity.id, recap.id));
			expect(await listPublicEntities(db, u.id)).toEqual([]);
			// Guardrail 6: the gap shape names the shipped kind, not the GM's own.
			expect(await publicEntityBySlug(db, u.id, recap.slug)).toMatchObject({
				status: 'gap',
				type: 'session'
			});
		});

		it('refuses to delete a kind while an entry, a child kind or a relation type depends on it', async () => {
			const { u, rat } = await world();
			const [tavern] = await db
				.select()
				.from(entityKind)
				.where(and(eq(entityKind.universeId, u.id), eq(entityKind.key, 'tavern')));
			if (!tavern) throw new Error('fixture setup failed');
			await createEntityKind(db, u.id, { label: 'Snug', parentKey: 'tavern' });

			const blocked = await deleteEntityKind(db, u.id, tavern.id).catch((err: unknown) => err);
			expect(blocked).toBeInstanceOf(EntityKindInUseError);
			expect(blocked).toMatchObject({ entryCount: 1, childCount: 1, relationTypeCount: 0 });

			await db.delete(entity).where(eq(entity.id, rat.id));
			await db
				.delete(entityKind)
				.where(and(eq(entityKind.universeId, u.id), eq(entityKind.key, 'snug')));
			await db.insert(relationType).values({
				universeId: u.id,
				label: 'drinks at',
				inverseLabel: 'hosts',
				cardinality: 'many_to_many',
				allowedFrom: ['character'],
				allowedTo: ['tavern']
			});
			expect(
				await deleteEntityKind(db, u.id, tavern.id).catch((err: unknown) => err)
			).toMatchObject({
				relationTypeCount: 1
			});
			await db.delete(relationType).where(and(eq(relationType.universeId, u.id)));
			await deleteEntityKind(db, u.id, tavern.id);
			expect(
				await db
					.select()
					.from(entityKind)
					.where(inArray(entityKind.id, [tavern.id]))
			).toEqual([]);
		});
	});

	describe('relation types admit through the hierarchy', () => {
		it('admits a kind when it or any ancestor is listed, and nothing the list does not reach', async () => {
			const u = await insertHomebrewUniverse(db);
			await createEntityKind(db, u.id, { label: 'Tavern', parentKey: 'place' });
			await createEntityKind(db, u.id, { label: 'Snug', parentKey: 'tavern' });
			const index = await entityKindIndexForUniverse(db, u.id);
			expect(entityKindAdmitted(['place'], 'snug', index)).toBe(true);
			expect(entityKindAdmitted(['tavern'], 'snug', index)).toBe(true);
			expect(entityKindAdmitted(['snug'], 'tavern', index)).toBe(false);
			expect(entityKindAdmitted(['faction', 'character'], 'snug', index)).toBe(false);
			// An unknown key matches only itself, which is how a stale payload degrades.
			expect(entityKindAdmitted(['place'], 'gone', index)).toBe(false);
			expect(entityKindAdmitted(['gone'], 'gone', index)).toBe(true);
		});

		it('accepts a located-in link from a character to a tavern, because a tavern is a place', async () => {
			const u = await insertHomebrewUniverse(db);
			await createEntityKind(db, u.id, { label: 'Tavern', parentKey: 'place' });
			const sennah = await createEntity(db, {
				universeId: u.id,
				type: 'character',
				name: 'Sennah'
			});
			const rat = await createEntity(db, {
				universeId: u.id,
				type: 'tavern',
				name: 'The Gilded Rat'
			});
			const [locatedIn] = await db
				.select()
				.from(relationType)
				.where(and(isNull(relationType.universeId), eq(relationType.key, 'located_in')));
			if (!locatedIn) throw new Error('shipped "located in" missing');

			const { proposals } = await createProposalPlan(db, {
				universeId: u.id,
				trigger: 'import',
				summary: 'x',
				candidateCap: 10,
				estimatedCredits: 0,
				candidates: [
					{
						kind: 'relation',
						targetEntityId: sennah.id,
						relatedEntityId: rat.id,
						relationTypeId: locatedIn.id,
						rationale: 'r',
						evidence: [],
						rank: 0
					}
				]
			});
			const link = proposals[0];
			if (!link) throw new Error('fixture setup failed');
			const accepted = await acceptProposal(db, { proposalId: link.id });
			expect(accepted.outcome).toBe('accepted');
		});
	});

	describe('guardrail 6: a kind of the GM own is revealed with the entry, never before it', () => {
		it('shows only the shipped kind for an undiscovered entry or neighbour, and its own kind once revealed', async () => {
			const u = await insertHomebrewUniverse(db);
			await createEntityKind(db, u.id, { label: 'Lich', parentKey: 'character' });
			const session = await createEntity(db, {
				universeId: u.id,
				type: 'session',
				name: 'Night one'
			});
			const lich = await createEntity(db, { universeId: u.id, type: 'lich', name: 'Vorn' });
			const hero = await createEntity(db, { universeId: u.id, type: 'character', name: 'Mira' });
			const [rt] = await db
				.select()
				.from(relationType)
				.where(and(isNull(relationType.universeId), eq(relationType.key, 'ally_of')));
			if (!rt) throw new Error('shipped "ally of" missing');
			const [link] = await db
				.insert(claim)
				.values({
					universeId: u.id,
					predicateId: rt.id,
					subjectEntityId: hero.id,
					objectEntityId: lich.id,
					sourceKind: 'gm',
					authorKind: 'human'
				})
				.returning();
			if (!link) throw new Error('fixture setup failed');
			await revealEntityLive(db, {
				universeId: u.id,
				entityId: hero.id,
				sessionEntityId: session.id
			});
			await revealClaimLive(db, {
				universeId: u.id,
				claimId: link.id,
				sessionEntityId: session.id
			});

			expect(await publicEntityBySlug(db, u.id, lich.slug)).toMatchObject({
				status: 'gap',
				type: 'character'
			});
			expect((await listPublicEntities(db, u.id)).find((e) => e.name === 'Vorn')).toMatchObject({
				status: 'gap',
				type: 'character'
			});
			const heroPage = await publicEntityBySlug(db, u.id, hero.slug);
			if (!heroPage || heroPage.status !== 'full') throw new Error('expected the hero page');
			expect(heroPage.relations.map((r) => r.other)).toEqual([
				expect.objectContaining({ name: 'Vorn', status: 'gap', type: 'character' })
			]);

			await revealEntityLive(db, {
				universeId: u.id,
				entityId: lich.id,
				sessionEntityId: session.id
			});
			expect(await publicEntityBySlug(db, u.id, lich.slug)).toMatchObject({
				status: 'full',
				type: 'lich'
			});
			expect((await listPublicEntities(db, u.id)).find((e) => e.name === 'Vorn')).toMatchObject({
				status: 'full',
				type: 'lich'
			});
		});
	});

	describe('rename, delete and sort (review of LOR-1230)', () => {
		it('refuses a rename to a name that derives a shipped key, and keeps the TypeScript derivation equal to the trigger', async () => {
			const u = await insertHomebrewUniverse(db);
			const tavern = await createEntityKind(db, u.id, { label: 'Tavern', parentKey: 'place' });
			await expect(renameEntityKind(db, u.id, tavern.id, 'Place')).rejects.toBeInstanceOf(
				EntityKindShippedKeyError
			);
			await expect(renameEntityKind(db, u.id, tavern.id, ' character! ')).rejects.toBeInstanceOf(
				EntityKindShippedKeyError
			);
			await expect(renameEntityKind(db, u.id, tavern.id, 'Taproom')).resolves.toMatchObject({
				key: 'tavern'
			});

			for (const label of ['Città vecchia', 'Inn!', '  Gilded   Rat  ', 'Ñandú', 'Ålesund Quay']) {
				const row = await createEntityKind(db, u.id, { label, parentKey: 'place' });
				expect(row.key).toBe(deriveEntityKindKey(label));
			}
		});

		it('blocks deleting a kind a pending proposal names, and answers an accept after the kind is gone with a handled error', async () => {
			const u = await insertHomebrewUniverse(db);
			const tavern = await createEntityKind(db, u.id, { label: 'Tavern', parentKey: 'place' });
			const { proposals } = await createProposalPlan(db, {
				universeId: u.id,
				trigger: 'import',
				summary: 'x',
				candidateCap: 10,
				estimatedCredits: 0,
				candidates: [
					{ kind: 'create', targetEntityId: null, rationale: 'r', evidence: [], rank: 0 }
				]
			});
			const draft = proposals[0];
			if (!draft) throw new Error('fixture setup failed');
			await recordProposalDiff(db, {
				proposalId: draft.id,
				patch: {
					type: 'tavern',
					name: 'The Gilded Rat',
					slug: unique('rat'),
					aliases: [],
					body: ''
				},
				provider: 'test',
				modelId: 'test',
				credits: 0
			});
			expect(await pendingProposalCountsByKind(db, u.id)).toEqual({ tavern: 1 });

			const blocked = await deleteEntityKind(db, u.id, tavern.id).catch((err: unknown) => err);
			expect(blocked).toBeInstanceOf(EntityKindInUseError);
			expect(blocked).toMatchObject({ proposalCount: 1, entryCount: 0 });

			// The race the block exists to close: the kind goes anyway (here, straight from the
			// table), and accepting the proposal is a 409-class refusal that names the kind,
			// not a raw lookup error out of the transaction.
			await db.delete(entityKind).where(eq(entityKind.id, tavern.id));
			const accepted = await acceptProposal(db, { proposalId: draft.id }).catch(
				(err: unknown) => err
			);
			expect(accepted).toBeInstanceOf(ProposalEntityKindMissingError);
			expect(accepted).toBeInstanceOf(ProposalNotFoundError);
			expect((accepted as Error).message).toContain('"tavern"');
			expect(await db.select().from(entity).where(eq(entity.universeId, u.id))).toEqual([]);
		});

		it('sorts by type in the order the product lists its kinds, a root before its own kinds, then by name in the reader locale', async () => {
			const u = await insertHomebrewUniverse(db);
			const alehouse = await createEntityKind(db, u.id, {
				label: 'Alehouse',
				parentKey: 'place',
				labels: { it: 'Zecca' }
			});
			await createEntityKind(db, u.id, {
				label: 'Tavern',
				parentKey: 'place',
				labels: { it: 'Bettola' }
			});
			await createEntity(db, { universeId: u.id, type: 'faction', name: 'F' });
			await createEntity(db, { universeId: u.id, type: 'tavern', name: 'T' });
			await createEntity(db, { universeId: u.id, type: 'place', name: 'P' });
			await createEntity(db, { universeId: u.id, type: 'alehouse', name: 'A' });
			await createEntity(db, { universeId: u.id, type: 'character', name: 'C' });
			void alehouse;

			const asc = await entityBrowserPage(db, u.id, { sort: 'type', direction: 'asc' });
			expect(asc.rows.map((r) => r.type)).toEqual([
				'character',
				'place',
				'alehouse',
				'tavern',
				'faction'
			]);
			const italian = await entityBrowserPage(db, u.id, {
				sort: 'type',
				direction: 'asc',
				locale: 'it'
			});
			// "Bettola" (tavern) now sorts before "Zecca" (alehouse).
			expect(italian.rows.map((r) => r.type)).toEqual([
				'character',
				'place',
				'tavern',
				'alehouse',
				'faction'
			]);
		});
	});
});
