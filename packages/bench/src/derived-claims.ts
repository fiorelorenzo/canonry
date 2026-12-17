/**
 * LOR-1236's budget: derived claims "recompute in under 200 ms per typical save" on the largest
 * sample world. This is the micro-benchmark behind that number, against a real Postgres.
 *
 * "The largest sample world" is `worldV2` of Valdoria Reach (`corpus/valdoria-reach.ts`, 34 entries
 * and 30 relations: `seed-fixture.ts`'s own world is its first fourteen entries). A save, to the
 * rule engine, is a write of one claim between two entries: the claim is written, then
 * `refreshDerivedClaims` runs over the entries it names, inside the same transaction as in the
 * product. The run seeds that world into a scratch universe, then makes `--saves` of them, each
 * adding a `part of` or an `ally of` between two random entries the predicate admits (the two
 * shipped predicates with a rule), keeping at most `--window` such claims alive so the graph
 * grows into chains and then turns over, and removing the oldest with the same refresh (the
 * undo path). The same loop then runs on a synthetic world of `--grown` entries and three times as
 * many claims, to show what the number does when the world is two orders of magnitude bigger.
 *
 *   DATABASE_URL=postgres://.../canonry_w1236_demo pnpm --filter @canonry/bench derived-claims -- --saves 400
 *
 * It writes into universes of its own, drops them when it ends, and refuses a database that does
 * not look local.
 */
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import {
	and,
	closeDb,
	createDb,
	eq,
	inArray,
	isNull,
	refreshDerivedClaims,
	sql,
	type Db
} from '@canonry/db';
import {
	SHIPPED_ENTITY_KIND_ID,
	claim,
	entity,
	relationType,
	universe,
	user
} from '@canonry/db/schema';
import { seedWorld } from './corpus/seed.js';
import { worldV2 } from './corpus/valdoria-reach.js';

function flag(name: string, fallback: number): number {
	const at = process.argv.indexOf(`--${name}`);
	const value = at >= 0 ? Number(process.argv[at + 1]) : NaN;
	return Number.isFinite(value) ? value : fallback;
}

function percentile(sorted: number[], p: number): number {
	if (sorted.length === 0) return 0;
	return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]!;
}

function summary(label: string, samples: number[]): string {
	const sorted = [...samples].sort((a, b) => a - b);
	const mean = samples.reduce((a, b) => a + b, 0) / Math.max(1, samples.length);
	return `${label.padEnd(34)} n=${String(samples.length).padStart(4)}  p50 ${percentile(sorted, 50).toFixed(1).padStart(6)} ms  p95 ${percentile(sorted, 95).toFixed(1).padStart(6)} ms  max ${(sorted.at(-1) ?? 0).toFixed(1).padStart(6)} ms  mean ${mean.toFixed(1).padStart(6)} ms`;
}

/** A small deterministic generator, so two runs make the same saves. */
function rng(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** What the run created, dropped when it ends: a universe takes its entries and claims with it. */
const created: Array<{ universeId: string; ownerId: string }> = [];

async function newUniverse(db: Db, name: string): Promise<string> {
	const ownerId = `bench-${randomUUID().slice(0, 8)}`;
	await db.insert(user).values({
		id: ownerId,
		name: 'Bench',
		email: `${ownerId}@canonry.invalid`,
		emailVerified: true
	});
	const [row] = await db
		.insert(universe)
		.values({
			ownerUserId: ownerId,
			name,
			slug: `${name}-${randomUUID().slice(0, 8)}`,
			kind: 'homebrew'
		})
		.returning({ id: universe.id });
	created.push({ universeId: row!.id, ownerId });
	return row!.id;
}

interface Pool {
	partOf: string;
	allyOf: string;
	partEnds: string[]; // places and factions
	allyEnds: string[]; // characters and factions
}

async function pool(db: Db, universeId: string): Promise<Pool> {
	const predicates = await db
		.select({ id: relationType.id, key: relationType.key })
		.from(relationType)
		.where(and(isNull(relationType.universeId), inArray(relationType.key, ['part_of', 'ally_of'])));
	const entities = await db
		.select({ id: entity.id, kindId: entity.kindId })
		.from(entity)
		.where(eq(entity.universeId, universeId));
	const kind = SHIPPED_ENTITY_KIND_ID;
	const of = (...kinds: string[]) =>
		entities.filter((e) => kinds.includes(e.kindId)).map((e) => e.id);
	return {
		partOf: predicates.find((p) => p.key === 'part_of')!.id,
		allyOf: predicates.find((p) => p.key === 'ally_of')!.id,
		partEnds: of(kind.place, kind.faction),
		allyEnds: of(kind.character, kind.faction)
	};
}

interface Run {
	add: number[];
	undo: number[];
	derivedAfter: number;
	regionMax: number;
}

/** `saves` saves against the universe, as described in the file's header. */
async function runSaves(db: Db, universeId: string, saves: number, window: number): Promise<Run> {
	const ends = await pool(db, universeId);
	const random = rng(1236);
	const pick = <T>(list: T[]): T => list[Math.floor(random() * list.length)]!;
	const live: Array<{ id: string; subject: string; object: string }> = [];
	const add: number[] = [];
	const undo: number[] = [];
	let regionMax = 0;
	let made = 0;
	while (made < saves) {
		const useAlly = random() < 0.3;
		const predicateId = useAlly ? ends.allyOf : ends.partOf;
		const list = useAlly ? ends.allyEnds : ends.partEnds;
		const subject = pick(list);
		const object = pick(list);
		if (subject === object) continue;
		const started = performance.now();
		let result;
		try {
			result = await db.transaction(async (tx) => {
				const [row] = await tx
					.insert(claim)
					.values({
						universeId,
						subjectEntityId: subject,
						predicateId,
						objectEntityId: object,
						sourceKind: 'gm',
						authorKind: 'human'
					})
					.returning({ id: claim.id });
				const refreshed = await refreshDerivedClaims(tx, universeId, {
					entityIds: [subject, object]
				});
				live.push({ id: row!.id, subject, object });
				return refreshed;
			});
		} catch (err) {
			// the same edge twice, which the unique index refuses: not a save
			const cause = err instanceof Error ? err.cause : undefined;
			if (
				typeof cause === 'object' &&
				cause !== null &&
				'code' in cause &&
				cause.code === '23505'
			) {
				continue;
			}
			throw err;
		}
		add.push(performance.now() - started);
		regionMax = Math.max(regionMax, result.region);
		made++;
		if (live.length > window) {
			const oldest = live.shift()!;
			const undoStarted = performance.now();
			await db.transaction(async (tx) => {
				await tx.delete(claim).where(eq(claim.id, oldest.id));
				await refreshDerivedClaims(tx, universeId, {
					entityIds: [oldest.subject, oldest.object]
				});
			});
			undo.push(performance.now() - undoStarted);
		}
	}
	const [counted] = await db.execute<{ n: number }>(
		sql`select count(*)::int as n from claim where universe_id = ${universeId}::uuid and source_kind = 'derived'`
	);
	return { add, undo, derivedAfter: counted!.n, regionMax };
}

/** A synthetic world: `entities` entries, a forest of `part of` and clusters of `ally of`, about
 * three claims per entry in all. */
async function growWorld(db: Db, universeId: string, entities: number): Promise<number> {
	const random = rng(7);
	const kind = SHIPPED_ENTITY_KIND_ID;
	const kinds = [kind.place, kind.place, kind.faction, kind.character, kind.character];
	const rows = Array.from({ length: entities }, (_, i) => ({
		universeId,
		kindId: kinds[i % kinds.length]!,
		name: `Grown ${i}`,
		slug: `grown-${i}`
	}));
	const ids: string[] = [];
	for (let at = 0; at < rows.length; at += 1000) {
		const inserted = await db
			.insert(entity)
			.values(rows.slice(at, at + 1000))
			.returning({ id: entity.id, kindId: entity.kindId });
		ids.push(...inserted.map((row) => row.id));
	}
	const kindOf = new Map(ids.map((id, i) => [id, rows[i]!.kindId]));
	const placeish = ids.filter((id) => [kind.place, kind.faction].includes(kindOf.get(id)!));
	const people = ids.filter((id) => [kind.character, kind.faction].includes(kindOf.get(id)!));
	const predicates = await pool(db, universeId);
	const claims: Array<typeof claim.$inferInsert> = [];
	const seen = new Set<string>();
	const link = (predicateId: string, subject: string, object: string) => {
		const key = `${predicateId}|${subject}|${object}`;
		if (subject === object || seen.has(key)) return;
		seen.add(key);
		claims.push({
			universeId,
			subjectEntityId: subject,
			predicateId,
			objectEntityId: object,
			sourceKind: 'gm',
			authorKind: 'human'
		});
	};
	// a forest: every node is part of an earlier one, so chains of a depth that grows like log n
	for (let i = 1; i < placeish.length; i++) {
		link(predicates.partOf, placeish[i]!, placeish[Math.floor(random() * i)]!);
	}
	for (let i = 0; i < Math.floor(people.length * 1.2); i++) {
		link(
			predicates.allyOf,
			people[Math.floor(random() * people.length)]!,
			people[Math.floor(random() * people.length)]!
		);
	}
	for (let at = 0; at < claims.length; at += 1000) {
		await db.insert(claim).values(claims.slice(at, at + 1000));
	}
	return claims.length;
}

async function main(): Promise<void> {
	const url = process.env.DATABASE_URL;
	if (!url || !/@(127\.0\.0\.1|localhost)[:/]/.test(url)) {
		throw new Error('set DATABASE_URL to a local database: this writes universes of its own');
	}
	const saves = flag('saves', 400);
	const window = flag('window', 25);
	const grown = flag('grown', 3000);
	const onlyGrown = process.argv.includes('--grown-only');
	const db = createDb(url);
	try {
		if (!onlyGrown) await sampleWorld(db, saves, window);
		if (!process.argv.includes('--sample-only')) await grownWorld(db, saves, window, grown);
	} finally {
		for (const { universeId, ownerId } of created) {
			await db.delete(universe).where(eq(universe.id, universeId));
			await db.delete(user).where(eq(user.id, ownerId));
		}
		await closeDb(db);
	}
}

async function report(label: string, db: Db, universeId: string, saves: number, window: number) {
	const cold = performance.now();
	const first = await refreshDerivedClaims(db, universeId);
	console.log(
		`${label}: whole universe, first derivation ${(performance.now() - cold).toFixed(1)} ms, ${JSON.stringify(first)}`
	);
	const run = await runSaves(db, universeId, saves, window);
	console.log(summary('save: add a claim and derive', run.add));
	console.log(summary('undo: delete a claim and derive', run.undo));
	console.log(
		`derived claims alive at the end: ${run.derivedAfter}, widest region ${run.regionMax} entries`
	);
}

async function sampleWorld(db: Db, saves: number, window: number): Promise<void> {
	const world = await newUniverse(db, 'derived-bench-valdoria');
	const seeded = await seedWorld(db, world, worldV2);
	console.log(
		`world: Valdoria Reach worldV2, ${seeded.entities} entries, ${seeded.relations} claims`
	);
	await report('sample world', db, world, saves, window);
}

async function grownWorld(db: Db, saves: number, window: number, grown: number): Promise<void> {
	const big = await newUniverse(db, 'derived-bench-grown');
	const claims = await growWorld(db, big, grown);
	console.log(`\nsynthetic world: ${grown} entries, ${claims} claims`);
	await report('synthetic world', db, big, saves, window);
}

main().catch((err) => {
	console.error(err);
	process.exitCode = 1;
});
