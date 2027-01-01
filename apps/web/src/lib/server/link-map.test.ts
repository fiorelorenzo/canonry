/**
 * LOR-1273: what the map of links sends, and what a line on it opens. Nothing here may reach
 * anybody who is not a member of the world.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	and,
	closeDb,
	createDb,
	createProposalPlan,
	eq,
	refreshDerivedClaims,
	type Db
} from '@canonry/db';
import {
	SHIPPED_ENTITY_KIND_ID,
	claim,
	entity,
	relationType,
	revision,
	universe,
	universeMember,
	user
} from '@canonry/db/schema';
import type { LinkDetail } from '#lib/map/link-detail.ts';
import { namings } from './entry-mentions.ts';
import { NEIGHBOURHOOD_ENTRIES, linkMap } from './link-map.ts';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';

let db: Db;
const ownerId = `map-${randomUUID()}`;
const worlds: string[] = [];

beforeAll(async () => {
	db = createDb(DATABASE_URL);
	await db.insert(user).values({ id: ownerId, name: 'GM', email: `${ownerId}@canonry.invalid` });
});

afterAll(async () => {
	for (const id of worlds) await db.delete(universe).where(eq(universe.id, id));
	await db.delete(user).where(eq(user.id, ownerId));
	await closeDb(db);
});

async function world() {
	const [row] = await db
		.insert(universe)
		.values({ name: 'Map', slug: `map-${randomUUID()}`, ownerUserId: ownerId, kind: 'homebrew' })
		.returning();
	worlds.push(row!.id);
	await db.insert(universeMember).values({ universeId: row!.id, userId: ownerId, role: 'owner' });
	const add = async (name: string, kind: keyof typeof SHIPPED_ENTITY_KIND_ID, body = '') => {
		const [made] = await db
			.insert(entity)
			.values({
				universeId: row!.id,
				kindId: SHIPPED_ENTITY_KIND_ID[kind],
				name,
				slug: name.toLowerCase().replaceAll(' ', '-'),
				body
			})
			.returning();
		return made!;
	};
	const predicate = async (key: string) => {
		const [found] = await db
			.select()
			.from(relationType)
			.where(and(eq(relationType.key, key), eq(relationType.objectKind, 'entity')));
		return found!.id;
	};
	const say = async (
		subject: string,
		key: string,
		object: string,
		interval: { validFrom?: number; validTo?: number } = {}
	) => {
		await db.insert(claim).values({
			universeId: row!.id,
			subjectEntityId: subject,
			predicateId: await predicate(key),
			objectEntityId: object,
			sourceKind: 'gm',
			authorKind: 'human',
			...interval
		});
		await refreshDerivedClaims(db, row!.id, { entityIds: [subject, object] });
	};
	/** The same link read from `sentence`, which is in `subject`'s text. */
	const read = async (
		subject: { id: string; name: string; body: string },
		key: string,
		object: string,
		sentence: string,
		interval: { validFrom?: number; validTo?: number } = {}
	) => {
		const [source] = await db
			.insert(revision)
			.values({
				universeId: row!.id,
				entityId: subject.id,
				authorKind: 'human',
				name: subject.name,
				body: subject.body
			})
			.returning();
		const spanStart = subject.body.indexOf(sentence);
		await db.insert(claim).values({
			universeId: row!.id,
			subjectEntityId: subject.id,
			predicateId: await predicate(key),
			objectEntityId: object,
			sourceKind: 'reading',
			// Kept, so that rules build on it (LOR-2277).
			keptAt: new Date(),
			authorKind: 'human',
			sourceRevisionId: source!.id,
			spanStart,
			spanEnd: spanStart + sentence.length,
			...interval
		});
		await refreshDerivedClaims(db, row!.id, { entityIds: [subject.id, object] });
	};
	return { ...row!, add, say, read, predicate };
}

/** The route's own handler, called as `userId`. */
async function openLine(slug: string, a: string, b: string, userId: string | null) {
	const { GET } = await import('../../routes/w/[universe]/map/link/+server.ts');
	const response = await GET({
		params: { universe: slug },
		url: new URL(`http://canonry.invalid/link?a=${a}&b=${b}`),
		locals: { locale: 'en', user: userId ? { id: userId } : null }
	} as unknown as Parameters<typeof GET>[0]);
	return ((await response.json()) as { links: LinkDetail[] }).links;
}

describe('the map of links (LOR-1273)', () => {
	it('draws written, derived and proposed links, and names the dated ones', async () => {
		const u = await world();
		await u.add('Session 1', 'session');
		const cellar = await u.add('Cellar', 'place');
		const inn = await u.add('Inn', 'place');
		const harbour = await u.add('Harbour', 'place');
		const watch = await u.add('Watch', 'faction');
		await u.say(cellar.id, 'part_of', inn.id, { validTo: 1 });
		await u.say(inn.id, 'part_of', harbour.id);
		await createProposalPlan(db, {
			universeId: u.id,
			trigger: 'audit',
			summary: '',
			candidateCap: null,
			estimatedCredits: 0,
			candidates: [
				{
					kind: 'relation',
					targetEntityId: watch.id,
					relationTypeId: await u.predicate('protects'),
					relatedEntityId: inn.id,
					rationale: '',
					rank: 0,
					evidence: [
						{ kind: 'entry_quote', entityId: inn.id, entityName: 'Inn', quote: 'Watched.' }
					]
				}
			]
		});

		const map = await linkMap(db, u.id, { center: 'inn', whole: false, locale: 'en' });
		const name = (i: number) => map.nodes[i]!.name;
		expect(name(map.center!)).toBe('Inn');
		expect(map.whole).toBe(true);
		expect(
			map.links
				.map((l) => `${l.style} ${name(l.a)} ${map.predicates[l.p]!.key} ${name(l.b)}`)
				.sort()
		).toEqual([
			'derived Cellar part_of Harbour',
			'proposed Watch protects Inn',
			'written Cellar part_of Inn',
			'written Inn part_of Harbour'
		]);
		expect(map.links.find((l) => l.style === 'proposed')!.byModel).toBe(true);
		// Only a shipped predicate says where something is (LOR-2235).
		expect(Object.fromEntries(map.predicates.map((p) => [p.key, p.where]))).toEqual({
			part_of: 'within',
			protects: undefined
		});
		expect(map.dated.every((d) => d.byModel === false)).toBe(true);
		expect(map.dated.map((d) => [d.a.name, d.b.name, d.style, d.to]).sort()).toEqual([
			['Cellar', 'Harbour', 'derived', 1],
			['Cellar', 'Inn', 'written', 1]
		]);
		// With no entry asked for, the map is centred on the most linked one.
		const unasked = await linkMap(db, u.id, { center: null, whole: false, locale: 'en' });
		expect(unasked.nodes[unasked.center!]!.name).toBe('Inn');
	});

	it('draws a name written before its entry existed, as "Citata in" lists it (LOR-2260)', async () => {
		const u = await world();
		const guild = await u.add('Guild', 'faction', 'The charter is kept by Serpieri.');
		const serpieri = await u.add('Serpieri', 'character');

		const map = await linkMap(db, u.id, { center: 'serpieri', whole: true, locale: 'en' });
		const name = (i: number) => map.nodes[i]!.name;
		expect(
			map.links.map((l) => [name(l.a), map.predicates[l.p]!.label, name(l.b), l.style])
		).toEqual([['Guild', 'mentions', 'Serpieri', 'derived']]);
		expect(await namings(db, u.id, new Set([guild.id, serpieri.id]))).toEqual([
			{ from: guild.id, to: serpieri.id, sentence: 'The charter is kept by Serpieri.' }
		]);
		const [kept] = await db.select().from(entity).where(eq(entity.id, guild.id));
		expect(kept!.body).toBe('The charter is kept by Serpieri.');

		// A text changed is read again.
		await db.update(entity).set({ body: 'Nobody keeps it.' }).where(eq(entity.id, guild.id));
		expect(await namings(db, u.id)).toEqual([]);

		// A link somebody wrote is the one line between the two.
		await u.say(serpieri.id, 'member_of', guild.id);
		const written = await linkMap(db, u.id, { center: 'serpieri', whole: true, locale: 'en' });
		expect(written.links.map((l) => l.style)).toEqual(['written']);
	});

	it('sends a large world by neighbourhood first, each entry where the whole has it', async () => {
		const u = await world();
		const hub = await u.add('Hub', 'place');
		const near = await u.add('Near', 'place');
		const middle = await u.add('Middle', 'place');
		const farther = await u.add('Farther', 'place');
		await u.say(near.id, 'part_of', hub.id);
		await u.say(middle.id, 'part_of', near.id);
		await u.say(farther.id, 'part_of', middle.id);
		await db.insert(entity).values(
			Array.from({ length: NEIGHBOURHOOD_ENTRIES }, (_, i) => ({
				universeId: u.id,
				kindId: SHIPPED_ENTITY_KIND_ID.item,
				name: `Lone ${i}`,
				slug: `lone-${i}`
			}))
		);

		const first = await linkMap(db, u.id, { center: 'hub', whole: false, locale: 'en' });
		const whole = await linkMap(db, u.id, { center: 'hub', whole: true, locale: 'en' });
		expect([first.whole, first.total, whole.whole]).toEqual([
			false,
			NEIGHBOURHOOD_ENTRIES + 4,
			true
		]);
		expect(whole.nodes).toHaveLength(NEIGHBOURHOOD_ENTRIES + 4);
		// Two links out at most, a derived link counting as one; the unlinked ones are not near.
		const sent = first.nodes.map((n) => n.name);
		expect(sent).toContain('Near');
		expect(sent).not.toContain('Lone 0');
		const placed = new Map(whole.nodes.map((n) => [n.id, [n.x, n.y]]));
		for (const node of first.nodes) expect(placed.get(node.id)).toEqual([node.x, node.y]);
	});

	it('opens a line on its sentence and its chain, for members only', async () => {
		const u = await world();
		const cellar = await u.add('Cellar', 'place');
		const inn = await u.add('Inn', 'place');
		const harbour = await u.add('Harbour', 'place');
		await u.say(cellar.id, 'part_of', inn.id);
		await u.say(inn.id, 'part_of', harbour.id);

		const [line] = await openLine(u.slug, 'cellar', 'harbour', ownerId);
		expect(line!.style).toBe('derived');
		expect(line!.chain!.map((step) => `${step.subject.name} ${step.object.name}`)).toEqual([
			'Cellar Inn',
			'Inn Harbour',
			'Cellar Harbour'
		]);
		await expect(openLine(u.slug, 'cellar', 'harbour', null)).rejects.toMatchObject({
			status: 404
		});
		await expect(openLine(u.slug, 'cellar', 'harbour', `${ownerId}-other`)).rejects.toMatchObject({
			status: 404
		});
	});

	it('dates an entry from the first session anything says it', async () => {
		const u = await world();
		await u.add('Session 1', 'session');
		await u.add('Session 2', 'session');
		const inn = await u.add('Inn', 'place');
		const harbour = await u.add('Harbour', 'place');
		await u.add('Alone', 'item');
		await u.say(inn.id, 'part_of', harbour.id, { validFrom: 2 });

		const map = await linkMap(db, u.id, { center: 'inn', whole: false, locale: 'en' });
		expect(Object.fromEntries(map.nodes.map((n) => [n.name, n.since]))).toEqual({
			Alone: null,
			Harbour: 2,
			Inn: 2,
			'Session 1': 1,
			'Session 2': 2
		});
	});

	it('does not list as new a link that was already there undated', async () => {
		const u = await world();
		await u.add('Session 1', 'session');
		await u.add('Session 2', 'session');
		const inn = await u.add('Inn', 'place', 'The inn is in the harbour.');
		const harbour = await u.add('Harbour', 'place');
		// Written with no date, then said again by a session log, read from session 2.
		await u.say(inn.id, 'part_of', harbour.id);
		await u.read(inn, 'part_of', harbour.id, 'The inn is in the harbour.', { validFrom: 2 });

		const map = await linkMap(db, u.id, { center: 'inn', whole: false, locale: 'en' });
		expect(map.links.map((l) => [l.style, l.from, l.to, l.read])).toEqual([
			['written', null, null, false]
		]);
		expect(map.dated).toEqual([]);
	});

	it('draws and counts one link once, however many claims say it', async () => {
		const u = await world();
		await u.add('Session 1', 'session');
		const inn = await u.add('Inn', 'place', 'The inn is in the harbour. It stands in the harbour.');
		const harbour = await u.add('Harbour', 'place');
		const cellar = await u.add('Cellar', 'place', 'The cellar is under the inn. Under the inn.');
		// Read twice from one entry, and written by the GM as well.
		await u.read(inn, 'part_of', harbour.id, 'The inn is in the harbour.', { validTo: 1 });
		await u.read(inn, 'part_of', harbour.id, 'It stands in the harbour.', { validTo: 1 });
		await u.say(inn.id, 'part_of', harbour.id, { validTo: 1 });
		// Read twice and nothing else: the one line stays a read one.
		await u.read(cellar, 'part_of', inn.id, 'The cellar is under the inn.');
		await u.read(cellar, 'part_of', inn.id, 'Under the inn.');

		const map = await linkMap(db, u.id, { center: 'inn', whole: false, locale: 'en' });
		const name = (i: number) => map.nodes[i]!.name;
		expect(
			map.links.map((l) => `${l.style} ${name(l.a)} ${name(l.b)}${l.read ? ' read' : ''}`).sort()
		).toEqual(['derived Cellar Harbour', 'written Cellar Inn read', 'written Inn Harbour']);
		expect(map.dated.map((d) => `${d.style} ${d.a.name} ${d.b.name}`).sort()).toEqual([
			'derived Cellar Harbour',
			'written Inn Harbour'
		]);
		// The line itself still opens on every claim, each with its own sentence.
		const opened = await openLine(u.slug, 'inn', 'harbour', ownerId);
		expect(new Set(opened.map((l) => l.id)).size).toBe(3);
		expect(opened.flatMap((l) => l.sentence?.text ?? []).sort()).toEqual([
			'It stands in the harbour.',
			'The inn is in the harbour.'
		]);
	});
});
