/**
 * LOR-1583's review: the splitter now breaks before "È", so a claim read earlier can cover two
 * sentences. It stands for both of them.
 */
import { and, desc, eq, isNull } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyReading, closeDb, readingTarget, saveEntityBody, type Db } from '../src/index.js';
import { claim } from '../src/schema/claim.js';
import { entity } from '../src/schema/entity.js';
import { SHIPPED_ENTITY_KIND_ID } from '../src/schema/entity-kind.js';
import { relationType } from '../src/schema/relation.js';
import { revision } from '../src/schema/revision.js';
import { insertHomebrewUniverse, insertUser, testDb, unique } from './helpers.js';

const AGE = 'Aldric ha trent’anni.';
const JOINED = 'È entrato nel [[Watch]].';

describe('a claim whose span covers two sentences', () => {
	let db: Db;
	let authorId: string;

	beforeAll(async () => {
		db = testDb();
		authorId = (await insertUser(db)).id;
	});

	afterAll(async () => {
		await closeDb(db);
	});

	/** Aldric, a member of the Watch by a claim read when both sentences were one. */
	async function world() {
		const u = await insertHomebrewUniverse(db);
		const make = async (kind: keyof typeof SHIPPED_ENTITY_KIND_ID, name: string) => {
			const [row] = await db
				.insert(entity)
				.values({
					universeId: u.id,
					kindId: SHIPPED_ENTITY_KIND_ID[kind],
					name,
					slug: unique('e')
				})
				.returning();
			return row!;
		};
		const aldric = await make('character', 'Aldric');
		const watch = await make('faction', 'Watch');
		const [memberOf] = await db
			.select()
			.from(relationType)
			.where(and(eq(relationType.key, 'member_of'), isNull(relationType.universeId)));
		const save = async (body: string) => {
			const [current] = await db.select().from(entity).where(eq(entity.id, aldric.id));
			await saveEntityBody(db, {
				universeId: u.id,
				entityId: aldric.id,
				entityName: aldric.name,
				entityAliases: [],
				authorUserId: authorId,
				body,
				current: current!
			});
		};
		const body = `${AGE} ${JOINED}`;
		await save(body);
		const [rev] = await db
			.select()
			.from(revision)
			.where(eq(revision.entityId, aldric.id))
			.orderBy(desc(revision.createdAt))
			.limit(1);
		await db.insert(claim).values({
			universeId: u.id,
			subjectEntityId: aldric.id,
			predicateId: memberOf!.id,
			objectEntityId: watch.id,
			sourceKind: 'reading',
			sourceRevisionId: rev!.id,
			spanStart: 0,
			spanEnd: body.length,
			validLabel: 'since the thaw',
			authorKind: 'human'
		});
		const active = () =>
			db
				.select()
				.from(claim)
				.where(and(eq(claim.universeId, u.id), eq(claim.status, 'active')));
		const read = async (said: boolean) => {
			const target = (await readingTarget(db, aldric.id))!;
			await applyReading(db, {
				target,
				locale: 'it',
				result: said
					? {
							sentenceStarts: target.own.map((span) => span.start),
							claims: [
								{
									sentenceStart: target.own.find((span) => span.text === JOINED)!.start,
									subjectEntityId: aldric.id,
									predicateId: memberOf!.id,
									objectEntityId: watch.id,
									objectLiteral: null
								}
							],
							drafts: [],
							unresolved: [],
							model: null
						}
					: null
			});
		};
		return { save, read, active };
	}

	it('is not written a second time when its sentences are read', async () => {
		const w = await world();
		await w.save(`${AGE} ${JOINED} Poi basta.`);
		await w.read(true);
		expect((await w.active()).map((row) => row.validLabel)).toEqual(['since the thaw']);
	});

	it('stays when the sentence beside the one that says it changes', async () => {
		const w = await world();
		await w.save(`Piove da una settimana. ${JOINED}`);
		await w.read(false);
		expect((await w.active()).map((row) => row.validLabel)).toEqual(['since the thaw']);
	});

	it('goes when neither sentence says it any more', async () => {
		const w = await world();
		await w.save('Piove da una settimana. È uscito di scena.');
		await w.read(false);
		expect(await w.active()).toEqual([]);
	});
});
