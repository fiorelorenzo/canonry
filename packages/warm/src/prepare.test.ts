/**
 * LOR-2014: what one request prepares and, above all, what it never pays for: past the line's
 * ceiling, with the AI or preparation switched off, about what the table may not show, or again
 * for material nobody read. And the queue behind it: one process per world, one night per day.
 */
import { afterAll, describe, expect, it } from 'vitest';
import {
	claimPreparation,
	closeDb,
	declareSessionContext,
	enqueuePreparation,
	eq,
	finishPreparation,
	getBalance,
	latestArtifact,
	markShown,
	preparationResting,
	scheduleNightPreparation,
	setPreparationEnabled
} from '@canonry/db';
import { entity, proposal, universe, userBilling, warmJob } from '@canonry/db/schema';
import { createDbWarmBudgetPort } from './budget-live.js';
import { prepare, type PrepareInput } from './prepare.js';
import type { WarmGenerator } from './store.js';
import { openTestDb } from './test-db.js';
import {
	createTestEntity,
	createTestRelation,
	createTestRevision,
	createTestUniverse,
	createTestUser
} from './test-helpers.js';

const db = openTestDb();

afterAll(async () => {
	await closeDb(db);
});

/** An inn with a faction one step away and a member of it two steps away. */
async function world() {
	const userId = await createTestUser(db);
	const universeId = await createTestUniverse(db, userId);
	const make = async (type: 'place' | 'faction' | 'character', body: string) => {
		const id = await createTestEntity(db, { universeId, type, body });
		await createTestRevision(db, { universeId, entityId: id });
		return id;
	};
	const place = await make('place', 'An inn on the water.');
	const faction = await make('faction', 'The harbour guild.');
	const member = await make('character', 'A dockhand.');
	await createTestRelation(db, {
		universeId,
		fromEntityId: faction,
		toEntityId: place,
		label: 'located in'
	});
	await createTestRelation(db, {
		universeId,
		fromEntityId: member,
		toEntityId: faction,
		label: 'member of'
	});
	return { userId, universeId, place, faction, member };
}

function writer() {
	const written: string[] = [];
	const generator: WarmGenerator = async (candidate) => {
		written.push(`${candidate.kind}:${candidate.subjectEntityId}`);
		return candidate.kind === 'npc_draft'
			? {
					payload: { name: 'Wim' },
					draftEntity: {
						name: 'Wim',
						type: 'character',
						body: 'A barkeep.',
						aliases: [],
						evidence: [{ entityId: candidate.subjectEntityId }]
					}
				}
			: { payload: { text: 'Two lines.' } };
	};
	return { generator, written };
}

function input(
	universeId: string,
	entityId: string,
	reason: PrepareInput['reason'] = 'declare'
): PrepareInput {
	return {
		universeId,
		entityId,
		reason,
		locale: 'en',
		modelId: 'm',
		provider: 'p',
		briefCredits: 1,
		draftCredits: 1,
		onError: (error) => {
			throw error;
		}
	};
}

const run = (request: PrepareInput, generator: WarmGenerator) =>
	prepare(db, request, generator, createDbWarmBudgetPort(db));

describe('prepare', () => {
	it('briefs the place and what is near it, drafts one character, and pays once', async () => {
		const w = await world();
		const { generator, written } = writer();

		await run(input(w.universeId, w.place), generator);
		await run(input(w.universeId, w.place), generator);

		expect(written.toSorted()).toEqual(
			[
				`brief:${w.place}`,
				`brief:${w.faction}`,
				`brief:${w.member}`,
				`npc_draft:${w.place}`
			].toSorted()
		);
		expect((await getBalance(db, w.userId)).warmBudgetSpent).toBe(4);
		expect((await getBalance(db, w.userId)).totalCredits).toBe(200);
		const drafts = await db.select().from(proposal).where(eq(proposal.universeId, w.universeId));
		expect(drafts.map((row) => [row.kind, row.outcome])).toEqual([['draft_entity', 'pending']]);
		expect(drafts[0]!.patch).toMatchObject({ slug: 'wim' });
		expect(await db.select().from(entity).where(eq(entity.name, 'Wim'))).toEqual([]);
	});

	it('leaves a second character undrafted while one waits, even after the place changed', async () => {
		const w = await world();
		const { generator, written } = writer();
		await run(input(w.universeId, w.place), generator);
		await createTestRevision(db, { universeId: w.universeId, entityId: w.place });
		written.length = 0;

		await run(input(w.universeId, w.place), generator);

		expect(written).toEqual([`brief:${w.place}`]);
	});

	it('writes nothing about an entry that holds something for the GM alone', async () => {
		const w = await world();
		await db
			.update(entity)
			.set({ body: 'An inn.\n\n:::secret\nThe cellar holds the body.\n:::' })
			.where(eq(entity.id, w.place));
		await db.update(entity).set({ visibility: 'gm_only' }).where(eq(entity.id, w.faction));
		const { generator, written } = writer();

		await run(input(w.universeId, w.place), generator);

		expect(written).toEqual([`brief:${w.member}`]);
	});

	it('stops at the ceiling of the preparation line and never touches the balance', async () => {
		const w = await world();
		await getBalance(db, w.userId);
		await db
			.insert(userBilling)
			.values({ userId: w.userId, subscriptionCredits: 200, warmBudgetCredits: 2, plan: 'free' })
			.onConflictDoUpdate({ target: userBilling.userId, set: { warmBudgetCredits: 2 } });
		const { generator, written } = writer();

		await run(input(w.universeId, w.place), generator);

		expect(written).toHaveLength(2);
		const balance = await getBalance(db, w.userId);
		expect([balance.warmBudgetSpent, balance.totalCredits]).toEqual([2, 200]);
	});

	it('starts a free account over with a new month', async () => {
		const w = await world();
		await run(input(w.universeId, w.place), writer().generator);
		await db
			.update(userBilling)
			.set({ warmBudgetSpent: 50, warmResetAt: new Date('2020-01-31T00:00:00Z') })
			.where(eq(userBilling.userId, w.userId));

		expect((await getBalance(db, w.userId)).warmBudgetRemaining).toBe(50);
		await createTestRevision(db, { universeId: w.universeId, entityId: w.place });
		await run(input(w.universeId, w.place), writer().generator);
		expect((await getBalance(db, w.userId)).warmBudgetSpent).toBe(1);
	});

	it.each(['the AI', 'preparation'])('does nothing with %s switched off', async (which) => {
		const w = await world();
		await getBalance(db, w.userId);
		if (which === 'the AI') {
			await db.update(universe).set({ aiEnabled: false }).where(eq(universe.id, w.universeId));
		} else {
			await db
				.insert(userBilling)
				.values({ userId: w.userId, prepareEnabled: false })
				.onConflictDoNothing();
			await setPreparationEnabled(db, w.userId, false);
		}
		const { generator, written } = writer();

		await run(input(w.universeId, w.place), generator);

		expect(written).toEqual([]);
	});

	it('stops a request under way when preparation is switched off', async () => {
		const w = await world();
		await getBalance(db, w.userId);
		await db.insert(userBilling).values({ userId: w.userId }).onConflictDoNothing();
		const { generator, written } = writer();

		await run(input(w.universeId, w.place), async (candidate) => {
			await setPreparationEnabled(db, w.userId, false);
			return generator(candidate);
		});

		expect(written).toHaveLength(1);
	});

	it('shows the brief of the language read again, after the other was written', async () => {
		const w = await world();
		const ask = (locale: 'en' | 'it') =>
			run({ ...input(w.universeId, w.place, 'open'), locale }, async (candidate) => ({
				payload: { text: candidate.locale }
			}));
		await ask('en');
		await ask('it');
		await ask('en');

		const shown = await latestArtifact(db, {
			universeId: w.universeId,
			kind: 'brief',
			subjectEntityId: w.place
		});
		expect([shown?.payload, shown?.stale]).toEqual([{ text: 'en' }, false]);
		expect((await getBalance(db, w.userId)).warmBudgetSpent).toBe(4);
	});

	it('breaks off, to rest the world, only when calls fail in a row', async () => {
		const flaky = async (failing: (call: number) => boolean) => {
			const w = await world();
			let call = 0;
			const result = await run(
				{ ...input(w.universeId, w.place), onError: () => {} },
				async (candidate) => {
					if (failing(++call)) throw new Error('timeout');
					return writer().generator(candidate);
				}
			);
			return [call, result.brokeOff];
		};

		expect(await flaky((call) => call === 1)).toEqual([4, false]);
		expect(await flaky((call) => call === 1 || call === 3)).toEqual([4, false]);
		expect(await flaky(() => true)).toEqual([2, true]);
	});

	it('reaches one step only, once what was prepared goes unread', async () => {
		const w = await world();
		const { generator, written } = writer();
		await run(input(w.universeId, w.place), generator);
		// Nothing read: four artifacts, none used. Everything changes, so all of it would be redone.
		for (const id of [w.place, w.faction, w.member]) {
			await createTestRevision(db, { universeId: w.universeId, entityId: id });
		}
		written.length = 0;

		await run(input(w.universeId, w.place), generator);

		expect(written).not.toContain(`brief:${w.member}`);
		expect(written).toContain(`brief:${w.faction}`);
	});

	it('does not redo on a save what nobody read, and does what was read', async () => {
		const w = await world();
		await declareSessionContext(db, { universeId: w.universeId, placeEntityId: w.place });
		const { generator, written } = writer();
		await run(input(w.universeId, w.place), generator);
		await markShown(db, {
			universeId: w.universeId,
			kind: 'brief',
			subjectEntityIds: [w.place]
		});
		for (const id of [w.place, w.faction]) {
			await createTestRevision(db, { universeId: w.universeId, entityId: id });
		}
		written.length = 0;

		await run(input(w.universeId, w.faction, 'save'), generator);
		await run(input(w.universeId, w.place, 'save'), generator);

		expect(written).toEqual([`brief:${w.place}`]);
	});
});

describe('the preparation queue', () => {
	it('hands a world to one process at a time', async () => {
		const w = await world();
		await db.delete(warmJob);
		for (const entityId of [w.place, w.faction]) {
			await enqueuePreparation(db, {
				universeId: w.universeId,
				reason: 'declare',
				entityId,
				locale: 'en'
			});
		}
		const other = openTestDb();
		try {
			const claims = await Promise.all(
				[db, other].map((conn, i) =>
					claimPreparation(conn, { leaseHolder: `process-${i}`, leaseMs: 60_000 })
				)
			);
			const held = claims.filter((claim) => claim !== null);
			expect(held).toHaveLength(1);
			expect(await claimPreparation(other, { leaseHolder: 'late', leaseMs: 60_000 })).toBeNull();
			await finishPreparation(db, held[0]!.id);
			expect(
				await claimPreparation(other, { leaseHolder: 'late', leaseMs: 60_000 })
			).not.toBeNull();
		} finally {
			await closeDb(other);
		}
	});

	it('gives a GM waiting at the table their request before the night, and rests a failing world', async () => {
		const w = await world();
		await db.delete(warmJob);
		await declareSessionContext(db, { universeId: w.universeId, placeEntityId: w.place });
		await scheduleNightPreparation(db, '2030-01-02');
		await enqueuePreparation(db, {
			universeId: w.universeId,
			reason: 'declare',
			entityId: w.place,
			locale: 'en'
		});

		const first = await claimPreparation(db, { leaseHolder: 'a', leaseMs: 60_000 });
		expect(first?.reason).toBe('declare');
		expect(await preparationResting(db, w.universeId)).toBe(false);
		await finishPreparation(db, first!.id, true);
		expect(await preparationResting(db, w.universeId)).toBe(true);
	});

	it('asks once a night, whichever process asks, and only for a world played lately', async () => {
		const w = await world();
		const idle = await world();
		await db.delete(warmJob);
		await declareSessionContext(db, { universeId: w.universeId, placeEntityId: w.place });
		const other = openTestDb();
		try {
			await Promise.all([
				scheduleNightPreparation(db, '2030-01-01'),
				scheduleNightPreparation(other, '2030-01-01')
			]);
		} finally {
			await closeDb(other);
		}

		const jobs = await db.select().from(warmJob);
		expect(jobs.filter((job) => job.universeId === w.universeId)).toHaveLength(1);
		expect(jobs.filter((job) => job.universeId === idle.universeId)).toEqual([]);
	});
});
