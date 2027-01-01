/**
 * LOR-1317 and LOR-1257: what the editor is told while the GM pauses, and the entry one click on
 * a new name makes.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	acceptProposal,
	closeDb,
	draftNamedEntry,
	answerEnding,
	answeredEndings,
	endedEntries,
	endingKey,
	eq,
	lockDerivation,
	rejectProposal,
	rejectedNames,
	type Db
} from '../src/index.js';
import {
	claim,
	entity,
	proposal,
	relationType,
	revision,
	SHIPPED_ENTITY_KIND_ID
} from '../src/schema/index.js';
import { insertHomebrewUniverse, testDb } from './helpers.js';

let db: Db;

beforeAll(() => {
	db = testDb();
});

afterAll(async () => {
	await closeDb(db);
});

async function world() {
	const universe = await insertHomebrewUniverse(db);
	const entry = async (name: string, sessionOrdinal?: number) => {
		const [row] = await db
			.insert(entity)
			.values({
				universeId: universe.id,
				kindId: SHIPPED_ENTITY_KIND_ID[sessionOrdinal ? 'session' : 'character'],
				name,
				slug: `${name.toLowerCase().replaceAll(' ', '-')}-${Math.random()}`,
				...(sessionOrdinal ? { sessionOrdinal } : {})
			})
			.returning();
		return row!;
	};
	const [status] = await db
		.select({ id: relationType.id })
		.from(relationType)
		.where(eq(relationType.key, 'status'));
	const say = (subject: string, value: string, extra: Partial<typeof claim.$inferInsert> = {}) =>
		db.transaction(async (tx) => {
			await lockDerivation(tx, universe.id);
			await tx.insert(claim).values({
				universeId: universe.id,
				subjectEntityId: subject,
				predicateId: status!.id,
				objectLiteral: { value },
				sourceKind: 'gm',
				authorKind: 'human',
				...extra
			});
		});
	return { universe, entry, say };
}

describe('who is over by the session being written', () => {
	it('names an entry that ended before it, and the session it ended in', async () => {
		const { universe, entry, say } = await world();
		const aldric = await entry('Aldric');
		const mira = await entry('Mira');
		const tam = await entry('Tam');
		await entry('Session 6', 6);
		await say(aldric.id, 'dead', { validFrom: 4 });
		await say(mira.id, 'wounded', { validFrom: 4 });
		// A status with no session is nothing the rules can put a session against.
		await say(tam.id, 'dead');

		const ended = (session: number | null) =>
			endedEntries(db, {
				universeId: universe.id,
				except: universe.id,
				session
			});

		expect(await ended(null)).toEqual([
			expect.objectContaining({
				entityId: aldric.id,
				slug: aldric.slug,
				name: 'Aldric',
				value: 'dead',
				since: 4,
				quote: null,
				source: null
			})
		]);
		expect(await ended(5)).toHaveLength(1);
		// Written in the session it happened in, or before it, the entry is still going.
		expect(await ended(4)).toEqual([]);
	});

	it('quotes the sentence a status was read in, and drops an ending that ended', async () => {
		const { universe, entry, say } = await world();
		const aldric = await entry('Aldric');
		const bess = await entry('Bess');
		await entry('Session 6', 6);
		const body = 'Aldric morì al molo.';
		const [rev] = await db
			.insert(revision)
			.values({
				universeId: universe.id,
				entityId: aldric.id,
				authorKind: 'human',
				name: 'Aldric',
				body
			})
			.returning();
		await say(aldric.id, 'morto', {
			validFrom: 2,
			sourceKind: 'reading',
			sourceRevisionId: rev!.id,
			spanStart: 0,
			spanEnd: body.length
		});
		await say(bess.id, 'dead', { validFrom: 1, validTo: 3 });

		expect(
			await endedEntries(db, {
				universeId: universe.id,
				except: universe.id,
				session: null
			})
		).toEqual([
			{
				entityId: aldric.id,
				slug: aldric.slug,
				name: 'Aldric',
				value: 'morto',
				since: 2,
				quote: body,
				source: { name: 'Aldric', slug: aldric.slug }
			}
		]);
	});
});

describe('one click on a new name', () => {
	async function confirm(
		universeId: string,
		entry: { id: string; name: string },
		name: string
	): Promise<string> {
		return draftNamedEntry(db, {
			universeId,
			entityId: entry.id,
			entityName: entry.name,
			sentence: `We met ${name} at the gate.`,
			name,
			kind: 'character',
			rationale: `Named in ${entry.name}.`,
			locale: 'en'
		});
	}

	it('makes an empty entry that quotes the sentence, as the GM’s own', async () => {
		const { universe, entry } = await world();
		const gate = await entry('Gate');

		const id = await confirm(universe.id, gate, 'Borin Stonehand');
		expect(await db.select().from(entity).where(eq(entity.universeId, universe.id))).toHaveLength(
			1
		);
		await acceptProposal(db, { proposalId: id, decidedBy: universe.ownerUserId });

		const [made] = await db.select().from(entity).where(eq(entity.name, 'Borin Stonehand'));
		expect(made).toMatchObject({
			body: '',
			kindId: SHIPPED_ENTITY_KIND_ID.character
		});
		const [written] = await db.select().from(revision).where(eq(revision.entityId, made!.id));
		expect(written).toMatchObject({ authorKind: 'human', authorUserId: universe.ownerUserId });
		const [row] = await db.select().from(proposal).where(eq(proposal.id, id));
		expect(row).toMatchObject({
			origin: 'gm',
			authorKind: 'human',
			evidence: [{ entityName: 'Gate', quote: 'We met Borin Stonehand at the gate.' }]
		});
	});

	// The chip shows the sentence of the entry being written, so that is all the click may accept,
	// whatever a reading of another entry had drafted for the name.
	it('takes over a reading’s draft of another entry with exactly what the chip showed', async () => {
		const { universe, entry } = await world();
		const other = await entry('Cellar');
		const gate = await entry('Gate');
		const [asked] = await db
			.insert(proposal)
			.values({
				universeId: universe.id,
				trigger: 'save',
				kind: 'draft_entity',
				patch: {
					type: 'place',
					name: 'Borin',
					slug: 'borin',
					aliases: [],
					body: ':::secret\nBorin poisoned the well.\n:::'
				},
				rationale: 'Read in "Cellar".',
				evidence: [
					{ kind: 'entry_quote', entityId: other.id, entityName: 'Cellar', quote: 'Borin…' }
				],
				locale: 'en',
				provider: 'test',
				modelId: 'test/model'
			})
			.returning();

		expect(await confirm(universe.id, gate, 'borin')).toBe(asked!.id);
		const [row] = await db.select().from(proposal).where(eq(proposal.id, asked!.id));
		expect(row).toMatchObject({
			patch: { type: 'character', name: 'borin' },
			evidence: [{ entityId: gate.id, entityName: 'Gate', quote: 'We met borin at the gate.' }],
			rationale: 'Named in Gate.',
			origin: 'gm',
			authorKind: 'human',
			provider: null,
			modelId: null
		});

		await acceptProposal(db, { proposalId: asked!.id, decidedBy: universe.ownerUserId });
		const [made] = await db.select().from(entity).where(eq(entity.name, 'borin'));
		expect(made!.body).toBe('');
		const [written] = await db.select().from(revision).where(eq(revision.entityId, made!.id));
		expect(written!.authorKind).toBe('human');
	});

	it('does not offer again a name the GM said no to', async () => {
		const { universe, entry } = await world();
		const gate = await entry('Gate');
		const id = await confirm(universe.id, gate, 'Borin');
		await rejectProposal(db, {
			universeId: universe.id,
			proposalId: id,
			reason: null,
			decidedBy: universe.ownerUserId
		});

		expect(await rejectedNames(db, universe.id)).toEqual(['borin']);
	});
});

describe('an ending the GM said is fine', () => {
	it('is remembered for that entry and that status, and can be taken back', async () => {
		const { universe, entry } = await world();
		const gate = await entry('Gate');
		const aldric = await entry('Aldric');
		const said = (fine: boolean, endedEntityId = aldric.id) =>
			answerEnding(db, {
				universeId: universe.id,
				entityId: gate.id,
				endedEntityId,
				value: 'dead',
				userId: universe.ownerUserId,
				fine
			});

		await said(true);
		await said(true);
		expect(await answeredEndings(db, gate.id)).toEqual(new Set([endingKey(aldric.id, 'dead')]));
		await said(false);
		expect((await answeredEndings(db, gate.id)).size).toBe(0);
		// An entry of another world is not one to answer about.
		const other = await world();
		const stranger = await other.entry('Stranger');
		expect(await said(true, stranger.id)).toBe(false);
	});
});
