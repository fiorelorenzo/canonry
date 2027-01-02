/**
 * LOR-2288: a sentence written as a secret, with no block around it, is one for every tool a
 * caller outside the GM side has.
 */
import { closeDb, eq, revealClaimLive, revealEntityLive, type Db } from '@canonry/db';
import { SHIPPED_ENTITY_KIND_ID, claim, entity, revision } from '@canonry/db/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { toAiSdkTools } from './adapters/ai-sdk.js';
import { READ_TOOLS } from './registry.js';
import { openTestDb } from './test-db.js';
import { contextFor, predicateId, seedWorld, unique, type World } from './test-fixtures.js';

const SAID = 'The ferryman drowns passengers under the salt bridge.';
const BODY = `Orlo rows the night ferry.\n\nSegreto: ${SAID}`;

describe('a sentence written as a secret, asked for from the table', () => {
	let db: Db;
	let world: World;
	let orlo: string;

	beforeAll(async () => {
		db = openTestDb();
		world = await seedWorld(db);
		const [row] = await db
			.insert(entity)
			.values({
				universeId: world.universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'Orlo',
				slug: unique('orlo'),
				body: BODY
			})
			.returning();
		orlo = row!.id;
		await revealEntityLive(db, { universeId: world.universeId, entityId: orlo });
		const [read] = await db
			.insert(revision)
			.values({
				universeId: world.universeId,
				entityId: orlo,
				authorKind: 'human',
				name: 'Orlo',
				body: BODY
			})
			.returning();
		const [fact] = await db
			.insert(claim)
			.values({
				universeId: world.universeId,
				subjectEntityId: orlo,
				predicateId: await predicateId(db, 'statement'),
				objectLiteral: { value: 'Drowns passengers' },
				sourceKind: 'reading',
				sourceRevisionId: read!.id,
				spanStart: BODY.indexOf(SAID),
				spanEnd: BODY.length,
				authorKind: 'ai_accepted'
			})
			.returning();
		// The fact read in it cannot be given: its sentence is not one players may be quoted.
		await expect(
			revealClaimLive(db, { universeId: world.universeId, claimId: fact!.id })
		).rejects.toThrow('cannot be revealed');
	});

	afterAll(async () => {
		await closeDb(db);
	});

	async function call(name: string, input: unknown): Promise<string> {
		const tool = toAiSdkTools(READ_TOOLS, contextFor(world, 'viewer'))[name];
		const run = tool!.execute as (i: unknown, o: unknown) => Promise<unknown>;
		return JSON.stringify(await run(input, { toolCallId: 't', messages: [] }));
	}

	it('is in no answer about the entry', async () => {
		const answers = await Promise.all([
			call('get_entry', { entry: orlo }),
			call('entity_claims', { entry: orlo }),
			call('search_canon', { query: 'Does the ferryman drown passengers under the salt bridge?' }),
			call('list_entries', {})
		]);
		expect(answers[0]).toContain('Orlo rows the night ferry.');
		for (const answer of answers) {
			expect(answer).not.toContain('drown passengers');
			expect(answer).not.toContain('drowns passengers');
			expect(answer).not.toContain('Drowns passengers');
		}
		// The GM's own row keeps it as written.
		const [row] = await db.select().from(entity).where(eq(entity.id, orlo));
		expect(row!.body).toBe(BODY);
	});
});
