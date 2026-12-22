/**
 * LOR-1231: a GM writes a predicate on the relations page, and it reaches the catalogue only
 * through the proposal queue. Run against the real actions and a real Postgres, because what
 * matters is the whole road: the form's post, the pending proposal and the card the inbox draws
 * from it (the characteristics in words, the author, the author's own reason as its evidence),
 * the accept, and the row that results. The rules about which combinations are allowed are
 * pinned at the database in `packages/db/test/predicate-characteristics.test.ts`; here they are
 * only checked as far as the form's refusal and the nothing-was-written that follows.
 */
import { randomUUID } from 'node:crypto';
import { and, closeDb, createDb, eq, isNull, type Db } from '@canonry/db';
import { proposal, relationType, universe, universeMember, user } from '@canonry/db/schema';
import { isActionFailure } from '@sveltejs/kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { propagationGroupsForInbox } from '#lib/server/proposals.ts';
import { actions as inboxActions } from '../../proposals/+page.server.js';
import { actions, load } from './+page.server.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

function unique(prefix: string): string {
	return `${prefix}-${randomUUID().slice(0, 8)}`;
}

describe('/w/[universe]/relations: a GM proposes a predicate (LOR-1231)', () => {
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

	const propose = (fields: Array<[string, string]>, locale?: string) =>
		actions.proposeRelationType!(
			postEvent(fields, locale) as Parameters<NonNullable<typeof actions.proposeRelationType>>[0]
		) as Promise<{ action: string; proposedLabel?: string; error?: string }>;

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
			why: 'Aldric serves the Watch and I want that said once.',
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

	async function pendingFor(label: string) {
		const groups = await propagationGroupsForInbox(db, universeId);
		return groups
			.flatMap((group) => group.candidates)
			.find((candidate) => candidate.relationVocab?.label === label);
	}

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

	it('writes a pending proposal and not a catalogue row, and accepting it adds the predicate', async () => {
		const label = unique('serves');
		const result = await propose(fields(label, { functional: 'on', temporal: 'on' }));
		expect(result).toEqual({ action: 'propose', proposedLabel: label });

		// Nothing in the catalogue yet: guardrail 1's half.
		expect((await catalogue()).some((row) => row.label === label)).toBe(false);

		// The card says what is being asked, who wrote it and why: guardrail 3's half.
		const candidate = await pendingFor(label);
		expect(candidate?.proposal).toMatchObject({
			trigger: 'manual',
			authorKind: 'human',
			outcome: 'pending',
			rationale: 'Aldric serves the Watch and I want that said once.'
		});
		expect(candidate?.relationVocab).toMatchObject({
			kind: 'relation_type_new',
			allowedFrom: ['character'],
			allowedTo: ['faction'],
			characteristics: {
				origin: 'gm',
				objectKind: 'entity',
				functional: true,
				temporal: true,
				symmetric: false,
				transitive: false
			},
			relations: []
		});

		const accepted = await inboxActions.accept!({
			request: new Request('http://localhost/', {
				method: 'POST',
				body: (() => {
					const form = new FormData();
					form.set('proposalId', candidate!.proposal.id);
					return form;
				})()
			}),
			params: { universe: universeSlug },
			locals: { user: { id: ownerId }, locale: 'en' }
		} as Parameters<NonNullable<typeof inboxActions.accept>>[0]);
		expect(isActionFailure(accepted)).toBe(false);

		const created = (await catalogue()).find((row) => row.label === label);
		expect(created).toMatchObject({
			universeId,
			cardinality: 'many_to_one',
			functional: true,
			temporal: true,
			transitive: false,
			symmetric: false,
			objectKind: 'entity'
		});
		const [row] = await db.select().from(proposal).where(eq(proposal.id, candidate!.proposal.id));
		expect(row?.outcome).toBe('accepted');
	});

	it('proposes a literal predicate, worded once, with a value type and no range', async () => {
		const label = unique('status');
		await propose(
			fields(label, {
				objectKind: 'literal',
				valueType: 'text',
				allowedTo: null,
				inverseLabel: null
			})
		);
		const candidate = await pendingFor(label);
		expect(candidate?.relationVocab).toMatchObject({
			allowedFrom: ['character'],
			allowedTo: [],
			characteristics: { objectKind: 'literal', valueType: 'text', origin: 'gm' }
		});
		// A literal predicate says one thing both ways: the label.
		expect(candidate?.relationVocab?.inverseLabel).toBe(label);
	});

	it('proposes a functional value predicate: one value per subject at any moment', async () => {
		const label = unique('mood');
		await propose(
			fields(label, {
				objectKind: 'literal',
				valueType: 'text',
				cardinality: 'many_to_one',
				allowedTo: null,
				inverseLabel: null,
				functional: 'on'
			})
		);
		const candidate = await pendingFor(label);
		expect(candidate?.relationVocab?.characteristics).toMatchObject({
			objectKind: 'literal',
			functional: true,
			symmetric: false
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

	it('tells the GM, and writes nothing, when the label was taken between propose and accept', async () => {
		const label = unique('taken');
		await propose(fields(label));
		const candidate = await pendingFor(label);
		await db.insert(relationType).values({
			universeId,
			label,
			inverseLabel: label,
			cardinality: 'many_to_one',
			allowedFrom: ['character'],
			allowedTo: [],
			objectKind: 'literal',
			valueType: 'text'
		});
		const form = new FormData();
		form.set('proposalId', candidate!.proposal.id);
		const result = await inboxActions.accept!({
			request: new Request('http://localhost/', { method: 'POST', body: form }),
			params: { universe: universeSlug },
			locals: { user: { id: ownerId }, locale: 'en' }
		} as Parameters<NonNullable<typeof inboxActions.accept>>[0]);
		expect(isActionFailure(result) && result.status).toBe(409);
		expect(failureError(result)).toContain('Nothing was added');
	});

	it('refuses a contradiction with its reasons in the reader\u2019s language, and writes nothing', async () => {
		const label = unique('allies');
		const refusal = await propose(
			fields(label, { symmetric: 'on', cardinality: 'one_to_many', allowedTo: 'faction' }),
			'it'
		);
		// Both reasons, in Italian: the cardinality is lopsided and the two ends differ.
		expect(failureError(refusal)).toContain('uno a uno o molti a molti');
		expect(failureError(refusal)).toContain('stessi tipi ai due capi');
		expect(await pendingFor(label)).toBeUndefined();
	});

	it('asks for a reason, which is the proposal\u2019s evidence', async () => {
		const refusal = await propose(fields(unique('mute'), { why: '   ' }));
		expect(failureError(refusal)).toBe('Say why this predicate is needed.');
	});

	it('refuses a label the universe already has', async () => {
		const label = unique('twice');
		await propose(fields(label));
		const again = await propose(fields(label));
		expect(failureError(again)).toContain('already');
	});

	it('does not let a viewer propose', async () => {
		const viewerKey = unique('w1231-viewer');
		await db
			.insert(user)
			.values({ id: viewerKey, name: 'Viewer', email: `${viewerKey}@example.test` });
		await db.insert(universeMember).values({ universeId, userId: viewerKey, role: 'viewer' });
		const event = postEvent(fields(unique('nope')));
		event.locals = { user: { id: viewerKey }, locale: 'en' };
		await expect(
			actions.proposeRelationType!(
				event as Parameters<NonNullable<typeof actions.proposeRelationType>>[0]
			)
		).rejects.toMatchObject({ status: 403 });
		await db.delete(user).where(eq(user.id, viewerKey));
	});

	it('tells the GM, and writes nothing, when the predicate it was to pair with has gone', async () => {
		const [partner] = await db
			.insert(relationType)
			.values({
				universeId,
				label: unique('guards'),
				inverseLabel: 'guarded by',
				cardinality: 'many_to_many',
				allowedFrom: ['character'],
				allowedTo: ['character']
			})
			.returning();
		const label = unique('guarded');
		await propose(
			fields(label, {
				cardinality: 'many_to_many',
				allowedTo: 'character',
				inverseOfTypeId: partner!.id
			})
		);
		const candidate = await pendingFor(label);
		await db.delete(relationType).where(eq(relationType.id, partner!.id));

		const form = new FormData();
		form.set('proposalId', candidate!.proposal.id);
		const result = await inboxActions.accept!({
			request: new Request('http://localhost/', { method: 'POST', body: form }),
			params: { universe: universeSlug },
			locals: { user: { id: ownerId }, locale: 'en' }
		} as Parameters<NonNullable<typeof inboxActions.accept>>[0]);
		expect(isActionFailure(result)).toBe(true);
		expect(failureError(result)).toMatch(/inverse/);
		const [still] = await db.select().from(proposal).where(eq(proposal.id, candidate!.proposal.id));
		expect(still?.outcome).toBe('pending');
		const made = await db
			.select({ id: relationType.id })
			.from(relationType)
			.where(and(eq(relationType.universeId, universeId), eq(relationType.label, label)));
		expect(made).toEqual([]);
		// And the shipped rows were never touched by any of it.
		const [ally] = await db
			.select()
			.from(relationType)
			.where(and(eq(relationType.key, 'ally_of'), isNull(relationType.universeId)));
		expect(ally?.symmetric).toBe(true);
	});
});
