import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	closeDb,
	createEntityKind,
	isPubliclyVisible,
	listPublicEntities,
	publicEntityBySlug,
	publicMediaAssetById,
	revealEntityLive,
	revealClaimLive,
	setEntityVisibility,
	ClaimSentenceHiddenError,
	revelationLogForUniverse,
	setEntityCover,
	setMediaAssetGmOnly,
	type Db
} from '../src/index.js';
import { eq } from 'drizzle-orm';
import { entity } from '../src/schema/entity.js';
import { mediaAsset } from '../src/schema/media.js';
import { claim } from '../src/schema/claim.js';
import { relationType, relationTypeLabel } from '../src/schema/relation.js';
import { revision } from '../src/schema/revision.js';
import { insertFact, insertHomebrewUniverse, testDb, unique } from './helpers.js';
import { SHIPPED_ENTITY_KIND_ID } from '../src/schema/entity-kind.js';
import { addressOf } from './player-address.js';

describe('players', () => {
	let db: Db;

	beforeAll(() => {
		db = testDb();
	});

	afterAll(async () => {
		await closeDb(db);
	});

	/** A universe with one session entity and two revealable characters connected by a
	 * relation, plus a gm_only faction Aldric's entry mentions by name (mirroring
	 * export.test.ts's Secret Villain fixture) - the shape every test below shares. */
	async function worldFixture() {
		const u = await insertHomebrewUniverse(db);
		const [session] = await db
			.insert(entity)
			.values({
				universeId: u.id,
				kindId: SHIPPED_ENTITY_KIND_ID.session,
				name: 'Session 1',
				slug: unique('session')
			})
			.returning();
		const body =
			'Dismissed from the watch, he now answers to the Ashen Ledger. Nobody has said so aloud.';
		const [aldric] = await db
			.insert(entity)
			.values({
				universeId: u.id,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'Aldric Vane',
				slug: unique('aldric'),
				body
			})
			.returning();
		const [ledger] = await db
			.insert(entity)
			.values({
				universeId: u.id,
				kindId: SHIPPED_ENTITY_KIND_ID.faction,
				name: 'The Ashen Ledger',
				slug: unique('ledger'),
				visibility: 'gm_only',
				body: 'GM-only body nobody but the table owner should read.'
			})
			.returning();
		const [rt] = await db
			.insert(relationType)
			.values({
				universeId: u.id,
				label: 'employs',
				inverseLabel: 'employed by',
				cardinality: 'many_to_many',
				allowedFrom: ['faction'],
				allowedTo: ['character']
			})
			.returning();
		if (!session || !aldric || !ledger || !rt) throw new Error('fixture setup failed');
		const [employsRelation] = await db
			.insert(claim)
			.values({
				universeId: u.id,
				predicateId: rt.id,
				subjectEntityId: ledger.id,
				objectEntityId: aldric.id,
				sourceKind: 'gm',
				authorKind: 'human'
			})
			.returning();
		const [rev] = await db
			.insert(revision)
			.values({
				universeId: u.id,
				entityId: aldric.id,
				authorKind: 'human',
				name: aldric.name,
				body
			})
			.returning();
		if (!employsRelation || !rev) throw new Error('fixture setup failed');
		const sentence = 'Dismissed from the watch';
		const spanStart = body.indexOf(sentence);
		const dismissedFact = await insertFact(db, {
			universeId: u.id,
			entityId: aldric.id,
			statement: 'Aldric was dismissed from the watch.',
			sourceRevisionId: rev.id,
			spanStart,
			spanEnd: spanStart + sentence.length,
			authorKind: 'human'
		});
		return { u, session, aldric, ledger, rt, employsRelation, rev, dismissedFact };
	}

	describe('revealEntityLive', () => {
		it('is idempotent: a second live tap in the same session never moves confirmed_at', async () => {
			const { u, session, aldric } = await worldFixture();
			const first = await revealEntityLive(db, {
				universeId: u.id,
				entityId: aldric.id,
				sessionEntityId: session.id
			});
			const second = await revealEntityLive(db, {
				universeId: u.id,
				entityId: aldric.id,
				sessionEntityId: session.id
			});
			expect(second.id).toBe(first.id);
			expect(second.confirmedAt?.getTime()).toBe(first.confirmedAt?.getTime());
		});
	});

	describe('listPublicEntities', () => {
		it('excludes gm_only entirely and marks an unrevealed entity as a gap', async () => {
			const { u, aldric, ledger } = await worldFixture();
			const rows = await listPublicEntities(db, u.id);
			expect(rows.map((r) => r.id)).not.toContain(ledger.id);
			const aldricRow = rows.find((r) => r.id === aldric.id);
			expect(aldricRow?.status).toBe('gap');
		});

		it('marks a live-revealed entity as full, with a revealedAt timestamp', async () => {
			const { u, session, aldric } = await worldFixture();
			await revealEntityLive(db, {
				universeId: u.id,
				entityId: aldric.id,
				sessionEntityId: session.id
			});
			const rows = await listPublicEntities(db, u.id);
			const aldricRow = rows.find((r) => r.id === aldric.id);
			expect(aldricRow?.status).toBe('full');
			expect(aldricRow?.revealedAt).toBeInstanceOf(Date);
		});

		// #537: a session entity is itself `revealable` by default and can carry its own
		// confirmed 'entity' revelation (a GM revealing "tonight happened" as a fact), but
		// it is not a thing the party discovers by name the way a person or a place is -
		// it is when they discovered things - so it must never show up in this index,
		// confirmed or not.
		it('never includes a session entity, confirmed or not', async () => {
			const { u, session } = await worldFixture();
			const before = await listPublicEntities(db, u.id);
			expect(before.map((r) => r.id)).not.toContain(session.id);

			await revealEntityLive(db, {
				universeId: u.id,
				entityId: session.id,
				sessionEntityId: session.id
			});
			const after = await listPublicEntities(db, u.id);
			expect(after.map((r) => r.id)).not.toContain(session.id);
		});
	});

	// #537: `RevelationLogEntry` used to carry only a session's display name, so the GM
	// players page grouped revelations by that string - two sessions sharing a name
	// (a GM naming things "Session 1" in two arcs) would merge into one group. The id
	// was always available on `revelation.session_entity_id`; these prove the query now
	// selects it.
	describe('revelationLogForUniverse', () => {
		it("carries each row's real session id alongside its display name", async () => {
			const { u, session, aldric } = await worldFixture();
			const revealed = await revealEntityLive(db, {
				universeId: u.id,
				entityId: aldric.id,
				sessionEntityId: session.id
			});
			const rows = await revelationLogForUniverse(db, u.id);
			const row = rows.find((r) => r.id === revealed.id);
			expect(row?.sessionId).toBe(session.id);
			expect(row?.sessionName).toBe('Session 1');
		});

		it('gives two same-named sessions distinct ids, so a caller can group by identity rather than by string', async () => {
			const { u, aldric } = await worldFixture();
			const [sessionA] = await db
				.insert(entity)
				.values({
					universeId: u.id,
					kindId: SHIPPED_ENTITY_KIND_ID.session,
					name: 'Session 1',
					slug: unique('session-a')
				})
				.returning();
			const [sessionB] = await db
				.insert(entity)
				.values({
					universeId: u.id,
					kindId: SHIPPED_ENTITY_KIND_ID.session,
					name: 'Session 1',
					slug: unique('session-b')
				})
				.returning();
			if (!sessionA || !sessionB) throw new Error('fixture setup failed');

			const revealedA = await revealEntityLive(db, {
				universeId: u.id,
				entityId: aldric.id,
				sessionEntityId: sessionA.id
			});
			const revealedB = await revealEntityLive(db, {
				universeId: u.id,
				entityId: aldric.id,
				sessionEntityId: sessionB.id
			});

			const rows = await revelationLogForUniverse(db, u.id);
			const rowA = rows.find((r) => r.id === revealedA.id);
			const rowB = rows.find((r) => r.id === revealedB.id);
			expect(rowA?.sessionName).toBe('Session 1');
			expect(rowB?.sessionName).toBe('Session 1');
			expect(rowA?.sessionId).toBe(sessionA.id);
			expect(rowB?.sessionId).toBe(sessionB.id);
			expect(rowA?.sessionId).not.toBe(rowB?.sessionId);
		});
	});

	describe('an address from before LOR-2273, which was the live slug', () => {
		/** One entry whose slug is its name, and one whose slug says more than its name does. */
		async function slugged() {
			const { u, session, ledger } = await worldFixture();
			const [vane, masked] = await db
				.insert(entity)
				.values(
					[
						{ name: 'Sera Quill', slug: 'sera-quill' },
						{ name: 'The Masked Man', slug: 'the-captain' }
					].map((row) => ({
						...row,
						universeId: u.id,
						kindId: SHIPPED_ENTITY_KIND_ID.character,
						body: row.name === 'Sera Quill' ? 'Seen at the pier.' : 'Seen with [[Sera Quill]].'
					}))
				)
				.returning();
			const tell = (entityId: string) =>
				revealEntityLive(db, { universeId: u.id, entityId, sessionEntityId: session.id });
			return { u, ledger, vane: vane!, masked: masked!, tell };
		}

		it('opens nothing of a hidden entry, told before or not', async () => {
			const { u, ledger, vane, tell } = await slugged();
			expect(await publicEntityBySlug(db, u.id, ledger.slug)).toBeUndefined();
			await tell(vane.id);
			await db.update(entity).set({ visibility: 'gm_only' }).where(eq(entity.id, vane.id));
			expect(await publicEntityBySlug(db, u.id, vane.slug)).toBeUndefined();
		});

		it('says nothing of one the players only know by name', async () => {
			const { u, vane, masked, tell } = await slugged();
			await tell(masked.id);
			expect((await publicEntityBySlug(db, u.id, addressOf(vane)))?.status).toBe('gap');
			expect(await publicEntityBySlug(db, u.id, vane.slug)).toBeUndefined();
		});

		it('opens a told entry whose shown names hold all its words, and no other', async () => {
			const { u, vane, masked, tell } = await slugged();
			await tell(vane.id);
			await tell(masked.id);
			expect((await publicEntityBySlug(db, u.id, vane.slug))?.status).toBe('full');
			expect(await publicEntityBySlug(db, u.id, masked.slug)).toBeUndefined();
			expect((await publicEntityBySlug(db, u.id, addressOf(masked)))?.status).toBe('full');
		});
	});

	describe('publicEntityBySlug', () => {
		it('returns undefined for a slug that does not exist', async () => {
			const { u } = await worldFixture();
			expect(await publicEntityBySlug(db, u.id, 'no-such-entity')).toBeUndefined();
		});

		it('returns undefined for a gm_only entity, indistinguishable from not existing', async () => {
			const { u, ledger } = await worldFixture();
			expect(await publicEntityBySlug(db, u.id, addressOf(ledger))).toBeUndefined();
		});

		it('answers nothing for an entity nothing the players read names (LOR-1975)', async () => {
			const { u, aldric } = await worldFixture();
			expect(await publicEntityBySlug(db, u.id, addressOf(aldric))).toBeUndefined();
			expect(await publicEntityBySlug(db, u.id, 'no-such-entry')).toBeUndefined();
		});

		it('returns the full shape once revealed, with unrevealed facts and relations excluded', async () => {
			const { u, session, aldric } = await worldFixture();
			await revealEntityLive(db, {
				universeId: u.id,
				entityId: aldric.id,
				sessionEntityId: session.id
			});

			const result = await publicEntityBySlug(db, u.id, addressOf(aldric));
			if (result?.status !== 'full') throw new Error('expected a full entity');
			expect(result.name).toBe('Aldric Vane');
			expect(result.body).toContain('Dismissed from the watch');
			expect(result.facts).toEqual([]);
			expect(result.relations).toEqual([]);
			expect(result.revealedInSession).toBe('Session 1');
		});

		it('includes a fact only once it has its own confirmed revelation', async () => {
			const { u, session, aldric, dismissedFact } = await worldFixture();
			await revealEntityLive(db, {
				universeId: u.id,
				entityId: aldric.id,
				sessionEntityId: session.id
			});
			await revealClaimLive(db, {
				universeId: u.id,
				claimId: dismissedFact.id,
				sessionEntityId: session.id
			});

			const result = await publicEntityBySlug(db, u.id, addressOf(aldric));
			if (result?.status !== 'full') throw new Error('expected a full entity');
			expect(result.facts).toHaveLength(1);
			expect(result.facts[0]?.sourceExcerpt).toBe('Dismissed from the watch');
		});

		it("draws a neighbour of the GM's own kind as its parent kind", async () => {
			const { u, session, aldric, ledger, employsRelation } = await worldFixture();
			const guild = await createEntityKind(db, u.id, { label: 'Guild', parentKey: 'faction' });
			await db.update(entity).set({ kindId: guild.id }).where(eq(entity.id, ledger.id));
			await setEntityVisibility(db, {
				universeId: u.id,
				entityId: ledger.id,
				visibility: 'revealable'
			});
			for (const entityId of [aldric.id, ledger.id]) {
				await revealEntityLive(db, { universeId: u.id, entityId, sessionEntityId: session.id });
			}
			await revealClaimLive(db, {
				universeId: u.id,
				claimId: employsRelation.id,
				sessionEntityId: session.id
			});

			const result = await publicEntityBySlug(db, u.id, addressOf(aldric));
			if (result?.status !== 'full') throw new Error('expected a full entity');
			expect(result.relations.map((rel) => rel.other)).toMatchObject([
				{ type: guild.key, rootKind: 'faction' }
			]);
		});

		it('a revealed relation to a gm_only entity never surfaces, even if someone revealed it', async () => {
			const { u, session, aldric, ledger, employsRelation } = await worldFixture();
			await revealEntityLive(db, {
				universeId: u.id,
				entityId: aldric.id,
				sessionEntityId: session.id
			});
			// The relation was revealed while its other side was open to players, and kept since:
			// it still never appears in the public payload.
			const keep = (visibility: 'gm_only' | 'revealable') =>
				setEntityVisibility(db, { universeId: u.id, entityId: ledger.id, visibility });
			await keep('revealable');
			await revealClaimLive(db, {
				universeId: u.id,
				claimId: employsRelation.id,
				sessionEntityId: session.id
			});
			await keep('gm_only');

			const result = await publicEntityBySlug(db, u.id, addressOf(aldric));
			if (result?.status !== 'full') throw new Error('expected a full entity');
			expect(result.relations).toEqual([]);
		});

		// #198: `publicEntityBySlug`'s `locale` parameter, the players' wiki's own read.
		// Needs a relation between two *revealable* entities - `worldFixture`'s
		// `employsRelation` deliberately points at a gm_only faction for the test above,
		// so this builds its own pair.
		it('resolves a saved translation for the requested locale, falling back to the authored label otherwise', async () => {
			const { u, session } = await worldFixture();
			const [mentor] = await db
				.insert(entity)
				.values({
					universeId: u.id,
					kindId: SHIPPED_ENTITY_KIND_ID.character,
					name: 'Mentor',
					slug: unique('mentor')
				})
				.returning();
			const [pupil] = await db
				.insert(entity)
				.values({
					universeId: u.id,
					kindId: SHIPPED_ENTITY_KIND_ID.character,
					name: 'Pupil',
					slug: unique('pupil')
				})
				.returning();
			const [mentors] = await db
				.insert(relationType)
				.values({
					universeId: u.id,
					label: 'mentors',
					inverseLabel: 'mentored by',
					cardinality: 'one_to_many',
					allowedFrom: ['character'],
					allowedTo: ['character']
				})
				.returning();
			if (!mentor || !pupil || !mentors) throw new Error('fixture setup failed');
			const [mentorRelation] = await db
				.insert(claim)
				.values({
					universeId: u.id,
					predicateId: mentors.id,
					subjectEntityId: mentor.id,
					objectEntityId: pupil.id,
					sourceKind: 'gm',
					authorKind: 'human'
				})
				.returning();
			if (!mentorRelation) throw new Error('fixture setup failed');
			await db.insert(relationTypeLabel).values({
				relationTypeId: mentors.id,
				locale: 'it',
				label: 'fa da mentore',
				inverseLabel: 'assistito da',
				authorKind: 'human'
			});
			await revealEntityLive(db, {
				universeId: u.id,
				entityId: mentor.id,
				sessionEntityId: session.id
			});
			await revealEntityLive(db, {
				universeId: u.id,
				entityId: pupil.id,
				sessionEntityId: session.id
			});
			await revealClaimLive(db, {
				universeId: u.id,
				claimId: mentorRelation.id,
				sessionEntityId: session.id
			});

			const noLocale = await publicEntityBySlug(db, u.id, addressOf(mentor));
			if (noLocale?.status !== 'full') throw new Error('expected a full entity');
			expect(noLocale.relations[0]?.label).toBe('mentors');

			const untranslatedLocale = await publicEntityBySlug(db, u.id, addressOf(mentor), 'en');
			if (untranslatedLocale?.status !== 'full') throw new Error('expected a full entity');
			expect(untranslatedLocale.relations[0]?.label).toBe('mentors');

			const translatedLocale = await publicEntityBySlug(db, u.id, addressOf(mentor), 'it');
			if (translatedLocale?.status !== 'full') throw new Error('expected a full entity');
			expect(translatedLocale.relations[0]?.label).toBe('fa da mentore');
		});

		it('a picture attached when the entry is revealed appears, and stays out if marked gm_only (#382)', async () => {
			const { u, session, aldric } = await worldFixture();
			await db.insert(mediaAsset).values([
				{
					universeId: u.id,
					entityId: aldric.id,
					kind: 'image',
					path: '/media/gm-only-portrait.png',
					mimeType: 'image/png',
					generated: true,
					gmOnly: true,
					prompt: 'a secret prompt nobody should see'
				},
				{
					universeId: u.id,
					entityId: aldric.id,
					kind: 'image',
					path: '/media/visible-portrait.png',
					mimeType: 'image/png',
					generated: true
					// gmOnly stays at its default false - attaching it above is the accept.
				}
			]);
			await revealEntityLive(db, {
				pictures: true,
				universeId: u.id,
				entityId: aldric.id,
				sessionEntityId: session.id
			});

			const result = await publicEntityBySlug(db, u.id, addressOf(aldric));
			if (result?.status !== 'full') throw new Error('expected a full entity');
			expect(result.images).toHaveLength(1);
			expect(JSON.stringify(result)).not.toContain('gm-only-portrait');
			expect(JSON.stringify(result)).not.toContain('secret prompt');
		});

		it('carries a cover unless the GM marks it gm_only (O2, #284; #382)', async () => {
			const { u, session, aldric } = await worldFixture();
			const [portrait] = await db
				.insert(mediaAsset)
				.values({
					universeId: u.id,
					entityId: aldric.id,
					kind: 'image',
					path: '/media/cover-gate-portrait.png',
					mimeType: 'image/png',
					generated: true
				})
				.returning();
			if (!portrait) throw new Error('fixture setup failed');
			await setEntityCover(db, { entityId: aldric.id, mediaAssetId: portrait.id });
			await revealEntityLive(db, {
				pictures: true,
				universeId: u.id,
				entityId: aldric.id,
				sessionEntityId: session.id
			});
			await setMediaAssetGmOnly(db, portrait.universeId, portrait.id, true);

			// Guardrail 6 has no exception for images, and a cover is not a special case of a
			// visible one: setting it shows it to the GM and to nobody else while gm_only holds.
			const whileHeldBack = await publicEntityBySlug(db, u.id, addressOf(aldric));
			if (whileHeldBack?.status !== 'full') throw new Error('expected a full entity');
			expect(whileHeldBack.coverImageId).toBeNull();
			expect(JSON.stringify(whileHeldBack)).not.toContain(portrait.id);

			await setMediaAssetGmOnly(db, portrait.universeId, portrait.id, false);
			const afterRelease = await publicEntityBySlug(db, u.id, addressOf(aldric));
			if (afterRelease?.status !== 'full') throw new Error('expected a full entity');
			expect(afterRelease.coverImageId).toBe(portrait.id);

			// And back: marking it gm_only again is the same deliberate act in reverse, so
			// the band goes away again rather than surviving on the cover column alone.
			await setMediaAssetGmOnly(db, portrait.universeId, portrait.id, true);
			const afterHeldAgain = await publicEntityBySlug(db, u.id, addressOf(aldric));
			if (afterHeldAgain?.status !== 'full') throw new Error('expected a full entity');
			expect(afterHeldAgain.coverImageId).toBeNull();
		});

		it('carries no cover when the entity has none, visible images notwithstanding (O2, #284)', async () => {
			const { u, session, aldric } = await worldFixture();
			await db.insert(mediaAsset).values({
				universeId: u.id,
				entityId: aldric.id,
				kind: 'image',
				path: '/media/no-cover-portrait.png',
				mimeType: 'image/png',
				generated: true
			});
			await revealEntityLive(db, {
				pictures: true,
				universeId: u.id,
				entityId: aldric.id,
				sessionEntityId: session.id
			});

			// A visible picture is a gallery entry, never a cover by promotion: nothing but
			// a GM's own "use as cover" click writes that column (guardrail 1).
			const result = await publicEntityBySlug(db, u.id, addressOf(aldric));
			if (result?.status !== 'full') throw new Error('expected a full entity');
			expect(result.images).toHaveLength(1);
			expect(result.coverImageId).toBeNull();
		});
	});

	// #306, guardrail 6. A fact's span indexes the body of its source revision, and nothing
	// about a pair of offsets says whether they landed inside a `:::secret` or `:::gmnote`
	// fence, so this is where the read path proves it refuses to quote one. Each case reveals
	// the entity and the fact, which is the only state in which an excerpt is served at all,
	// and then asserts on what `publicEntityBySlug` returns rather than on a helper.
	describe('publicEntityBySlug: a fact whose evidence sits in a fence (#306)', () => {
		const FENCED_BODY = [
			'A merchant bank that lends at knife point.',
			'',
			':::secret',
			'Aldric Vane is now on its payroll.',
			':::',
			'',
			'It keeps better records than the magistrate.',
			'',
			':::gmnote',
			'Play this reveal as her fault circling back.',
			':::'
		].join('\n');

		/** Reveals a ledger entry carrying both fences, plus one fact whose span covers
		 * `[from, to]` in that body, and returns what the players' wiki serves for it. */
		async function publicFactsForSpan(from: string, to: string) {
			const u = await insertHomebrewUniverse(db);
			const [session] = await db
				.insert(entity)
				.values({
					universeId: u.id,
					kindId: SHIPPED_ENTITY_KIND_ID.session,
					name: 'Session 1',
					slug: unique('session')
				})
				.returning();
			const [ledger] = await db
				.insert(entity)
				.values({
					universeId: u.id,
					kindId: SHIPPED_ENTITY_KIND_ID.faction,
					name: 'The Ashen Ledger',
					slug: unique('ledger'),
					body: FENCED_BODY
				})
				.returning();
			if (!session || !ledger) throw new Error('fixture setup failed');
			const [rev] = await db
				.insert(revision)
				.values({
					universeId: u.id,
					entityId: ledger.id,
					authorKind: 'human',
					name: ledger.name,
					body: FENCED_BODY
				})
				.returning();
			if (!rev) throw new Error('fixture setup failed');

			const spanStart = FENCED_BODY.indexOf(from);
			const spanEnd = FENCED_BODY.indexOf(to) + to.length;
			if (spanStart < 0 || spanEnd <= spanStart) throw new Error('fixture span is not in body');
			const row = await insertFact(db, {
				universeId: u.id,
				entityId: ledger.id,
				// The statement paraphrases whatever the span covers, which is why a
				// withheld excerpt has to take its statement with it.
				statement: FENCED_BODY.slice(spanStart, spanEnd),
				sourceRevisionId: rev.id,
				spanStart,
				spanEnd,
				authorKind: 'human'
			});
			if (!row) throw new Error('fixture setup failed');

			await revealEntityLive(db, {
				universeId: u.id,
				entityId: ledger.id,
				sessionEntityId: session.id
			});
			const refused = await revealClaimLive(db, {
				universeId: u.id,
				claimId: row.id,
				sessionEntityId: session.id
			}).then(
				() => false,
				(error: unknown) => {
					if (error instanceof ClaimSentenceHiddenError) return true;
					throw error;
				}
			);

			const result = await publicEntityBySlug(db, u.id, addressOf(ledger));
			if (result?.status !== 'full') throw new Error('expected a full entity');
			// A fenced sentence is refused at the reveal, so the GM is told, and only that one.
			expect(refused).toBe(result.facts.length === 0);
			return result;
		}

		it('serves a fact whose span is entirely outside every fence: the control', async () => {
			const result = await publicFactsForSpan('A merchant bank', 'lends at knife point.');
			expect(result.facts).toHaveLength(1);
			expect(result.facts[0]?.sourceExcerpt).toBe('A merchant bank that lends at knife point.');
		});

		it('withholds a fact whose span is wholly inside the secret fence', async () => {
			const result = await publicFactsForSpan('Aldric Vane is now', 'on its payroll.');
			expect(result.facts).toEqual([]);
			// Not the excerpt, not the statement, not the id. The assertion is on `facts` and
			// not on the whole result because `body` here is deliberately the raw markdown,
			// fences and all: `apps/web`'s own seam strips that, and `p/leak.test.ts` proves it.
			expect(JSON.stringify(result.facts)).not.toContain('Aldric Vane');
		});

		it('withholds a fact whose span straddles the opening marker', async () => {
			const result = await publicFactsForSpan('lends at knife point.', 'Aldric Vane is now');
			expect(result.facts).toEqual([]);
			expect(JSON.stringify(result.facts)).not.toContain(':::secret');
			expect(JSON.stringify(result.facts)).not.toContain('Aldric Vane');
		});

		it('withholds a fact whose span straddles the closing marker', async () => {
			const result = await publicFactsForSpan('on its payroll.', 'It keeps better records');
			expect(result.facts).toEqual([]);
			expect(JSON.stringify(result.facts)).not.toContain('payroll');
		});

		it('withholds a fact whose span contains a whole fence in the middle', async () => {
			const result = await publicFactsForSpan(
				'A merchant bank',
				'It keeps better records than the magistrate.'
			);
			expect(result.facts).toEqual([]);
			expect(JSON.stringify(result.facts)).not.toContain('Aldric Vane');
		});

		it('withholds a fact whose span is inside the gmnote fence, not only the secret one', async () => {
			const result = await publicFactsForSpan('Play this reveal', 'as her fault circling back.');
			expect(result.facts).toEqual([]);
			expect(JSON.stringify(result.facts)).not.toContain('circling back');
		});
	});

	describe('publicMediaAssetById (#254, #382)', () => {
		it('walks every gm_only transition: invisible while held back, visible once released, invisible again once held back', async () => {
			const { u, session, aldric } = await worldFixture();
			const [asset] = await db
				.insert(mediaAsset)
				.values({
					universeId: u.id,
					entityId: aldric.id,
					kind: 'image',
					path: '/media/publish-gate-portrait.png',
					mimeType: 'image/png',
					generated: true
				})
				.returning();
			if (!asset) throw new Error('fixture setup failed');
			await revealEntityLive(db, {
				pictures: true,
				universeId: u.id,
				entityId: aldric.id,
				sessionEntityId: session.id
			});
			await setMediaAssetGmOnly(db, asset.universeId, asset.id, true);

			expect(await publicMediaAssetById(db, u.id, asset.id)).toBeUndefined();

			await setMediaAssetGmOnly(db, asset.universeId, asset.id, false);
			expect(await publicMediaAssetById(db, u.id, asset.id)).toEqual({
				path: '/media/publish-gate-portrait.png',
				mimeType: 'image/png'
			});

			await setMediaAssetGmOnly(db, asset.universeId, asset.id, true);
			expect(await publicMediaAssetById(db, u.id, asset.id)).toBeUndefined();
		});

		it('stays invisible for a gm_only entity even once its own image is visible - entity visibility outranks the image (#382)', async () => {
			const { u, ledger } = await worldFixture();
			const [asset] = await db
				.insert(mediaAsset)
				.values({
					universeId: u.id,
					entityId: ledger.id,
					kind: 'image',
					path: '/media/gm-only-entity-portrait.png',
					mimeType: 'image/png',
					generated: true
				})
				.returning();
			if (!asset) throw new Error('fixture setup failed');

			expect(await publicMediaAssetById(db, u.id, asset.id)).toBeUndefined();
		});

		it('stays invisible for an image whose entity carries no confirmed revelation', async () => {
			const { u, aldric } = await worldFixture();
			// Deliberately no revealEntityLive call - aldric is revealable, but nothing at
			// the table has confirmed it yet.
			const [asset] = await db
				.insert(mediaAsset)
				.values({
					universeId: u.id,
					entityId: aldric.id,
					kind: 'image',
					path: '/media/unrevealed-portrait.png',
					mimeType: 'image/png',
					generated: true
				})
				.returning();
			if (!asset) throw new Error('fixture setup failed');

			expect(await publicMediaAssetById(db, u.id, asset.id)).toBeUndefined();
		});

		it('stays invisible for an unattached image, entity_id null and all - attaching is the accept, not a leg this query can skip (#382)', async () => {
			const { u } = await worldFixture();
			const [unattached] = await db
				.insert(mediaAsset)
				.values({
					universeId: u.id,
					kind: 'image',
					path: '/media/unattached-portrait.png',
					mimeType: 'image/png',
					generated: true
				})
				.returning();
			if (!unattached) throw new Error('fixture setup failed');
			expect(unattached.entityId).toBeNull();

			expect(await publicMediaAssetById(db, u.id, unattached.id)).toBeUndefined();
		});
	});
});
