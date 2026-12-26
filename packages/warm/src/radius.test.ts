/**
 * Issue #102's acceptance criterion: "prove the radius governor with a test: below the
 * threshold it shrinks, above it it does not." `warmRadiusFor` is tested as a pure
 * function first (the actual decision boundary), then `currentWarmRadius`
 * against a real universe with a seeded warm hit rate, since what it changes in what is
 * prepared is prepare.test.ts's.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { closeDb, type Db } from '@canonry/db';
import { warmArtifact } from '@canonry/db/schema';
import { openTestDb } from './test-db.js';
import { currentWarmRadius, warmRadiusFor, WARM_RADIUS_HIT_RATE_THRESHOLD } from './radius.js';
import { createTestUniverse, createTestUser } from './test-helpers.js';

const db = openTestDb();

afterAll(async () => {
	await closeDb(db);
});

async function seedUniverse(): Promise<{ universeId: string }> {
	const userId = await createTestUser(db);
	const universeId = await createTestUniverse(db, userId);
	return { universeId };
}

/** Inserts `generated` warm_artifact rows for a universe, `consumed` of them carrying one
 * consumption each, so the resulting hit rate is `consumed / generated` exactly. Bypasses
 * `regenerate`/a generator entirely - this test controls the hit rate directly rather than
 * simulating the consumption events that would produce it. */
async function seedWarmHitRate(
	db: Db,
	universeId: string,
	input: { generated: number; consumed: number }
): Promise<void> {
	const rows = Array.from({ length: input.generated }, (_, index) => ({
		universeId,
		kind: 'brief' as const,
		subjectEntityId: null,
		payload: {},
		fingerprint: `radius-test-${universeId}-${index}`,
		consumedCount: index < input.consumed ? 1 : 0
	}));
	await db.insert(warmArtifact).values(rows);
}

describe('warmRadiusFor (pure decision)', () => {
	it('shrinks to ring 1 below the threshold', () => {
		expect(warmRadiusFor(WARM_RADIUS_HIT_RATE_THRESHOLD - 0.01)).toBe(1);
		expect(warmRadiusFor(0)).toBe(1);
	});

	it('stays at ring 2 at or above the threshold', () => {
		expect(warmRadiusFor(WARM_RADIUS_HIT_RATE_THRESHOLD)).toBe(2);
		expect(warmRadiusFor(WARM_RADIUS_HIT_RATE_THRESHOLD + 0.01)).toBe(2);
		expect(warmRadiusFor(1)).toBe(2);
	});

	it('stays at ring 2 with no data yet, rather than punishing a universe with no history', () => {
		expect(warmRadiusFor(null)).toBe(2);
	});
});

describe('currentWarmRadius (reads the real hit rate)', () => {
	it('reports ring 1 and the hit rate that chose it, below threshold', async () => {
		const { universeId } = await seedUniverse();
		await seedWarmHitRate(db, universeId, { generated: 10, consumed: 1 }); // 10%

		const decision = await currentWarmRadius(db, universeId);

		expect(decision.hitRate).toBeCloseTo(0.1, 5);
		expect(decision.radius).toBe(1);
		expect(decision.generated).toBe(10);
		expect(decision.consumed).toBe(1);
	});

	it('reports ring 2 at or above threshold', async () => {
		const { universeId } = await seedUniverse();
		await seedWarmHitRate(db, universeId, { generated: 10, consumed: 5 }); // 50%

		const decision = await currentWarmRadius(db, universeId);

		expect(decision.hitRate).toBeCloseTo(0.5, 5);
		expect(decision.radius).toBe(2);
	});

	it('reports ring 2 with a null hit rate for a universe with nothing generated yet', async () => {
		const { universeId } = await seedUniverse();

		const decision = await currentWarmRadius(db, universeId);

		expect(decision.hitRate).toBeNull();
		expect(decision.radius).toBe(2);
	});
});
