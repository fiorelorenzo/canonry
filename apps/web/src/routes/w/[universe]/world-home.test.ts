/**
 * LOR-1596: the world's home reads correctly for an empty world, a quiet one and a busy one.
 * Each runs the real loader against a real Postgres and renders the page with what it
 * returned, because the claim is what a GM reads.
 */
import { randomUUID } from 'node:crypto';
import {
	closeDb,
	createDb,
	createEntity,
	declareSessionContext,
	endSessionContext,
	revealEntityLive,
	eq,
	saveEntityBody,
	type Db
} from '@canonry/db';
import { entity, proposal, proposalPlan, revision, universe, user } from '@canonry/db/schema';
import { render } from 'svelte/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { messages } from '#lib/i18n/index.ts';
import { load } from './+page.server.js';
import WorldHome from './+page.svelte';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

const t = messages('en').universe.index.home;

describe('/w/[universe]: what the world home says', () => {
	let db: Db;
	let ownerId: string;
	const universeIds: string[] = [];

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 3 });
		ownerId = `home-${randomUUID().slice(0, 8)}`;
		await db
			.insert(user)
			.values({ id: ownerId, name: 'Home Owner', email: `${ownerId}@example.test` });
	});

	afterAll(async () => {
		for (const id of universeIds) await db.delete(universe).where(eq(universe.id, id));
		await db.delete(user).where(eq(user.id, ownerId));
		await closeDb(db);
	});

	async function world(name: string) {
		const [row] = await db
			.insert(universe)
			.values({
				ownerUserId: ownerId,
				name,
				slug: `home-${randomUUID().slice(0, 8)}`,
				kind: 'homebrew'
			})
			.returning();
		universeIds.push(row!.id);
		return row!;
	}

	/** The page's words, rendered from what the loader returns for the world. */
	async function read(row: { id: string; slug: string; name: string }, locale: 'en' | 'it' = 'en') {
		const entries = await db
			.select({ id: entity.id })
			.from(entity)
			.where(eq(entity.universeId, row.id));
		const current = { ...row, baseUniverseName: null };
		const loaded = await load({
			parent: async () => ({ current }),
			locals: { user: { id: ownerId }, locale }
		} as never);
		const data = {
			...(loaded as object),
			locale,
			current,
			navCounts: { entries: entries.length, proposals: 0 },
			loremaster: { aiEnabled: true, savePlanRunning: false }
		};
		return render(WorldHome, { props: { data } as never }).body;
	}

	it('an empty world offers the two ways to fill it and says nothing else', async () => {
		const body = await read(await world('Empty'));
		expect(body).toContain(t.emptyHeading);
		expect(body).toContain(t.writeFirst);
		expect(body).toMatch(/href="[^"]*onboarding\?universe=/);
		expect(body).not.toContain(t.nothingWaiting);
		expect(body).not.toContain(t.changedHeading);
		expect(body).not.toContain('data-home="session"');
	});

	it('a world with proposals and no entry yet still leads to the queue', async () => {
		const row = await world('Imported');
		const [plan] = await db
			.insert(proposalPlan)
			.values({ universeId: row.id, trigger: 'save', summary: '' })
			.returning();
		await db.insert(proposal).values({
			universeId: row.id,
			planId: plan!.id,
			trigger: 'save',
			kind: 'create',
			patch: {}
		});

		const body = await read(row);
		expect(body).toContain(t.emptyHeading);
		expect(body).toContain(t.waitingCount(1));
		expect(body).toContain(`/w/${row.slug}/proposals?item=`);
	});

	it('a quiet world says nothing waits and since when it has been still', async () => {
		const row = await world('Quiet');
		const long = new Date(Date.now() - 200 * 24 * 60 * 60 * 1000);
		const entry = await createEntity(db, { universeId: row.id, type: 'place', name: 'Cairnmouth' });
		await db
			.update(entity)
			.set({ createdAt: long, updatedAt: long })
			.where(eq(entity.id, entry.id));
		await db.insert(revision).values({
			universeId: row.id,
			entityId: entry.id,
			authorKind: 'human',
			authorUserId: ownerId,
			name: entry.name,
			aliases: [],
			body: 'A fishing town.',
			createdAt: long
		});
		// A session nobody has played is not "the next one".
		const unplayed = await createEntity(db, {
			universeId: row.id,
			type: 'session',
			name: 'Unplayed session'
		});
		await db
			.update(entity)
			.set({ createdAt: long, updatedAt: long })
			.where(eq(entity.id, unplayed.id));

		const body = await read(row);
		expect(body).toContain(t.nothingWaiting);
		expect(body).toContain('Nothing has changed in 12 weeks');
		expect(body).toContain('Cairnmouth');
		expect(body).not.toContain(t.decide);
		expect(body).not.toContain(t.nextSessionHeading);
		expect(body).not.toContain('data-home="session"');
	});

	it('a busy world leads with what waits, then what changed and the next session', async () => {
		const row = await world('Busy');
		const aldric = await createEntity(db, {
			universeId: row.id,
			type: 'character',
			name: 'Aldric Vane'
		});
		await saveEntityBody(db, {
			universeId: row.id,
			entityId: aldric.id,
			entityName: aldric.name,
			entityAliases: [],
			authorUserId: ownerId,
			body: 'Discharged from the watch.',
			current: { language: null, languageSource: 'detected' }
		});
		const played = await createEntity(db, {
			universeId: row.id,
			type: 'session',
			name: 'The thaw'
		});
		await createEntity(db, { universeId: row.id, type: 'session', name: 'A drink with Aldric' });
		await declareSessionContext(db, { universeId: row.id, sessionEntityId: played.id });
		await revealEntityLive(db, {
			universeId: row.id,
			entityId: aldric.id,
			sessionEntityId: played.id,
			confirmedBy: ownerId
		});
		await endSessionContext(db, row.id);

		const [plan] = await db
			.insert(proposalPlan)
			.values({ universeId: row.id, trigger: 'save', triggerEntityId: aldric.id })
			.returning();
		const pending = {
			universeId: row.id,
			trigger: 'save' as const,
			kind: 'update' as const,
			targetEntityId: aldric.id,
			patch: {}
		};
		await db.insert(proposal).values([
			{ ...pending, planId: plan!.id },
			{ ...pending, planId: plan!.id },
			{ ...pending },
			// What a reading drafted for a name it found: it comes from the entry it was read in.
			{
				...pending,
				kind: 'draft_entity',
				targetEntityId: null,
				patch: { name: 'Ashen Ledger', type: 'faction', body: 'Forty crowns are owed.' },
				evidence: [{ entityId: aldric.id, quote: 'He owes the Ashen Ledger.' }]
			}
		]);

		const body = await read(row);
		expect(body).toContain(t.waitingCount(4));
		expect(body).toContain(t.waitingFromEntry(3, 'Aldric Vane'));
		expect(body).toContain(t.waitingFromOther(1));
		expect(body).toContain(`/w/${row.slug}/proposals`);
		expect(body).toContain(t.nextSessionHeading);
		expect(body).toContain('A drink with Aldric');
		// What waits comes before what changed.
		expect(body.indexOf(t.waitingCount(4))).toBeLessThan(body.indexOf(t.changedHeading));

		await declareSessionContext(db, { universeId: row.id, sessionEntityId: played.id });
		const atTable = await read(row, 'it');
		const it = messages('it').universe.index.home;
		expect(atTable).toContain(it.tableHeading);
		expect(atTable).toContain('The thaw');
		expect(atTable).not.toContain(it.nextSessionHeading);
	});

	it('counts sentences that do not add up as contradictions, not as coming from elsewhere', async () => {
		const row = await world('Flagged');
		const [plan] = await db
			.insert(proposalPlan)
			.values({ universeId: row.id, trigger: 'rules', summary: '' })
			.returning();
		await db.insert(proposal).values(
			[1, 2].map(() => ({
				universeId: row.id,
				planId: plan!.id,
				trigger: 'rules' as const,
				kind: 'flag' as const,
				patch: {}
			}))
		);

		const body = await read(row);

		expect(body).toContain(t.waitingFromFlags(2));
		expect(body).not.toContain(t.waitingFromOther(2));
	});
});
