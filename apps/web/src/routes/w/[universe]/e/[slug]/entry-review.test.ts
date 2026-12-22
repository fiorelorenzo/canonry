/**
 * LOR-1594: the pane beside an entry, through the route it posts to. What the entry's own saves
 * touch is listed with its sentence, drafted only from the draft action and only for this
 * entry's candidates, and dropped only within them; a viewer gets none of it.
 */
import { randomUUID } from 'node:crypto';
import { InsufficientCreditsError } from '@canonry/ai';
import { AUDIT_PAIR_CAP } from '@canonry/copilot';
import { closeDb, createDb, eq, priceOf, type Db } from '@canonry/db';
import {
	canonSaveJob,
	entity,
	operationPrice,
	proposal,
	proposalPlan,
	revision,
	SHIPPED_ENTITY_KIND_ID,
	universe,
	universeMember,
	user
} from '@canonry/db/schema';
import { isHttpError } from '@sveltejs/kit';
import type * as Copilot from '#lib/server/copilot.ts';
import type { EntryReview } from '#lib/server/entry-review.ts';
import type * as JobStore from '#lib/server/jobs/store.ts';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { actions, load } from './+page.server.js';

const prompts = vi.hoisted(() => [] as string[]);
/** What the model throws instead of answering, when a test sets it. */
const modelFails = vi.hoisted(() => ({ with: null as Error | null }));

vi.mock('#lib/server/copilot.ts', async (original) => ({
	...(await original<typeof Copilot>()),
	modelFactory: () =>
		new MockLanguageModelV4({
			doGenerate: async (options) => {
				if (modelFails.with) throw modelFails.with;
				prompts.push(JSON.stringify(options.prompt));
				return {
					content: [{ type: 'text', text: JSON.stringify({ summary: 'S', after: 'A new body.' }) }],
					finishReason: { unified: 'stop', raw: undefined },
					usage: {
						inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
						outputTokens: { total: 1, text: 1, reasoning: 0 }
					},
					warnings: []
				};
			}
		})
}));

/** Runs right before the load reads the save job, as a job finishing at that moment would. */
const atJobRead = vi.hoisted(() => ({ run: null as null | (() => Promise<void>) }));

vi.mock('#lib/server/jobs/store.ts', async (original) => {
	const real = await original<typeof JobStore>();
	return {
		...real,
		latestSaveJob: async (...args: Parameters<typeof real.latestSaveJob>) => {
			await atJobRead.run?.();
			return real.latestSaveJob(...args);
		}
	};
});

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

const unique = (prefix: string) => `${prefix}-${randomUUID().slice(0, 8)}`;

type Loaded = { review: EntryReview | null; savePrice: number };
const loaded = async (event: Parameters<typeof load>[0]) => (await load(event)) as Loaded;
/** An action's refusal, whether it throws or rejects. */
const refusal = async (run: () => unknown) => {
	try {
		await run();
		return null;
	} catch (err) {
		return isHttpError(err) ? err.status : err;
	}
};

describe('the pane about change beside an entry (LOR-1594)', () => {
	let db: Db;
	let gm: App.Locals;
	let viewer: App.Locals;
	let ids: string[];
	let universeId: string;
	let universeSlug: string;
	let aldricSlug: string;
	const entries: Record<string, string> = {};
	const proposals: Record<string, string> = {};

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 3 });
		await db
			.insert(operationPrice)
			.values({ operation: 'propagate.diff', label: 'Diff', credits: 1, kind: 'generation' })
			.onConflictDoNothing({ target: operationPrice.operation });
		const mk = async (label: string) => {
			const id = unique(label);
			await db.insert(user).values({ id, name: label, email: `${id}@example.test` });
			return { id, locals: { user: { id }, locale: 'en' } as App.Locals };
		};
		const g = await mk('pane-gm');
		const v = await mk('pane-viewer');
		ids = [g.id, v.id];
		gm = g.locals;
		viewer = v.locals;
		universeSlug = unique('pane');
		const [uni] = await db
			.insert(universe)
			.values({ ownerUserId: g.id, name: 'Pane', slug: universeSlug, kind: 'homebrew' })
			.returning();
		universeId = uni!.id;
		await db.insert(universeMember).values([
			{ universeId, userId: g.id, role: 'owner' },
			{ universeId, userId: v.id, role: 'viewer' }
		]);

		for (const [name, body] of [
			['Aldric', 'Aldric was discharged.'],
			['Rat', 'Aldric drinks here.'],
			['Watch', 'A watch.'],
			['Ledger', 'A bank.'],
			['Salt', 'A salt pan.']
		] as const) {
			const slug = unique(name.toLowerCase());
			const [row] = await db
				.insert(entity)
				.values({ universeId, kindId: SHIPPED_ENTITY_KIND_ID.place, name, slug, body })
				.returning();
			entries[name] = row!.id;
			if (name === 'Aldric') aldricSlug = slug;
		}

		const rev = async (body: string, parentRevisionId?: string) => {
			const [row] = await db
				.insert(revision)
				.values({
					universeId,
					entityId: entries.Aldric!,
					parentRevisionId,
					authorKind: 'human',
					authorUserId: g.id,
					name: 'Aldric',
					aliases: [],
					body
				})
				.returning();
			return row!.id;
		};
		const before = await rev('Aldric leads the watch.');
		const after = await rev('Aldric was discharged.', before);

		const plan = async (trigger: string, triggerRevisionId: string | null) => {
			const [row] = await db
				.insert(proposalPlan)
				.values({
					universeId,
					trigger: 'save',
					triggerEntityId: entries[trigger],
					triggerRevisionId,
					summary: 's',
					status: 'ready'
				})
				.returning();
			return row!.id;
		};
		const mine = await plan('Aldric', after);
		const other = await plan('Rat', null);
		const candidate = async (
			key: string,
			planId: string,
			target: string,
			patch: unknown,
			evidence: unknown = []
		) => {
			const [row] = await db
				.insert(proposal)
				.values({
					universeId,
					planId,
					trigger: 'save',
					kind: 'update',
					targetEntityId: entries[target],
					patch,
					rationale: `because ${key}`,
					evidence,
					outcome: 'pending'
				})
				.returning();
			proposals[key] = row!.id;
		};
		await candidate('rat', mine, 'Rat', {}, [
			{
				kind: 'mention',
				direction: 'reverse',
				matchedText: 'Aldric',
				sourceSentence: '[[Aldric]] drinks here.'
			}
		]);
		await candidate('ledger', mine, 'Ledger', {});
		await candidate('watch', mine, 'Watch', { before: 'A watch.', after: 'A lost watch.' });
		await candidate('elsewhere', other, 'Watch', {});
		// A second save of the same entry, listing Rat again before anything was drafted.
		const later = await plan('Aldric', null);
		await candidate('ratAgain', later, 'Rat', {});

		const draft = async (key: string, entityId: string) => {
			await db.insert(proposal).values({
				universeId,
				trigger: 'save',
				kind: 'draft_entity',
				patch: { type: 'place', name: key, slug: key, aliases: [], body: '' },
				rationale: 'r',
				evidence: [{ kind: 'entry_quote', entityId, entityName: 'x', quote: `At the ${key}.` }],
				outcome: 'pending'
			});
		};
		await draft('Tide Market', entries.Aldric!);
		await draft('Salt Yard', entries.Rat!);
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
		for (const id of ids) await db.delete(user).where(eq(user.id, id));
		await closeDb(db);
	});

	const event = (locals: App.Locals, form?: Record<string, string>) =>
		({
			params: { universe: universeSlug, slug: aldricSlug },
			locals,
			request: new Request('http://test', {
				method: 'POST',
				body: new URLSearchParams(form ?? {})
			})
		}) as Parameters<NonNullable<typeof actions.drop>>[0] & Parameters<typeof load>[0];

	const exists = async (key: string) =>
		(await db.select().from(proposal).where(eq(proposal.id, proposals[key]!))).length === 1;

	it('lists what this entry’s saves touch, each with its sentence, and the names read in it', async () => {
		const { review } = await loaded(event(gm));
		// One row per entry, the newest save's.
		expect(review!.undrafted.map((c) => [c.name, c.rationale, c.sentence])).toEqual([
			['Rat', 'because ratAgain', null],
			[
				'Ledger',
				'because ledger',
				{ quote: 'Aldric was discharged.', from: 'changed', entryName: 'Aldric' }
			]
		]);
		expect(review!.drafted.map((c) => c.id)).toEqual([proposals.watch]);
		expect(review!.sentences[proposals.watch!]).toEqual({
			quote: 'Aldric was discharged.',
			from: 'changed',
			entryName: 'Aldric'
		});
		expect(review!.newNames.map((n) => [n.name, n.quote])).toEqual([
			['Tide Market', 'At the Tide Market.']
		]);
	});

	it('gives a viewer no review, and refuses them a drop and a draft', async () => {
		expect((await loaded(event(viewer))).review).toBeNull();
		for (const act of [actions.drop!, actions.draft!]) {
			expect(await refusal(() => act(event(viewer, { proposalId: proposals.ledger! })))).toBe(403);
		}
		expect(await exists('ledger')).toBe(true);
	});

	it('drops only a candidate of this entry’s own saves', async () => {
		const refused = (await actions.drop!(event(gm, { proposalId: proposals.elsewhere! }))) as {
			status: number;
		};
		expect(refused.status).toBe(404);
		expect(await exists('elsewhere')).toBe(true);

		await actions.drop!(event(gm, { proposalId: proposals.ledger! }));
		expect(await exists('ledger')).toBe(false);
		expect(await exists('ratAgain')).toBe(true);
	});

	it('drafts one per entry, only this entry’s, against the edit that found them', async () => {
		await actions.draft!(event(gm, { proposalId: proposals.ratAgain! }));
		const patchOf = async (key: string) =>
			(await db.select().from(proposal).where(eq(proposal.id, proposals[key]!)))[0]!.patch;
		expect(await patchOf('ratAgain')).toMatchObject({ after: 'A new body.' });
		expect(await exists('rat')).toBe(false);
		expect(await patchOf('elsewhere')).toEqual({});
		expect(await patchOf('watch')).toMatchObject({ after: 'A lost watch.' });
		expect(prompts).toHaveLength(1);
		expect(prompts[0]).toContain('added: Aldric was discharged.');
	});

	it('shows on Save the most a save can spend, and nothing with generation off', async () => {
		const price = async (operation: 'reading.extract' | 'propagate.plan' | 'audit.flag') =>
			(await priceOf(db, operation)).credits;
		const ceiling =
			(await price('reading.extract')) +
			(await price('propagate.plan')) +
			AUDIT_PAIR_CAP * (await price('audit.flag'));
		expect(ceiling).toBeGreaterThan(0);
		expect((await loaded(event(gm))).savePrice).toBe(ceiling);
		expect((await loaded(event(viewer))).savePrice).toBe(0);

		await db.update(universe).set({ aiEnabled: false }).where(eq(universe.id, universeId));
		expect((await loaded(event(gm))).savePrice).toBe(0);
		await db.update(universe).set({ aiEnabled: true }).where(eq(universe.id, universeId));
	});

	it('never answers that a save was read without what the read found', async () => {
		const [saved] = await db
			.insert(revision)
			.values({
				universeId,
				entityId: entries.Aldric!,
				authorKind: 'human',
				name: 'Aldric',
				aliases: [],
				body: 'Aldric left.'
			})
			.returning();
		// The job finishes, its plan first, while the load is under way.
		atJobRead.run = async () => {
			atJobRead.run = null;
			const [plan] = await db
				.insert(proposalPlan)
				.values({
					universeId,
					trigger: 'save',
					triggerEntityId: entries.Aldric,
					triggerRevisionId: saved!.id,
					summary: 's',
					status: 'ready'
				})
				.returning();
			await db.insert(proposal).values({
				universeId,
				planId: plan!.id,
				trigger: 'save',
				kind: 'update',
				targetEntityId: entries.Salt,
				patch: {},
				rationale: 'because salt',
				evidence: [],
				outcome: 'pending'
			});
			await db.insert(canonSaveJob).values({
				universeId,
				entityId: entries.Aldric!,
				entityName: 'Aldric',
				userId: ids[0]!,
				oldBody: 'Aldric was discharged.',
				newBody: 'Aldric left.',
				triggerRevisionId: saved!.id,
				locale: 'en',
				status: 'done',
				runAfter: new Date()
			});
		};
		const { review } = await loaded(event(gm));
		expect(review!.job).toEqual({
			revisionId: saved!.id,
			revisionAt: saved!.createdAt.getTime(),
			state: 'done'
		});
		expect(review!.undrafted.map((c) => c.rationale)).toContain('because salt');
	});

	/** Undrafted candidates of this entry's saves, one per named entry, as a new save lists them. */
	async function listed(...targets: string[]) {
		const [plan] = await db
			.insert(proposalPlan)
			.values({
				universeId,
				trigger: 'save',
				triggerEntityId: entries.Aldric,
				summary: 's',
				status: 'ready'
			})
			.returning();
		const rows = await db
			.insert(proposal)
			.values(
				targets.map((target) => ({
					universeId,
					planId: plan!.id,
					trigger: 'save' as const,
					kind: 'update' as const,
					targetEntityId: entries[target],
					patch: {},
					rationale: target,
					evidence: [],
					outcome: 'pending' as const
				}))
			)
			.returning();
		return rows.map((row) => row.id);
	}
	const patchById = async (id: string) =>
		(await db.select().from(proposal).where(eq(proposal.id, id)))[0]?.patch;
	const post = (action: 'draft' | 'drop' | 'save', fields: [string, string][], locals = gm) =>
		actions[action]!({
			...event(locals),
			request: new Request('http://test', {
				method: 'POST',
				body: new URLSearchParams(fields)
			})
		});

	it('drafts what the button listed, and not what turned up since', async () => {
		const [watch] = await listed('Watch');
		const [ledger] = await listed('Ledger');
		await post('draft', [['proposalId', watch!]]);
		expect(await patchById(watch!)).toMatchObject({ after: 'A new body.' });
		expect(await patchById(ledger!)).toEqual({});
	});

	it('says in the reader’s language that the credits ran out, and drops nothing', async () => {
		const [older] = await listed('Salt');
		const [newer] = await listed('Salt');
		modelFails.with = new InsufficientCreditsError(ids[0]!, 1, 0);
		const refused = (await post('draft', [['proposalId', newer!]], {
			...gm,
			locale: 'it'
		})) as { status: number; data: { draftError: string } };
		modelFails.with = null;
		expect(refused.status).toBe(402);
		expect(refused.data.draftError).toContain('crediti');
		expect([await patchById(older!), await patchById(newer!)]).toEqual([{}, {}]);
	});

	it('answers a refused drop in the reader’s language', async () => {
		const refused = (await post('drop', [['proposalId', randomUUID()]], {
			...gm,
			locale: 'it'
		})) as { status: number; data: { dropError: string } };
		expect(refused.data.dropError).toBe(
			'Non è stato possibile toglierla: nel frattempo è cambiata.'
		);
	});

	it('does not save over text the writer has not seen', async () => {
		const stored = async () =>
			(await db.select().from(entity).where(eq(entity.id, entries.Aldric!)))[0]!.body;
		const now = await stored();
		const refused = (await post('save', [
			['body', 'Mine.'],
			['base', 'What I started from.']
		])) as { status: number; data: { conflict: string } };
		expect([refused.status, refused.data.conflict, await stored()]).toEqual([409, now, now]);
		await post('save', [
			['body', 'Mine.'],
			['base', refused.data.conflict]
		]);
		expect(await stored()).toBe('Mine.');
	});

	it('does not wait for a read of an empty entry saved empty', async () => {
		await db.update(entity).set({ body: '' }).where(eq(entity.id, entries.Aldric!));
		const answer = (await post('save', [
			['body', ''],
			['base', '']
		])) as { saved: { nothingToRead: boolean } };
		expect(answer.saved.nothingToRead).toBe(true);
	});

	it('refuses a viewer’s save', async () => {
		expect(await refusal(() => actions.save!(event(viewer, { body: 'x' })))).toBe(403);
	});
});
