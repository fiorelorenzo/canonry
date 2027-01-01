/**
 * LOR-1583, SPEC.md §10: the players read the version of an entry they were last revealed. Every
 * case here changes the world after a reveal and reads the players' wiki again.
 */
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	acceptProposal,
	applyReading,
	closeDb,
	createDb,
	publicEntityBySlug,
	publicMediaAssetById,
	publicSessionDiary,
	readingTarget,
	revealAgain,
	revealClaimLive,
	revealedDrift,
	revealEntityLive,
	saveEntityBody,
	setLinkMark,
	setMediaAssetGmOnly,
	setSessionOrdinal,
	undoAcceptedProposal,
	ClaimSentenceHiddenError,
	EntryNamesChangedError,
	namesHeldBack,
	type Db,
	type PublicDiarySession,
	type PublicFullEntity
} from '../src/index.js';
import { noteClaimSuccessor } from '../src/queries/revealed.js';
import { claim } from '../src/schema/claim.js';
import { entity } from '../src/schema/entity.js';
import { SHIPPED_ENTITY_KIND_ID } from '../src/schema/entity-kind.js';
import { mediaAsset } from '../src/schema/media.js';
import { revealedEntry } from '../src/schema/players.js';
import { proposal } from '../src/schema/proposal.js';
import { relationType } from '../src/schema/relation.js';
import { revision } from '../src/schema/revision.js';
import { TEST_DATABASE_URL } from './env.js';
import { insertFact, insertHomebrewUniverse, insertUser, testDb, unique } from './helpers.js';
import { addressOf } from './player-address.js';
import { playerAddress } from '@canonry/lang';

const FIRST =
	'Aldric was dismissed from the watch. He drinks at [[The Gilded Rat]] near [[The Cellar]].';
const SECOND =
	'Aldric was promoted in the watch. He drinks at [[The Black Swan]] near [[The Cellar]].';

describe('what players keep reading after a reveal (LOR-1583)', () => {
	let db: Db;
	let authorId: string;

	beforeAll(async () => {
		db = testDb();
		authorId = (await insertUser(db)).id;
	});

	afterAll(async () => {
		await closeDb(db);
	});

	async function make(
		universeId: string,
		kind: keyof typeof SHIPPED_ENTITY_KIND_ID,
		name: string,
		body = ''
	) {
		const [row] = await db
			.insert(entity)
			.values({ universeId, kindId: SHIPPED_ENTITY_KIND_ID[kind], name, slug: unique('e'), body })
			.returning();
		return row!;
	}

	async function predicate(key: string) {
		const [row] = await db
			.select()
			.from(relationType)
			.where(and(eq(relationType.key, key), isNull(relationType.universeId)));
		return row!;
	}

	async function save(row: typeof entity.$inferSelect, body: string) {
		const [current] = await db.select().from(entity).where(eq(entity.id, row.id));
		await saveEntityBody(db, {
			universeId: row.universeId,
			entityId: row.id,
			entityName: current!.name,
			entityAliases: current!.aliases,
			authorUserId: authorId,
			body,
			current: current!
		});
	}

	/** Reads `body`'s sentences as a model would: what it says of status and of where he drinks. */
	async function read(
		aldric: typeof entity.$inferSelect,
		status: string,
		place: typeof entity.$inferSelect
	) {
		const target = (await readingTarget(db, aldric.id))!;
		const [first, second] = target.own;
		const outcome = await applyReading(db, {
			target,
			locale: 'en',
			result: {
				sentenceStarts: target.own.map((span) => span.start),
				claims: [
					{
						sentenceStart: first!.start,
						subjectEntityId: aldric.id,
						predicateId: (await predicate('status')).id,
						objectEntityId: null,
						objectLiteral: { value: status }
					},
					{
						sentenceStart: second!.start,
						subjectEntityId: aldric.id,
						predicateId: (await predicate('located_in')).id,
						objectEntityId: place.id,
						objectLiteral: null
					}
				],
				drafts: [],
				unresolved: [],
				model: null
			}
		});
		expect(outcome.status).toBe('applied');
	}

	type Row = typeof entity.$inferSelect;
	interface World {
		u: { id: string };
		session: Row;
		aldric: Row;
		rat: Row;
		cellar: Row;
		swan: Row;
		claims: (typeof claim.$inferSelect)[];
	}

	/** Aldric, his text read into a fact and a relation, everything revealed in session 1 but the
	 * cellar and the swan. */
	async function world(): Promise<World> {
		const u = await insertHomebrewUniverse(db);
		const session = await make(u.id, 'session', 'Session 1', 'They met the captain.');
		const aldric = await make(u.id, 'character', 'Aldric');
		const rat = await make(u.id, 'place', 'The Gilded Rat', 'An inn.');
		const cellar = await make(u.id, 'place', 'The Cellar', 'Below.');
		const swan = await make(u.id, 'place', 'The Black Swan', 'A tavern.');
		await save(aldric, FIRST);
		await read(aldric, 'dismissed', rat);
		const claims = await db
			.select()
			.from(claim)
			.where(and(eq(claim.universeId, u.id), eq(claim.status, 'active')));
		const reveal = { universeId: u.id, sessionEntityId: session.id };
		await revealEntityLive(db, { ...reveal, entityId: aldric.id });
		await revealEntityLive(db, { ...reveal, entityId: rat.id });
		for (const row of claims) await revealClaimLive(db, { ...reveal, claimId: row.id });
		return { u, session, aldric, rat, cellar, swan, claims };
	}

	async function page(w: World, row: { slug: string }): Promise<PublicFullEntity> {
		const found = await publicEntityBySlug(db, w.u.id, addressOf(row));
		if (found?.status !== 'full') throw new Error(`${row.slug} is not a full page`);
		return found;
	}

	/** Everything the players can read of the world. */
	async function playersRead(
		w: World
	): Promise<{ aldric: PublicFullEntity; diary: PublicDiarySession[] }> {
		return {
			aldric: await page(w, w.aldric),
			diary: await publicSessionDiary(db, w.u.id)
		};
	}

	const drift = async (w: { u: { id: string }; aldric?: { id: string } }, row = w.aldric!) =>
		(await revealedDrift(db, w.u.id, row.id))[0];

	async function revealNew(w: { u: { id: string }; aldric?: { id: string } }, row = w.aldric!) {
		const shown = await drift(w, row);
		return revealAgain(db, {
			universeId: w.u.id,
			entityId: row.id,
			fingerprint: shown!.fingerprint
		});
	}

	it('holds an edited text, relation and fact until the entry is revealed again', async () => {
		const w = await world();
		const before = await playersRead(w);
		expect(before.aldric.facts.map((f) => f.statement)).toEqual(['dismissed']);
		expect(before.aldric.relations.map((r) => r.other.name)).toEqual(['The Gilded Rat']);
		expect(await drift(w)).toBeUndefined();

		await save(w.aldric, SECOND);
		await read(w.aldric, 'promoted', w.swan);

		expect(await playersRead(w)).toEqual(before);
		const shown = (await drift(w))!;
		expect(shown.before.text).toBe(FIRST);
		expect(shown.after.text).toBe(SECOND);
		expect([shown.before.facts, shown.after.facts]).toMatchObject([
			[{ value: 'dismissed' }],
			[{ value: 'promoted' }]
		]);
		expect(shown.after.relations.map((r) => r.otherName)).toEqual(['The Black Swan']);

		expect(await revealNew(w)).toBe('revealed');

		const after = await playersRead(w);
		expect(after.aldric.body).toBe(SECOND);
		expect(after.aldric.facts.map((f) => f.statement)).toEqual(['promoted']);
		expect(after.aldric.relations.map((r) => r.other.name)).toEqual(['The Black Swan']);
		// What was learned in session 1 is still learned there, in its new words.
		expect(after.diary[0]!.revelations.map((r) => r.kind).sort()).toEqual([
			'entity',
			'entity',
			'fact',
			'relation'
		]);
		expect(await drift(w)).toBeUndefined();
	});

	// LOR-1895: "Only you" set after the reveal, as a GM-only entry can be.
	it('takes a link the GM keeps off the players’ page and diary, and gives it back', async () => {
		const w = await world();
		const before = await playersRead(w);
		const link = w.claims.find((row) => row.objectEntityId === w.rat.id)!;
		const mark = (onlyYou: boolean) =>
			setLinkMark(db, {
				universeId: w.u.id,
				entityId: w.aldric.id,
				claimIds: [link.id],
				onlyYou
			});

		await mark(true);

		const now = await playersRead(w);
		expect(now.aldric.relations).toEqual([]);
		expect(now.aldric.facts.map((f) => f.statement)).toEqual(['dismissed']);
		expect(now.diary[0]!.revelations.map((r) => r.kind).sort()).toEqual([
			'entity',
			'entity',
			'fact'
		]);

		await mark(false);
		expect(await playersRead(w)).toEqual(before);
	});

	it('gives the players back what an undone "Only you" accept took', async () => {
		const w = await world();
		const before = await playersRead(w);
		const [filed] = await db
			.insert(proposal)
			.values({
				universeId: w.u.id,
				trigger: 'manual',
				kind: 'relation',
				targetEntityId: w.aldric.id,
				relationTypeId: (await predicate('located_in')).id,
				relatedEntityId: w.rat.id,
				patch: {},
				evidence: []
			})
			.returning();
		await acceptProposal(db, { proposalId: filed!.id, onlyYou: true });
		expect((await playersRead(w)).aldric.relations).toEqual([]);

		await undoAcceptedProposal(db, { universeId: w.u.id, proposalId: filed!.id });

		expect(await playersRead(w)).toEqual(before);
		const marks = await db
			.select({ gmOnly: claim.gmOnly })
			.from(claim)
			.where(eq(claim.universeId, w.u.id));
		expect(marks.every((row) => row.gmOnly === false)).toBe(true);
	});

	it('does not reveal a link the GM keeps', async () => {
		const w = await world();
		const [link] = await db
			.insert(claim)
			.values({
				universeId: w.u.id,
				predicateId: (await predicate('located_in')).id,
				subjectEntityId: w.aldric.id,
				objectEntityId: w.cellar.id,
				sourceKind: 'gm',
				authorKind: 'human',
				gmOnly: true
			})
			.returning();

		await expect(
			revealClaimLive(db, {
				universeId: w.u.id,
				sessionEntityId: w.session.id,
				claimId: link!.id
			})
		).rejects.toThrow(ClaimSentenceHiddenError);
	});

	it('publishes only the version the GM was shown', async () => {
		const w = await world();
		await save(w.aldric, SECOND);
		const shown = (await drift(w))!;
		await save(w.aldric, `${SECOND} He sold the gate key.`);
		expect(
			await revealAgain(db, {
				universeId: w.u.id,
				entityId: w.aldric.id,
				fingerprint: shown.fingerprint
			})
		).toBe('changed');
		expect((await page(w, w.aldric)).body).toBe(FIRST);
	});

	it('does not take a second tap at the table for a reveal of an edit', async () => {
		const w = await world();
		const later = await make(w.u.id, 'session', 'Session 2');
		await save(w.aldric, SECOND);
		const reveal = { universeId: w.u.id, sessionEntityId: later.id, entityId: w.aldric.id };
		await revealEntityLive(db, reveal);
		expect((await page(w, w.aldric)).body).toBe(FIRST);
	});

	it('shows a renamed entry, and a renamed entry it links to, by the names it was revealed with', async () => {
		const w = await world();
		const before = await playersRead(w);
		for (const [row, name] of [
			[w.aldric, 'Aldric the Traitor'],
			[w.rat, 'The Drowned Rat'],
			[w.cellar, 'The Smuggling Cellar']
		] as const) {
			await db.update(entity).set({ name }).where(eq(entity.id, row.id));
		}
		expect(await playersRead(w)).toEqual(before);
		// Links go on pointing where they did, under the words the text uses.
		expect(before.aldric.mentionTargets).toEqual([
			{ name: 'The Gilded Rat', slug: playerAddress('The Gilded Rat', w.rat.id), aliases: [] },
			{ name: 'The Cellar', slug: playerAddress('The Cellar', w.cellar.id), aliases: [] }
		]);
		// An entry nobody has discovered is named as the players have seen it named.
		expect(await publicEntityBySlug(db, w.u.id, addressOf(w.cellar))).toEqual({
			status: 'gap',
			name: 'The Cellar',
			type: 'place'
		});
		expect((await drift(w))!.after.name).toBe('Aldric the Traitor');
		expect((await drift(w, w.rat))!.after.name).toBe('The Drowned Rat');
	});

	it.each(['secret', 'gmnote'])(
		'withdraws a sentence moved into a %s block at once, and only that one',
		async (fence) => {
			const w = await world();
			const moved = `He drinks at [[The Gilded Rat]] near [[The Cellar]].\n\n:::${fence}\nThe watch dismissed Aldric.\n:::`;
			await save(w.aldric, moved);

			const now = await playersRead(w);
			expect(now.aldric.body).toBe('He drinks at [[The Gilded Rat]] near [[The Cellar]].');
			expect(now.aldric.facts).toEqual([]);
			expect(JSON.stringify(now)).not.toContain('dismissed');
			// Taking the fence away again is an edit like any other: it waits for a reveal.
			await save(w.aldric, FIRST);
			expect((await page(w, w.aldric)).body).not.toContain('dismissed');
		}
	);

	it('hides the whole copy rather than leave fenced text when a write skips the withdrawal', async () => {
		const w = await world();
		await db
			.update(entity)
			.set({ body: `:::secret\n${FIRST}\n:::` })
			.where(eq(entity.id, w.aldric.id));
		const found = await publicEntityBySlug(db, w.u.id, addressOf(w.aldric));
		expect(found).toBeUndefined();
		expect(JSON.stringify([await publicSessionDiary(db, w.u.id)])).not.toContain('dismissed');
	});

	it('refuses to reveal a claim whose sentence players cannot read', async () => {
		const w = await world();
		const [fact] = w.claims.filter((row) => row.objectLiteral !== null);
		const u = await world();
		await save(u.aldric, `:::secret\n${FIRST}\n:::`);
		const [hidden] = await db
			.select()
			.from(claim)
			.where(and(eq(claim.universeId, u.u.id), eq(claim.id, fact!.id)));
		expect(hidden).toBeUndefined();
		const [own] = u.claims.filter((row) => row.objectLiteral !== null);
		// Withdrawn with the sentence; revealing it again is refused and says so.
		await expect(
			revealClaimLive(db, { universeId: u.u.id, claimId: own!.id })
		).rejects.toBeInstanceOf(ClaimSentenceHiddenError);
	});

	it('drops a deleted entry from every page, and a GM-only one at once', async () => {
		for (const withdraw of [
			(id: string) => db.delete(entity).where(eq(entity.id, id)),
			(id: string) => db.update(entity).set({ visibility: 'gm_only' }).where(eq(entity.id, id))
		]) {
			const w = await world();
			await withdraw(w.rat.id);
			const now = await playersRead(w);
			expect(await publicEntityBySlug(db, w.u.id, addressOf(w.rat))).toBeUndefined();
			expect(now.aldric.relations).toEqual([]);
			expect(now.aldric.mentionTargets.map((t) => t.slug)).toEqual([
				playerAddress('The Cellar', w.cellar.id)
			]);
			expect(now.diary[0]!.revelations.map((r) => r.kind).sort()).toEqual(['entity', 'fact']);
		}
	});

	it('holds a new picture until the next reveal, and drops a hidden one at once', async () => {
		const u = await insertHomebrewUniverse(db);
		const aldric = await make(u.id, 'character', 'Aldric', 'A captain.');
		const attach = async () => {
			const [row] = await db
				.insert(mediaAsset)
				.values({
					universeId: u.id,
					entityId: aldric.id,
					kind: 'image',
					path: `/media/${unique('p')}.png`,
					mimeType: 'image/png',
					generated: true
				})
				.returning();
			return row!;
		};
		const shown = await attach();
		await revealEntityLive(db, { universeId: u.id, entityId: aldric.id });
		const added = await attach();
		const images = async () => {
			const found = await publicEntityBySlug(db, u.id, addressOf(aldric));
			return found?.status === 'full' ? found.images.map((image) => image.id) : [];
		};
		expect(await images()).toEqual([shown.id]);
		expect(await publicMediaAssetById(db, u.id, added.id)).toBeUndefined();
		const [older] = await revealedDrift(db, u.id, aldric.id);
		expect(older!.after.imageIds).toEqual([shown.id, added.id]);
		await setMediaAssetGmOnly(db, shown.universeId, shown.id, true);
		expect(await images()).toEqual([]);
		expect(await publicMediaAssetById(db, u.id, shown.id)).toBeUndefined();
	});

	it('names a session in the diary without a word of it until the session is revealed', async () => {
		const w = await world();
		const diary = async () => {
			const [first] = await publicSessionDiary(db, w.u.id);
			return [first!.name, first!.body];
		};
		expect(await diary()).toEqual(['Session 1', '']);
		// Being in the diary does not make the session's own page something they have discovered.
		expect((await publicEntityBySlug(db, w.u.id, addressOf(w.session)))?.status).toBe('gap');
		// Its text is no older version of nothing: only a reveal of the session gives it.
		expect(await drift(w, w.session)).toBeUndefined();
		await save(w.session, 'They caught the captain lying.');
		expect(await drift(w, w.session)).toBeUndefined();
		expect(await diary()).toEqual(['Session 1', '']);

		await revealEntityLive(db, {
			universeId: w.u.id,
			sessionEntityId: w.session.id,
			entityId: w.session.id
		});
		expect(await diary()).toEqual(['Session 1', 'They caught the captain lying.']);
	});

	it('brings the name of a session up to date without giving its text', async () => {
		const w = await world();
		await db.update(entity).set({ name: 'The Betrayal' }).where(eq(entity.id, w.session.id));

		expect(await revealNew(w, w.session)).toBe('revealed');

		const [first] = await publicSessionDiary(db, w.u.id);
		expect([first!.name, first!.body]).toEqual(['The Betrayal', '']);
	});

	it('keeps the text players already read, and its wait for a reveal', async () => {
		const w = await world();
		// A diary copy taken before B1100, which held the recap.
		await db
			.update(revealedEntry)
			.set({ body: 'They met the captain.' })
			.where(eq(revealedEntry.entityId, w.session.id));
		await save(w.session, 'They caught the captain lying.');
		await revealEntityLive(db, {
			universeId: w.u.id,
			sessionEntityId: w.session.id,
			entityId: w.cellar.id
		});

		const [first] = await publicSessionDiary(db, w.u.id);
		expect(first!.body).toBe('They met the captain.');
		expect((await drift(w, w.session))!.after.text).toBe('They caught the captain lying.');
	});

	it('keeps the revealed version through an accept and through its undo', async () => {
		const w = await world();
		const accept = async (after: string) => {
			const [row] = await db
				.insert(proposal)
				.values({
					universeId: w.u.id,
					trigger: 'ask',
					kind: 'update',
					targetEntityId: w.aldric.id,
					patch: { summary: 's', after },
					rationale: 'r',
					evidence: {},
					outcome: 'pending'
				})
				.returning();
			await acceptProposal(db, { proposalId: row!.id });
			return row!.id;
		};
		const id = await accept(SECOND);
		expect((await page(w, w.aldric)).body).toBe(FIRST);
		expect(await revealNew(w)).toBe('revealed');
		await undoAcceptedProposal(db, { universeId: w.u.id, proposalId: id });
		// The players were told the accepted text, and undoing it is one more edit.
		expect((await page(w, w.aldric)).body).toBe(SECOND);
		expect((await drift(w))!.after.text).toBe(FIRST);

		// An accepted text that fences a sentence withdraws it like the GM's own save.
		await accept(
			`He drinks at [[The Black Swan]] near [[The Cellar]].\n:::secret\nAldric was promoted in the watch.\n:::`
		);
		expect((await page(w, w.aldric)).body).toBe(
			'He drinks at [[The Black Swan]] near [[The Cellar]].'
		);
	});

	/** A fact about `about`, read from `sentence` of `source`'s text as it was last saved. */
	async function factFrom(
		source: { id: string; universeId: string },
		sentence: string,
		value: string,
		about: { id: string } = source
	) {
		const [rev] = await db
			.select()
			.from(revision)
			.where(eq(revision.entityId, source.id))
			.orderBy(desc(revision.createdAt))
			.limit(1);
		const spanStart = rev!.body.indexOf(sentence);
		return insertFact(db, {
			universeId: source.universeId,
			entityId: about.id,
			statement: value,
			sourceRevisionId: rev!.id,
			spanStart,
			spanEnd: spanStart + sentence.length,
			authorKind: 'human'
		});
	}

	/** A relation the GM stated: `from` is in `to`. */
	async function put(
		from: { id: string; universeId: string },
		to: { id: string },
		extra: Partial<typeof claim.$inferInsert> = {}
	) {
		const [row] = await db
			.insert(claim)
			.values({
				universeId: from.universeId,
				subjectEntityId: from.id,
				predicateId: (await predicate('located_in')).id,
				objectEntityId: to.id,
				sourceKind: 'gm',
				authorKind: 'human',
				...extra
			})
			.returning();
		return row!;
	}

	const relationsOf = async (universeId: string, row: { slug: string }) => {
		const found = await publicEntityBySlug(db, universeId, addressOf(row));
		return found?.status === 'full' ? found.relations.map((r) => r.other.slug) : [];
	};

	const diaryRelations = async (universeId: string) =>
		(await publicSessionDiary(db, universeId))
			.flatMap((night) => night.revelations)
			.filter((row) => row.kind === 'relation').length;

	/** Runs `first` until it writes the row named, holds it there while `second` runs into it or
	 * finishes, then lets both end. */
	async function whileHeld(
		at: { table: string; column: string; id: string; event: 'insert' | 'delete' },
		first: (db: Db) => Promise<unknown>,
		second: (db: Db) => Promise<unknown>
	): Promise<void> {
		const key = Math.floor(Math.random() * 1_000_000_000);
		const hold = `write_hold_${key}`;
		const row = at.event === 'insert' ? 'new' : 'old';
		await db.execute(
			sql.raw(`create function ${hold}() returns trigger language plpgsql as
				$$ begin perform pg_advisory_xact_lock(${key}); return ${row}; end $$`)
		);
		await db.execute(
			sql.raw(`create trigger ${hold} before ${at.event} on ${at.table} for each row
				when (${row}.${at.column} = '${at.id}') execute function ${hold}()`)
		);
		const holder = createDb(TEST_DATABASE_URL, { max: 1 });
		const one = createDb(TEST_DATABASE_URL, { max: 1 });
		const two = createDb(TEST_DATABASE_URL, { max: 1 });
		const until = async (done: () => Promise<boolean>) => {
			for (let i = 0; i < 500; i++) {
				if (await done()) return;
				await new Promise((resolve) => setTimeout(resolve, 20));
			}
			throw new Error('the race was never set up');
		};
		try {
			await holder.execute(sql`select pg_advisory_lock(${key})`);
			const running = first(one);
			await until(async () => {
				const waiting = await db.execute(
					sql`select 1 from pg_locks where locktype = 'advisory' and objid = ${key} and not granted`
				);
				return waiting.length > 0;
			});
			const [{ pid }] = await two.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
			let settled = false;
			const other = second(two).finally(() => {
				settled = true;
			});
			// Held until it is seen to wait on the first, or to have finished without it.
			const watched = Promise.allSettled([running, other]);
			await until(async () => {
				if (settled) return true;
				const blocked = await db.execute(
					sql`select 1 from pg_stat_activity where pid = ${pid} and wait_event_type = 'Lock'`
				);
				return blocked.length > 0;
			});
			await holder.execute(sql`select pg_advisory_unlock(${key})`);
			for (const outcome of await watched) {
				if (outcome.status === 'rejected') throw outcome.reason;
			}
		} finally {
			await Promise.all([closeDb(holder), closeDb(one), closeDb(two)]);
			await db.execute(sql.raw(`drop trigger ${hold} on ${at.table}`));
			await db.execute(sql.raw(`drop function ${hold}()`));
		}
	}

	describe('what the independent review found', () => {
		it.each([
			['He is the heir.', 'She thinks he is the heir.'],
			['The captain took the bribe.', 'Nobody can prove the captain took the bribe.']
		])('withdraws "%s" though a sentence left visible holds its words', async (hidden, visible) => {
			const u = await insertHomebrewUniverse(db);
			const entry = await make(u.id, 'character', 'A');
			await save(entry, `${hidden} ${visible}`);
			const fact = await factFrom(entry, hidden, 'what is hidden');
			await revealEntityLive(db, { universeId: u.id, entityId: entry.id });
			await revealClaimLive(db, { universeId: u.id, claimId: fact.id });

			await save(entry, `:::secret\n${hidden}\n:::\n\n${visible}`);

			const found = await publicEntityBySlug(db, u.id, addressOf(entry));
			if (found?.status !== 'full') throw new Error('revealed');
			expect(found.body).toBe(visible);
			expect(found.facts).toEqual([]);
		});

		it('tells the GM that text hidden since may still be in what players read', async () => {
			const u = await insertHomebrewUniverse(db);
			const entry = await make(u.id, 'character', 'The Duke');
			const told = 'The duke was poisoned by his brother.';
			await save(entry, told);
			await revealEntityLive(db, { universeId: u.id, entityId: entry.id });
			await save(entry, 'He died of bad wine.');
			expect((await drift({ u }, entry))!.fencedSince).toBe(false);

			await save(entry, ':::secret\nHe died of bad wine.\n:::');

			const shown = (await drift({ u }, entry))!;
			expect(shown.before.text).toBe(told);
			expect(shown.fencedSince).toBe(true);
		});

		it.each(['entry', 'claim'] as const)(
			'never copies a sentence a concurrent save is fencing off (%s)',
			async (kind) => {
				const u = await insertHomebrewUniverse(db);
				const entry = await make(u.id, 'character', 'A');
				const hidden = 'He killed his brother.';
				await save(entry, `${hidden} He left town.`);
				const fact = await factFrom(entry, hidden, 'a killer');
				if (kind === 'claim') {
					await revealEntityLive(db, { universeId: u.id, entityId: entry.id });
				}

				const [table, column, id] =
					kind === 'entry'
						? (['revealed_entry', 'entity_id', entry.id] as const)
						: (['revealed_claim', 'claim_id', fact.id] as const);
				const [current] = await db.select().from(entity).where(eq(entity.id, entry.id));
				await whileHeld(
					{ table, column, id, event: 'insert' },
					(revealer) =>
						kind === 'entry'
							? revealEntityLive(revealer, { universeId: u.id, entityId: entry.id })
							: revealClaimLive(revealer, { universeId: u.id, claimId: fact.id }),
					(writer) =>
						saveEntityBody(writer, {
							universeId: u.id,
							entityId: entry.id,
							entityName: entry.name,
							entityAliases: [],
							authorUserId: authorId,
							body: `:::secret\n${hidden}\n:::\n\nHe left town.`,
							current: current!
						})
				);

				const found = await publicEntityBySlug(db, u.id, addressOf(entry));
				expect(JSON.stringify(found)).not.toContain('killed');
			}
		);

		it('shows each fact by its value alone, since its sentence is never sent to players', async () => {
			const u = await insertHomebrewUniverse(db);
			const aldric = await make(u.id, 'character', 'Aldric');
			const night = await make(u.id, 'session', 'Session 1');
			await save(aldric, 'A knight.');
			await save(night, 'Aldric is dead.');
			const fact = await factFrom(night, 'Aldric is dead.', 'dead', aldric);
			await revealEntityLive(db, { universeId: u.id, entityId: aldric.id });
			await revealClaimLive(db, { universeId: u.id, claimId: fact.id });
			await save(aldric, 'Once a knight.');
			const first = (await drift({ u }, aldric))!;

			// The session's sentence changes, and the claim is read into the new one.
			const longer = 'Aldric is dead, poisoned by the queen.';
			await save(night, longer);
			const moved = await factFrom(night, longer, 'unused', aldric);
			await db
				.update(claim)
				.set({
					sourceRevisionId: moved.sourceRevisionId,
					spanStart: moved.spanStart,
					spanEnd: moved.spanEnd
				})
				.where(eq(claim.id, fact.id));
			await db.delete(claim).where(eq(claim.id, moved.id));

			const second = (await drift({ u }, aldric))!;
			expect(second.after.facts).toStrictEqual([{ value: 'dead', validFrom: null, validTo: null }]);
			expect(JSON.stringify(second)).not.toContain('poisoned');
			expect(second.fingerprint).toBe(first.fingerprint);
		});

		it('reveals again when the claim and its successor were both told the same night', async () => {
			const w = await world();
			const [old] = w.claims.filter((row) => row.objectEntityId !== null);
			const next = await put(w.aldric, w.swan);
			await revealClaimLive(db, {
				universeId: w.u.id,
				claimId: next.id,
				sessionEntityId: w.session.id
			});
			await db.update(claim).set({ status: 'retracted' }).where(eq(claim.id, old!.id));
			await noteClaimSuccessor(db, old!.id, next.id);

			expect(await revealNew(w)).toBe('revealed');

			expect(await relationsOf(w.u.id, w.aldric)).toEqual([playerAddress(w.swan.name, w.swan.id)]);
			expect(await diaryRelations(w.u.id)).toBe(1);
		});

		it('keeps a claim where players read it when a session is renumbered', async () => {
			const u = await insertHomebrewUniverse(db);
			const night = await make(u.id, 'session', 'The sixth night');
			const a = await make(u.id, 'character', 'The Tower');
			const b = await make(u.id, 'place', 'The Hill');
			await setSessionOrdinal(db, { universeId: u.id, entityId: night.id, ordinal: 6 });
			await save(night, 'The Tower stands on The Hill.');
			const [rev] = await db.select().from(revision).where(eq(revision.entityId, night.id));
			const read = await put(a, b, {
				sourceKind: 'reading',
				sourceRevisionId: rev!.id,
				spanStart: 0,
				spanEnd: 29,
				validFrom: 6
			});
			const reveal = { universeId: u.id, sessionEntityId: night.id };
			await revealEntityLive(db, { ...reveal, entityId: a.id });
			await revealClaimLive(db, { ...reveal, claimId: read.id });
			expect(await relationsOf(u.id, a)).toEqual([playerAddress(b.name, b.id)]);

			await setSessionOrdinal(db, { universeId: u.id, entityId: night.id, ordinal: 4 });

			expect(await relationsOf(u.id, a)).toEqual([playerAddress(b.name, b.id)]);
			expect(await drift({ u }, a)).toBeUndefined();
		});

		it('does not bring an ended claim back to players when a session is renumbered', async () => {
			const u = await insertHomebrewUniverse(db);
			const night = await make(u.id, 'session', 'The sixth night');
			const early = await make(u.id, 'session', 'The fifth night');
			const a = await make(u.id, 'character', 'The Tower');
			const b = await make(u.id, 'place', 'The Hill');
			await setSessionOrdinal(db, { universeId: u.id, entityId: night.id, ordinal: 6 });
			await setSessionOrdinal(db, { universeId: u.id, entityId: early.id, ordinal: 5 });
			const ended = await put(a, b, { validTo: 5 });
			const reveal = { universeId: u.id, sessionEntityId: night.id };
			await revealEntityLive(db, { ...reveal, entityId: a.id });
			await revealClaimLive(db, { ...reveal, claimId: ended.id });
			expect(await relationsOf(u.id, a)).toEqual([]);
			// The GM lifts the end, which players have not been told, and moves the night back.
			await db.update(claim).set({ validTo: null }).where(eq(claim.id, ended.id));

			await setSessionOrdinal(db, { universeId: u.id, entityId: night.id, ordinal: 4 });

			expect(await relationsOf(u.id, a)).toEqual([]);
		});

		it('offers the change to a claim between two entries nobody has discovered', async () => {
			const u = await insertHomebrewUniverse(db);
			const night = await make(u.id, 'session', 'Session 1');
			const a = await make(u.id, 'character', 'The Tower');
			const b = await make(u.id, 'place', 'The Hill');
			const link = await put(a, b);
			await revealClaimLive(db, {
				universeId: u.id,
				claimId: link.id,
				sessionEntityId: night.id
			});
			expect(await diaryRelations(u.id)).toBe(1);
			await db.update(claim).set({ status: 'retracted' }).where(eq(claim.id, link.id));

			expect(await revealNew({ u }, a)).toBe('revealed');

			expect(await diaryRelations(u.id)).toBe(0);
		});

		it('does not show a retracted claim when its entry is revealed for the first time', async () => {
			const u = await insertHomebrewUniverse(db);
			const a = await make(u.id, 'character', 'The Tower');
			const b = await make(u.id, 'place', 'The Hill');
			const link = await put(a, b);
			await revealClaimLive(db, { universeId: u.id, claimId: link.id });
			await db.update(claim).set({ status: 'retracted' }).where(eq(claim.id, link.id));

			await revealEntityLive(db, { universeId: u.id, entityId: a.id });

			expect(await relationsOf(u.id, a)).toEqual([]);
		});

		it('offers a withdrawn fact again once its sentence is back', async () => {
			const w = await world();
			await save(w.aldric, `:::secret\n${FIRST}\n:::`);
			await save(w.aldric, FIRST);
			expect((await page(w, w.aldric)).facts).toEqual([]);

			expect((await drift(w))!.after.facts).toMatchObject([{ value: 'dismissed' }]);
			expect(await revealNew(w)).toBe('revealed');

			expect((await page(w, w.aldric)).facts.map((f) => f.statement)).toEqual(['dismissed']);
		});

		it('leaves what players read of another entry alone when a first reveal meets a reworded sentence', async () => {
			const u = await world();
			const inn = await make(u.u.id, 'place', 'The Inn');
			const guest = await make(u.u.id, 'character', 'Guest');
			await save(guest, 'Guest sleeps at the inn.');
			const [rev] = await db.select().from(revision).where(eq(revision.entityId, guest.id));
			const stays = await put(guest, inn, {
				sourceKind: 'reading',
				sourceRevisionId: rev!.id,
				spanStart: 0,
				spanEnd: 24
			});
			const night = { universeId: u.u.id, sessionEntityId: u.session.id };
			await revealEntityLive(db, { ...night, entityId: inn.id });
			await revealClaimLive(db, { ...night, claimId: stays.id });
			await save(guest, 'Guest now sleeps at the old inn.');
			const before = [await relationsOf(u.u.id, inn), await diaryRelations(u.u.id)];

			await revealEntityLive(db, { ...night, entityId: guest.id });

			expect([await relationsOf(u.u.id, inn), await diaryRelations(u.u.id)]).toEqual(before);
			expect(before[0]).toEqual([playerAddress(guest.name, guest.id)]);
		});

		it('drops on a first reveal a claim since read into a secret sentence', async () => {
			const u = await insertHomebrewUniverse(db);
			const a = await make(u.id, 'character', 'The Tower');
			const b = await make(u.id, 'place', 'The Hill');
			const link = await put(a, b);
			await revealClaimLive(db, { universeId: u.id, claimId: link.id });
			await save(a, ':::secret\nThe Tower stands on The Hill.\n:::');
			const [rev] = await db.select().from(revision).where(eq(revision.entityId, a.id));
			await db
				.update(claim)
				.set({ sourceKind: 'reading', sourceRevisionId: rev!.id, spanStart: 11, spanEnd: 40 })
				.where(eq(claim.id, link.id));

			await revealEntityLive(db, { universeId: u.id, entityId: a.id });

			expect(await relationsOf(u.id, a)).toEqual([]);
		});

		it('shows a link that now leads to another entry', async () => {
			const w = await world();
			await db.update(entity).set({ name: 'The Burnt Rat' }).where(eq(entity.id, w.rat.id));
			const other = await make(w.u.id, 'place', 'The Gilded Rat', 'A new inn.');

			const shown = (await drift(w))!;

			const leads = (links: { written: string; entityId: string }[]) =>
				links.filter((link) => link.written === 'The Gilded Rat').map((link) => link.entityId);
			expect([leads(shown.before.links), leads(shown.after.links)]).toEqual([
				[w.rat.id],
				[other.id]
			]);
		});

		it('keeps a link to an entry renamed without its old name, and says nothing of it', async () => {
			const w = await world();
			await db.update(entity).set({ name: 'The Burnt Rat' }).where(eq(entity.id, w.rat.id));
			expect(await drift(w)).toBeUndefined();

			await save(w.aldric, `${FIRST} He keeps the gate.`);
			expect(await revealNew(w)).toBe('revealed');

			expect((await page(w, w.aldric)).mentionTargets).toContainEqual({
				name: 'The Gilded Rat',
				slug: playerAddress('The Gilded Rat', w.rat.id),
				aliases: []
			});
		});

		it('does not announce as a loss a link whose target is GM-only now', async () => {
			const w = await world();
			await db.update(entity).set({ visibility: 'gm_only' }).where(eq(entity.id, w.rat.id));

			expect(await drift(w)).toBeUndefined();
		});

		it('takes the session before it deletes a copy, so a renumber cannot deadlock it', async () => {
			const u = await insertHomebrewUniverse(db);
			const night = await make(u.id, 'session', 'The sixth night');
			const a = await make(u.id, 'character', 'The Tower');
			const b = await make(u.id, 'place', 'The Hill');
			await setSessionOrdinal(db, { universeId: u.id, entityId: night.id, ordinal: 6 });
			const link = await put(a, b, { validFrom: 6 });
			await revealClaimLive(db, { universeId: u.id, claimId: link.id });
			await db.update(claim).set({ status: 'retracted' }).where(eq(claim.id, link.id));

			await whileHeld(
				{ table: 'revealed_claim', column: 'claim_id', id: link.id, event: 'delete' },
				(revealer) =>
					revealEntityLive(revealer, {
						universeId: u.id,
						entityId: a.id,
						sessionEntityId: night.id
					}),
				(renumber) =>
					setSessionOrdinal(renumber, { universeId: u.id, entityId: night.id, ordinal: 4 })
			);

			expect(await relationsOf(u.id, a)).toEqual([]);
		});

		it('lists no picture for a session nobody has revealed', async () => {
			const u = await insertHomebrewUniverse(db);
			const night = await make(u.id, 'session', 'Session 1');
			const a = await make(u.id, 'character', 'The Tower');
			await db.insert(mediaAsset).values({
				universeId: u.id,
				entityId: night.id,
				kind: 'image',
				path: `/media/${unique('p')}.png`,
				mimeType: 'image/png',
				generated: true
			});
			await revealEntityLive(db, {
				universeId: u.id,
				entityId: a.id,
				sessionEntityId: night.id
			});
			const [first] = await publicSessionDiary(db, u.id);
			expect(first!.images).toEqual([]);
			expect(await drift({ u }, night)).toBeUndefined();
		});
	});

	it('gives a one-tap reveal no name the players never had, and the reveal page the ones it listed', async () => {
		const u = await insertHomebrewUniverse(db, authorId);
		const night = await make(u.id, 'session', unique('Night'));
		const spy = await make(u.id, 'character', 'The Black Hand’s Spy', 'Sells fish.');
		const rename = (name: string, ...aliases: string[]) =>
			db
				.update(entity)
				.set({ name, aliases: aliases.map((text) => ({ text, language: null })) })
				.where(eq(entity.id, spy.id));
		const theirs = async () => {
			const [copy] = await db
				.select()
				.from(revealedEntry)
				.where(eq(revealedEntry.entityId, spy.id));
			return [copy!.name, ...copy!.aliases.map((alias) => alias.text)];
		};
		const tap = (...namesShown: string[]) =>
			revealEntityLive(db, {
				universeId: u.id,
				entityId: spy.id,
				sessionEntityId: night.id,
				namesShown: namesShown.length > 0 ? namesShown : undefined
			});

		// Renamed in secret before anybody heard of them.
		await rename('Bob', 'The Black Hand’s Spy');
		expect(await namesHeldBack(db, [spy.id])).toEqual(new Map([[spy.id, 1]]));
		await tap();
		expect(await theirs()).toEqual(['Bob']);

		// Renamed in the open: the title they had stays theirs as another name, the new secret does not.
		await rename('Robert', 'Bob', 'The Black Hand’s Spy');
		const [drift] = await revealedDrift(db, u.id, spy.id);
		expect(drift!.after.aliases).toEqual(['Bob']);
		await revealAgain(db, { universeId: u.id, entityId: spy.id, fingerprint: drift!.fingerprint });
		expect(await theirs()).toEqual(['Robert', 'Bob']);
		expect(await revealedDrift(db, u.id, spy.id)).toEqual([]);
		await tap();
		expect(await theirs()).toEqual(['Robert', 'Bob']);

		// The reveal page listed the names and the GM pressed all the same; a list that is no longer
		// the entry's is refused.
		await expect(tap('Robert', 'Bob')).rejects.toBeInstanceOf(EntryNamesChangedError);
		await tap('Robert', 'Bob', 'The Black Hand’s Spy');
		expect(await theirs()).toEqual(['Robert', 'Bob', 'The Black Hand’s Spy']);
		expect(await namesHeldBack(db, [spy.id])).toEqual(new Map());
	});
});
