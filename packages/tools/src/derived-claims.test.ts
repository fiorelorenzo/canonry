/**
 * LOR-1236: what the read tools say about a claim a rule produced. A derived claim is marked
 * derived (on the claim, in `evidence.sourceKind`, and on a `neighbours` edge made only of
 * them), carries the chain of claims it stands on, and is the GM's alone: a caller outside the GM
 * side is told neither of a derived claim nor of its chain, because nothing derived is ever
 * revealed.
 */
import { and, closeDb, eq, refreshDerivedClaims, type Db } from '@canonry/db';
import { SHIPPED_ENTITY_KIND_ID, claim, entity, entityKind, revelation } from '@canonry/db/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { toAiSdkTools } from './adapters/ai-sdk.js';
import type { ToolContext } from './context.js';
import { READ_TOOLS } from './registry.js';
import { openTestDb } from './test-db.js';
import { contextFor, predicateId, seedWorld, unique, type World } from './test-fixtures.js';

let db: Db;
let world: World;
const ids: Record<string, string> = {};
const states: Record<string, string> = {};

async function call(ctx: ToolContext, name: string, input: unknown): Promise<any> {
	const tool = toAiSdkTools(READ_TOOLS, ctx)[name];
	if (!tool?.execute) throw new Error(`no executable tool "${name}"`);
	return tool.execute(input as never, { toolCallId: 'test', messages: [] } as never);
}

const gm = () => contextFor(world, 'owner');
const table = () => contextFor(world, 'viewer');

beforeAll(async () => {
	db = openTestDb();
	world = await seedWorld(db);
	const partOf = await predicateId(db, 'part_of');
	const place = async (name: string) => {
		const [row] = await db
			.insert(entity)
			.values({
				universeId: world.universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.place,
				name,
				slug: unique(name.toLowerCase())
			})
			.returning({ id: entity.id });
		ids[name] = row!.id;
	};
	for (const name of ['Inn', 'Quarter', 'Harbour', 'Coast']) await place(name);
	const link = async (
		from: string,
		to: string,
		interval: { validFrom?: number; validTo?: number }
	) => {
		const [row] = await db
			.insert(claim)
			.values({
				universeId: world.universeId,
				subjectEntityId: ids[from]!,
				predicateId: partOf,
				objectEntityId: ids[to]!,
				sourceKind: 'gm',
				authorKind: 'human',
				validFrom: interval.validFrom ?? null,
				validTo: interval.validTo ?? null
			})
			.returning({ id: claim.id });
		states[`${from}>${to}`] = row!.id;
	};
	// the sessions of the fixture hold ordinals 1 and 2 (session3, session4 are its names)
	await link('Inn', 'Quarter', {});
	await link('Quarter', 'Harbour', { validFrom: 2 });
	await link('Harbour', 'Coast', {});
	await refreshDerivedClaims(db, world.universeId);
});

afterAll(async () => {
	await closeDb(db);
});

describe('a derived claim, read by the GM', () => {
	it('is marked derived and carries the claims it stands on, in reading order', async () => {
		const result = await call(gm(), 'entity_claims', { entry: ids.Inn, direction: 'out' });
		const byObject = Object.fromEntries(result.claims.map((c: any) => [c.object.entry.name, c]));
		expect(Object.keys(byObject).sort()).toEqual(['Coast', 'Harbour', 'Quarter']);

		expect(byObject.Quarter).toMatchObject({ derived: false, chain: null });
		const toHarbour = byObject.Harbour;
		expect(toHarbour).toMatchObject({
			derived: true,
			validFrom: 2,
			validTo: null,
			evidence: { sourceKind: 'derived', authorKind: 'human', excerpt: null, proposalId: null }
		});
		expect(
			toHarbour.chain.map((step: any) => [
				step.subject.name,
				step.predicate.key,
				step.object.name,
				step.rule
			])
		).toEqual([
			['Inn', 'part_of', 'Quarter', null],
			['Quarter', 'part_of', 'Harbour', null],
			['Inn', 'part_of', 'Harbour', 'transitive']
		]);
		expect(toHarbour.chain.at(-1).premiseIds).toEqual([
			states['Inn>Quarter'],
			states['Quarter>Harbour']
		]);
		expect(toHarbour.chain[1]).toMatchObject({ claimId: states['Quarter>Harbour'], validFrom: 2 });
		// the longer chain reads through the one it extends
		expect(byObject.Coast.chain.map((step: any) => step.claimId)).toEqual([
			states['Inn>Quarter'],
			states['Quarter>Harbour'],
			toHarbour.id,
			states['Harbour>Coast'],
			byObject.Coast.id
		]);
	});

	it('is an edge marked derived, with the chain on its claim, in neighbours', async () => {
		const result = await call(gm(), 'neighbours', { entry: ids.Coast, hops: 1 });
		const edges = Object.fromEntries(result.edges.map((e: any) => [e.from.name, e]));
		expect(edges.Harbour.derived).toBe(false);
		expect(edges.Inn.derived).toBe(true);
		expect(edges.Inn.claims[0].chain).not.toBeNull();
		expect(edges.Harbour.claims[0].chain).toBeNull();
	});

	it('holds at the sessions its premises hold at, in world_at_session', async () => {
		const sessions = await db
			.select({ id: entity.id, ordinal: entity.sessionOrdinal })
			.from(entity)
			.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
			.where(and(eq(entity.universeId, world.universeId), eq(entityKind.key, 'session')));
		const byOrdinal = new Map(sessions.map((s) => [s.ordinal, s.id]));
		const one = await call(gm(), 'world_at_session', {
			session: byOrdinal.get(1),
			entry: ids.Inn
		});
		const two = await call(gm(), 'world_at_session', {
			session: byOrdinal.get(2),
			entry: ids.Inn
		});
		const derivedAt = (r: any) =>
			r.claims.filter((c: any) => c.derived).map((c: any) => c.object.entry.name);
		expect(derivedAt(one)).toEqual([]);
		expect(derivedAt(two).sort()).toEqual(['Coast', 'Harbour']);
	});
});

describe('a derived claim, never told to a table caller', () => {
	it('is absent from every read, with the claims it stands on revealed', async () => {
		await db.insert(revelation).values(
			Object.values(states).map((claimId) => ({
				universeId: world.universeId,
				kind: 'claim' as const,
				claimId,
				confirmedAt: new Date(),
				note: ''
			}))
		);
		await db.insert(revelation).values(
			[ids.Inn, ids.Quarter, ids.Harbour, ids.Coast].map((entityId) => ({
				universeId: world.universeId,
				kind: 'entity' as const,
				entityId,
				confirmedAt: new Date(),
				note: ''
			}))
		);
		const claims = await call(table(), 'entity_claims', { entry: ids.Inn, direction: 'out' });
		expect(claims.claims.map((c: any) => c.object.entry.name)).toEqual(['Quarter']);
		expect(claims.claims.every((c: any) => !c.derived && c.chain === null)).toBe(true);
		const around = await call(table(), 'neighbours', { entry: ids.Inn, hops: 3 });
		expect(around.edges.every((e: any) => !e.derived)).toBe(true);
		expect(around.edges.flatMap((e: any) => e.claims).every((c: any) => c.chain === null)).toBe(
			true
		);
	});
});
