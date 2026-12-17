/**
 * LOR-1234: the GM's two edits of time, through the routes they post to. An entry's relations
 * panel sets when a relationship holds (`?/setInterval` on the entry page), and the editor of a
 * session sets its place on the table's timeline (`?/setOrdinal`). Each refusal is said in the
 * GM's language and writes nothing, a viewer is refused whole, and the entry page's loader
 * carries the interval and the sessions the form offers.
 */
import { randomUUID } from 'node:crypto';
import { closeDb, createDb, eq, type Db } from '@canonry/db';
import {
	claim,
	entity,
	relationType,
	SHIPPED_ENTITY_KIND_ID,
	universe,
	universeMember,
	user
} from '@canonry/db/schema';
import { isHttpError } from '@sveltejs/kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { actions as editActions } from './edit/+page.server.js';
import { actions as entryActions, load as entryLoad } from './+page.server.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

const unique = (prefix: string) => `${prefix}-${randomUUID().slice(0, 8)}`;

type Failure = { status: number; data: { intervalError?: string; ordinalError?: string } };

describe('editing time from the entry page and the session editor (LOR-1234)', () => {
	let db: Db;
	let gm: App.Locals;
	let viewer: App.Locals;
	let gmId: string;
	let viewerId: string;
	let universeId: string;
	let universeSlug: string;
	let aldric: { id: string; slug: string };
	let watch: { id: string };
	let sessions: Array<{ id: string; slug: string }>;
	let claimId: string;
	let otherClaimId: string;

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 3 });
		const mk = async (label: string) => {
			const id = unique(label);
			await db.insert(user).values({ id, name: label, email: `${id}@example.test` });
			return { id, locals: { user: { id }, locale: 'en' } as App.Locals };
		};
		const g = await mk('interval-gm');
		const v = await mk('interval-viewer');
		gmId = g.id;
		viewerId = v.id;
		gm = g.locals;
		viewer = v.locals;
		universeSlug = unique('interval-edit');
		const [uni] = await db
			.insert(universe)
			.values({ ownerUserId: gmId, name: 'Interval Edit', slug: universeSlug, kind: 'homebrew' })
			.returning();
		universeId = uni!.id;
		await db.insert(universeMember).values([
			{ universeId, userId: gmId, role: 'owner' },
			{ universeId, userId: viewerId, role: 'viewer' }
		]);
		sessions = [];
		for (let i = 1; i <= 6; i += 1) {
			const [row] = await db
				.insert(entity)
				.values({
					universeId,
					kindId: SHIPPED_ENTITY_KIND_ID.session,
					name: `Session ${i}`,
					slug: unique(`session-${i}`)
				})
				.returning();
			sessions.push({ id: row!.id, slug: row!.slug });
		}
		const [a, w, other] = await db
			.insert(entity)
			.values([
				{
					universeId,
					kindId: SHIPPED_ENTITY_KIND_ID.character,
					name: 'Aldric',
					slug: unique('aldric')
				},
				{
					universeId,
					kindId: SHIPPED_ENTITY_KIND_ID.faction,
					name: 'The Watch',
					slug: unique('watch')
				},
				{
					universeId,
					kindId: SHIPPED_ENTITY_KIND_ID.character,
					name: 'Stranger',
					slug: unique('stranger')
				}
			])
			.returning();
		aldric = { id: a!.id, slug: a!.slug };
		watch = { id: w!.id };
		const [member] = await db
			.select({ id: relationType.id })
			.from(relationType)
			.where(eq(relationType.key, 'member_of'))
			.limit(1);
		const [first] = await db
			.insert(claim)
			.values({
				universeId,
				predicateId: member!.id,
				subjectEntityId: aldric.id,
				objectEntityId: watch.id,
				sourceKind: 'gm',
				authorKind: 'human'
			})
			.returning();
		claimId = first!.id;
		const [second] = await db
			.insert(claim)
			.values({
				universeId,
				predicateId: member!.id,
				subjectEntityId: other!.id,
				objectEntityId: watch.id,
				sourceKind: 'gm',
				authorKind: 'human'
			})
			.returning();
		otherClaimId = second!.id;
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
		for (const id of [gmId, viewerId]) await db.delete(user).where(eq(user.id, id));
		await closeDb(db);
	});

	const formEvent = (locals: App.Locals, slug: string, fields: Array<[string, string]>) => {
		const body = new FormData();
		for (const [key, value] of fields) body.append(key, value);
		return {
			request: new Request('http://localhost/x', { method: 'POST', body }),
			params: { universe: universeSlug, slug },
			locals
		};
	};
	const setInterval = async (
		locals: App.Locals,
		fields: Array<[string, string]>,
		slug = aldric.slug
	) =>
		await entryActions.setInterval!(
			formEvent(locals, slug, fields) as Parameters<NonNullable<typeof entryActions.setInterval>>[0]
		);
	const setOrdinal = async (locals: App.Locals, slug: string, ordinal: string) =>
		await editActions.setOrdinal!(
			formEvent(locals, slug, [['ordinal', ordinal]]) as Parameters<
				NonNullable<typeof editActions.setOrdinal>
			>[0]
		);
	const stored = async (id: string) => {
		const [row] = await db.select().from(claim).where(eq(claim.id, id));
		return row!;
	};

	it('carries each relationship’s interval and the sessions to choose from to the panel', async () => {
		const data = (await entryLoad({
			params: { universe: universeSlug, slug: aldric.slug },
			locals: gm
		} as Parameters<typeof entryLoad>[0])) as unknown as {
			relations: Array<{ claimIds: string[]; validFrom: number | null; validTo: number | null }>;
			sessions: Array<{ ordinal: number; name: string }>;
			canWriteIntervals: boolean;
		};
		expect(data.relations).toHaveLength(1);
		expect(data.relations[0]).toMatchObject({
			claimIds: [claimId],
			validFrom: null,
			validTo: null
		});
		expect(data.sessions.map((s) => s.ordinal)).toEqual([1, 2, 3, 4, 5, 6]);
		expect(data.canWriteIntervals).toBe(true);
		const asViewer = (await entryLoad({
			params: { universe: universeSlug, slug: aldric.slug },
			locals: viewer
		} as Parameters<typeof entryLoad>[0])) as unknown as { canWriteIntervals: boolean };
		expect(asViewer.canWriteIntervals).toBe(false);
	});

	it('lets a GM end a relationship at session 5, with the date as the world says it', async () => {
		const result = await setInterval(gm, [
			['claimId', claimId],
			['validFrom', 'open'],
			['validTo', '5'],
			['validLabel', '  the third winter ']
		]);
		expect(result).toEqual({ intervalSaved: [claimId] });
		expect(await stored(claimId)).toMatchObject({
			validFrom: null,
			validTo: 5,
			validLabel: 'the third winter'
		});
		// And back to no limit, which is what clearing both selects says.
		await setInterval(gm, [
			['claimId', claimId],
			['validFrom', 'open'],
			['validTo', 'open'],
			['validLabel', '']
		]);
		expect(await stored(claimId)).toMatchObject({
			validFrom: null,
			validTo: null,
			validLabel: null
		});
	});

	it('refuses, in the GM’s language and without writing, what cannot be a relationship’s time', async () => {
		const attempt = async (fields: Array<[string, string]>, slug?: string) =>
			(await setInterval(gm, fields, slug)) as unknown as Failure;

		const reversed = await attempt([
			['claimId', claimId],
			['validFrom', '5'],
			['validTo', '2']
		]);
		expect(reversed.status).toBe(400);
		expect(reversed.data.intervalError).toBe('A relation cannot end before it starts');

		const nowhere = await attempt([
			['claimId', claimId],
			['validFrom', '9'],
			['validTo', 'open']
		]);
		expect(nowhere.status).toBe(400);
		expect(nowhere.data.intervalError).toBe('This universe has no session 9');

		// Each crafted value answers with its own reason, not "cannot end before it starts".
		const notANumber = await attempt([
			['claimId', claimId],
			['validTo', 'later']
		]);
		expect(notANumber.status).toBe(400);
		expect(notANumber.data.intervalError).toBe('A session is a whole number from 1');
		const zero = await attempt([
			['claimId', claimId],
			['validFrom', '0']
		]);
		expect(zero.status).toBe(400);
		expect(zero.data.intervalError).toBe('A session is a whole number from 1');
		const tooLong = await attempt([
			['claimId', claimId],
			['validLabel', 'x'.repeat(201)]
		]);
		expect(tooLong.status).toBe(400);
		expect(tooLong.data.intervalError).toBe('The in-world date can be at most 200 characters');

		const noClaim = await attempt([['validTo', '2']]);
		expect(noClaim.status).toBe(400);
		expect(noClaim.data.intervalError).toBe('Missing relation');

		// A claim between two other entries is not this entry's to change.
		const notHis = await attempt([
			['claimId', otherClaimId],
			['validTo', '2']
		]);
		expect(notHis.status).toBe(404);
		expect(await stored(otherClaimId)).toMatchObject({ validFrom: null, validTo: null });
		expect(await stored(claimId)).toMatchObject({ validFrom: null, validTo: null });
	});

	it('refuses a viewer outright', async () => {
		const err = await setInterval(viewer, [
			['claimId', claimId],
			['validTo', '2']
		]).catch((e: unknown) => e);
		expect(isHttpError(err) && err.status).toBe(403);
		expect(await stored(claimId)).toMatchObject({ validTo: null });
		const ordinalErr = await setOrdinal(viewer, sessions[0]!.slug, '9').catch((e: unknown) => e);
		expect(isHttpError(ordinalErr) && ordinalErr.status).toBe(403);
	});

	it('lets the editor of a session move it, unless a number is taken or a relation would change', async () => {
		const taken = (await setOrdinal(gm, sessions[0]!.slug, '3')) as unknown as Failure;
		expect(taken.status).toBe(409);
		expect(taken.data.ordinalError).toBe('Number 3 already belongs to Session 3');

		await setInterval(gm, [
			['claimId', claimId],
			['validFrom', 'open'],
			['validTo', '4']
		]);
		const crossing = (await setOrdinal(gm, sessions[1]!.slug, '8')) as unknown as Failure;
		expect(crossing.status).toBe(409);
		expect(crossing.data.ordinalError).toMatch(/would change what 1 relation means/);
		// The way out is named: which relation, between which entries, over what interval.
		expect((crossing.data as { ordinalBlockers?: unknown }).ordinalBlockers).toEqual([
			expect.objectContaining({
				id: claimId,
				predicate: 'member of',
				subject: { slug: aldric.slug, name: 'Aldric' },
				object: { slug: expect.any(String), name: 'The Watch' },
				validFrom: null,
				validTo: 4
			})
		]);

		const bad = (await setOrdinal(gm, sessions[1]!.slug, '0')) as unknown as Failure;
		expect(bad.status).toBe(400);
		expect(bad.data.ordinalError).toBe('A session number is a whole number from 1');

		const notASession = (await setOrdinal(gm, aldric.slug, '7')) as unknown as Failure;
		expect(notASession.status).toBe(400);
		expect(notASession.data.ordinalError).toBe('Only a session has a number');

		// Session 6 to 9 crosses nothing a relation ends at (4).
		const moved = await setOrdinal(gm, sessions[5]!.slug, '9');
		expect(moved).toEqual({ sessionOrdinal: 9 });
		const [row] = await db.select().from(entity).where(eq(entity.id, sessions[5]!.id));
		expect(row!.sessionOrdinal).toBe(9);
	});
});
