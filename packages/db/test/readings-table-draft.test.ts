/**
 * A name read in a table's row asks for a new entry that starts empty: a row is no text of its
 * own, and a table is never pasted into one.
 */
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyReading, closeDb, readingTarget, saveEntityBody, type Db } from '../src/index.js';
import { entity } from '../src/schema/entity.js';
import { SHIPPED_ENTITY_KIND_ID } from '../src/schema/entity-kind.js';
import { proposal } from '../src/schema/proposal.js';
import { insertHomebrewUniverse, insertUser, testDb, unique } from './helpers.js';

const BODY = `The takings.

| Thing | Keeper |
|---|---|
| Rigged lanterns | 7 |`;

import { sentenceSpans } from '@canonry/lang';
import {
	readingCorrections,
	sentenceHash,
	sentenceHashes
} from '../src/queries/reading-corrections.js';
import { readingCorrection } from '../src/schema/reading-correction.js';
import { relationType } from '../src/schema/relation.js';
import { revision } from '../src/schema/revision.js';

describe('a name in a table row', () => {
	let db: Db;
	let authorId: string;

	beforeAll(async () => {
		db = testDb();
		authorId = (await insertUser(db)).id;
	});

	afterAll(async () => {
		await closeDb(db);
	});

	it('asks for an entry with no text, quoting the row', async () => {
		const u = await insertHomebrewUniverse(db);
		const [entry] = await db
			.insert(entity)
			.values({
				universeId: u.id,
				kindId: SHIPPED_ENTITY_KIND_ID.faction,
				name: 'Company',
				slug: unique('e')
			})
			.returning();
		await saveEntityBody(db, {
			universeId: u.id,
			entityId: entry!.id,
			entityName: entry!.name,
			entityAliases: [],
			authorUserId: authorId,
			body: BODY,
			current: entry!
		});
		const target = (await readingTarget(db, entry!.id))!;
		const row = target.own.find((span) => span.text.startsWith('| Rigged'))!;
		await applyReading(db, {
			target,
			locale: 'en',
			result: {
				sentenceStarts: target.own.map((span) => span.start),
				claims: [],
				drafts: [
					{ name: 'Rigged lanterns', kind: 'item', sentenceStart: row.start, rationale: 'r' }
				],
				unresolved: [],
				model: null
			}
		});

		const [draft] = await db
			.select()
			.from(proposal)
			.where(and(eq(proposal.universeId, u.id), eq(proposal.kind, 'draft_entity')));
		expect(draft!.patch).toMatchObject({ name: 'Rigged lanterns' });
		expect(draft!.patch).not.toHaveProperty('body');
		expect(draft!.evidence).toMatchObject([{ quote: '| Rigged lanterns | 7 |' }]);
	});
});

describe('a correction kept for a whole table', () => {
	let db: Db;

	beforeAll(() => {
		db = testDb();
	});

	afterAll(async () => {
		await closeDb(db);
	});

	it('covers its rows, so one edited row does not lapse it', async () => {
		const u = await insertHomebrewUniverse(db);
		const author = await insertUser(db);
		const table =
			'| Who | Holds |\n| --- | --- |\n| Aldric | the harbour |\n| Corvin | Cairnmouth |';
		const [entry] = await db
			.insert(entity)
			.values({
				universeId: u.id,
				kindId: SHIPPED_ENTITY_KIND_ID.faction,
				name: 'Company',
				slug: unique('e'),
				body: table
			})
			.returning();
		await db.insert(revision).values({
			universeId: u.id,
			entityId: entry!.id,
			authorKind: 'human',
			authorUserId: author.id,
			name: entry!.name,
			aliases: [],
			body: table
		});
		const [predicate] = await db.select().from(relationType).limit(1);
		await db.insert(readingCorrection).values({
			universeId: u.id,
			entityId: entry!.id,
			subjectEntityId: entry!.id,
			predicateId: predicate!.id,
			objectEntityId: entry!.id,
			// What the splitter kept before a row was a sentence of its own.
			sentenceHash: sentenceHash(table)
		});

		const [correction] = await readingCorrections(db, entry!.id);
		const edited = sentenceHashes(sentenceSpans(table.replace('Cairnmouth', 'Valdoria')));
		expect(correction!.sentences.some((hash) => edited.has(hash))).toBe(true);
	});
});
