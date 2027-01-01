/**
 * LOR-1232: an alias carries the language its text is in. These are the readers and writers in
 * `@canonry/db` that moved with it: the GM's own edit, an accepted proposal that restates aliases,
 * the import resolver's alias identity, the instant search and the players' mention targets.
 */
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	acceptProposal,
	closeDb,
	createProposalPlan,
	entitiesByAliasIdentity,
	gmMentionTargets,
	publicEntityBySlug,
	recordProposalDiff,
	revealEntityLive,
	searchEntitiesByNameOrAlias,
	setEntityAliases,
	type Db
} from '../src/index.js';
import { entity } from '../src/schema/entity.js';
import { SHIPPED_ENTITY_KIND_ID } from '../src/schema/entity-kind.js';
import { revision } from '../src/schema/revision.js';
import { insertHomebrewUniverse, testDb, unique } from './helpers.js';
import { addressOf } from './player-address.js';
import { playerAddress } from '@canonry/lang';

describe('aliases with a language', () => {
	let db: Db;

	beforeAll(() => {
		db = testDb();
	});

	afterAll(async () => {
		await closeDb(db);
	});

	const GM = 'alias-gm';

	async function inn(
		universeId: string,
		aliases: { text: string; language: string | null }[],
		extra: Partial<typeof entity.$inferInsert> = {}
	) {
		const [row] = await db
			.insert(entity)
			.values({
				universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.place,
				name: 'The Gilded Rat',
				slug: unique('gilded-rat'),
				aliases,
				body: 'An inn.',
				...extra
			})
			.returning();
		if (!row) throw new Error('fixture setup failed');
		return row;
	}

	describe('setEntityAliases', () => {
		it('stores the list as the GM gave it, normalised, with a revision that carries it', async () => {
			const u = await insertHomebrewUniverse(db);
			const row = await inn(u.id, []);

			const saved = await setEntityAliases(db, {
				universeId: u.id,
				entityId: row.id,
				authorUserId: GM,
				aliases: [
					{ text: '  Il Ratto   Dorato ', language: 'it' },
					{ text: 'The Gilded Rat', language: 'en' },
					{ text: 'il ratto dorato', language: null },
					{ text: 'the Rat', language: 'en-GB' },
					{ text: '   ', language: 'en' }
				]
			});

			// Trimmed and collapsed, the repeat folded (the tagged one kept), the entry's own name
			// dropped, a region cut to its primary subtag, the blank gone.
			expect(saved).toEqual([
				{ text: 'Il Ratto Dorato', language: 'it' },
				{ text: 'the Rat', language: 'en' }
			]);
			const [stored] = await db.select().from(entity).where(eq(entity.id, row.id));
			expect(stored?.aliases).toEqual(saved);
			const revisions = await db.select().from(revision).where(eq(revision.entityId, row.id));
			expect(revisions).toHaveLength(1);
			expect(revisions[0]).toMatchObject({ authorKind: 'human', authorUserId: GM, aliases: saved });
		});

		it('writes no revision and does not touch updated_at when the list is unchanged', async () => {
			const u = await insertHomebrewUniverse(db);
			const row = await inn(u.id, [{ text: 'Il Ratto Dorato', language: 'it' }]);

			const saved = await setEntityAliases(db, {
				universeId: u.id,
				entityId: row.id,
				authorUserId: GM,
				aliases: [{ text: ' Il  Ratto Dorato ', language: 'it' }]
			});

			expect(saved).toEqual([{ text: 'Il Ratto Dorato', language: 'it' }]);
			expect(await db.select().from(revision).where(eq(revision.entityId, row.id))).toHaveLength(0);
			const [stored] = await db.select().from(entity).where(eq(entity.id, row.id));
			expect(stored?.updatedAt).toEqual(row.updatedAt);
		});

		it('writes nothing for an entry that is not in the universe', async () => {
			const u = await insertHomebrewUniverse(db);
			const other = await insertHomebrewUniverse(db);
			const row = await inn(other.id, [{ text: 'Keep me', language: 'en' }]);

			const saved = await setEntityAliases(db, {
				universeId: u.id,
				entityId: row.id,
				authorUserId: GM,
				aliases: []
			});

			expect(saved).toBeNull();
			const [stored] = await db.select().from(entity).where(eq(entity.id, row.id));
			expect(stored?.aliases).toEqual([{ text: 'Keep me', language: 'en' }]);
		});
	});

	describe('an accepted proposal', () => {
		async function proposeUpdate(universeId: string, targetId: string, patch: object) {
			const { proposals } = await createProposalPlan(db, {
				universeId,
				trigger: 'save',
				summary: 'x',
				candidateCap: 10,
				estimatedCredits: 1,
				candidates: [
					{ kind: 'update', targetEntityId: targetId, rationale: 'x', evidence: [], rank: 0 }
				]
			});
			const proposal = proposals[0]!;
			await recordProposalDiff(db, {
				proposalId: proposal.id,
				patch,
				provider: 'test',
				modelId: 'test',
				credits: 1
			});
			return acceptProposal(db, { proposalId: proposal.id });
		}

		it('keeps the language of an alias it restates and takes a new one untagged', async () => {
			const u = await insertHomebrewUniverse(db);
			const row = await inn(u.id, [
				{ text: 'Il Ratto Dorato', language: 'it' },
				{ text: 'Gilded Rat Tavern', language: 'en' }
			]);

			// A model's list says which names, never which language.
			await proposeUpdate(u.id, row.id, {
				aliases: ['gilded rat tavern', 'Il Ratto Dorato', 'the Rat']
			});

			const [stored] = await db.select().from(entity).where(eq(entity.id, row.id));
			expect(stored?.aliases).toEqual([
				{ text: 'gilded rat tavern', language: 'en' },
				{ text: 'Il Ratto Dorato', language: 'it' },
				{ text: 'the Rat', language: null }
			]);
		});

		it('takes a tag a patch carries for a new alias, and never overrides the entry s own', async () => {
			const u = await insertHomebrewUniverse(db);
			const row = await inn(u.id, [{ text: 'Il Ratto Dorato', language: 'it' }]);

			await proposeUpdate(u.id, row.id, {
				aliases: [
					{ text: 'Il Ratto Dorato', language: 'en' },
					{ text: 'La Locanda', language: 'it' }
				]
			});

			const [stored] = await db.select().from(entity).where(eq(entity.id, row.id));
			expect(stored?.aliases).toEqual([
				{ text: 'Il Ratto Dorato', language: 'it' },
				{ text: 'La Locanda', language: 'it' }
			]);
		});
	});

	describe('entitiesByAliasIdentity', () => {
		it('finds the entry that goes by a name in that language, and only that language and kind', async () => {
			const u = await insertHomebrewUniverse(db);
			const rat = await inn(u.id, [
				{ text: 'Il Ratto Dorato', language: 'it' },
				{ text: 'The Rat', language: 'en' },
				{ text: 'Sentinella', language: null }
			]);
			await inn(u.id, [{ text: 'Il Ratto Dorato', language: 'en' }]);
			await inn(u.id, [{ text: 'Il Ratto Dorato', language: 'it' }], {
				kindId: SHIPPED_ENTITY_KIND_ID.character
			});

			const hit = await entitiesByAliasIdentity(db, u.id, 'place', ['il  ratto dorato'], 'it');
			expect(hit.map((row) => [row.id, row.alias])).toEqual([[rat.id, 'Il Ratto Dorato']]);

			// The same text in a language the alias is not tagged with, an untagged alias and a
			// sighting whose language nobody knows each find nothing.
			expect(await entitiesByAliasIdentity(db, u.id, 'place', ['The Rat'], 'it')).toEqual([]);
			expect(await entitiesByAliasIdentity(db, u.id, 'place', ['Sentinella'], 'it')).toEqual([]);
			expect(await entitiesByAliasIdentity(db, u.id, 'place', ['Il Ratto Dorato'], null)).toEqual(
				[]
			);
		});

		it('does not read another universe', async () => {
			const u = await insertHomebrewUniverse(db);
			const other = await insertHomebrewUniverse(db);
			await inn(other.id, [{ text: 'Il Ratto Dorato', language: 'it' }]);
			expect(await entitiesByAliasIdentity(db, u.id, 'place', ['Il Ratto Dorato'], 'it')).toEqual(
				[]
			);
		});
	});

	describe('the instant search', () => {
		it('returns the aliases tagged and says which alias, in which language, matched', async () => {
			const u = await insertHomebrewUniverse(db);
			await inn(u.id, [
				{ text: 'Il Ratto Dorato', language: 'it' },
				{ text: 'Gilded Rat Tavern', language: 'en' }
			]);

			const [hit] = await searchEntitiesByNameOrAlias(db, u.id, 'ratto');
			expect(hit).toMatchObject({
				name: 'The Gilded Rat',
				aliases: [
					{ text: 'Il Ratto Dorato', language: 'it' },
					{ text: 'Gilded Rat Tavern', language: 'en' }
				]
			});
			// An alias that starts with the query is the matched one; a mid-word hit has none.
			expect((await searchEntitiesByNameOrAlias(db, u.id, 'il ratto'))[0]).toMatchObject({
				matchedAlias: 'Il Ratto Dorato',
				matchedAliasLanguage: 'it'
			});
			expect((await searchEntitiesByNameOrAlias(db, u.id, 'Gilded Rat Tav'))[0]).toMatchObject({
				matchedAlias: 'Gilded Rat Tavern',
				matchedAliasLanguage: 'en'
			});
		});
	});

	describe('the players mention targets', () => {
		it('link a discovered entry by its aliases and one they have not found by its name only', async () => {
			const u = await insertHomebrewUniverse(db);
			const found = await inn(u.id, [{ text: 'Il Ratto Dorato', language: 'it' }]);
			const hidden = await inn(u.id, [{ text: 'La Taverna Segreta', language: 'it' }], {
				name: 'The Hidden Rat'
			});
			const map = await inn(u.id, [], {
				name: 'The Map',
				body: 'From [[Il Ratto Dorato]] to [[The Hidden Rat]], past [[La Taverna Segreta]].'
			});
			await revealEntityLive(db, { universeId: u.id, entityId: found.id });
			await revealEntityLive(db, { universeId: u.id, entityId: map.id });

			const page = await publicEntityBySlug(db, u.id, addressOf(map));
			if (page?.status !== 'full') throw new Error('expected a full entity');

			expect(page.mentionTargets).toEqual([
				{ name: 'Il Ratto Dorato', slug: playerAddress('Il Ratto Dorato', found.id), aliases: [] },
				{ name: 'The Hidden Rat', slug: playerAddress('The Hidden Rat', hidden.id), aliases: [] }
			]);

			// The GM's own list says which entries are discovered, for the player-view preview.
			const gm = await gmMentionTargets(db, u.id);
			expect(gm.find((t) => t.slug === found.slug)).toMatchObject({ revealed: true });
			expect(gm.find((t) => t.slug === hidden.slug)).toMatchObject({
				revealed: false,
				aliases: [{ text: 'La Taverna Segreta', language: 'it' }]
			});
		});
	});
});
