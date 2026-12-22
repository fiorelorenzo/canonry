/**
 * LOR-1319: deleting an entry, on the sample world. It goes with what was about it, and every
 * entry that mentions it gets one proposal computed with no model.
 */
import { randomUUID } from 'node:crypto';
import { and, eq, or, sql } from 'drizzle-orm';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, createDb, type Db } from '../src/client.js';
import { runMigrations } from '../src/migrate.js';
import { proposalOutcomesForMetrics } from '../src/queries/metrics.js';
import {
	deleteEntry,
	entryDeletionImpact,
	EntryDeletionBlockedError,
	ENTRY_DELETED
} from '../src/queries/entry-deletion.js';
import {
	acceptProposal,
	createProposalPlan,
	undoAcceptedProposal
} from '../src/queries/proposals.js';
import { claim, claimPremise } from '../src/schema/claim.js';
import { entity } from '../src/schema/entity.js';
import { proposal } from '../src/schema/proposal.js';
import { revision } from '../src/schema/revision.js';
import { importJob } from '../src/schema/source.js';
import { universe } from '../src/schema/universe.js';
import { seedFixture } from '../src/seed-fixture.js';
import { TEST_DATABASE_URL } from './env.js';

const MENTION = '[[The Sable Reach]]';

describe('deleting an entry of the sample world', () => {
	let admin: postgres.Sql;
	let name: string;
	let db: Db;
	let universeId: string;

	beforeAll(async () => {
		const adminUrl = new URL(TEST_DATABASE_URL);
		adminUrl.pathname = '/postgres';
		admin = postgres(adminUrl.toString(), { max: 1 });
		name = `canonry_deletion_${randomUUID().slice(0, 8)}`;
		await admin.unsafe(`create database "${name}"`);
		const url = new URL(TEST_DATABASE_URL);
		url.pathname = `/${name}`;
		db = createDb(url.toString(), { max: 4, quiet: true });
		await runMigrations(db);
		await seedFixture(db, { sampleWorldOnly: true });
		const [world] = await db
			.select({ id: universe.id })
			.from(universe)
			.where(eq(universe.slug, 'valdoria-reach'));
		universeId = world!.id;
	}, 120_000);

	afterAll(async () => {
		await closeDb(db);
		await admin.unsafe(`drop database if exists "${name}" with (force)`);
		await admin.end();
	});

	const bySlug = async (slug: string) => {
		const [row] = await db
			.select()
			.from(entity)
			.where(and(eq(entity.universeId, universeId), eq(entity.slug, slug)));
		return row!;
	};
	const mentioning = () =>
		db
			.select({ id: entity.id, body: entity.body })
			.from(entity)
			.where(
				and(
					eq(entity.universeId, universeId),
					sql`${entity.body} like ${`%${MENTION}%`}`
				)
			);

	it('leaves no claim behind and asks once per entry that mentions it', async () => {
		const place = await bySlug('the-sable-reach');
		const before = await mentioning();
		expect(before.length).toBeGreaterThan(1);
		const impact = await entryDeletionImpact(db, universeId, place.id);
		expect(impact.mentioning).toBe(before.length);

		const [pending] = (
			await createProposalPlan(db, {
				universeId,
				trigger: 'tool',
				origin: 'mcp:Claude',
				summary: 'one change',
				candidateCap: 1,
				estimatedCredits: 0,
				status: 'spent',
				candidates: [
					{
						kind: 'update',
						targetEntityId: place.id,
						rationale: 'because',
						evidence: [],
						patch: { summary: 'x', before: place.body, after: 'Changed.' },
						rank: 0
					}
				]
			})
		).proposals;

		const deleted = await deleteEntry(db, { universeId, entityId: place.id });

		expect(deleted?.name).toBe('The Sable Reach');
		expect(deleted?.proposalIds).toHaveLength(before.length);
		const filed = await db
			.select()
			.from(proposal)
			.where(and(eq(proposal.universeId, universeId), eq(proposal.outcome, 'pending')));
		const questions = filed.filter((row) => deleted!.proposalIds.includes(row.id));
		expect(questions.map((row) => row.targetEntityId).sort()).toEqual(
			before.map((row) => row.id).sort()
		);
		for (const row of questions) {
			expect(row).toMatchObject({
				kind: 'update',
				trigger: 'manual',
				authorKind: 'human',
				origin: 'gm',
				modelId: null
			});
			expect((row.evidence as { quote: string }[])[0]?.quote).toContain(MENTION);
		}
		// Nothing is written until the GM decides.
		expect((await mentioning()).map((row) => row.body).sort()).toEqual(
			before.map((row) => row.body).sort()
		);

		const [settled] = await db.select().from(proposal).where(eq(proposal.id, pending!.id));
		expect(settled).toMatchObject({
			outcome: 'superseded',
			rejectReason: ENTRY_DELETED,
			targetEntityId: null
		});
		const orphans = await db
			.select({ id: claim.id })
			.from(claim)
			.where(or(eq(claim.subjectEntityId, place.id), eq(claim.objectEntityId, place.id)));
		expect(orphans).toEqual([]);
		const unsupported = await db
			.select({ id: claim.id })
			.from(claim)
			.where(
				and(
					eq(claim.sourceKind, 'derived'),
					sql`not exists (select 1 from ${claimPremise} where ${claimPremise.claimId} = ${claim.id})`
				)
			);
		expect(unsupported).toEqual([]);
	});

	it('keeps the name or removes the sentence on accept, in the GM’s name, and undoes', async () => {
		const [first, second] = await db
			.select()
			.from(proposal)
			.where(and(eq(proposal.universeId, universeId), eq(proposal.trigger, 'manual')))
			.orderBy(proposal.targetEntityId);
		const bodyOf = async (id: string) =>
			(await db.select({ body: entity.body }).from(entity).where(eq(entity.id, id)))[0]!.body;

		const original = await bodyOf(first!.targetEntityId!);
		// The seed writes entries with no history; every entry made in the product has one.
		const [kept] = await db.select().from(entity).where(eq(entity.id, first!.targetEntityId!));
		await db.insert(revision).values({
			universeId,
			entityId: kept!.id,
			authorKind: 'human',
			name: kept!.name,
			aliases: kept!.aliases,
			body: kept!.body,
			createdAt: new Date(Date.now() - 1000)
		});
		await acceptProposal(db, { proposalId: first!.id });
		expect(await bodyOf(first!.targetEntityId!)).toBe(
			original.replaceAll(MENTION, 'The Sable Reach')
		);
		const [written] = await db
			.select({ authorKind: revision.authorKind })
			.from(revision)
			.where(eq(revision.proposalId, first!.id));
		expect(written?.authorKind).toBe('human');
		const counted = await proposalOutcomesForMetrics(db, { universeId });
		expect(counted.filter((row) => row.trigger === 'manual')).toEqual([]);

		await undoAcceptedProposal(db, { universeId, proposalId: first!.id });
		expect(await bodyOf(first!.targetEntityId!)).toBe(original);

		const other = await bodyOf(second!.targetEntityId!);
		const added = `${other}\n\nNew since: ${MENTION} floods.`;
		await db.update(entity).set({ body: added }).where(eq(entity.id, second!.targetEntityId!));
		await acceptProposal(db, { proposalId: second!.id, removeSentences: true });
		const after = await bodyOf(second!.targetEntityId!);
		const shown = (second!.evidence as { quote: string }[]).map((item) => item.quote);
		for (const sentence of shown) expect(after).not.toContain(sentence);
		// A sentence the GM was not shown stays.
		expect(after).toContain(`New since: ${MENTION} floods.`);
	});

	it('refuses while an import runs, and changes nothing', async () => {
		const place = await bySlug('cairnmouth');
		const [job] = await db
			.insert(importJob)
			.values({
				universeId,
				playbook: 'markdown',
				playbookVersion: 1,
				sourceType: 'text',
				artefactPath: 'none',
				artefactSha256: 'none',
				status: 'running'
			})
			.returning({ id: importJob.id });
		await expect(deleteEntry(db, { universeId, entityId: place.id })).rejects.toBeInstanceOf(
			EntryDeletionBlockedError
		);
		expect((await bySlug('cairnmouth'))?.id).toBe(place.id);
		await db.delete(importJob).where(eq(importJob.id, job!.id));
	});

	it('finds no entry of another universe', async () => {
		const place = await bySlug('cairnmouth');
		expect(await deleteEntry(db, { universeId: randomUUID(), entityId: place.id })).toBeNull();
	});
});
