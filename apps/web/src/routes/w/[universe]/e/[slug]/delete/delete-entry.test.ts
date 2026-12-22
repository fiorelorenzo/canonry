/**
 * LOR-1319: deleting an entry over the web. A viewer cannot; the GM's delete lands in the
 * queue, one question per mentioning entry, and the card's two choices do what they say.
 */
import { randomUUID } from 'node:crypto';
import { closeDb, createDb, eq, type Db } from '@canonry/db';
import { entity, universe, universeMember, user } from '@canonry/db/schema';
import { SHIPPED_ENTITY_KIND_ID } from '@canonry/db/schema';
import { isHttpError, isRedirect } from '@sveltejs/kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decisionCard } from '#lib/server/decision-card.ts';
import { decisionQueue } from '#lib/server/decision-queue.ts';
import { POST as reviewPost } from '../../../review/[proposal]/+server.js';
import { actions, load } from './+page.server.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

const unique = (p: string) => `${p}-${randomUUID().slice(0, 8)}`;

describe('deleting an entry (LOR-1319)', () => {
	let db: Db;
	let universeId: string;
	let slug: string;
	let gm: App.Locals;
	let viewer: App.Locals;
	const userIds: string[] = [];

	async function mkUser(label: string): Promise<App.Locals> {
		const id = unique(label);
		const email = `${id}@canonry.invalid`;
		await db.insert(user).values({ id, name: label, email });
		userIds.push(id);
		return { user: { id, name: label, email }, locale: 'en' } as App.Locals;
	}

	async function mkEntry(name: string, body: string) {
		const [row] = await db
			.insert(entity)
			.values({
				universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.place,
				name,
				slug: unique('e'),
				body,
				aliases: []
			})
			.returning();
		return row!;
	}

	const event = (locals: App.Locals, entrySlug: string) =>
		({
			params: { universe: slug, slug: entrySlug },
			locals,
			request: new Request('http://localhost/x', { method: 'POST', body: new FormData() })
		}) as never;

	const decide = (proposalId: string, action: string) =>
		reviewPost({
			params: { universe: slug, proposal: proposalId },
			locals: gm,
			request: new Request('http://localhost/x', {
				method: 'POST',
				body: JSON.stringify({ action })
			})
		} as never);

	async function statusOf(p: unknown): Promise<number> {
		try {
			await p;
		} catch (err) {
			if (isHttpError(err) || isRedirect(err)) return err.status;
			throw err;
		}
		return 200;
	}

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 3 });
		gm = await mkUser('deletion-gm');
		viewer = await mkUser('deletion-viewer');
		const [world] = await db
			.insert(universe)
			.values({
				name: 'Deletion World',
				slug: unique('deletion-world'),
				ownerUserId: gm.user!.id,
				kind: 'homebrew'
			})
			.returning();
		universeId = world!.id;
		slug = world!.slug;
		await db.insert(universeMember).values({ universeId, userId: viewer.user!.id, role: 'viewer' });
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
		for (const id of userIds) await db.delete(user).where(eq(user.id, id));
		await closeDb(db);
	});

	it('asks one question per mentioning entry and settles each as chosen', async () => {
		const port = await mkEntry('Saltmouth', 'A port.');
		const inn = await mkEntry(
			'The Heron',
			'Rooms by the night. Boats leave [[Saltmouth]] at dawn.'
		);
		const road = await mkEntry('The Causeway', 'It ends at [[Saltmouth]].');

		expect(await statusOf(load(event(viewer, port.slug)))).toBe(403);
		expect(await statusOf(actions.delete!(event(viewer, port.slug)))).toBe(403);
		expect(await statusOf(actions.delete!(event(gm, port.slug)))).toBe(303);

		const queue = await decisionQueue(db, universeId);
		expect(queue.items.map((item) => [item.card, item.title]).sort()).toEqual([
			['mention', 'The Causeway'],
			['mention', 'The Heron']
		]);
		expect(queue.groups.map((group) => group.source)).toEqual([
			{ type: 'deletion', name: 'Saltmouth' }
		]);

		const idOf = (title: string) => queue.items.find((item) => item.title === title)!.id;
		const card = await decisionCard(db, universeId, idOf('The Heron'), 'en');
		expect(card?.type === 'change' && card.candidate.mention).toEqual({
			deletedName: 'Saltmouth',
			sentences: ['Boats leave Saltmouth at dawn.'],
			linked: true,
			elsewhere: null
		});

		await decide(idOf('The Heron'), 'removeSentences');
		await decide(idOf('The Causeway'), 'accept');
		const bodyOf = async (id: string) =>
			(await db.select({ body: entity.body }).from(entity).where(eq(entity.id, id)))[0]!.body;
		expect(await bodyOf(inn.id)).toBe('Rooms by the night.');
		expect(await bodyOf(road.id)).toBe('It ends at Saltmouth.');
	});

	it('says on the card when another entry goes by the name', async () => {
		const stair = await mkEntry('The Stair', '');
		const cellar = await mkEntry('The Cellar', '');
		await db
			.update(entity)
			.set({ aliases: [{ text: 'The Stair', language: 'en' }] })
			.where(eq(entity.id, cellar.id));
		await mkEntry('The Lamp', 'Down [[The Stair]].');
		await statusOf(actions.delete!(event(gm, stair.slug)));

		const queue = await decisionQueue(db, universeId);
		const asked = queue.items.find((item) => item.title === 'The Lamp')!;
		const card = await decisionCard(db, universeId, asked.id, 'en');
		expect(card?.type === 'change' && card.candidate.mention?.elsewhere).toBe('The Cellar');
	});
});
