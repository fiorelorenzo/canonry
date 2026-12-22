/**
 * Issue R11, round thirteen, reshaped by issue #530 (round eighteen): proof that the
 * GM's players page reads the real `revelation` log (kept per session, across every kind
 * it can carry), groups it by session server-side, and orders "still behind the screen"
 * (`listPublicEntities`) with what is connected to something already revealed first - not
 * a page that merely renders without throwing. Runs against the real handlers and a real
 * Postgres, same convention as `e/[slug]/cover-gate.test.ts`.
 */
import { randomUUID } from 'node:crypto';
import {
	closeDb,
	createDb,
	type Db,
	and,
	isNull,
	eq,
	revealClaimLive,
	revealEntityLive
} from '@canonry/db';
import {
	entity,
	relationType,
	revelation,
	revision,
	universe,
	universeMember,
	user,
	claim
} from '@canonry/db/schema';
import { isHttpError } from '@sveltejs/kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { actions, load } from './+page.server.js';
import { SHIPPED_ENTITY_KIND_ID } from '@canonry/db/schema';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
// Same convention as cover-gate.test.ts: the route's own `#lib/server/db.ts` singleton
// reads `$app/env/private` with no fallback, and it has to be set before the first
// `load` call rather than inside one.
process.env.DATABASE_URL ??= DATABASE_URL;

function unique(prefix: string): string {
	return `${prefix}-${randomUUID().slice(0, 8)}`;
}

async function statusOf(promise: Promise<unknown>): Promise<number> {
	try {
		await promise;
	} catch (err) {
		if (isHttpError(err)) return err.status;
		throw err;
	}
	throw new Error('expected the load to throw an HTTP error, but it returned data');
}

/** LOR-1233: a fact is a `statement` claim read from a span of a revision. */
async function insertFacts(
	conn: Db,
	rows: Array<{
		universeId: string;
		entityId: string;
		statement: string;
		sourceRevisionId: string;
		spanStart: number;
		spanEnd: number;
		authorKind: 'human' | 'ai_accepted';
	}>
) {
	const [statement] = await conn
		.select({ id: relationType.id })
		.from(relationType)
		.where(and(isNull(relationType.universeId), eq(relationType.key, 'statement')))
		.limit(1);
	if (!statement) throw new Error('the shipped statement predicate is missing');
	return conn
		.insert(claim)
		.values(
			rows.map((row) => ({
				universeId: row.universeId,
				subjectEntityId: row.entityId,
				predicateId: statement.id,
				objectLiteral: { value: row.statement },
				sourceKind: 'reading' as const,
				sourceRevisionId: row.sourceRevisionId,
				spanStart: row.spanStart,
				spanEnd: row.spanEnd,
				authorKind: row.authorKind
			}))
		)
		.returning({ id: claim.id });
}

describe('/w/[universe]/players (issue R11, round thirteen)', () => {
	let db: Db;
	let ownerId: string;
	let viewerId: string;
	let outsiderId: string;
	let universeSlug: string;

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 3 });

		const ownerKey = unique('players-owner');
		const viewerKey = unique('players-viewer');
		const outsiderKey = unique('players-outsider');
		const [owner, viewer, outsider] = await db
			.insert(user)
			.values([
				{ id: ownerKey, name: 'Players Owner', email: `${ownerKey}@example.test` },
				{ id: viewerKey, name: 'Players Viewer', email: `${viewerKey}@example.test` },
				{ id: outsiderKey, name: 'Players Outsider', email: `${outsiderKey}@example.test` }
			])
			.returning({ id: user.id });
		if (!owner || !viewer || !outsider) throw new Error('user insert did not return three rows');
		ownerId = owner.id;
		viewerId = viewer.id;
		outsiderId = outsider.id;

		const [uni] = await db
			.insert(universe)
			.values({
				ownerUserId: ownerId,
				name: 'Players Universe',
				slug: unique('players-universe'),
				kind: 'homebrew'
			})
			.returning({ id: universe.id, slug: universe.slug });
		if (!uni) throw new Error('universe insert did not return a row');
		universeSlug = uni.slug;

		// A viewer, not the outsider below: 'viewer' is a real member, who this route's
		// own doc comment says sees an identical read-only page - not the 404 a
		// non-member gets.
		await db
			.insert(universeMember)
			.values({ universeId: uni.id, userId: viewerId, role: 'viewer' });

		const [session, revealed, hidden, gmOnly, other] = await db
			.insert(entity)
			.values([
				{
					universeId: uni.id,
					kindId: SHIPPED_ENTITY_KIND_ID.session,
					name: 'The First Session',
					slug: unique('session'),
					body: 'The party met in the tavern.'
				},
				{
					universeId: uni.id,
					kindId: SHIPPED_ENTITY_KIND_ID.character,
					name: 'Aldric Revealed',
					slug: unique('revealed'),
					body: 'A face the party has met.'
				},
				{
					universeId: uni.id,
					kindId: SHIPPED_ENTITY_KIND_ID.place,
					name: 'The Unfound Vault',
					slug: unique('hidden'),
					body: 'Nobody has found this yet.'
				},
				{
					universeId: uni.id,
					kindId: SHIPPED_ENTITY_KIND_ID.faction,
					name: 'The Secret Cabal',
					slug: unique('gm-only'),
					body: 'The GM keeps this entirely to themself.',
					visibility: 'gm_only'
				},
				{
					universeId: uni.id,
					kindId: SHIPPED_ENTITY_KIND_ID.character,
					name: 'The Other Side',
					slug: unique('other'),
					body: 'The far end of a revealed relation.'
				}
			])
			.returning({ id: entity.id, name: entity.name });
		if (!session || !revealed || !hidden || !gmOnly || !other) {
			throw new Error('entity insert did not return five rows');
		}

		const [relType] = await db
			.insert(relationType)
			.values({
				universeId: uni.id,
				label: 'allies with',
				inverseLabel: 'allied by',
				cardinality: 'many_to_many',
				allowedFrom: ['character'],
				allowedTo: ['character']
			})
			.returning({ id: relationType.id });
		if (!relType) throw new Error('relation type insert did not return a row');

		const [rel] = await db
			.insert(claim)
			.values({
				universeId: uni.id,
				predicateId: relType.id,
				subjectEntityId: revealed.id,
				objectEntityId: other.id,
				sourceKind: 'gm',
				authorKind: 'human'
			})
			.returning({ id: claim.id });
		if (!rel) throw new Error('relation insert did not return a row');

		// Issue #492: a fact revelation names its own subject (`fact.entity_id`), not a
		// second entity - `revealed`'s here, so its row is expected to link the same
		// entry the entity row above does.
		const [factRevision] = await db
			.insert(revision)
			.values({
				universeId: uni.id,
				entityId: revealed.id,
				authorKind: 'human',
				name: 'Aldric Revealed',
				body: 'Aldric Revealed owes a debt neither side has mentioned aloud.'
			})
			.returning({ id: revision.id });
		if (!factRevision) throw new Error('revision insert did not return a row');

		const [factRow] = await insertFacts(db, [
			{
				universeId: uni.id,
				entityId: revealed.id,
				statement: 'Aldric Revealed owes a debt neither side has mentioned aloud.',
				sourceRevisionId: factRevision.id,
				spanStart: 0,
				spanEnd: 10,
				authorKind: 'human'
			}
		]);
		if (!factRow) throw new Error('fact insert did not return a row');

		await revealEntityLive(db, {
			universeId: uni.id,
			entityId: revealed.id,
			sessionEntityId: session.id
		});
		await revealClaimLive(db, {
			universeId: uni.id,
			claimId: rel.id,
			sessionEntityId: session.id
		});
		// Its sentence is not in the entry, which a reveal refuses: a record from before that rule.
		await db.insert(revelation).values({
			universeId: uni.id,
			kind: 'claim',
			claimId: factRow.id,
			sessionEntityId: session.id,
			confirmedAt: new Date()
		});
		// `other` and `hidden` stay revealable with no confirmed 'entity' revelation of
		// their own - both belong in "still behind the screen"; `gmOnly` must appear in
		// neither list, the same guard `listPublicEntities` already enforces.
	});

	afterAll(async () => {
		await closeDb(db);
	});

	async function loadAs(userId: string) {
		return load({
			params: { universe: universeSlug },
			locals: { user: { id: userId }, locale: 'en' }
		} as Parameters<typeof load>[0]);
	}

	it('shows a member the revealed log grouped by session, and what is still hidden', async () => {
		const data = (await loadAs(ownerId)) as {
			log: Array<{
				key: string;
				sessionName: string | null;
				items: Array<{
					kind: 'entity' | 'fact' | 'relation';
					label?: string;
					entity?: { slug: string; name: string; revealed: boolean };
					relationLabel?: string;
					from?: { slug: string; name: string; revealed: boolean };
					to?: { slug: string; name: string; revealed: boolean };
				}>;
			}>;
			hidden: Array<{ name: string; connected: boolean }>;
		};

		// Issue #530: every row this fixture confirmed landed in the one session it was
		// confirmed in, so the whole log is a single group rather than three.
		expect(data.log).toHaveLength(1);
		const group = data.log[0];
		expect(group.sessionName).toBe('The First Session');
		expect(group.items).toHaveLength(3);

		const entityRow = group.items.find((row) => row.kind === 'entity');
		const factLogRow = group.items.find((row) => row.kind === 'fact');
		const relationRow = group.items.find((row) => row.kind === 'relation');

		// #492: the entity row links the entry it names, and its own 'entity'
		// revelation is exactly what makes `statusBySlug` say 'full', so it also offers
		// the player's own view of it.
		expect(entityRow?.entity?.name).toBe('Aldric Revealed');
		expect(entityRow?.entity?.revealed).toBe(true);

		// A fact names its own subject (`fact.entity_id`), not a second entity - the
		// same one the entity row above names, so the same reveal status applies.
		expect(factLogRow?.label).toBe('Aldric Revealed owes a debt neither side has mentioned aloud.');
		expect(factLogRow?.entity?.name).toBe('Aldric Revealed');
		expect(factLogRow?.entity?.revealed).toBe(true);

		// A relation names both sides independently. `other` never got its own 'entity'
		// revelation, so it stays a gap on the players' wiki even though the relation
		// naming it is revealed - no player-view link for that half.
		expect(relationRow?.relationLabel).toBe('allies with');
		expect(relationRow?.from?.name).toBe('Aldric Revealed');
		expect(relationRow?.from?.revealed).toBe(true);
		expect(relationRow?.to?.name).toBe('The Other Side');
		expect(relationRow?.to?.revealed).toBe(false);

		const hiddenNames = data.hidden.map((row) => row.name);
		expect(hiddenNames).toContain('The Unfound Vault');
		expect(hiddenNames).toContain('The Other Side');
		expect(hiddenNames).not.toContain('Aldric Revealed');
		expect(hiddenNames).not.toContain('The Secret Cabal');
		// #537: a session entity is not something the party discovers by name, so it must
		// never appear beside a genuine gap even though it is `revealable` and has no
		// confirmed 'entity' revelation of its own here.
		expect(hiddenNames).not.toContain('The First Session');

		// Issue #530: `The Other Side` is one hop from `Aldric Revealed` (the confirmed
		// relation), so `pinnedNeighbors` marks it connected and it sorts before
		// `The Unfound Vault`, which touches nothing revealed.
		const other = data.hidden.find((row) => row.name === 'The Other Side');
		const vault = data.hidden.find((row) => row.name === 'The Unfound Vault');
		expect(other?.connected).toBe(true);
		expect(vault?.connected).toBe(false);
		expect(data.hidden.indexOf(other!)).toBeLessThan(data.hidden.indexOf(vault!));
	});

	// #537: `RevelationLogEntry` used to carry only a session's display name, so the
	// loader's own `groupBySession` merged two sessions that happened to share one. A
	// fresh universe here, not the shared fixture above, because this scenario is about
	// the shape of the grouping itself and must not perturb the other tests' expectations
	// of exactly one session group.
	it('#537: two sessions sharing a name produce two groups, not one merged by display string', async () => {
		const key = unique('rematch');
		const [owner] = await db
			.insert(user)
			.values({ id: key, name: 'Rematch Owner', email: `${key}@example.test` })
			.returning({ id: user.id });
		if (!owner) throw new Error('user insert did not return a row');

		const [uni] = await db
			.insert(universe)
			.values({
				ownerUserId: owner.id,
				name: 'Rematch Universe',
				slug: unique('rematch-universe'),
				kind: 'homebrew'
			})
			.returning({ id: universe.id, slug: universe.slug });
		if (!uni) throw new Error('universe insert did not return a row');

		const [sessionA, sessionB, subject] = await db
			.insert(entity)
			.values([
				{
					universeId: uni.id,
					kindId: SHIPPED_ENTITY_KIND_ID.session,
					name: 'Session 1',
					slug: unique('session-a')
				},
				{
					universeId: uni.id,
					kindId: SHIPPED_ENTITY_KIND_ID.session,
					name: 'Session 1',
					slug: unique('session-b')
				},
				{
					universeId: uni.id,
					kindId: SHIPPED_ENTITY_KIND_ID.character,
					name: 'A Face at the Table',
					slug: unique('face')
				}
			])
			.returning({ id: entity.id });
		if (!sessionA || !sessionB || !subject) {
			throw new Error('entity insert did not return three rows');
		}

		await db.insert(revelation).values([
			{
				universeId: uni.id,
				kind: 'entity',
				entityId: subject.id,
				sessionEntityId: sessionA.id,
				confirmedAt: new Date(Date.now() - 1000)
			},
			{
				universeId: uni.id,
				kind: 'entity',
				entityId: subject.id,
				sessionEntityId: sessionB.id,
				confirmedAt: new Date()
			}
		]);

		const data = (await load({
			params: { universe: uni.slug },
			locals: { user: { id: owner.id }, locale: 'en' }
		} as Parameters<typeof load>[0])) as {
			log: Array<{ key: string; sessionName: string | null }>;
		};

		expect(data.log).toHaveLength(2);
		expect(data.log[0].sessionName).toBe('Session 1');
		expect(data.log[1].sessionName).toBe('Session 1');
		expect(data.log[0].key).not.toBe(data.log[1].key);
	});

	it('shows a viewer the identical read-only page, not a 404', async () => {
		const data = (await loadAs(viewerId)) as {
			log: Array<{ items: unknown[] }>;
			hidden: unknown[];
		};
		expect(data.log).toHaveLength(1);
		expect(data.log[0].items).toHaveLength(3);
		expect(data.hidden.length).toBeGreaterThan(0);
	});

	it('lists an entry edited since its reveal, and reveals it again for the GM only (LOR-1583)', async () => {
		type Data = { older: Array<{ entityId: string; fingerprint: string }> };
		const older = async () => ((await loadAs(ownerId)) as Data).older;
		expect(await older()).toEqual([]);
		const [seen] = await db
			.select({ id: revelation.entityId })
			.from(revelation)
			.innerJoin(universe, eq(universe.id, revelation.universeId))
			.where(and(eq(universe.slug, universeSlug), eq(revelation.kind, 'entity')))
			.limit(1);
		await db
			.update(entity)
			.set({ body: 'Edited after the reveal.' })
			.where(eq(entity.id, seen!.id!));
		const [shown] = await older();
		expect(shown!.entityId).toBe(seen!.id);

		const post = async (userId: string, fingerprint: string) => {
			const form = new FormData();
			form.set('entityId', shown!.entityId);
			form.set('fingerprint', fingerprint);
			const event = {
				params: { universe: universeSlug },
				locals: { user: { id: userId }, locale: 'en' },
				request: new Request('http://test.invalid', { method: 'POST', body: form })
			} as unknown as Parameters<NonNullable<typeof actions.revealAgain>>[0];
			return actions.revealAgain!(event);
		};
		expect(await statusOf(post(viewerId, shown!.fingerprint) as Promise<unknown>)).toBe(403);
		expect(await post(ownerId, 'an older look')).toMatchObject({ status: 409 });
		expect(await older()).toHaveLength(1);
		expect(await post(ownerId, shown!.fingerprint)).toEqual({ revealAgain: 'revealed' });
		expect(await older()).toEqual([]);
	});

	it('keeps an entry to the GM and allows it again, for those who may write (LOR-1679)', async () => {
		const [seen] = await db
			.select({ id: entity.id, visibility: entity.visibility })
			.from(revelation)
			.innerJoin(universe, eq(universe.id, revelation.universeId))
			.innerJoin(entity, eq(entity.id, revelation.entityId))
			.where(and(eq(universe.slug, universeSlug), eq(revelation.kind, 'entity')))
			.limit(1);
		const post = async (userId: string, visibility: string) => {
			const form = new FormData();
			form.set('entityId', seen!.id);
			form.set('visibility', visibility);
			return actions.setVisibility!({
				params: { universe: universeSlug },
				locals: { user: { id: userId }, locale: 'en' },
				request: new Request('http://test.invalid', { method: 'POST', body: form })
			} as unknown as Parameters<NonNullable<typeof actions.setVisibility>>[0]);
		};
		const stored = async () =>
			(
				await db
					.select({ visibility: entity.visibility })
					.from(entity)
					.where(eq(entity.id, seen!.id))
			)[0]!.visibility;

		expect(await statusOf(post(viewerId, 'gm_only') as Promise<unknown>)).toBe(403);
		expect(await post(ownerId, 'everyone')).toMatchObject({ status: 400 });
		expect(await stored()).toBe('revealable');
		expect(await post(ownerId, 'gm_only')).toEqual({ visibility: 'gm_only' });
		expect(await stored()).toBe('gm_only');
		await post(ownerId, 'revealable');
		expect(await stored()).toBe('revealable');
	});

	it('refuses a non-member the same 404 as any other /w/ route', async () => {
		expect(await statusOf(loadAs(outsiderId))).toBe(404);
	});
});
