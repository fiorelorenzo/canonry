/** LOR-1601: the GM reveals an entry sentence by sentence, link by link and fact by fact. */
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	closeDb,
	EntryRevealedInPartError,
	knownEntries,
	namesPlayersHaveSeen,
	publicEntityBySlug,
	revealAgain,
	revealChosen,
	revealClaimLive,
	revealedDrift,
	revealEntityLive,
	revealOffer,
	setEntityVisibility,
	type Db
} from '../src/index.js';
import { noteClaimSuccessor } from '../src/queries/revealed.js';
import { claim } from '../src/schema/claim.js';
import { entity } from '../src/schema/entity.js';
import { SHIPPED_ENTITY_KIND_ID } from '../src/schema/entity-kind.js';
import { revelation } from '../src/schema/players.js';
import { relationType } from '../src/schema/relation.js';
import { revision } from '../src/schema/revision.js';
import { insertHomebrewUniverse, testDb, unique } from './helpers.js';
import { addressOf } from './player-address.js';

const BODY = `Aldric was a captain. He serves [[The Ledger]].

## Habits

He counts exits.

:::secret
He owes Sennah.
:::
`;

describe('revealing part of an entry (LOR-1601)', () => {
	let db: Db;

	beforeAll(() => {
		db = testDb();
	});

	afterAll(async () => {
		await closeDb(db);
	});

	async function world() {
		const u = await insertHomebrewUniverse(db);
		const make = async (kind: 'session' | 'character' | 'faction', name: string, body = '') => {
			const [row] = await db
				.insert(entity)
				.values({
					universeId: u.id,
					kindId: SHIPPED_ENTITY_KIND_ID[kind],
					name,
					slug: unique('e'),
					body
				})
				.returning();
			return row!;
		};
		const one = await make('session', 'Session 1');
		const two = await make('session', 'Session 2');
		const ledger = await make('faction', 'The Ledger');
		const aldric = await make('character', 'Aldric', BODY);
		const [memberOf] = await db
			.select()
			.from(relationType)
			.where(eq(relationType.key, 'member_of'));
		const [tie] = await db
			.insert(claim)
			.values({
				universeId: u.id,
				subjectEntityId: aldric.id,
				predicateId: memberOf!.id,
				objectEntityId: ledger.id,
				sourceKind: 'gm',
				authorKind: 'human'
			})
			.returning();

		const offer = async () => (await revealOffer(db, u.id, aldric.id))!;
		/** Reveals the sentences of the entry that start as given, and, as the chooser ticks them,
		 * the headings above them; or the headings named. */
		const choose = async (
			session: { id: string },
			starts: string[],
			claimIds: string[] = [],
			titles?: string[]
		) => {
			const above: { level: number; key: string }[] = [];
			const sentences = new Set<string>();
			const headings = new Set<string>();
			for (const part of (await offer()).parts) {
				if (part.kind === 'heading') {
					while (above.length && above.at(-1)!.level >= part.level) above.pop();
					above.push(part);
				} else if (starts.some((start) => part.text.startsWith(start))) {
					sentences.add(part.key);
					for (const heading of above) headings.add(heading.key);
				}
			}
			return revealChosen(db, {
				universeId: u.id,
				entityId: aldric.id,
				sessionEntityId: session.id,
				sentences: [...sentences],
				headings: titles ?? [...headings],
				claimIds
			});
		};
		const page = async () => {
			const found = await publicEntityBySlug(db, u.id, addressOf(aldric));
			if (found?.status !== 'full') throw new Error('not revealed');
			return found;
		};
		const save = (body: string) => db.update(entity).set({ body }).where(eq(entity.id, aldric.id));
		return { u, one, two, ledger, aldric, tie: tie!, offer, choose, page, save };
	}

	it('gives players the chosen sentences and nothing of the others', async () => {
		const w = await world();

		expect(await w.choose(w.one, ['He counts'])).toBe('revealed');

		const read = await w.page();
		expect(read.body).toContain('## Habits\n\nHe counts exits.');
		expect(read.body).not.toContain('captain');
		expect(read.mentionTargets).toEqual([]);
		expect(await namesPlayersHaveSeen(db, w.u.id, w.ledger.id)).toEqual(new Map());
		expect(read.relations).toEqual([]);
	});

	it('does not call a sentence left out, or added later, an older version', async () => {
		const w = await world();
		await w.choose(w.one, ['Aldric']);
		expect(await revealedDrift(db, w.u.id)).toEqual([]);

		await w.save(`${BODY}\nA new rumour.`);

		expect(await revealedDrift(db, w.u.id)).toEqual([]);
		expect((await w.offer()).stale).toEqual([]);
	});

	it('says a chosen sentence that changed is older, and revealing again adds nothing', async () => {
		const w = await world();
		await w.choose(w.one, ['Aldric', 'He counts']);
		await w.save(BODY.replace('a captain', 'a sergeant'));

		const [drift] = await revealedDrift(db, w.u.id);
		expect([drift!.partial, drift!.before.text.includes('captain')]).toEqual([true, true]);
		expect((await w.offer()).stale).toEqual(['Aldric was a captain.']);
		await revealAgain(db, {
			universeId: w.u.id,
			entityId: w.aldric.id,
			fingerprint: drift!.fingerprint
		});

		const read = await w.page();
		expect(read.body).toContain('He counts exits.');
		expect(read.body).not.toMatch(/captain|sergeant|Ledger/);
	});

	it('adds to the copy in a later session, and keeps when each sentence was told', async () => {
		const w = await world();
		await w.choose(w.one, ['He counts']);

		expect(await w.choose(w.two, ['He serves'])).toBe('revealed');

		expect((await w.page()).body).toContain('He serves [[The Ledger]].\n\n## Habits');
		const told = (await w.offer()).parts.flatMap((part) =>
			part.kind === 'sentence' && part.known ? [[part.text, part.since]] : []
		);
		expect(told).toEqual([
			['He serves [[The Ledger]].', 'Session 2'],
			['He counts exits.', 'Session 1']
		]);
		const rows = await db
			.select()
			.from(revelation)
			.where(and(eq(revelation.universeId, w.u.id), eq(revelation.entityId, w.aldric.id)));
		expect(rows).toHaveLength(2);
		expect(await w.choose(w.two, ['He counts'])).toBe('nothing');
	});

	it('never adds a copy of a told sentence written later under another heading', async () => {
		const w = await world();
		await w.choose(w.one, ['He counts']);
		await w.save(`${BODY}\n## Ola killed the king\n\nHe counts exits.\n`);

		expect(await revealedDrift(db, w.u.id)).toEqual([]);
		await w.choose(w.two, ['Aldric']);
		expect((await w.page()).body).not.toContain('Ola');
	});

	it('publishes a heading only when the GM ticks it, and never by revealing again', async () => {
		const w = await world();
		await w.choose(w.one, ['He counts'], [], []);
		expect((await w.page()).body).toContain('He counts exits.');
		expect((await w.page()).body).not.toContain('Habits');

		await w.choose(w.one, [], [], ['habits']);
		expect((await w.page()).body).toContain('## Habits\n\nHe counts exits.');

		await w.save(BODY.replace('## Habits', '## Habits of a traitor'));
		const [drift] = await revealedDrift(db, w.u.id);
		expect(drift!.after.text).not.toContain('traitor');
		await revealAgain(db, {
			universeId: w.u.id,
			entityId: w.aldric.id,
			fingerprint: drift!.fingerprint
		});
		expect((await w.page()).body).not.toContain('traitor');
		expect((await w.offer()).parts).toContainEqual(
			expect.objectContaining({ kind: 'heading', key: 'habits of a traitor', known: false })
		);

		await w.choose(w.two, [], [], ['habits of a traitor']);
		expect((await w.page()).body).toContain('## Habits of a traitor\n\nHe counts exits.');
	});

	it('gives no page to a heading ticked alone', async () => {
		const w = await world();

		expect(await w.choose(w.one, [], [], ['habits'])).toBe('nothing');

		expect(await publicEntityBySlug(db, w.u.id, addressOf(w.aldric))).toBeUndefined();
	});

	it('does not call a change of layout around the told sentences an older version', async () => {
		const w = await world();
		await w.choose(w.one, ['Aldric', 'He serves']);

		await w.save(BODY.replace('He serves', '\n\nHe frets.\n\nHe serves'));

		expect(await revealedDrift(db, w.u.id)).toEqual([]);
	});

	it('does not call a reworded sentence of a told fact an older version', async () => {
		const w = await world();
		const [rev] = await db
			.insert(revision)
			.values({
				universeId: w.u.id,
				entityId: w.aldric.id,
				authorKind: 'human',
				name: 'Aldric',
				body: BODY
			})
			.returning();
		const [statement] = await db
			.select()
			.from(relationType)
			.where(eq(relationType.key, 'statement'));
		const sentence = 'Aldric was a captain.';
		const [fact] = await db
			.insert(claim)
			.values({
				universeId: w.u.id,
				subjectEntityId: w.aldric.id,
				predicateId: statement!.id,
				objectLiteral: { value: 'A captain' },
				sourceKind: 'reading',
				sourceRevisionId: rev!.id,
				spanStart: 0,
				spanEnd: sentence.length,
				authorKind: 'ai_accepted'
			})
			.returning();
		await w.choose(w.one, [], [fact!.id]);
		await w.choose(w.one, ['He counts']);

		// A reading of the reworded sentence replaces the fact with one that says the same.
		const reworded = 'Aldric was once a captain.';
		const body = BODY.replace(sentence, reworded);
		await w.save(body);
		const [again] = await db
			.insert(revision)
			.values({
				universeId: w.u.id,
				entityId: w.aldric.id,
				authorKind: 'human',
				name: 'Aldric',
				body
			})
			.returning();
		await db.update(claim).set({ status: 'retracted' }).where(eq(claim.id, fact!.id));
		const [next] = await db
			.insert(claim)
			.values({
				universeId: w.u.id,
				subjectEntityId: w.aldric.id,
				predicateId: statement!.id,
				objectLiteral: { value: 'A captain' },
				sourceKind: 'reading',
				sourceRevisionId: again!.id,
				spanStart: 0,
				spanEnd: reworded.length,
				authorKind: 'ai_accepted'
			})
			.returning();
		await noteClaimSuccessor(db, fact!.id, next!.id);

		expect(await revealedDrift(db, w.u.id)).toEqual([]);
	});

	it('leaves a part alone for a reveal that asks before the whole', async () => {
		const w = await world();
		await w.choose(w.one, ['He counts']);
		const tap = { universeId: w.u.id, entityId: w.aldric.id, sessionEntityId: w.two.id };

		await expect(revealEntityLive(db, { ...tap, keepPart: true })).rejects.toBeInstanceOf(
			EntryRevealedInPartError
		);

		expect((await w.page()).body).not.toContain('captain');
	});

	it('counts an entry as whole once every sentence is told', async () => {
		const w = await world();
		await w.choose(w.one, ['Aldric']);
		expect(await knownEntries(db, w.u.id)).toMatchObject([
			{ name: 'Aldric', partial: true, left: { sentences: 2, relations: 1, facts: 0 } }
		]);

		await w.choose(w.two, ['He serves', 'He counts'], [w.tie.id]);

		expect(await knownEntries(db, w.u.id)).toMatchObject([
			{ name: 'Aldric', partial: false, left: { sentences: 0, relations: 0, facts: 0 } }
		]);
		await w.save(`${BODY}\nA new rumour.`);
		expect((await revealedDrift(db, w.u.id)).map((drift) => drift.partial)).toEqual([false]);
	});

	it('can be told whole when a title stands over nothing they can read', async () => {
		const w = await world();
		await w.save(`${BODY}\n## Debts\n\n:::secret\nHe owes more.\n:::\n`);
		await w.choose(w.one, ['Aldric', 'He serves', 'He counts'], [w.tie.id]);
		expect((await w.page()).body).not.toContain('Debts');
		expect(await knownEntries(db, w.u.id)).toMatchObject([
			{ partial: true, left: { sentences: 0, headings: 1 } }
		]);

		expect(await w.choose(w.two, [], [], ['debts'])).toBe('revealed');

		expect((await w.page()).body).toContain('## Debts');
		expect(await knownEntries(db, w.u.id)).toMatchObject([
			{ partial: false, left: { sentences: 0, headings: 0 } }
		]);
	});

	it('does not call a title with a namesake older as soon as it is told', async () => {
		const w = await world();
		await w.save(
			'## Past\n\n### Rumours\n\nHe sailed.\n\n## Present\n\n### Rumours\n\nHe is back.'
		);

		await w.choose(w.one, ['He is back']);

		expect((await w.page()).body).toBe('## Present\n\n### Rumours\n\nHe is back.');
		expect(await revealedDrift(db, w.u.id)).toEqual([]);
	});

	it('refuses a sentence in a secret block, a changed one, and a claim not offered', async () => {
		const w = await world();
		const hidden = (await w.offer()).parts.find(
			(part) => part.kind === 'sentence' && part.fence === 'secret'
		);
		const input = {
			universeId: w.u.id,
			entityId: w.aldric.id,
			sessionEntityId: w.one.id,
			sentences: [] as string[],
			headings: [] as string[],
			claimIds: [] as string[]
		};
		if (hidden?.kind !== 'sentence') throw new Error('the secret is offered as a locked sentence');

		expect(await revealChosen(db, { ...input, sentences: [hidden.key] })).toBe('changed');
		expect(await revealChosen(db, { ...input, sentences: ['never written.'] })).toBe('changed');
		const other = await world();
		expect(await revealChosen(db, { ...input, claimIds: [other.tie.id] })).toBe('changed');
		expect(await publicEntityBySlug(db, w.u.id, addressOf(w.aldric))).toBeUndefined();
	});

	it('tells a link alone without giving the entry a page', async () => {
		const w = await world();

		expect(await w.choose(w.one, [], [w.tie.id])).toBe('revealed');

		expect(await publicEntityBySlug(db, w.u.id, addressOf(w.aldric))).toMatchObject({
			status: 'gap'
		});
		expect((await w.offer()).claims).toMatchObject([{ known: true, since: 'Session 1' }]);
	});

	it('names nobody by a link between two undiscovered entries told outside a session (LOR-1975)', async () => {
		const w = await world();

		await revealClaimLive(db, { universeId: w.u.id, claimId: w.tie.id });

		expect(await publicEntityBySlug(db, w.u.id, addressOf(w.aldric))).toBeUndefined();
		expect(await publicEntityBySlug(db, w.u.id, addressOf(w.ledger))).toBeUndefined();
	});

	it('names nobody by a link read from an entry since kept from the players (LOR-1975)', async () => {
		const w = await world();
		const body = 'Aldric is one of the Ledger.';
		const [notes] = await db
			.insert(entity)
			.values({
				universeId: w.u.id,
				kindId: SHIPPED_ENTITY_KIND_ID.faction,
				name: 'Notes',
				slug: unique('e'),
				body
			})
			.returning();
		const [rev] = await db
			.insert(revision)
			.values({
				universeId: w.u.id,
				entityId: notes!.id,
				authorKind: 'human',
				name: 'Notes',
				body
			})
			.returning();
		await db
			.update(claim)
			.set({ sourceKind: 'reading', sourceRevisionId: rev!.id, spanStart: 0, spanEnd: body.length })
			.where(eq(claim.id, w.tie.id));
		await revealClaimLive(db, {
			universeId: w.u.id,
			claimId: w.tie.id,
			sessionEntityId: w.one.id
		});
		expect(await publicEntityBySlug(db, w.u.id, addressOf(w.aldric))).toMatchObject({
			status: 'gap'
		});

		await db.update(entity).set({ visibility: 'gm_only' }).where(eq(entity.id, notes!.id));

		expect(await publicEntityBySlug(db, w.u.id, addressOf(w.aldric))).toBeUndefined();
	});

	it('gives the whole entry to a tap at the table, part revealed or not', async () => {
		const w = await world();
		await w.choose(w.one, ['He counts']);

		await revealEntityLive(db, {
			universeId: w.u.id,
			entityId: w.aldric.id,
			sessionEntityId: w.two.id
		});

		expect((await w.page()).body).toBe(BODY);
		expect((await w.offer()).revealed).toBe('whole');
	});

	it('offers no fact that has no sentence, since players would be shown nothing', async () => {
		const w = await world();
		const [statement] = await db
			.select()
			.from(relationType)
			.where(eq(relationType.key, 'statement'));
		await db.insert(claim).values({
			universeId: w.u.id,
			subjectEntityId: w.aldric.id,
			predicateId: statement!.id,
			objectLiteral: { value: 'Tall' },
			sourceKind: 'gm',
			authorKind: 'human'
		});

		expect((await w.offer()).claims.map((offered) => offered.kind)).toEqual(['relation']);
	});

	it('offers nothing of a kept entry and reveals none of it', async () => {
		const w = await world();
		await setEntityVisibility(db, {
			universeId: w.u.id,
			entityId: w.ledger.id,
			visibility: 'gm_only'
		});

		expect((await w.offer()).claims).toEqual([]);
		await setEntityVisibility(db, {
			universeId: w.u.id,
			entityId: w.aldric.id,
			visibility: 'gm_only'
		});
		expect((await w.offer()).kept).toBe(true);
		await expect(w.choose(w.one, ['Aldric'])).rejects.toThrow(/kept to the GM/);
	});
});
