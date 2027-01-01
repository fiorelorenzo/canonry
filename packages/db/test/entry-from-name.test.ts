/**
 * LOR-2260: an entry made from a name read in a text starts empty, keeps its kind, and says which
 * sentence of which entry it comes from. The sentence is not its text.
 */
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	acceptProposal,
	applyReading,
	closeDb,
	entryOrigin,
	readingTarget,
	saveEntityBody,
	type Db
} from '../src/index.js';
import { entity } from '../src/schema/entity.js';
import { SHIPPED_ENTITY_KIND_ID } from '../src/schema/entity-kind.js';
import { proposal } from '../src/schema/proposal.js';
import { insertHomebrewUniverse, insertUser, testDb, unique } from './helpers.js';

const BODY = 'The Guild owes its charter to Serpieri, who keeps the north gate.';

describe('an entry made from a name in a text', () => {
	let db: Db;
	let authorId: string;

	beforeAll(async () => {
		db = testDb();
		authorId = (await insertUser(db)).id;
	});

	afterAll(async () => {
		await closeDb(db);
	});

	it('is empty, of the kind read, and quotes where it comes from', async () => {
		const u = await insertHomebrewUniverse(db);
		const [source] = await db
			.insert(entity)
			.values({
				universeId: u.id,
				kindId: SHIPPED_ENTITY_KIND_ID.faction,
				name: 'Guild',
				slug: unique('e')
			})
			.returning();
		await saveEntityBody(db, {
			universeId: u.id,
			entityId: source!.id,
			entityName: source!.name,
			entityAliases: [],
			authorUserId: authorId,
			body: BODY,
			current: source!
		});
		const target = (await readingTarget(db, source!.id))!;
		await applyReading(db, {
			target,
			locale: 'en',
			result: {
				sentenceStarts: target.own.map((span) => span.start),
				claims: [],
				drafts: [{ name: 'Serpieri', kind: 'character', sentenceStart: 0, rationale: 'r' }],
				unresolved: [],
				model: null
			}
		});
		const [draft] = await db
			.select()
			.from(proposal)
			.where(and(eq(proposal.universeId, u.id), eq(proposal.kind, 'draft_entity')));
		await acceptProposal(db, { universeId: u.id, proposalId: draft!.id, decidedBy: authorId });

		const [made] = await db
			.select()
			.from(entity)
			.where(and(eq(entity.universeId, u.id), eq(entity.name, 'Serpieri')));
		expect(made).toMatchObject({ body: '', kindId: SHIPPED_ENTITY_KIND_ID.character });
		expect(await entryOrigin(db, u.id, made!.id)).toEqual({
			quote: BODY,
			entry: { name: 'Guild', slug: source!.slug }
		});
		expect(await entryOrigin(db, u.id, source!.id)).toBeNull();
	});
});
