/**
 * LOR-1231, LOR-2267: a GM writes a link type in the world's settings and it is in the
 * catalogue at once, guardrail 1 being about what a model produces. Run against the real
 * actions and a real Postgres: the form's post, the row that results, the record of who wrote
 * it, and nothing left waiting. Which combinations are allowed is pinned at the database in
 * `packages/db/test/predicate-characteristics.test.ts`; here they are only checked as far as
 * the form's refusal and the nothing-was-written that follows.
 */
import { randomUUID } from 'node:crypto';
import { and, closeDb, createDb, eq, type Db } from '@canonry/db';
import {
	claim,
	entity,
	proposal,
	relationType,
	relationTypeLabel,
	SHIPPED_ENTITY_KIND_ID,
	universe,
	user
} from '@canonry/db/schema';
import { isActionFailure } from '@sveltejs/kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { actions, load } from './+page.server.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

function unique(prefix: string): string {
	return `${prefix}-${randomUUID().slice(0, 8)}`;
}

describe('a GM’s own link type (LOR-1231, LOR-2267)', () => {
	let db: Db;
	let ownerId: string;
	let universeId: string;
	let universeSlug: string;

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 3 });
		const ownerKey = unique('w1231-owner');
		const [owner] = await db
			.insert(user)
			.values({ id: ownerKey, name: 'W1231 Owner', email: `${ownerKey}@example.test` })
			.returning({ id: user.id });
		if (!owner) throw new Error('user insert did not return a row');
		ownerId = owner.id;
		const [uni] = await db
			.insert(universe)
			.values({
				ownerUserId: ownerId,
				name: 'W1231 Universe',
				slug: unique('w1231-universe'),
				kind: 'homebrew'
			})
			.returning({ id: universe.id, slug: universe.slug });
		if (!uni) throw new Error('universe insert did not return a row');
		universeId = uni.id;
		universeSlug = uni.slug;
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
		await db.delete(user).where(eq(user.id, ownerId));
		await closeDb(db);
	});

	function postEvent(fields: Array<[string, string]>, locale = 'en') {
		const formData = new FormData();
		for (const [key, value] of fields) formData.append(key, value);
		return {
			request: new Request(`http://localhost/w/${universeSlug}/relations`, {
				method: 'POST',
				body: formData
			}),
			params: { universe: universeSlug },
			locals: { user: { id: ownerId }, locale }
		};
	}

	const create = (fields: Array<[string, string]>, locale?: string) =>
		actions.createRelationType!(
			postEvent(fields, locale) as Parameters<NonNullable<typeof actions.createRelationType>>[0]
		) as Promise<{ action: string; createdLabel?: string; error?: string }>;

	const remove = (typeId: string) =>
		actions.deleteRelationType!(
			postEvent([['typeId', typeId]]) as Parameters<
				NonNullable<typeof actions.deleteRelationType>
			>[0]
		);

	/** The fields a form posts for a plain entity predicate; a case overrides what it is about,
	 * and `null` leaves a field out, as an unticked box or a cleared range is. */
	function fields(
		label: string,
		overrides: Record<string, string | string[] | null> = {}
	): Array<[string, string]> {
		const merged: Record<string, string | string[] | null> = {
			label,
			inverseLabel: `${label} by`,
			cardinality: 'many_to_one',
			objectKind: 'entity',
			allowedFrom: ['character'],
			allowedTo: ['faction'],
			...overrides
		};
		return Object.entries(merged).flatMap(([key, value]) =>
			value === null ? [] : [value].flat().map((v): [string, string] => [key, v])
		);
	}

	/** The sentence an `ActionFailure` carries. */
	function failureError(result: unknown): string {
		if (isActionFailure(result)) {
			const data: unknown = result.data;
			if (typeof data === 'object' && data !== null && 'error' in data) {
				if (typeof data.error === 'string') return data.error;
			}
		}
		throw new Error('expected an ActionFailure carrying an error');
	}

	async function catalogue() {
		const data = (await load({
			params: { universe: universeSlug },
			url: new URL(`http://localhost/w/${universeSlug}/relations`),
			locals: { user: { id: ownerId }, locale: 'en' }
		} as Parameters<typeof load>[0])) as unknown as {
			types: { id: string; label: string; universeId: string | null; [key: string]: unknown }[];
		};
		return data.types;
	}

	const pending = () =>
		db
			.select({ id: proposal.id })
			.from(proposal)
			.where(and(eq(proposal.universeId, universeId), eq(proposal.outcome, 'pending')));
	const own = async (label: string) => (await catalogue()).find((row) => row.label === label);

	it('lists the shipped catalogue with its characteristics', async () => {
		const shipped = (await catalogue()).filter((row) => row.universeId === null);
		const ally = shipped.find((row) => row.label === 'ally of');
		expect(ally).toMatchObject({
			symmetric: true,
			temporal: true,
			objectKind: 'entity',
			inverseOf: ally?.id
		});
		expect(shipped.find((row) => row.label === 'part of')).toMatchObject({
			transitive: true,
			functional: true
		});
	});

	it('is in the catalogue at once, on record as the GM’s, with nothing left to decide', async () => {
		const label = unique('serves');
		const result = await create(fields(label, { functional: 'on', temporal: 'on' }));
		expect(result).toEqual({ action: 'create', createdLabel: label });

		const created = await own(label);
		expect(created).toMatchObject({
			universeId,
			cardinality: 'many_to_one',
			functional: true,
			temporal: true,
			transitive: false,
			symmetric: false,
			objectKind: 'entity',
			allowedFrom: ['character'],
			allowedTo: ['faction']
		});
		const records = await db.select().from(proposal).where(eq(proposal.universeId, universeId));
		expect(records).toContainEqual(
			expect.objectContaining({
				origin: 'gm',
				trigger: 'manual',
				authorKind: 'human',
				outcome: 'accepted'
			})
		);
		expect(await pending()).toEqual([]);
	});

	it('words a value type once, with a value type and no range, and may be functional', async () => {
		const label = unique('status');
		await create(
			fields(label, {
				objectKind: 'literal',
				valueType: 'text',
				cardinality: 'many_to_one',
				allowedTo: null,
				inverseLabel: null,
				functional: 'on'
			})
		);
		expect(await own(label)).toMatchObject({
			objectKind: 'literal',
			valueType: 'text',
			inverseLabel: label,
			functional: true,
			allowedTo: []
		});
	});

	it('widens a value predicate\u2019s domain but answers a range with a 4xx, not a 500', async () => {
		const [literal] = await db
			.insert(relationType)
			.values({
				universeId,
				label: unique('rank'),
				inverseLabel: 'rank',
				cardinality: 'many_to_one',
				allowedFrom: ['character'],
				allowedTo: [],
				objectKind: 'literal',
				valueType: 'text'
			})
			.returning();
		const widen = (fields: Array<[string, string]>) =>
			actions.widenRelationType!(
				postEvent([['typeId', literal!.id], ...fields]) as Parameters<
					NonNullable<typeof actions.widenRelationType>
				>[0]
			);
		const refused = await widen([['addTo', 'place']]);
		expect(isActionFailure(refused) && refused.status).toBe(400);
		expect(failureError(refused)).toContain('no range');
		expect(isActionFailure(await widen([['addFrom', 'faction']]))).toBe(false);
	});

	it('refuses a contradiction with its reasons in the reader\u2019s language, and writes nothing', async () => {
		const label = unique('allies');
		const refusal = await create(
			fields(label, { symmetric: 'on', cardinality: 'one_to_many', allowedTo: 'faction' }),
			'it'
		);
		// Both reasons, in Italian: the cardinality is lopsided and the two ends differ.
		expect(failureError(refusal)).toContain('uno a uno o molti a molti');
		expect(failureError(refusal)).toContain('stessi tipi ai due capi');
		expect(await own(label)).toBeUndefined();
	});

	it('refuses a name a type already goes by, in any language', async () => {
		const label = unique('twice');
		await create(fields(label));
		expect(failureError(await create(fields(label)))).toContain('already');

		const reading = unique('serve');
		await db.insert(relationTypeLabel).values({
			relationTypeId: (await own(label))!.id,
			locale: 'it',
			label: reading,
			inverseLabel: `${reading} da`,
			authorKind: 'human'
		});
		expect(failureError(await create(fields(reading.toUpperCase())))).toContain('already');
	});

	it('deletes a type nothing is said with, and keeps one a link uses', async () => {
		const spare = unique('spare');
		await create(fields(spare));
		expect(await remove((await own(spare))!.id)).toEqual({ action: 'delete' });
		expect(await own(spare)).toBeUndefined();

		const used = unique('used');
		await create(fields(used));
		const type = (await own(used))!;
		const entry = async (kind: 'character' | 'faction') => {
			const [row] = await db
				.insert(entity)
				.values({
					universeId,
					kindId: SHIPPED_ENTITY_KIND_ID[kind],
					name: unique(kind),
					slug: unique(kind),
					body: ''
				})
				.returning({ id: entity.id });
			return row!.id;
		};
		await db.insert(claim).values({
			universeId,
			subjectEntityId: await entry('character'),
			predicateId: type.id,
			objectEntityId: await entry('faction'),
			sourceKind: 'gm',
			authorKind: 'human'
		});
		const refused = await remove(type.id);
		expect(isActionFailure(refused) && refused.status).toBe(409);
		expect(await own(used)).toBeDefined();
	});
});
