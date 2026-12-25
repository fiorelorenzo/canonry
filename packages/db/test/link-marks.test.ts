/** LOR-1895: what "Only you" on a link covers, and what keeps it. */
import { and, eq, isNull } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	closeDb,
	keptLinkIds,
	mergeRelationTypes,
	offScreenClaimIds,
	refreshDerivedClaims,
	revealClaimLive,
	setLinkMark,
	unansweredClaimIds,
	type Db
} from '../src/index.js';
import { claim } from '../src/schema/claim.js';
import { entity } from '../src/schema/entity.js';
import { SHIPPED_ENTITY_KIND_ID } from '../src/schema/entity-kind.js';
import { revealedClaim } from '../src/schema/players.js';
import { relationType } from '../src/schema/relation.js';
import { insertHomebrewUniverse, testDb, unique } from './helpers.js';

describe('links kept to the GM', () => {
	let db: Db;

	beforeAll(() => {
		db = testDb();
	});

	afterAll(async () => {
		await closeDb(db);
	});

	async function world() {
		const u = await insertHomebrewUniverse(db);
		const place = async (name: string) => {
			const [row] = await db
				.insert(entity)
				.values({ universeId: u.id, kindId: SHIPPED_ENTITY_KIND_ID.place, name, slug: unique('p') })
				.returning();
			return row!.id;
		};
		const predicate = async (label: string) => {
			const [row] = await db
				.insert(relationType)
				.values({
					universeId: u.id,
					label,
					inverseLabel: `${label} by`,
					cardinality: 'many_to_many',
					allowedFrom: ['place'],
					allowedTo: ['place']
				})
				.returning();
			return row!.id;
		};
		const link = async (
			from: string,
			predicateId: string,
			to: string,
			more: Partial<typeof claim.$inferInsert> = {}
		) => {
			const [row] = await db
				.insert(claim)
				.values({
					universeId: u.id,
					predicateId,
					subjectEntityId: from,
					objectEntityId: to,
					sourceKind: 'gm',
					authorKind: 'human',
					...more
				})
				.returning();
			return row!;
		};
		return { u, place, predicate, link };
	}

	it('covers every claim that says the link, and what a rule derives from it', async () => {
		const { u, place, link } = await world();
		const [partOf] = await db
			.select()
			.from(relationType)
			.where(and(eq(relationType.key, 'part_of'), isNull(relationType.universeId)));
		const [cellar, inn, town] = [await place('Cellar'), await place('Inn'), await place('Town')];
		const hidden = await link(cellar, partOf!.id, inn);
		await link(inn, partOf!.id, town);
		await refreshDerivedClaims(db, u.id);
		await setLinkMark(db, {
			universeId: u.id,
			entityId: cellar,
			claimIds: [hidden.id],
			onlyYou: true
		});
		// The same link said again later, by somebody else.
		const again = await link(cellar, partOf!.id, inn, {
			sourceKind: 'import',
			authorKind: 'ai_accepted'
		});

		const kept = await keptLinkIds(db, u.id);
		const derived = await db
			.select()
			.from(claim)
			.where(and(eq(claim.universeId, u.id), eq(claim.sourceKind, 'derived')));
		const throughCellar = derived.filter((row) => row.subjectEntityId === cellar);
		expect(throughCellar.length).toBeGreaterThan(0);
		for (const row of [hidden, again, ...throughCellar]) expect(kept).toContain(row.id);
		expect([...(await offScreenClaimIds(db, u.id))].sort()).toEqual([...kept].sort());

		await setLinkMark(db, {
			universeId: u.id,
			entityId: cellar,
			claimIds: [again.id],
			onlyYou: false
		});
		expect(await keptLinkIds(db, u.id)).toEqual(new Set());
	});

	it('keeps a claim made before the question off the screen until it is answered', async () => {
		const { u, place, predicate, link } = await world();
		const [a, b, c] = [await place('A'), await place('B'), await place('C')];
		const near = await predicate('near');
		const old = await link(a, near, b, { gmOnly: null });
		const made = await link(a, near, c);

		expect(await unansweredClaimIds(db, u.id)).toEqual(new Set([old.id]));
		expect(await offScreenClaimIds(db, u.id)).toEqual(new Set([old.id]));
		expect(made.gmOnly).toBe(false);

		await setLinkMark(db, { universeId: u.id, entityId: a, claimIds: [old.id], onlyYou: false });
		expect(await offScreenClaimIds(db, u.id)).toEqual(new Set());
	});

	it('reaches the players’ copy of a claim that only moves in a merge', async () => {
		const { u, place, predicate, link } = await world();
		const [a, b] = [await place('A'), await place('B')];
		const [from, into] = [await predicate('beside'), await predicate('next to')];
		// Told to the players under one type, kept under the other, from another source.
		const told = await link(a, from, b, { sourceKind: 'import', authorKind: 'ai_accepted' });
		await revealClaimLive(db, { universeId: u.id, claimId: told.id });
		await link(a, into, b, { gmOnly: true });
		const kept = async () =>
			(await db.select().from(revealedClaim).where(eq(revealedClaim.claimId, told.id)))[0]!.kept;
		expect(await kept()).toBe(false);

		await mergeRelationTypes(db, u.id, { fromTypeId: from, intoTypeId: into });

		expect(await kept()).toBe(true);
	});

	// The entry page asks about its own rows: nobody else's proposal or text is read.
	it('judges only the claims it is asked about, reading no more than they need', async () => {
		const { u, place, predicate, link } = await world();
		const [a, b, c, d] = [await place('A'), await place('B'), await place('C'), await place('D')];
		const near = await predicate('near');
		const answered = await link(a, near, b);
		const old = await link(c, near, d, { gmOnly: null });
		let queries = 0;
		const counting = new Proxy(db, {
			get(target, key) {
				const value = Reflect.get(target, key) as unknown;
				if (typeof value !== 'function') return value;
				return (...args: unknown[]) => {
					if (key === 'select' || key === 'execute') queries++;
					return (value as (...rest: unknown[]) => unknown).apply(target, args);
				};
			}
		});

		expect(await unansweredClaimIds(counting, u.id, [answered.id])).toEqual(new Set());
		expect(queries).toBe(1);
		expect(await unansweredClaimIds(counting, u.id, [old.id])).toEqual(new Set([old.id]));
		expect(await unansweredClaimIds(db, u.id, [])).toEqual(new Set());
	});

	it('stays when its claim gives way in a merge of two link types', async () => {
		const { u, place, predicate, link } = await world();
		const [a, b] = [await place('A'), await place('B')];
		const [from, into] = [await predicate('beside'), await predicate('next to')];
		await link(a, from, b, { gmOnly: true });
		const survivor = await link(a, into, b);

		await mergeRelationTypes(db, u.id, { fromTypeId: from, intoTypeId: into });

		expect(await keptLinkIds(db, u.id)).toEqual(new Set([survivor.id]));
	});
});
