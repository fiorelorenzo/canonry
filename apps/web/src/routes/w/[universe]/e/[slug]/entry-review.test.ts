/**
 * LOR-1594: the pane beside an entry, through the route it posts to. What the entry's own saves
 * touch is listed with its sentence, drafted only from the draft action and only for this
 * entry's candidates, and dropped only within them; a viewer gets none of it.
 */
import { randomUUID } from 'node:crypto';
import { closeDb, createDb, eq, type Db } from '@canonry/db';
import {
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
import type { EntryReview } from '#lib/server/entry-review.ts';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const prompts = vi.hoisted(() => [] as string[]);

vi.mock('#lib/server/copilot.ts', async (original) => ({
	...(await original<typeof import('#lib/server/copilot.ts')>()),
	modelFactory: () =>
		new MockLanguageModelV4({
			doGenerate: async (options) => {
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

const { actions, load } = await import('./+page.server.js');

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

const unique = (prefix: string) => `${prefix}-${randomUUID().slice(0, 8)}`;

type Loaded = { review: EntryReview | null };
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
			['Ledger', 'A bank.']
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
		await actions.draft!(event(gm));
		const patchOf = async (key: string) =>
			(await db.select().from(proposal).where(eq(proposal.id, proposals[key]!)))[0]!.patch;
		expect(await patchOf('ratAgain')).toMatchObject({ after: 'A new body.' });
		expect(await exists('rat')).toBe(false);
		expect(await patchOf('elsewhere')).toEqual({});
		expect(await patchOf('watch')).toMatchObject({ after: 'A lost watch.' });
		expect(prompts).toHaveLength(1);
		expect(prompts[0]).toContain('added: Aldric was discharged.');
	});

	it('refuses a viewer’s save', async () => {
		expect(await refusal(() => actions.save!(event(viewer, { body: 'x' })))).toBe(403);
	});
});
