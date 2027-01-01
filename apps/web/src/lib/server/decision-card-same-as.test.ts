/**
 * LOR-2002: the card of a new entry that may be one already known says so for as many entries as
 * it offers, and no more.
 */
import { randomUUID } from 'node:crypto';
import { closeDb, createDb, createProposalPlan, recordProposalDiff, type Db } from '@canonry/db';
import { entity, universe, user, SHIPPED_ENTITY_KIND_ID } from '@canonry/db/schema';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decisionCard } from '#lib/server/decision-card.ts';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

describe('the question on a new entry (LOR-2002)', () => {
	let db: Db;
	let universeId: string;
	let known: string;

	beforeAll(async () => {
		db = createDb(DATABASE_URL);
		const id = `gm-${randomUUID().slice(0, 8)}`;
		await db.insert(user).values({ id, name: 'GM', email: `${id}@canonry.invalid` });
		const [world] = await db
			.insert(universe)
			.values({ ownerUserId: id, name: 'Valdoria', slug: `w-${id}`, kind: 'homebrew' })
			.returning();
		universeId = world!.id;
		const [vane] = await db
			.insert(entity)
			.values({
				universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.character,
				name: 'Aldric Vane',
				slug: 'aldric-vane',
				body: 'Captain of the watch.'
			})
			.returning();
		known = vane!.id;
	});

	afterAll(async () => {
		await closeDb(db);
	});

	async function newEntry(askedAbout: string[]) {
		const { proposals } = await createProposalPlan(db, {
			universeId,
			trigger: 'import',
			summary: 'Import',
			candidateCap: 1,
			estimatedCredits: 0,
			locale: 'en',
			candidates: [
				{
					kind: 'create',
					targetEntityId: null,
					rank: 0,
					rationale: 'ambiguous',
					evidence: {
						sourceRef: { path: 'notes.md' },
						similarity: null,
						ambiguousCandidateIds: askedAbout,
						reason: { code: 'ambiguous', count: askedAbout.length }
					}
				}
			]
		});
		const id = proposals[0]!.id;
		await recordProposalDiff(db, {
			proposalId: id,
			patch: { type: 'character', name: 'Vane', slug: 'vane', aliases: [], body: 'A captain.' },
			provider: 'import',
			modelId: 'docx',
			credits: 0
		});
		const card = await decisionCard(db, universeId, id, 'en');
		if (card?.type !== 'change') throw new Error('no change card');
		return card.candidate;
	}

	it('counts the entries it offers, not those the import once had in mind', async () => {
		const card = await newEntry([known, randomUUID()]);
		expect(card.sameAs?.map((other) => other.name)).toEqual(['Aldric Vane']);
		expect(card.rationale).toContain('It may be an entry you already have.');
		expect(card.evidenceViews.map((view) => view.reason)).toEqual([
			{ kind: 'importExtracted', path: 'notes.md' }
		]);
	});

	it('speaks of no other entry once none is left to offer', async () => {
		const card = await newEntry([randomUUID()]);
		expect(card.sameAs).toEqual([]);
		expect(card.rationale).toBe('Extracted from "notes.md" as a new entry.');
	});
});
