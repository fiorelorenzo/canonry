/**
 * LOR-1895: the links nobody has answered for are listed in `Da decidere`, grouped by entry,
 * and answered there, one or all of an entry's.
 */
import { closeDb, createDb, eq, type Db } from '@canonry/db';
import { claim, universe, user } from '@canonry/db/schema';
import { render } from 'svelte/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import UnansweredLinks from '#lib/components/proposals/UnansweredLinks.svelte';
import type { UnansweredEntry } from '#lib/server/unanswered-links.ts';
import { testDatabaseUrl } from '../../../../test-database-url.js';
import { screenWorld } from '../table/screen-world.js';
import { actions, load } from './+page.server.js';

process.env.DATABASE_URL ??= testDatabaseUrl();

describe('the links nobody has answered for', () => {
	let db: Db;
	let userId: string;
	let slug: string;
	let universeId: string;
	let ids: Record<string, string>;

	beforeAll(async () => {
		db = createDb(testDatabaseUrl(), { max: 3 });
		({ userId, slug, universeId, ids } = await screenWorld(db));
		// A second one of Aldric's, so his has an answer for all of them.
		await db.update(claim).set({ gmOnly: null }).where(eq(claim.subjectEntityId, ids.sennah!));
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
		await db.delete(user).where(eq(user.id, userId));
		await closeDb(db);
	});

	const listed = async () => {
		const loaded = await load({
			params: { universe: slug },
			locals: { user: { id: userId }, locale: 'en' },
			url: new URL(`http://localhost/w/${slug}/proposals`)
		} as unknown as Parameters<typeof load>[0]);
		return (loaded as { unanswered: UnansweredEntry[] }).unanswered;
	};

	const answer = async (group: UnansweredEntry, onlyYou: boolean) => {
		const form = new FormData();
		form.set('entityId', group.entry.id);
		for (const link of group.links) form.append('claimId', link.claimId);
		form.set('onlyYou', String(onlyYou));
		return actions.answerLinks!({
			request: new Request('http://localhost', { method: 'POST', body: form }),
			params: { universe: slug },
			locals: { user: { id: userId }, locale: 'en' }
		} as unknown as Parameters<NonNullable<typeof actions.answerLinks>>[0]);
	};

	it('groups them by entry, in words, and takes one answer for an entry', async () => {
		const groups = await listed();
		const sennah = groups.find((group) => group.entry.name === 'Sennah')!;
		expect(sennah.links.map((link) => link.object?.name).sort()).toEqual(['Cultist', 'Gilded Rat']);
		const { body } = render(UnansweredLinks, {
			props: { groups, universeSlug: slug, locale: 'en' }
		});
		expect(body).toContain('Sennah works for Cultist');
		expect(body).toContain('None of these is secret');

		await answer(sennah, true);

		expect((await listed()).map((group) => group.entry.name)).not.toContain('Sennah');
		const rows = await db
			.select({ gmOnly: claim.gmOnly })
			.from(claim)
			.where(eq(claim.subjectEntityId, ids.sennah!));
		expect(rows.map((row) => row.gmOnly)).toEqual(sennah.links.map(() => true));
	});
});
