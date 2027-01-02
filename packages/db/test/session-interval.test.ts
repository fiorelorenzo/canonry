/**
 * LOR-1234: a session has an ordinal and a claim has an interval.
 *
 * Three things have to hold and each is proved against the database and not against a mock:
 * the numbering (given on creation to every writer, unique per universe, changed only where no
 * active claim would then mean something else), the interval (both ends inclusive, one active
 * claim per interval and source, written only against sessions the universe has), and the
 * reading (a claim that ended at session 5 is not current at session 6 on the players' wiki or
 * in table mode, and nothing is held against an interval when no session is known).
 */
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	claimsHoldingAt,
	closeDb,
	createEntityKind,
	declareSessionContext,
	endSessionContext,
	latestRevealedSession,
	pinnedNeighbors,
	publicEntityBySlug,
	relationsFor,
	revealClaimLive,
	revealEntityLive,
	runningTableSession,
	sessionsForUniverse,
	setClaimInterval,
	setSessionOrdinal,
	ClaimIntervalDuplicateError,
	ClaimIntervalInvalidError,
	ClaimIntervalSessionError,
	ClaimNotFoundError,
	SessionNotFoundError,
	SessionOrdinalClaimBoundsError,
	SessionOrdinalInvalidError,
	SessionOrdinalTakenError,
	type Db
} from '../src/index.js';
import { claim } from '../src/schema/claim.js';
import { claimHoldsAt, validateClaimInterval } from '../src/schema/claim-interval.js';
import { entity } from '../src/schema/entity.js';
import { SHIPPED_ENTITY_KIND_ID } from '../src/schema/entity-kind.js';
import { relationType } from '../src/schema/relation.js';
import { revision } from '../src/schema/revision.js';
import {
	expectConstraintViolation,
	insertFact,
	insertHomebrewUniverse,
	testDb,
	unique
} from './helpers.js';
import { addressOf } from './player-address.js';
import { playerAddress } from '@canonry/lang';

describe('claim intervals and session ordinals', () => {
	let db: Db;

	beforeAll(() => {
		db = testDb();
	});

	afterAll(async () => {
		await closeDb(db);
	});

	async function entityOf(
		universeId: string,
		kind: keyof typeof SHIPPED_ENTITY_KIND_ID | string,
		name: string,
		extra: Partial<typeof entity.$inferInsert> = {}
	) {
		const [row] = await db
			.insert(entity)
			.values({
				universeId,
				kindId:
					kind in SHIPPED_ENTITY_KIND_ID
						? SHIPPED_ENTITY_KIND_ID[kind as keyof typeof SHIPPED_ENTITY_KIND_ID]
						: kind,
				name,
				slug: unique(name.toLowerCase().replace(/ /g, '-')),
				...extra
			})
			.returning();
		if (!row) throw new Error('entity insert returned no row');
		return row;
	}

	async function memberOf() {
		const [row] = await db
			.select()
			.from(relationType)
			.where(and(eq(relationType.key, 'member_of'), eq(relationType.objectKind, 'entity')))
			.limit(1);
		if (!row) throw new Error('no shipped member_of predicate');
		return row;
	}

	/** A universe with `n` sessions (ordinals 1..n), a character, a faction and a place. */
	async function world(sessionCount: number) {
		const u = await insertHomebrewUniverse(db, { slug: unique('interval') });
		const sessions = [];
		for (let i = 1; i <= sessionCount; i += 1) {
			sessions.push(await entityOf(u.id, 'session', `Session ${i}`));
		}
		const aldric = await entityOf(u.id, 'character', 'Aldric');
		const watch = await entityOf(u.id, 'faction', 'The Watch');
		const predicate = await memberOf();
		const say = async (
			input: Partial<typeof claim.$inferInsert> = {},
			subject = aldric.id,
			object = watch.id
		) => {
			const [row] = await db
				.insert(claim)
				.values({
					universeId: u.id,
					predicateId: predicate.id,
					subjectEntityId: subject,
					objectEntityId: object,
					sourceKind: 'gm',
					authorKind: 'human',
					...input
				})
				.returning();
			if (!row) throw new Error('claim insert returned no row');
			return row;
		};
		return { u, sessions, aldric, watch, predicate, say };
	}

	describe('the ordinal a session gets', () => {
		it('is the next number in its universe for every writer, and a universe counts for itself', async () => {
			const a = await insertHomebrewUniverse(db, { slug: unique('ordinal-a') });
			const b = await insertHomebrewUniverse(db, { slug: unique('ordinal-b') });
			// One statement with three rows, which is how the fixture and the tests write them.
			const rows = await db
				.insert(entity)
				.values(
					['One', 'Two', 'Three'].map((name) => ({
						universeId: a.id,
						kindId: SHIPPED_ENTITY_KIND_ID.session,
						name,
						slug: unique(name)
					}))
				)
				.returning({ name: entity.name, ordinal: entity.sessionOrdinal });
			expect(rows.map((r) => `${r.name}:${r.ordinal}`)).toEqual(['One:1', 'Two:2', 'Three:3']);
			const other = await entityOf(b.id, 'session', 'Elsewhere');
			expect(other.sessionOrdinal).toBe(1);
		});

		it('is given to a session of the GM’s own kind, and to nothing else', async () => {
			const u = await insertHomebrewUniverse(db, { slug: unique('ordinal-kind') });
			const kind = await createEntityKind(db, u.id, { label: 'Recap', parentKey: 'session' });
			const recap = await entityOf(u.id, kind.id, 'The fall of the Watch');
			const character = await entityOf(u.id, 'character', 'Aldric');
			expect(recap.sessionOrdinal).toBe(1);
			expect(character.sessionOrdinal).toBeNull();
			// A character cannot be given one, whoever writes it.
			await expectConstraintViolation(
				db.update(entity).set({ sessionOrdinal: 7 }).where(eq(entity.id, character.id)),
				'entity_session_ordinal_only_sessions'
			);
		});

		it('is unique per universe and positive, in the database itself', async () => {
			const { sessions } = await world(2);
			await expectConstraintViolation(
				db.update(entity).set({ sessionOrdinal: 1 }).where(eq(entity.id, sessions[1]!.id)),
				'entity_universe_session_ordinal_key'
			);
			await expectConstraintViolation(
				db.update(entity).set({ sessionOrdinal: 0 }).where(eq(entity.id, sessions[1]!.id)),
				'entity_session_ordinal_positive'
			);
			await expectConstraintViolation(
				db.update(entity).set({ sessionOrdinal: null }).where(eq(entity.id, sessions[1]!.id)),
				'entity_session_ordinal_required'
			);
		});

		it('is never the number of a session a claim still ends at', async () => {
			const { u, sessions, say } = await world(3);
			const open = await say({ validTo: 3 });
			expect(open.validTo).toBe(3);
			await db.delete(entity).where(eq(entity.id, sessions[2]!.id));
			const next = await entityOf(u.id, 'session', 'Session 4');
			// 3 is gone as a session but is still where a claim ends: the new one is not 3.
			expect(next.sessionOrdinal).toBe(4);
		});

		it('is read in order for a universe', async () => {
			const { u, sessions } = await world(3);
			const rows = await sessionsForUniverse(db, u.id);
			expect(rows.map((r) => [r.id, r.ordinal])).toEqual(sessions.map((s, i) => [s.id, i + 1]));
		});
	});

	describe('a session whose own entry was read (LOR-1299)', () => {
		/** Sessions at 1, 6 and 10, and a claim read from the entry of the one at 6, from that
		 * session, as the reading pass writes it. */
		async function readWorld() {
			const w = await world(3);
			await setSessionOrdinal(db, { universeId: w.u.id, entityId: w.sessions[2]!.id, ordinal: 10 });
			await setSessionOrdinal(db, { universeId: w.u.id, entityId: w.sessions[1]!.id, ordinal: 6 });
			const readFrom = async (
				sessionId: string,
				extra: Partial<typeof claim.$inferInsert>,
				object = w.watch.id
			) => {
				const [saved] = await db
					.insert(revision)
					.values({
						universeId: w.u.id,
						entityId: sessionId,
						authorKind: 'human',
						name: 'Session',
						body: 'Aldric joined the Watch.'
					})
					.returning();
				return w.say(
					{
						sourceKind: 'reading',
						sourceRevisionId: saved!.id,
						spanStart: 0,
						spanEnd: 24,
						...extra
					},
					w.aldric.id,
					object
				);
			};
			const interval = async (id: string) => {
				const [row] = await db.select().from(claim).where(eq(claim.id, id));
				return [row!.validFrom, row!.validTo];
			};
			const move = (index: number, ordinal: number) =>
				setSessionOrdinal(db, {
					universeId: w.u.id,
					entityId: w.sessions[index]!.id,
					ordinal
				});
			return { ...w, readFrom, interval, move };
		}

		it('takes its own claims with it, and no `validTo` set elsewhere is crossed for it', async () => {
			const w = await readWorld();
			const read = await w.readFrom(w.sessions[1]!.id, { validFrom: 6, validTo: 10 });

			await w.move(1, 4);
			expect(await w.interval(read.id)).toEqual([4, 10]);

			// Past session 10, where the GM said it ends.
			const err = await w.move(1, 12).catch((e: unknown) => e);
			expect(err).toBeInstanceOf(SessionOrdinalClaimBoundsError);
			expect((err as SessionOrdinalClaimBoundsError).claims).toMatchObject([
				{ id: read.id, read: true, validFrom: null, validTo: 10 }
			]);
			expect(await w.interval(read.id), 'nothing moved').toEqual([4, 10]);
			expect((await sessionsForUniverse(db, w.u.id)).map((s) => s.ordinal)).toEqual([1, 4, 10]);
		});

		it('is moved past another read session, whose claims stay at their own number', async () => {
			const w = await readWorld();
			const [elsewhere] = await db
				.insert(entity)
				.values({
					universeId: w.u.id,
					kindId: SHIPPED_ENTITY_KIND_ID.faction,
					name: 'The Ledger',
					slug: unique('ledger')
				})
				.returning();
			const first = await w.readFrom(w.sessions[0]!.id, { validFrom: 1 }, elsewhere!.id);
			const second = await w.readFrom(w.sessions[1]!.id, { validFrom: 6 });

			await w.move(0, 8);
			expect(await w.interval(first.id)).toEqual([8, null]);
			expect(await w.interval(second.id)).toEqual([6, null]);
		});

		it('is still stopped by a bound somebody set, on a session’s claim or not', async () => {
			const w = await readWorld();
			await w.readFrom(w.sessions[1]!.id, { validFrom: 6 });
			const stated = await w.say({ validFrom: 8 });
			const err = await w.move(1, 9).catch((e: unknown) => e);
			expect((err as SessionOrdinalClaimBoundsError).claims.map((c) => c.id)).toEqual([stated.id]);
		});
	});

	describe('changing an ordinal (B20)', () => {
		it('refuses a number another session has, and says whose', async () => {
			const { u, sessions } = await world(3);
			const err = await setSessionOrdinal(db, {
				universeId: u.id,
				entityId: sessions[0]!.id,
				ordinal: 3
			}).catch((e: unknown) => e);
			expect(err).toBeInstanceOf(SessionOrdinalTakenError);
			expect((err as SessionOrdinalTakenError).heldBy.id).toBe(sessions[2]!.id);
			expect(
				(await sessionsForUniverse(db, u.id)).map((s) => s.ordinal),
				'nothing moved'
			).toEqual([1, 2, 3]);
		});

		it('moves a session to a free number where no claim looks', async () => {
			const { u, sessions, say } = await world(3);
			// A claim whose interval is inside 1..2 does not look at 3 or beyond.
			await say({ validFrom: 1, validTo: 2 });
			const moved = await setSessionOrdinal(db, {
				universeId: u.id,
				entityId: sessions[2]!.id,
				ordinal: 9
			});
			expect(moved.ordinal).toBe(9);
			expect((await sessionsForUniverse(db, u.id)).map((s) => s.ordinal)).toEqual([1, 2, 9]);
			// And the number it already has is no change.
			expect(
				(await setSessionOrdinal(db, { universeId: u.id, entityId: sessions[2]!.id, ordinal: 9 }))
					.ordinal
			).toBe(9);
		});

		it('refuses to take a session across a number an active claim ends at, and carries nothing along', async () => {
			const { u, sessions, say } = await world(5);
			const ended = await say({ validTo: 4 });
			// 5 to 9 crosses nothing: the claim ends at 4.
			await setSessionOrdinal(db, { universeId: u.id, entityId: sessions[4]!.id, ordinal: 9 });
			// 2 to 6 crosses 4: the claim would then hold at a different set of sessions.
			const err = await setSessionOrdinal(db, {
				universeId: u.id,
				entityId: sessions[1]!.id,
				ordinal: 6
			}).catch((e: unknown) => e);
			expect(err).toBeInstanceOf(SessionOrdinalClaimBoundsError);
			expect((err as SessionOrdinalClaimBoundsError).claimCount).toBe(1);
			// It says which claim, in the words the GM reads it in, so there is a way out.
			expect((err as SessionOrdinalClaimBoundsError).claims).toEqual([
				{
					id: ended.id,
					predicateKey: 'member_of',
					predicateLabel: expect.any(String),
					subject: { slug: expect.any(String), name: 'Aldric' },
					object: { slug: expect.any(String), name: 'The Watch' },
					text: null,
					read: false,
					validFrom: null,
					validTo: 4,
					validLabel: null
				}
			]);
			// Landing exactly on a bound is crossing it too, and so is leaving from one.
			await expect(
				setSessionOrdinal(db, { universeId: u.id, entityId: sessions[1]!.id, ordinal: 4 })
			).rejects.toBeInstanceOf(SessionOrdinalTakenError);
			await expect(
				setSessionOrdinal(db, { universeId: u.id, entityId: sessions[3]!.id, ordinal: 7 })
			).rejects.toBeInstanceOf(SessionOrdinalClaimBoundsError);
			expect((await sessionsForUniverse(db, u.id)).map((s) => s.ordinal)).toEqual([1, 2, 3, 4, 9]);
			const [still] = await db.select().from(claim).where(eq(claim.id, ended.id));
			expect(still!.validTo).toBe(4);

			// A claim nobody holds any more does not stand in the way.
			await db.update(claim).set({ status: 'retracted' }).where(eq(claim.id, ended.id));
			await setSessionOrdinal(db, { universeId: u.id, entityId: sessions[1]!.id, ordinal: 6 });
			expect((await sessionsForUniverse(db, u.id)).map((s) => s.ordinal)).toEqual([1, 3, 4, 6, 9]);
		});

		it('refuses what is not an ordinal and what is not a session of the universe', async () => {
			const { u, sessions, aldric } = await world(2);
			for (const bad of [0, -1, 1.5, Number.NaN, 2 ** 31]) {
				await expect(
					setSessionOrdinal(db, { universeId: u.id, entityId: sessions[0]!.id, ordinal: bad })
				).rejects.toBeInstanceOf(SessionOrdinalInvalidError);
			}
			await expect(
				setSessionOrdinal(db, { universeId: u.id, entityId: aldric.id, ordinal: 5 })
			).rejects.toBeInstanceOf(SessionNotFoundError);
			const other = await world(1);
			await expect(
				setSessionOrdinal(db, { universeId: u.id, entityId: other.sessions[0]!.id, ordinal: 5 })
			).rejects.toBeInstanceOf(SessionNotFoundError);
		});

		it('serialises two moves into one free number: one wins, the other is told', async () => {
			const { u, sessions } = await world(2);
			const results = await Promise.allSettled([
				setSessionOrdinal(db, { universeId: u.id, entityId: sessions[0]!.id, ordinal: 7 }),
				setSessionOrdinal(db, { universeId: u.id, entityId: sessions[1]!.id, ordinal: 7 })
			]);
			expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
			const rejected = results.find((r) => r.status === 'rejected');
			expect(rejected && rejected.status === 'rejected' && rejected.reason).toBeInstanceOf(
				SessionOrdinalTakenError
			);
			const rows = await sessionsForUniverse(db, u.id);
			expect(new Set(rows.map((r) => r.ordinal)).size).toBe(2);
		});
	});

	describe('two sessions trading places (LOR-2287)', () => {
		const order = async (universeId: string) =>
			(await sessionsForUniverse(db, universeId)).map((row) => row.name);

		it('swaps with a taken number when asked, and stays refused where a claim stands', async () => {
			const { u, sessions, say } = await world(3);
			const [one, two, three] = sessions;
			// A bound past both: no part of the swap, and the detour through a free number crosses it.
			await say({ validTo: 3 });
			await setSessionOrdinal(db, {
				universeId: u.id,
				entityId: one!.id,
				ordinal: 2,
				swap: true
			});
			expect(await order(u.id)).toEqual(['Session 2', 'Session 1', 'Session 3']);

			await expect(
				setSessionOrdinal(db, {
					universeId: u.id,
					entityId: two!.id,
					ordinal: three!.sessionOrdinal!,
					swap: true
				})
			).rejects.toBeInstanceOf(SessionOrdinalClaimBoundsError);
			expect(await order(u.id)).toEqual(['Session 2', 'Session 1', 'Session 3']);
		});
	});

	describe('the interval of a claim', () => {
		it('holds at both of its ends and nowhere outside, and the SQL says what the function says', async () => {
			const { u, predicate, watch } = await world(1);
			const intervals: Array<[number | null, number | null]> = [
				[null, null],
				[3, null],
				[null, 5],
				[3, 5],
				[4, 4]
			];
			for (const [index, [validFrom, validTo]] of intervals.entries()) {
				const member = await entityOf(u.id, 'character', `Member ${index}`);
				await db.insert(claim).values({
					universeId: u.id,
					predicateId: predicate.id,
					subjectEntityId: member.id,
					objectEntityId: watch.id,
					sourceKind: 'gm',
					authorKind: 'human',
					validFrom,
					validTo
				});
			}
			for (const session of [1, 2, 3, 4, 5, 6, 7]) {
				const inSql = (await claimsHoldingAt(db, u.id, session)).map((c) => [
					c.validFrom,
					c.validTo
				]);
				const inCode = intervals.filter(([validFrom, validTo]) =>
					claimHoldsAt({ validFrom, validTo }, session)
				);
				expect(inSql, `at session ${session}`).toEqual(inCode);
			}
			expect(claimHoldsAt({ validFrom: 3, validTo: 5 }, 5)).toBe(true);
			expect(claimHoldsAt({ validFrom: 3, validTo: 5 }, 6)).toBe(false);
			expect(claimHoldsAt({ validFrom: 3, validTo: 5 }, null)).toBe(true);
		});

		it('is held to the same rules by the form and by the database', async () => {
			const { say } = await world(1);
			const refused: Array<[number | null, number | null, string]> = [
				[0, null, 'claim_valid_from_positive'],
				[null, 0, 'claim_valid_to_positive'],
				[5, 4, 'claim_interval_ordered']
			];
			for (const [validFrom, validTo, constraint] of refused) {
				expect(validateClaimInterval({ validFrom, validTo }).length).toBeGreaterThan(0);
				await expectConstraintViolation(say({ validFrom, validTo }), constraint);
			}
			expect(validateClaimInterval({ validFrom: 4, validTo: 4 })).toEqual([]);
			expect(validateClaimInterval({ validFrom: 1.5, validTo: null })).toEqual(['fromNotOrdinal']);
			expect(
				validateClaimInterval({ validFrom: null, validTo: null, validLabel: 'x'.repeat(201) })
			).toEqual(['labelTooLong']);
		});

		it('keeps one active claim per source and interval, and lets a relationship hold twice', async () => {
			const { say } = await world(9);
			await say({ validTo: 5 });
			await say({ validFrom: 8 });
			// The same words over the same interval, from the same source, are one claim.
			await expectConstraintViolation(say({ validTo: 5 }), 'claim_entity_active_key');
			// Another source says it over the same interval: two rows, said in two places.
			await say({ validTo: 5, sourceKind: 'proposal', authorKind: 'ai_accepted' });
			// And two open-ended claims of one source are still one.
			await say();
			await expectConstraintViolation(say(), 'claim_entity_active_key');
		});

		it('also keeps one active value per source, span and interval', async () => {
			const { u, aldric } = await world(2);
			const [rev] = await db
				.insert(revision)
				.values({
					entityId: aldric.id,
					universeId: u.id,
					name: 'Aldric',
					body: 'He is tired.',
					authorKind: 'human'
				})
				.returning();
			const fact = (validTo: number | null) =>
				insertFact(db, {
					universeId: u.id,
					entityId: aldric.id,
					statement: 'He is tired.',
					sourceRevisionId: rev!.id,
					spanStart: 0,
					spanEnd: 12,
					authorKind: 'human',
					validTo
				});
			await fact(1);
			await expectConstraintViolation(fact(1), 'claim_literal_active_key');
			// The same sentence held over another interval is a different claim.
			await fact(null);
			await expect(fact(2)).resolves.toBeDefined();
		});

		it('is set on all the claims of one relationship together, against sessions that exist', async () => {
			const { u, sessions, say, aldric } = await world(6);
			const a = await say({ sourceKind: 'gm' });
			const b = await say({ sourceKind: 'proposal', authorKind: 'ai_accepted' });
			await setClaimInterval(db, {
				universeId: u.id,
				claimIds: [a.id, b.id],
				interval: { validFrom: 2, validTo: 5, validLabel: '  the third winter  ' }
			});
			const rows = await db.select().from(claim).where(eq(claim.subjectEntityId, aldric.id));
			expect(rows.map((r) => [r.validFrom, r.validTo, r.validLabel])).toEqual([
				[2, 5, 'the third winter'],
				[2, 5, 'the third winter']
			]);

			await expect(
				setClaimInterval(db, {
					universeId: u.id,
					claimIds: [a.id],
					interval: { validFrom: 5, validTo: 2, validLabel: null }
				})
			).rejects.toBeInstanceOf(ClaimIntervalInvalidError);
			await expect(
				setClaimInterval(db, {
					universeId: u.id,
					claimIds: [a.id],
					interval: { validFrom: null, validTo: 12, validLabel: null }
				})
			).rejects.toBeInstanceOf(ClaimIntervalSessionError);
			await expect(
				setClaimInterval(db, {
					universeId: u.id,
					claimIds: [a.id, '00000000-0000-4000-8000-000000000000'],
					interval: { validFrom: 1, validTo: null, validLabel: null }
				})
			).rejects.toBeInstanceOf(ClaimNotFoundError);
			// A claim of another universe is not this universe's to change.
			const foreign = await world(2);
			const theirs = await foreign.say();
			await expect(
				setClaimInterval(db, {
					universeId: u.id,
					claimIds: [theirs.id],
					interval: { validFrom: 1, validTo: null, validLabel: null }
				})
			).rejects.toBeInstanceOf(ClaimNotFoundError);
			expect(sessions).toHaveLength(6);

			// Nothing was half-applied by the refusals: the pair is as it was.
			const after = await db.select().from(claim).where(eq(claim.subjectEntityId, aldric.id));
			expect(after.every((r) => r.validFrom === 2 && r.validTo === 5)).toBe(true);

			// Giving the proposal's claim the interval of an existing same-source claim is refused
			// whole, and says so.
			const c = await say({ sourceKind: 'gm', validFrom: 3 });
			await expect(
				setClaimInterval(db, {
					universeId: u.id,
					claimIds: [c.id],
					interval: { validFrom: 2, validTo: 5, validLabel: null }
				})
			).rejects.toBeInstanceOf(ClaimIntervalDuplicateError);
			const [unchanged] = await db.select().from(claim).where(eq(claim.id, c.id));
			expect(unchanged!.validFrom).toBe(3);
		});

		it('groups the GM’s relations by interval and says which claims are behind each', async () => {
			const { say, aldric, watch } = await world(9);
			const first = await say({ validTo: 5 });
			const second = await say({ validTo: 5, sourceKind: 'proposal', authorKind: 'ai_accepted' });
			const again = await say({ validFrom: 8 });
			const rows = await relationsFor(db, aldric.id, 'en');
			expect(rows).toHaveLength(2);
			expect(rows[0]).toMatchObject({ validFrom: null, validTo: 5, other: { id: watch.id } });
			expect(new Set(rows[0]!.claimIds)).toEqual(new Set([first.id, second.id]));
			expect(rows[1]).toMatchObject({ validFrom: 8, validTo: null, claimIds: [again.id] });
		});
	});

	describe('which session is the current one', () => {
		it('is, for the players, the latest session something was confirmed in', async () => {
			const { u, sessions, aldric } = await world(4);
			expect(await latestRevealedSession(db, u.id)).toBeNull();
			await revealEntityLive(db, {
				universeId: u.id,
				entityId: aldric.id,
				sessionEntityId: sessions[1]!.id
			});
			expect(await latestRevealedSession(db, u.id)).toBe(2);
			// The latest, not the last written: a later write in an earlier session moves nothing.
			await revealEntityLive(db, {
				universeId: u.id,
				entityId: sessions[3]!.id,
				sessionEntityId: sessions[3]!.id
			});
			expect(await latestRevealedSession(db, u.id)).toBe(4);
		});

		it('is, for the table, the session the running context names', async () => {
			const { u, sessions } = await world(3);
			expect(await runningTableSession(db, u.id)).toBeNull();
			await declareSessionContext(db, { universeId: u.id, sessionEntityId: sessions[1]!.id });
			expect(await runningTableSession(db, u.id)).toBe(2);
			await declareSessionContext(db, { universeId: u.id, placeEntityId: null });
			expect(await runningTableSession(db, u.id), 'a declaration with no session').toBeNull();
			await declareSessionContext(db, { universeId: u.id, sessionEntityId: sessions[2]!.id });
			await endSessionContext(db, u.id);
			expect(await runningTableSession(db, u.id), 'between sessions').toBeNull();
		});
	});

	describe('what the players read (B22, B23)', () => {
		async function revealedWorld() {
			const w = await world(7);
			const [session1, , , , session5, session6] = w.sessions;
			for (const e of [w.aldric, w.watch]) {
				await revealEntityLive(db, {
					universeId: w.u.id,
					entityId: e.id,
					sessionEntityId: session1!.id
				});
			}
			const ended = await w.say({ validTo: 5 });
			await revealClaimLive(db, {
				universeId: w.u.id,
				claimId: ended.id,
				sessionEntityId: session1!.id
			});
			return { ...w, ended, session5: session5!, session6: session6! };
		}

		it('shows a claim at the session it ends at and not at the next', async () => {
			const w = await revealedWorld();
			const relations = async () => {
				const page = await publicEntityBySlug(db, w.u.id, addressOf(w.aldric), 'en');
				if (page?.status !== 'full') throw new Error('aldric is revealed');
				return page.relations.map((r) => r.other.slug);
			};
			// Nothing but session 1 is revealed: the claim ends at 5, so it is current.
			expect(await relations()).toEqual([playerAddress(w.watch.name, w.watch.id)]);
			// The table reveals something in session 5: still current, the end is inclusive.
			await revealEntityLive(db, {
				universeId: w.u.id,
				entityId: w.watch.id,
				sessionEntityId: w.session5.id
			});
			expect(await latestRevealedSession(db, w.u.id)).toBe(5);
			expect(await relations()).toEqual([playerAddress(w.watch.name, w.watch.id)]);
			// Session 6 is played and something is revealed in it: the claim is not shown at all.
			await revealEntityLive(db, {
				universeId: w.u.id,
				entityId: w.watch.id,
				sessionEntityId: w.session6.id
			});
			expect(await latestRevealedSession(db, w.u.id)).toBe(6);
			expect(await relations()).toEqual([]);
			// The GM's own view of the relationship is unchanged: it ended at 5, and says so.
			const gm = await relationsFor(db, w.aldric.id, 'en');
			expect(gm).toHaveLength(1);
			expect(gm[0]).toMatchObject({ validTo: 5 });
		});

		it('does not show a claim that has not begun, and holds a value to its interval too', async () => {
			const w = await revealedWorld();
			const future = await w.say({ validFrom: 7 }, w.aldric.id, w.watch.id);
			await revealClaimLive(db, {
				universeId: w.u.id,
				claimId: future.id,
				sessionEntityId: w.sessions[0]!.id
			});
			await db
				.update(entity)
				.set({ body: 'Aldric leads the watch.' })
				.where(eq(entity.id, w.aldric.id));
			const [rev] = await db
				.insert(revision)
				.values({
					entityId: w.aldric.id,
					universeId: w.u.id,
					name: 'Aldric',
					body: 'Aldric leads the watch.',
					authorKind: 'human'
				})
				.returning();
			const fact = await insertFact(db, {
				universeId: w.u.id,
				entityId: w.aldric.id,
				statement: 'Aldric leads the watch.',
				sourceRevisionId: rev!.id,
				spanStart: 0,
				spanEnd: 23,
				authorKind: 'human'
			});
			await db.update(claim).set({ validTo: 2 }).where(eq(claim.id, fact.id));
			await revealClaimLive(db, {
				universeId: w.u.id,
				claimId: fact.id,
				sessionEntityId: w.sessions[0]!.id
			});
			const read = async () => {
				const page = await publicEntityBySlug(db, w.u.id, addressOf(w.aldric), 'en');
				if (page?.status !== 'full') throw new Error('aldric is revealed');
				return { relations: page.relations.length, facts: page.facts.length };
			};
			// Session 1 is the latest revealed: the ended-at-5 claim and the fact that ends at 2
			// both hold, and the one that starts at 7 does not yet.
			expect(await read()).toEqual({ relations: 1, facts: 1 });
			await revealEntityLive(db, {
				universeId: w.u.id,
				entityId: w.watch.id,
				sessionEntityId: w.sessions[2]!.id
			});
			// Session 3: the fact has ended and is gone, the relationship still holds.
			expect(await read()).toEqual({ relations: 1, facts: 0 });
			await revealEntityLive(db, {
				universeId: w.u.id,
				entityId: w.watch.id,
				sessionEntityId: w.sessions[6]!.id
			});
			// Session 7: the early one ended at 5, the late one began.
			expect(await read()).toEqual({ relations: 1, facts: 0 });
		});

		it('applies no interval when nothing was revealed in a session', async () => {
			const w = await world(3);
			const ended = await w.say({ validTo: 1 });
			// Revealed with no session to attribute it to.
			for (const e of [w.aldric, w.watch]) {
				await revealEntityLive(db, { universeId: w.u.id, entityId: e.id });
			}
			await revealClaimLive(db, { universeId: w.u.id, claimId: ended.id });
			expect(await latestRevealedSession(db, w.u.id)).toBeNull();
			const page = await publicEntityBySlug(db, w.u.id, addressOf(w.aldric), 'en');
			if (page?.status !== 'full') throw new Error('aldric is revealed');
			expect(page.relations).toHaveLength(1);
		});
	});

	describe('what table mode pins', () => {
		it('walks the claims that hold at the running session and every active claim without one', async () => {
			const w = await world(6);
			const tavern = await entityOf(w.u.id, 'place', 'The Gilded Rat');
			const [located] = await db
				.select()
				.from(relationType)
				.where(and(eq(relationType.key, 'located_in'), eq(relationType.objectKind, 'entity')))
				.limit(1);
			// Aldric was in the tavern until session 5.
			await db.insert(claim).values({
				universeId: w.u.id,
				predicateId: located!.id,
				subjectEntityId: w.aldric.id,
				objectEntityId: tavern.id,
				sourceKind: 'gm',
				authorKind: 'human',
				validTo: 5
			});
			const pinned = async (atSession: number | null) =>
				(await pinnedNeighbors(db, tavern.id, { atSession })).map((p) => p.entity.id);
			expect(await pinned(null)).toEqual([w.aldric.id]);
			expect(await pinned(5)).toEqual([w.aldric.id]);
			expect(await pinned(6)).toEqual([]);
			expect(await pinned(1)).toEqual([w.aldric.id]);
		});
	});
});
