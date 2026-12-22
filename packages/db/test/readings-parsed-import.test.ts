/**
 * LOR-1691 (SPEC §3 and §4.2, B133): what a parser read from the GM's notes is stored as theirs,
 * and is still an import: its sentences are not read until the GM edits them.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { acceptProposal, closeDb, eq, readingTarget, type Db } from '../src/index.js';
import { entity } from '../src/schema/entity.js';
import { proposal } from '../src/schema/proposal.js';
import { PARSED_IMPORT_MODEL_ID } from '../src/schema/proposal-origin.js';
import { revision } from '../src/schema/revision.js';
import { insertHomebrewUniverse, insertUser, testDb } from './helpers.js';

const IMPORTED = 'Tam keeps the toll. He serves the company.';

describe('reading what a parser brought in', () => {
	let db: Db;
	let authorId: string;

	beforeAll(async () => {
		db = testDb();
		authorId = (await insertUser(db)).id;
	});

	afterAll(async () => {
		await closeDb(db);
	});

	it('waits for the GM’s own edit, although the text is stored as theirs', async () => {
		const u = await insertHomebrewUniverse(db);
		const [create] = await db
			.insert(proposal)
			.values({
				universeId: u.id,
				trigger: 'import',
				origin: 'import',
				kind: 'create',
				patch: { type: 'character', name: 'Tam', slug: 'tam', aliases: [], body: IMPORTED },
				rationale: 'from the export',
				evidence: {},
				modelId: PARSED_IMPORT_MODEL_ID,
				outcome: 'pending'
			})
			.returning();
		const accepted = await acceptProposal(db, { proposalId: create!.id, decidedBy: authorId });
		const [written] = await db
			.select()
			.from(revision)
			.where(eq(revision.id, accepted.appliedRevisionId!));
		expect(written).toMatchObject({ authorKind: 'human' });
		const entityId = written!.entityId;

		expect((await readingTarget(db, entityId))?.own).toEqual([]);

		const body = `${IMPORTED} He took the post after the thaw.`;
		await db.insert(revision).values({
			universeId: u.id,
			entityId,
			authorKind: 'human',
			authorUserId: authorId,
			name: 'Tam',
			body
		});
		await db.update(entity).set({ body }).where(eq(entity.id, entityId));
		const after = await readingTarget(db, entityId);
		expect(after?.own.map((span) => span.text.trim())).toEqual([
			'He took the post after the thaw.'
		]);
	});
});
