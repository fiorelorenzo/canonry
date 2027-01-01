/**
 * LOR-1601: what the reveal page previews is what `/p` renders after the reveal. Runs the real
 * handlers of the reveal page, its preview endpoint and `/p/<universe>/<entry>` against a real
 * Postgres.
 */
import { randomUUID } from 'node:crypto';
import { closeDb, createDb, type Db, eq, revealedDrift, type RevealOffer } from '@canonry/db';
import { playerAddress } from '@canonry/lang';
import {
	claim,
	entity,
	relationType,
	revelation,
	revision,
	SHIPPED_ENTITY_KIND_ID,
	universe,
	universeMember,
	user
} from '@canonry/db/schema';
import { isHttpError } from '@sveltejs/kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { RevealPreview } from '#lib/server/reveal.ts';
import { load as playersPage } from '../../../../p/[universe]/[slug]/+page.server.js';
import { actions, load } from './[slug]/+page.server.js';
import { POST } from './[slug]/preview/+server.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

const unique = (prefix: string) => `${prefix}-${randomUUID().slice(0, 8)}`;

const BODY = `Aldric was a captain. He serves [[The Ledger]].

## Habits

He counts exits.

:::secret
He owes Sennah.
:::
`;

/** When something was revealed differs between a preview and the reveal. */
const timeless = (value: unknown) =>
	JSON.parse(JSON.stringify(value, (key, v) => (key === 'revealedAt' ? undefined : v))) as unknown;

async function statusOf(promise: Promise<unknown>): Promise<number> {
	try {
		await promise;
	} catch (err) {
		if (isHttpError(err)) return err.status;
		throw err;
	}
	throw new Error('expected an HTTP error');
}

// Each preview is a whole reveal and a read of the page, several round trips each.
describe('/w/[universe]/players/reveal/[slug] (LOR-1601)', { timeout: 30_000 }, () => {
	let db: Db;
	const owner = unique('reveal-owner');
	const universeIds: string[] = [];

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 3 });
		await db.insert(user).values({ id: owner, name: owner, email: `${owner}@test.invalid` });
	});

	afterAll(async () => {
		for (const id of universeIds) await db.delete(universe).where(eq(universe.id, id));
		await db.delete(user).where(eq(user.id, owner));
		await closeDb(db);
	});

	async function world() {
		const slug = unique('reveal');
		const [u] = await db
			.insert(universe)
			.values({ ownerUserId: owner, name: 'Reveal', slug, kind: 'homebrew' })
			.returning();
		universeIds.push(u!.id);
		await db.insert(universeMember).values({ universeId: u!.id, userId: owner, role: 'owner' });
		const make = async (
			kind: 'session' | 'character' | 'faction',
			name: string,
			entrySlug: string,
			body = ''
		) => {
			const [row] = await db
				.insert(entity)
				.values({
					universeId: u!.id,
					kindId: SHIPPED_ENTITY_KIND_ID[kind],
					name,
					slug: entrySlug,
					body
				})
				.returning();
			return row!;
		};
		const night = await make('session', 'Session 1', 'session-1');
		const ledger = await make('faction', 'The Ledger', 'ledger');
		const aldric = await make('character', 'Aldric', 'aldric', BODY);
		const [rev] = await db
			.insert(revision)
			.values({
				universeId: u!.id,
				entityId: aldric.id,
				authorKind: 'human',
				name: aldric.name,
				body: BODY
			})
			.returning();
		const predicates = await db.select().from(relationType);
		const predicate = (key: string) => predicates.find((row) => row.key === key)!.id;
		const sentence = 'Aldric was a captain.';
		const [rank, tie] = await db
			.insert(claim)
			.values([
				{
					universeId: u!.id,
					subjectEntityId: aldric.id,
					predicateId: predicate('statement'),
					objectLiteral: { value: 'A captain' },
					sourceKind: 'reading',
					sourceRevisionId: rev!.id,
					spanStart: 0,
					spanEnd: sentence.length,
					authorKind: 'ai_accepted'
				},
				{
					universeId: u!.id,
					subjectEntityId: aldric.id,
					predicateId: predicate('member_of'),
					objectEntityId: ledger.id,
					sourceKind: 'gm',
					authorKind: 'human'
				}
			])
			.returning();

		const event = <E>(userId: string, request?: Request) =>
			({
				params: { universe: slug, slug: aldric.slug },
				locals: { user: { id: userId }, locale: 'en' },
				request
			}) as unknown as E;

		const page = () =>
			load(event<Parameters<typeof load>[0]>(owner)) as Promise<{
				offer: RevealOffer;
				preview: RevealPreview | null;
			}>;
		const preview = async (choice: object, userId = owner) => {
			const response = await POST(
				event<Parameters<typeof POST>[0]>(
					userId,
					new Request('http://test.invalid', {
						method: 'POST',
						body: JSON.stringify({ headings: [], ...choice })
					})
				)
			);
			return (await response.json()) as RevealPreview;
		};
		const act = (name: 'reveal' | 'revealWhole', fields: [string, string][], userId = owner) => {
			const form = new FormData();
			for (const [key, value] of fields) form.append(key, value);
			return actions[name]!(
				event<Parameters<NonNullable<typeof actions.reveal>>[0]>(
					userId,
					new Request('http://test.invalid', { method: 'POST', body: form })
				)
			) as Promise<unknown>;
		};
		/** The sentences of the offer that start as given. */
		const keys = async (...starts: string[]) =>
			(await page()).offer.parts.flatMap((part) =>
				part.kind === 'sentence' && starts.some((start) => part.text.startsWith(start))
					? [part.key]
					: []
			);
		const players = async () => {
			const result = (await playersPage({
				params: { universe: slug, slug: playerAddress('Aldric', aldric.id) },
				parent: async () => ({ universe: { id: u!.id, slug, name: 'Reveal' }, locale: 'en' })
			} as unknown as Parameters<typeof playersPage>[0])) as Record<string, unknown>;
			return result;
		};
		const revelations = () => db.select().from(revelation).where(eq(revelation.universeId, u!.id));
		return {
			u: u!,
			night,
			ledger,
			aldric,
			rank: rank!,
			tie: tie!,
			page,
			preview,
			act,
			keys,
			players,
			revelations
		};
	}

	const fields = (
		sessionId: string,
		sentences: string[],
		claimIds: string[],
		fingerprint: string
	): [string, string][] => [
		['sessionId', sessionId],
		['fingerprint', fingerprint],
		...sentences.map((key): [string, string] => ['sentence', key]),
		...claimIds.map((id): [string, string] => ['claim', id])
	];

	it('previews exactly what /p renders once revealed, and writes nothing to preview', async () => {
		const w = await world();
		const sentences = await w.keys('He serves', 'He counts');
		const claimIds = [w.rank.id, w.tie.id];

		const shown = await w.preview({ sessionId: w.night.id, sentences, claimIds });

		expect(await w.revelations()).toEqual([]);
		expect(shown.view.entity).toMatchObject({ status: 'full', revealedInSession: 'Session 1' });
		expect(JSON.stringify(shown.view)).not.toMatch(/was a captain|Sennah/);

		expect(
			await w.act('reveal', fields(w.night.id, sentences, claimIds, shown.fingerprint))
		).toEqual({ outcome: 'revealed' });

		const read = await w.players();
		expect(timeless(read)).toEqual(timeless(shown.view));
		expect(await revealedDrift(db, w.u.id)).toEqual([]);
	});

	it('refuses to publish anything but what was previewed', async () => {
		const w = await world();
		const sentences = await w.keys('He counts');
		const shown = await w.preview({ sessionId: w.night.id, sentences, claimIds: [] });
		await db.update(entity).set({ name: 'Aldric the Turncoat' }).where(eq(entity.id, w.aldric.id));

		expect(
			await w.act('reveal', fields(w.night.id, sentences, [], shown.fingerprint))
		).toMatchObject({ status: 409, data: { outcome: 'changed' } });
		expect(await w.revelations()).toEqual([]);
	});

	it('takes only what it offers', async () => {
		const w = await world();
		const sentences = await w.keys('He counts');
		const shown = await w.preview({ sessionId: w.night.id, sentences, claimIds: [] });
		const other = await world();
		expect(
			await w.act('reveal', fields(w.night.id, sentences, [other.tie.id], shown.fingerprint))
		).toMatchObject({ status: 409 });
		expect(await statusOf(w.act('revealWhole', [['sessionId', other.night.id]]))).toBe(400);
		expect(await w.revelations()).toEqual([]);
	});

	it('reveals the whole entry in one press', async () => {
		const w = await world();
		const listed = (...names: string[]): [string, string][] => [
			['sessionId', w.night.id],
			['names', JSON.stringify(names)]
		];
		// A name added since the page was read is one the GM was not shown.
		await db
			.update(entity)
			.set({ aliases: [{ text: 'Sennah’s debtor', language: null }] })
			.where(eq(entity.id, w.aldric.id));
		expect(await w.act('revealWhole', listed('Aldric'))).toMatchObject({
			status: 409,
			data: { outcome: 'changed' }
		});
		expect(await w.revelations()).toEqual([]);

		expect(await w.act('revealWhole', listed('Aldric', 'Sennah’s debtor'))).toEqual({
			outcome: 'revealed'
		});

		expect(await w.players()).toMatchObject({
			entity: { status: 'full', body: expect.stringContaining('was a captain') }
		});
	});

	it('lists the names that go with the entry, and refuses a reveal when one was added unseen', async () => {
		const w = await world();
		await db
			.update(entity)
			.set({ aliases: [{ text: 'The Grey Captain', language: 'en' }] })
			.where(eq(entity.id, w.aldric.id));
		expect((await w.page()).offer).toMatchObject({
			nameSeen: false,
			otherNames: [{ text: 'The Grey Captain', seen: false }]
		});
		const sentences = await w.keys('He counts');
		const shown = await w.preview({ sessionId: w.night.id, sentences, claimIds: [] });
		await db
			.update(entity)
			.set({
				aliases: [
					{ text: 'The Grey Captain', language: 'en' },
					{ text: 'Sennah’s debtor', language: 'en' }
				]
			})
			.where(eq(entity.id, w.aldric.id));
		expect(
			await w.act('reveal', fields(w.night.id, sentences, [], shown.fingerprint))
		).toMatchObject({ status: 409, data: { outcome: 'changed' } });

		await w.act('revealWhole', [
			['sessionId', w.night.id],
			['names', JSON.stringify(['Aldric', 'The Grey Captain', 'Sennah’s debtor'])]
		]);
		await db
			.update(entity)
			.set({ name: 'Aldric the Turncoat', aliases: [{ text: 'Aldric', language: null }] })
			.where(eq(entity.id, w.aldric.id));
		expect((await w.page()).offer).toMatchObject({
			nameSeen: false,
			otherNames: [{ text: 'Aldric', seen: true }]
		});
	});
});
