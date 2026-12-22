/**
 * LOR-1684: an id that arrives from a form, a body or the address is only ever acted on inside
 * the world of the address. Every row posts, as the GM of one world, an action that names
 * something of another GM's world, and holds that the other world is left exactly as it was.
 */
import { randomUUID } from 'node:crypto';
import {
	acceptProposal,
	closeDb,
	createDb,
	eq,
	inArray,
	rejectProposal,
	type Db
} from '@canonry/db';
import {
	dataSource,
	entity,
	importJob,
	proposal,
	proposalPlan,
	revision,
	sessionContext,
	SHIPPED_ENTITY_KIND_ID,
	supersede,
	universe,
	universeMember,
	user
} from '@canonry/db/schema';
import { isHttpError } from '@sveltejs/kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { actions as entryActions } from './e/[slug]/+page.server.js';
import { actions as importActions } from './import/[job]/review/+page.server.js';
import { actions as planActions } from './proposals/[plan]/+page.server.js';
import { actions as inboxActions } from './proposals/+page.server.js';
import { GET as touch } from './e/[slug]/touch/+server.js';
import { POST as review } from './review/[proposal]/+server.js';
import { actions as precedenceActions } from './settings/precedence/+page.server.js';
import { POST as declare } from './table/context/+server.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

const unique = (prefix: string) => `${prefix}-${randomUUID().slice(0, 8)}`;

interface World {
	id: string;
	slug: string;
	userId: string;
	locals: App.Locals;
	entry: { id: string; slug: string };
}

/** A refusal in any of its shapes: a thrown HTTP error, a `fail()`, or the response's status. */
async function outcome(run: () => unknown): Promise<number> {
	try {
		const result = await run();
		return (result as { status?: number } | undefined)?.status ?? 200;
	} catch (err) {
		if (isHttpError(err)) return err.status;
		throw err;
	}
}

describe('no action of one world reaches another’s (LOR-1684)', () => {
	let db: Db;
	let mine: World;
	let theirs: World;
	let base: string;
	let myPlan: string;
	let myJob: string;

	async function makeWorld(label: string, baseUniverseId?: string): Promise<World> {
		const userId = unique(`${label}-gm`);
		await db.insert(user).values({ id: userId, name: label, email: `${userId}@example.test` });
		const [world] = await db
			.insert(universe)
			.values({
				ownerUserId: userId,
				name: label,
				slug: unique(label),
				kind: baseUniverseId ? 'derived' : 'homebrew',
				baseUniverseId
			})
			.returning();
		await db.insert(universeMember).values({ universeId: world!.id, userId, role: 'owner' });
		const [row] = await db
			.insert(entity)
			.values({
				universeId: world!.id,
				kindId: SHIPPED_ENTITY_KIND_ID.place,
				name: `${label} inn`,
				slug: unique('inn'),
				body: 'An inn.'
			})
			.returning();
		await db.insert(revision).values({
			universeId: world!.id,
			entityId: row!.id,
			authorKind: 'human',
			authorUserId: userId,
			name: row!.name,
			aliases: [],
			body: row!.body
		});
		return {
			id: world!.id,
			slug: world!.slug,
			userId,
			locals: { user: { id: userId }, locale: 'en' } as App.Locals,
			entry: { id: row!.id, slug: row!.slug }
		};
	}

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 3 });
		const owner = await makeWorld('base');
		base = owner.id;
		mine = await makeWorld('mine', base);
		theirs = await makeWorld('theirs');
		const [plan] = await db
			.insert(proposalPlan)
			.values({ universeId: mine.id, trigger: 'save', summary: 's', status: 'ready' })
			.returning();
		myPlan = plan!.id;
		const [job] = await db
			.insert(importJob)
			.values({
				universeId: mine.id,
				sourceType: 'obsidian',
				playbook: 'obsidian',
				playbookVersion: 1,
				artefactPath: '/tmp/none',
				artefactSha256: 'x'
			})
			.returning();
		myJob = job!.id;
	});

	afterAll(async () => {
		const worlds = await db
			.select({ id: universe.id, owner: universe.ownerUserId })
			.from(universe)
			.where(inArray(universe.id, [mine.id, theirs.id, base]));
		for (const id of [mine.id, theirs.id, base]) {
			await db.delete(universe).where(eq(universe.id, id));
		}
		for (const world of worlds) await db.delete(user).where(eq(user.id, world.owner));
		await closeDb(db);
	});

	type State = 'undrafted' | 'pending' | 'rejected' | 'accepted' | 'flag';

	async function theirProposal(state: State): Promise<string> {
		const [plan] = await db
			.insert(proposalPlan)
			.values({ universeId: theirs.id, trigger: 'save', summary: 's', status: 'ready' })
			.returning();
		const [row] = await db
			.insert(proposal)
			.values({
				universeId: theirs.id,
				planId: plan!.id,
				trigger: state === 'flag' ? 'audit' : 'save',
				kind: state === 'flag' ? 'flag' : 'update',
				targetEntityId: theirs.entry.id,
				patch:
					state === 'undrafted' || state === 'flag'
						? {}
						: { before: 'An inn.', after: 'A burned inn.' },
				rationale: 'r',
				evidence: [],
				outcome: 'pending'
			})
			.returning();
		if (state === 'rejected') {
			await rejectProposal(db, {
				universeId: theirs.id,
				proposalId: row!.id,
				decidedBy: theirs.userId
			});
		}
		if (state === 'accepted') {
			await acceptProposal(db, { proposalId: row!.id, decidedBy: theirs.userId });
		}
		return row!.id;
	}

	async function snapshot(proposalId: string) {
		return {
			proposal: (await db.select().from(proposal).where(eq(proposal.id, proposalId)))[0],
			body: (await db.select().from(entity).where(eq(entity.id, theirs.entry.id)))[0]!.body
		};
	}

	const event = (
		params: Record<string, string>,
		body: URLSearchParams | string,
		locals = mine.locals
	) =>
		({
			params: { universe: mine.slug, ...params },
			locals,
			request: new Request('http://test', {
				method: 'POST',
				headers: typeof body === 'string' ? { 'content-type': 'application/json' } : undefined,
				body
			})
		}) as never;

	const form = (fields: Record<string, string>) => new URLSearchParams(fields);
	const onTheirs = () => ({ slug: theirs.entry.slug });
	const reason = (proposalId: string) => form({ proposalId, reason: 'wrong' });
	const id = (proposalId: string) => form({ proposalId });
	const inbox = (name: keyof typeof inboxActions, body: URLSearchParams) =>
		inboxActions[name]!(event({}, body));
	const onPlan = (name: keyof typeof planActions, body: URLSearchParams) =>
		planActions[name]!(event({ plan: myPlan }, body));
	const onImport = (name: keyof typeof importActions, body: URLSearchParams) =>
		importActions[name]!(event({ job: myJob }, body));
	const onReview = (proposalId: string, body: Record<string, string>) =>
		review(event({ proposal: proposalId }, JSON.stringify(body)));

	const table: [string, State, (proposalId: string) => unknown][] = [
		['inbox reject', 'pending', (p) => inbox('reject', id(p))],
		['inbox reason', 'rejected', (p) => inbox('setRejectReason', reason(p))],
		['inbox undo', 'accepted', (p) => inbox('undo', id(p))],
		['inbox accept', 'pending', (p) => inbox('accept', id(p))],
		['plan drop', 'undrafted', (p) => onPlan('drop', id(p))],
		['plan reject', 'pending', (p) => onPlan('reject', id(p))],
		['plan reason', 'rejected', (p) => onPlan('setRejectReason', reason(p))],
		['plan undo', 'accepted', (p) => onPlan('undo', id(p))],
		['plan accept', 'pending', (p) => onPlan('accept', id(p))],
		['import reject', 'pending', (p) => onImport('reject', id(p))],
		['import reason', 'rejected', (p) => onImport('setRejectReason', reason(p))],
		['import undo', 'accepted', (p) => onImport('undo', id(p))],
		['import accept', 'pending', (p) => onImport('accept', id(p))],
		[
			'entry dismiss flag',
			'flag',
			(p) => entryActions.dismissFlag!(event({ slug: mine.entry.slug }, id(p)))
		],
		['entry drop', 'undrafted', (p) => entryActions.drop!(event({ slug: mine.entry.slug }, id(p)))],
		['entry drop by their slug', 'undrafted', (p) => entryActions.drop!(event(onTheirs(), id(p)))],
		[
			'entry draft by their slug',
			'undrafted',
			() => entryActions.draft!(event(onTheirs(), form({})))
		],
		['entry read state by their slug', 'undrafted', () => touch(event(onTheirs(), form({})))],
		['review accept', 'pending', (p) => onReview(p, { action: 'accept' })],
		['review reject', 'pending', (p) => onReview(p, { action: 'reject' })],
		['review reason', 'rejected', (p) => onReview(p, { action: 'reason', reason: 'wrong' })],
		['review undo', 'accepted', (p) => onReview(p, { action: 'undo' })]
	];

	it.each(table)('%s', async (_name, state, run) => {
		const proposalId = await theirProposal(state);
		const before = await snapshot(proposalId);
		expect(await outcome(() => run(proposalId))).toBeGreaterThanOrEqual(400);
		expect(await snapshot(proposalId)).toEqual(before);
	});

	it('refuses a table context that names another world’s place or session', async () => {
		for (const body of [
			{ placeEntityId: theirs.entry.id },
			{ placeEntityId: mine.entry.id, sessionEntityId: theirs.entry.id }
		]) {
			expect(await outcome(() => declare(event({}, JSON.stringify(body))))).toBe(404);
		}
		const rows = await db
			.select()
			.from(sessionContext)
			.where(eq(sessionContext.universeId, mine.id));
		expect(rows).toEqual([]);
	});

	it('refuses a precedence note that names another world’s entry or source', async () => {
		const source = async (universeId: string) => {
			const [row] = await db
				.insert(dataSource)
				.values({ universeId, type: 'wiki', name: unique('source') })
				.returning();
			return row!.id;
		};
		const baseSource = await source(base);
		const theirSource = await source(theirs.id);
		const add = (entityId: string, dataSourceId: string) =>
			precedenceActions.addSupersede!(
				event({}, form({ entityId, dataSourceId, sourceUrl: unique('https://x.test/') }))
			);

		expect(await outcome(() => add(theirs.entry.id, baseSource))).toBeGreaterThanOrEqual(400);
		expect(await outcome(() => add(mine.entry.id, theirSource))).toBeGreaterThanOrEqual(400);
		expect(await db.select().from(supersede).where(eq(supersede.universeId, mine.id))).toEqual([]);
		expect(await outcome(() => add(mine.entry.id, baseSource))).toBe(200);
	});
});
