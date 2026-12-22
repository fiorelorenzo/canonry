/**
 * #477: `POST .../table/context` (issue #73/#72's declare route) built its own `pinned`
 * mapping by hand and left the `warm` field off every entry - the shape
 * `WhoIsHere.svelte` needs and `+layout.server.ts`'s own initial load already got
 * right. Declaring a place is exactly the moment this route's own JSON response (and the
 * identical object it broadcasts as the SSE `context` event's `pinned`, same payload,
 * same call) reaches the client, so a pin with no `warm` field there is the "Cannot read
 * properties of undefined (reading 'status')" the browser throws the instant a GM
 * declares a place. This calls the real exported `POST` handler (same technique as
 * `../e/[slug]/media/upload/upload.test.ts`) against real Postgres, so a future
 * hand-rolled `pinned.map(...)` here regrows the bug loudly rather than silently.
 *
 * #529 extends the same test with the two things that changed on this shape: a stale
 * artifact still has to carry its text (it used to be discarded once `stale` flipped),
 * and a pin whose entity carries a pending proposal has to say so.
 *
 * LOR-1600 adds whose proposal it is (a note the GM wrote is not the Loremaster's, rows filed
 * before `origin` said so included) and that a rule's flag is nobody's.
 */
import { randomUUID } from 'node:crypto';
import { closeDb, createDb, eq, type Db } from '@canonry/db';
import {
	entity,
	proposal,
	claim,
	relationType,
	universe,
	user,
	warmArtifact,
	VERBATIM_CAPTURE_MODEL_ID
} from '@canonry/db/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { POST } from './+server.js';
import { SHIPPED_ENTITY_KIND_ID } from '@canonry/db/schema';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
// Same reasoning as upload.test.ts and players.test.ts: #lib/server/db.ts's db()
// singleton reads env.DATABASE_URL with no fallback of its own, before the first POST.
process.env.DATABASE_URL ??= DATABASE_URL;

function unique(prefix: string): string {
	return `${prefix}-${randomUUID().slice(0, 8)}`;
}

describe('POST .../table/context: every declared pin carries a warm status (#477, #529)', () => {
	let db: Db;
	let userId: string;
	let universeId: string;
	let universeSlug: string;
	let placeId: string;
	let warmNeighborId: string;
	let staleNeighborId: string;
	let coldNeighborId: string;

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 3 });

		userId = unique('pin-cards-test-user');
		await db
			.insert(user)
			.values({ id: userId, name: 'Pin Cards Test Owner', email: `${userId}@example.test` });

		universeSlug = unique('pin-cards-test-universe');
		const [uni] = await db
			.insert(universe)
			.values({
				ownerUserId: userId,
				name: 'Pin Cards Test Universe',
				slug: universeSlug,
				kind: 'homebrew'
			})
			.returning();
		if (!uni) throw new Error('universe insert did not return a row');
		universeId = uni.id;

		const [place, warmNeighbor, staleNeighbor, coldNeighbor] = await db
			.insert(entity)
			.values([
				{
					universeId,
					kindId: SHIPPED_ENTITY_KIND_ID.place,
					name: 'Cairnmouth',
					slug: unique('cairnmouth')
				},
				{
					universeId,
					kindId: SHIPPED_ENTITY_KIND_ID.character,
					name: 'Warm Neighbor',
					slug: unique('warm-neighbor')
				},
				{
					universeId,
					kindId: SHIPPED_ENTITY_KIND_ID.character,
					name: 'Stale Neighbor',
					slug: unique('stale-neighbor')
				},
				{
					universeId,
					kindId: SHIPPED_ENTITY_KIND_ID.character,
					name: 'Cold Neighbor',
					slug: unique('cold-neighbor')
				}
			])
			.returning();
		if (!place || !warmNeighbor || !staleNeighbor || !coldNeighbor) {
			throw new Error('entity insert did not return every row');
		}
		placeId = place.id;
		warmNeighborId = warmNeighbor.id;
		staleNeighborId = staleNeighbor.id;
		coldNeighborId = coldNeighbor.id;

		const [relType] = await db
			.insert(relationType)
			.values({
				universeId,
				label: 'found in',
				inverseLabel: 'contains',
				cardinality: 'many_to_many',
				allowedFrom: ['character'],
				allowedTo: ['place']
			})
			.returning({ id: relationType.id });
		if (!relType) throw new Error('relation type insert did not return a row');

		await db.insert(claim).values([
			{
				universeId,
				predicateId: relType.id,
				subjectEntityId: warmNeighborId,
				objectEntityId: placeId,
				sourceKind: 'gm',
				authorKind: 'human'
			},
			{
				universeId,
				predicateId: relType.id,
				subjectEntityId: staleNeighborId,
				objectEntityId: placeId,
				sourceKind: 'gm',
				authorKind: 'human'
			},
			{
				universeId,
				predicateId: relType.id,
				subjectEntityId: coldNeighborId,
				objectEntityId: placeId,
				sourceKind: 'gm',
				authorKind: 'human'
			}
		]);

		// Three warm states a pin can carry: a fresh artifact (`ready`, not stale), a
		// stale artifact that must still carry its own text rather than discard it
		// (#529's own finding), and never generated at all (`missing`).
		await db.insert(warmArtifact).values([
			{
				universeId,
				kind: 'brief',
				subjectEntityId: warmNeighborId,
				payload: { text: 'A brief.' },
				fingerprint: 'test-fingerprint-warm',
				stale: false
			},
			{
				universeId,
				kind: 'brief',
				subjectEntityId: staleNeighborId,
				payload: { text: 'A stale brief.' },
				fingerprint: 'test-fingerprint-stale',
				stale: true
			}
		]);

		// A model's proposal and a note against the warm neighbor, an old note alone against
		// the stale one (its row carries the `loremaster` default, the model id says who wrote
		// it) and only a rule's flag against the cold one, which waits in the queue like any other.
		const pending = {
			universeId,
			trigger: 'table',
			kind: 'update',
			patch: {},
			outcome: 'pending'
		} as const;
		await db.insert(proposal).values([
			{ ...pending, targetEntityId: warmNeighborId, modelId: VERBATIM_CAPTURE_MODEL_ID },
			{ ...pending, targetEntityId: warmNeighborId, modelId: 'anthropic/some-model' },
			{ ...pending, targetEntityId: staleNeighborId, modelId: VERBATIM_CAPTURE_MODEL_ID },
			{
				...pending,
				kind: 'flag',
				trigger: 'rules',
				flagKey: `one-place:${coldNeighborId}`,
				targetEntityId: coldNeighborId
			}
		]);
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
		await db.delete(user).where(eq(user.id, userId));
		await closeDb(db);
	});

	function declareEvent(): Parameters<typeof POST>[0] {
		return {
			request: new Request('http://localhost/w/x/table/context', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ placeEntityId: placeId, sessionEntityId: null })
			}),
			params: { universe: universeSlug },
			locals: { user: { id: userId }, locale: 'en' }
		} as Parameters<typeof POST>[0];
	}

	it('gives every pin a warm field and a pending-proposal flag, not the raw PinnedNeighbor shape', async () => {
		const res = await POST(declareEvent());
		expect(res.status).toBe(200);
		const body = (await res.json()) as {
			pinned: Array<{
				entityId: string;
				name: string;
				warm?: { status: string; text?: string | null; stale?: boolean };
				pending?: string | null;
				revealed?: boolean;
				knows?: Array<{ kind: string; key: string }>;
			}>;
		};

		expect(body.pinned).toHaveLength(3);
		for (const pin of body.pinned) {
			// The exact read `WhoIsHere.svelte` does (`pin.warm.status`) - `warm` missing
			// here is precisely the pre-fix "Cannot read properties of undefined" crash.
			expect(pin.warm).toBeDefined();
			expect(['ready', 'missing']).toContain(pin.warm?.status);
			expect(pin.revealed).toBe(false);
			expect(pin.knows).toEqual([expect.objectContaining({ kind: 'link', other: 'Cairnmouth' })]);
		}

		const warm = body.pinned.find((pin) => pin.entityId === warmNeighborId);
		const stale = body.pinned.find((pin) => pin.entityId === staleNeighborId);
		const cold = body.pinned.find((pin) => pin.entityId === coldNeighborId);

		expect(warm?.warm).toEqual({ status: 'ready', text: 'A brief.', stale: false });
		expect(warm?.pending).toBe('loremaster');

		// #529's own finding: a stale artifact still carries its text rather than
		// discarding it the moment its fingerprint drifts.
		expect(stale?.warm).toEqual({ status: 'ready', text: 'A stale brief.', stale: true });
		expect(stale?.pending).toBe('gm');

		expect(cold?.warm).toEqual({ status: 'missing' });
		expect(cold?.pending).toBe('rules');
	});
});
