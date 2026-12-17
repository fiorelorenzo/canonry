/**
 * LOR-1306: the entry page's rule flags, through the loader and the action they post to. A flag
 * names the entries as they are named now (a rename needs no write to the flag), and "the reading
 * is wrong" refuses what it cannot do in the reader's language and with a 409 the panel shows,
 * writing nothing.
 */
import { randomUUID } from 'node:crypto';
import {
	and,
	closeDb,
	createDb,
	eq,
	isNull,
	lockDerivation,
	refreshDerivedClaims,
	type Db
} from '@canonry/db';
import {
	SHIPPED_ENTITY_KIND_ID,
	claim,
	entity,
	proposal,
	relationType,
	revision,
	universe,
	universeMember,
	user
} from '@canonry/db/schema';
import { isHttpError } from '@sveltejs/kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { actions, load } from './+page.server.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

const unique = (prefix: string) => `${prefix}-${randomUUID().slice(0, 8)}`;

describe('rule flags on the entry page (LOR-1306)', () => {
	let db: Db;
	let universeSlug: string;
	let universeId: string;
	let gmId: string;
	let viewerId: string;
	const ids: Record<string, string> = {};
	const slugs: Record<string, string> = {};
	const claimIds: Record<string, string> = {};
	let flagId: string;
	const sentence = 'Cairnmouth remembers him leading the watch.';

	const local = (userId: string, locale: 'en' | 'it' = 'en') =>
		({ user: { id: userId }, locale }) as App.Locals;

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 3 });
		gmId = unique('flag-gm');
		viewerId = unique('flag-viewer');
		for (const id of [gmId, viewerId]) {
			await db.insert(user).values({ id, name: id, email: `${id}@example.test` });
		}
		universeSlug = unique('rule-flags');
		const [uni] = await db
			.insert(universe)
			.values({ ownerUserId: gmId, name: 'Flags', slug: universeSlug, kind: 'homebrew' })
			.returning({ id: universe.id });
		universeId = uni!.id;
		await db.insert(universeMember).values([
			{ universeId, userId: gmId, role: 'owner' },
			{ universeId, userId: viewerId, role: 'viewer' }
		]);
		for (const [name, kind] of [
			['Aldric Vane', 'character'],
			['Valdoria', 'place'],
			['Cairnmouth', 'place']
		] as const) {
			const slug = unique(name.toLowerCase().replace(/ /g, '-'));
			const [row] = await db
				.insert(entity)
				.values({ universeId, kindId: SHIPPED_ENTITY_KIND_ID[kind], name, slug, body: sentence })
				.returning({ id: entity.id });
			ids[name] = row!.id;
			slugs[name] = slug;
		}
		const [located] = await db
			.select({ id: relationType.id })
			.from(relationType)
			.where(and(eq(relationType.key, 'located_in'), isNull(relationType.universeId)));
		const [rev] = await db
			.insert(revision)
			.values({
				universeId,
				entityId: ids['Aldric Vane']!,
				authorKind: 'human',
				authorUserId: gmId,
				name: 'Aldric Vane',
				aliases: [],
				body: sentence
			})
			.returning({ id: revision.id });
		await db.transaction(async (tx) => {
			await lockDerivation(tx, universeId);
			const base = {
				universeId,
				subjectEntityId: ids['Aldric Vane']!,
				predicateId: located!.id,
				authorKind: 'human' as const
			};
			const [stated] = await tx
				.insert(claim)
				.values({ ...base, objectEntityId: ids.Valdoria!, sourceKind: 'gm', validFrom: 1 })
				.returning({ id: claim.id });
			const [read] = await tx
				.insert(claim)
				.values({
					...base,
					objectEntityId: ids.Cairnmouth!,
					sourceKind: 'reading',
					sourceRevisionId: rev!.id,
					spanStart: 0,
					spanEnd: sentence.length,
					// Later than the other, so the pair always reads in this order.
					validFrom: 2
				})
				.returning({ id: claim.id });
			claimIds.stated = stated!.id;
			claimIds.read = read!.id;
			await refreshDerivedClaims(tx, universeId, { entityIds: Object.values(ids) });
		});
		const [flag] = await db
			.select({ id: proposal.id })
			.from(proposal)
			.where(and(eq(proposal.universeId, universeId), eq(proposal.trigger, 'rules')));
		flagId = flag!.id;
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
		for (const id of [gmId, viewerId]) await db.delete(user).where(eq(user.id, id));
		await closeDb(db);
	});

	const loadFlags = async (slug: string) =>
		(
			(await load({
				params: { universe: universeSlug, slug },
				locals: local(gmId)
			} as Parameters<typeof load>[0])) as unknown as {
				audit: {
					flags: Array<{
						kind: string;
						reason?: string;
						claims?: Array<{ line: string; quote: { entityName: string } | null }>;
					}>;
				};
			}
		).audit.flags;

	const post = (locals: App.Locals, fields: Array<[string, string]>) => {
		const body = new FormData();
		for (const [key, value] of fields) body.append(key, value);
		return actions.readingWrong!({
			request: new Request('http://localhost/x', { method: 'POST', body }),
			params: { universe: universeSlug, slug: slugs['Aldric Vane']! },
			locals
		} as Parameters<NonNullable<typeof actions.readingWrong>>[0]);
	};

	it('names the entries as they are named now, on the entry page, after a rename', async () => {
		const [flag] = await loadFlags(slugs.Cairnmouth!);
		expect(flag!.reason).toBe(
			'Aldric Vane is placed in Valdoria and in Cairnmouth from session 2, and neither is part of the other.'
		);
		await db
			.update(entity)
			.set({ name: 'Cairnmouth Harbour' })
			.where(eq(entity.id, ids.Cairnmouth!));
		await db
			.update(entity)
			.set({ name: 'Aldric the Broken' })
			.where(eq(entity.id, ids['Aldric Vane']!));
		const [renamed] = await loadFlags(slugs.Cairnmouth!);
		expect(renamed!.reason).toBe(
			'Aldric the Broken is placed in Valdoria and in Cairnmouth Harbour from session 2, and neither is part of the other.'
		);
		expect(renamed!.claims!.map((c) => c.line)).toEqual([
			'Aldric the Broken \u201clocated in\u201d Valdoria from session 1',
			'Aldric the Broken \u201clocated in\u201d Cairnmouth Harbour from session 2'
		]);
		expect(renamed!.claims![1]!.quote!.entityName).toBe('Aldric the Broken');
	});

	it('refuses a claim that was not read with a 409 in the reader\u2019s language, and writes nothing', async () => {
		const refused = (await post(local(gmId), [
			['proposalId', flagId],
			['claimId', claimIds.stated!]
		])) as { status: number; data: { error: string } };
		expect(refused.status).toBe(409);
		expect(refused.data.error).toBe('This claim cannot be corrected from here.');
		const italian = (await post(local(gmId, 'it'), [
			['proposalId', flagId],
			['claimId', claimIds.stated!]
		])) as { status: number; data: { error: string } };
		expect(italian.status).toBe(409);
		expect(italian.data.error).toBe('Questa affermazione non si pu\u00f2 correggere da qui.');
		const [still] = await db.select().from(proposal).where(eq(proposal.id, flagId));
		expect(still!.outcome).toBe('pending');
	});

	it('refuses a viewer whole, and a request with no claim with a 400', async () => {
		await expect(
			post(local(viewerId), [
				['proposalId', flagId],
				['claimId', claimIds.read!]
			])
		).rejects.toSatisfy((err) => isHttpError(err, 403));
		expect(await post(local(gmId), [['proposalId', flagId]])).toMatchObject({ status: 400 });
	});

	it('corrects the reading, and then refuses the same flag again as already answered', async () => {
		const ok = await post(local(gmId), [
			['proposalId', flagId],
			['claimId', claimIds.read!]
		]);
		expect(ok).toEqual({ id: flagId });
		expect(await loadFlags(slugs.Cairnmouth!)).toEqual([]);
		const again = (await post(local(gmId), [
			['proposalId', flagId],
			['claimId', claimIds.read!]
		])) as { status: number };
		expect(again.status).toBe(409);
	});
});
