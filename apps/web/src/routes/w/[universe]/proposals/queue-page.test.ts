/**
 * The queue's page against a real Postgres (LOR-1595): an update with no text is decided as it
 * is, an address that names nothing opens the list, and a viewer is offered nothing.
 */
import { randomUUID } from 'node:crypto';
import { closeDb, createDb, eq, type Db } from '@canonry/db';
import {
	entity,
	proposal,
	proposalPlan,
	SHIPPED_ENTITY_KIND_ID,
	universe,
	universeMember,
	user
} from '@canonry/db/schema';
import { isHttpError } from '@sveltejs/kit';
import { render } from 'svelte/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import DecisionCard from '#lib/components/proposals/DecisionCard.svelte';
import { Decisions, type DecisionRow } from '#lib/components/proposals/decisions.svelte.ts';
import type { QueueData } from '#lib/components/proposals/queue.js';
import type { DecisionCardData } from '#lib/server/decision-card.ts';
import { testDatabaseUrl } from '../../../../test-database-url.js';
import { GET, POST } from '../review/[proposal]/+server.js';
import { load } from './+page.server.js';

process.env.DATABASE_URL ??= testDatabaseUrl();

interface Loaded {
	queue: QueueData;
	openId: string | null;
	openCard: DecisionCardData | null;
	openImportId: string | null;
	canDecide: boolean;
}

describe('the queue page', () => {
	let db: Db;
	let universeId: string;
	let slug: string;
	let entryId: string;
	let renameId: string;
	const users: Record<'gm' | 'viewer', string> = { gm: '', viewer: '' };

	beforeAll(async () => {
		db = createDb(testDatabaseUrl(), { max: 2 });
		for (const role of ['gm', 'viewer'] as const) {
			users[role] = `queue-${role}-${randomUUID()}`;
			await db
				.insert(user)
				.values({ id: users[role], name: role, email: `${users[role]}@example.test` });
		}
		slug = `queue-${randomUUID()}`;
		const [world] = await db
			.insert(universe)
			.values({ ownerUserId: users.gm, name: 'Queue', slug, kind: 'homebrew' })
			.returning();
		universeId = world!.id;
		await db.insert(universeMember).values([
			{ universeId, userId: users.gm, role: 'owner' },
			{ universeId, userId: users.viewer, role: 'viewer' }
		]);
		const [entry] = await db
			.insert(entity)
			.values({
				universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.place,
				name: 'The Gilded Rat',
				slug: `rat-${randomUUID()}`,
				body: 'An inn.'
			})
			.returning();
		entryId = entry!.id;
		const [plan] = await db
			.insert(proposalPlan)
			.values({ universeId, trigger: 'import', summary: 's', status: 'ready' })
			.returning();
		// What an import writes when the source renames an entry whose body it must not touch.
		const [row] = await db
			.insert(proposal)
			.values({
				universeId,
				planId: plan!.id,
				trigger: 'import',
				kind: 'update',
				targetEntityId: entryId,
				patch: {
					before: 'An inn.',
					beforeName: 'The Gilded Rat',
					beforeAliases: [],
					name: 'Il Ratto Dorato',
					aliases: [{ text: 'The Gilded Rat' }]
				},
				rationale: 'r',
				evidence: {}
			})
			.returning();
		renameId = row!.id;
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
		for (const id of Object.values(users)) await db.delete(user).where(eq(user.id, id));
		await closeDb(db);
	});

	const open = async (query: string, userId = users.gm) =>
		(await load({
			params: { universe: slug },
			url: new URL(`http://localhost/w/${slug}/proposals${query}`),
			locals: { user: { id: userId }, locale: 'en' }
		} as Parameters<typeof load>[0])) as unknown as Loaded;

	it('opens the list for an address whose ids are not ids', async () => {
		const data = await open('?item=abc&plan=abc&import=abc');
		expect(data.openId).toBeNull();
		expect(data.openImportId).toBeNull();
		expect(data.queue.items.map((item) => item.id)).toEqual([renameId]);
		const request = new Request('http://localhost/r', {
			headers: { accept: 'application/json' }
		});
		await expect(
			(async () =>
				GET({
					params: { universe: slug, proposal: 'abc' },
					locals: { user: { id: users.gm }, locale: 'en' },
					request
				} as Parameters<typeof GET>[0]))()
		).rejects.toSatisfy((err) => isHttpError(err, 404));
	});

	it('reads a viewer the card with nothing to press', async () => {
		const data = await open('', users.viewer);
		expect(data.canDecide).toBe(false);
		if (data.openCard?.type !== 'change') throw new Error('expected a change card');
		const rows: DecisionRow[] = [{ id: renameId, title: 'r', outcome: 'pending', card: 'change' }];
		const props = {
			decisions: new Decisions(rows, { universeSlug: () => slug, locale: () => 'en' }),
			card: data.openCard,
			universeSlug: slug,
			locale: 'en' as const,
			headingLevel: 2 as const
		};
		// The same card for a GM has both buttons, or their absence would prove nothing.
		expect(render(DecisionCard, { props }).body).toMatch(/Accept[\s\S]*Reject/);
		const read = render(DecisionCard, { props: { ...props, canDecide: false } }).body;
		expect(read).toContain('New name: Il Ratto Dorato');
		expect(read).not.toMatch(/Accept|Reject/);
	});

	it('decides an update that only renames, showing the names before it', async () => {
		const data = await open(`?item=${renameId}`);
		expect(data.queue.items[0]?.card).toBe('change');
		if (data.openCard?.type !== 'change') throw new Error('expected a change card');
		expect(data.openCard.candidate.awaitingDiff).toBe(false);
		expect(data.openCard.candidate.diff.rows).toEqual([]);
		expect(data.openCard.candidate.names).toEqual({
			renamed: { from: 'The Gilded Rat', to: 'Il Ratto Dorato' },
			added: ['The Gilded Rat'],
			removed: []
		});

		const accepted = await POST({
			params: { universe: slug, proposal: renameId },
			locals: { user: { id: users.gm }, locale: 'en' },
			request: new Request('http://localhost/r', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ action: 'accept' })
			})
		} as Parameters<typeof POST>[0]);
		expect(accepted.status).toBe(200);
		const [after] = await db.select().from(entity).where(eq(entity.id, entryId));
		expect([after!.name, after!.body]).toEqual(['Il Ratto Dorato', 'An inn.']);
		expect((await open('')).queue.items).toEqual([]);
	});
});
