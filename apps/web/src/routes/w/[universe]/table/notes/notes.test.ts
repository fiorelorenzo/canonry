/**
 * A quick note at the table is the GM's own words (guardrail 2): the proposal says so, and
 * its card is not drawn as something the Loremaster proposed (RD3, B147). The real handler
 * against real Postgres, then the card rendered from the view a review surface reads.
 */
import { randomUUID } from 'node:crypto';
import { closeDb, createDb, eq, type Db } from '@canonry/db';
import {
	entity,
	proposal,
	SHIPPED_ENTITY_KIND_ID,
	universe,
	universeMember,
	user
} from '@canonry/db/schema';
import { render } from 'svelte/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import ProposalDiffCard from '#lib/components/proposals/ProposalDiffCard.svelte';
import { decisionCard } from '#lib/server/decision-card.ts';
import { GET, POST } from './+server.js';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
// `#lib/server/db.ts`'s db() singleton reads env.DATABASE_URL with no fallback of its own.
process.env.DATABASE_URL ??= DATABASE_URL;

const responseSchema = z.object({ proposal: z.object({ id: z.string() }) });

describe('POST .../table/notes', () => {
	let db: Db;
	let userId: string;
	let universeId: string;
	let universeSlug: string;
	let targetId: string;
	let proposalId: string;

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 3 });
		userId = `table-note-${randomUUID().slice(0, 8)}`;
		await db
			.insert(user)
			.values({ id: userId, name: 'Table Note Owner', email: `${userId}@example.test` });
		const [uni] = await db
			.insert(universe)
			.values({ ownerUserId: userId, name: userId, slug: userId, kind: 'homebrew' })
			.returning();
		if (!uni) throw new Error('universe insert did not return a row');
		universeId = uni.id;
		universeSlug = uni.slug;
		await db.insert(universeMember).values({ universeId, userId, role: 'owner' });
		const [target] = await db
			.insert(entity)
			.values({
				universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'Aldric Vane',
				slug: `${userId}-aldric`,
				body: 'He drinks at the Gilded Rat.'
			})
			.returning();
		if (!target) throw new Error('entity insert did not return a row');
		targetId = target.id;

		const response = await POST({
			params: { universe: uni.slug },
			locals: { user: { id: userId }, locale: 'en' },
			request: new Request('http://localhost/notes', {
				method: 'POST',
				body: JSON.stringify({ targetEntityId: target.id, note: 'He owes the Ledger.' })
			})
		} as unknown as Parameters<typeof POST>[0]);
		proposalId = responseSchema.parse(await response.json()).proposal.id;
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
		await db.delete(user).where(eq(user.id, userId));
		await closeDb(db);
	});

	it('lists every entry of the world, so a note can be about any of them', async () => {
		await db.insert(entity).values({
			universeId,
			kindId: SHIPPED_ENTITY_KIND_ID.event,
			name: 'The Sable Winter',
			slug: `${userId}-winter`,
			visibility: 'gm_only'
		});

		const response = await GET({
			params: { universe: universeSlug },
			locals: { user: { id: userId }, locale: 'en' }
		} as unknown as Parameters<typeof GET>[0]);
		const { entries } = (await response.json()) as {
			entries: { name: string; onlyYou: boolean }[];
		};

		expect(entries.map(({ name, onlyYou }) => [name, onlyYou])).toEqual([
			['Aldric Vane', false],
			['The Sable Winter', true]
		]);
	});

	it('files a note once however often the device sends the same one', async () => {
		const send = async (clientId: string) => {
			const response = await POST({
				params: { universe: universeSlug },
				locals: { user: { id: userId }, locale: 'en' },
				request: new Request('http://localhost/notes', {
					method: 'POST',
					body: JSON.stringify({ targetEntityId: targetId, note: 'Twice sent.', clientId })
				})
			} as unknown as Parameters<typeof POST>[0]);
			return responseSchema.parse(await response.json()).proposal.id;
		};

		const [first, again] = await Promise.all([send('note-a'), send('note-a')]);
		const other = await send('note-b');

		expect(again).toBe(first);
		expect(other).not.toBe(first);
		expect(await send('note-a')).toBe(first);
	});

	async function card(): Promise<{ origin: string; html: string }> {
		const found = await decisionCard(db, universeId, proposalId, 'en');
		if (found?.type !== 'change') throw new Error('the note is not reviewable');
		const { candidate } = found;
		const { body } = render(ProposalDiffCard, {
			props: { candidate, universeSlug: userId, locale: 'en', headingLevel: 2 }
		});
		return { origin: candidate.origin, html: body };
	}

	it('files the note as the GM own words and draws it with a plain solid frame', async () => {
		const [row] = await db.select().from(proposal).where(eq(proposal.id, proposalId));
		expect(row?.origin).toBe('gm');

		const { origin, html } = await card();
		expect(origin).toBe('gm');
		expect(html).toContain('He owes the Ledger.');
		expect(html).toContain('border-line-2');
		expect(html).not.toMatch(/border-dashed|line-proposed|From the Loremaster/);
	});

	it('reads a note filed as the Loremaster before it said otherwise as the GM own', async () => {
		await db.update(proposal).set({ origin: 'loremaster' }).where(eq(proposal.id, proposalId));
		expect((await card()).origin).toBe('gm');

		// The same row written by a model is the Loremaster's, and dashed.
		await db.update(proposal).set({ modelId: 'some/model' }).where(eq(proposal.id, proposalId));
		const { origin, html } = await card();
		expect(origin).toBe('loremaster');
		expect(html).toContain('border-dashed border-lore-line');
	});
});
