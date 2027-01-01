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
import { revealEntityLive } from '../src/queries/players.js';
import { latestRevealedSession } from '../src/queries/sessions.js';
import { revelation } from '../src/schema/players.js';
import { SHIPPED_ENTITY_KIND_ID } from '../src/schema/entity-kind.js';
import {
	acceptProposal,
	createProposalPlan,
	recordProposalDiff,
	rejectProposal,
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
import { unique } from './helpers.js';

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
			.select({ id: entity.id, slug: entity.slug, body: entity.body })
			.from(entity)
			.where(and(eq(entity.universeId, universeId), sql`${entity.body} like ${`%${MENTION}%`}`));

	it('starts every entry with a version, so the first accepted update can be undone (LOR-1728)', async () => {
		const target = await bySlug('iselde-wrenn');
		const { proposals } = await createProposalPlan(db, {
			universeId,
			trigger: 'audit',
			rationale: 'test',
			candidateCap: 1,
			estimatedCredits: 0,
			candidates: [
				{ kind: 'update', targetEntityId: target.id, rationale: 'r', evidence: [], rank: 0 }
			]
		});
		const id = proposals[0]!.id;
		await recordProposalDiff(db, {
			proposalId: id,
			patch: { before: target.body, after: 'Rewritten.' },
			provider: 'test',
			modelId: 'test',
			credits: 0
		});
		await acceptProposal(db, { proposalId: id });
		expect((await bySlug('iselde-wrenn')).body).toBe('Rewritten.');
		await undoAcceptedProposal(db, { universeId, proposalId: id });
		expect((await bySlug('iselde-wrenn')).body).toBe(target.body);
	});

	it('leaves no claim behind and asks once per entry that mentions it', async () => {
		const place = await bySlug('the-sable-reach');
		const before = await mentioning();
		expect(before.length).toBeGreaterThan(1);
		const impact = await entryDeletionImpact(db, universeId, place.id);
		expect(impact.mentioning.map((entry) => entry.slug).sort()).toEqual(
			before.map((entry) => entry.slug).sort()
		);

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

	const place = async (name: string, body = '', aliases: string[] = []) => {
		const [row] = await db
			.insert(entity)
			.values({
				universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.place,
				name,
				slug: unique('p'),
				body,
				aliases: aliases.map((text) => ({ text, language: 'en' }))
			})
			.returning();
		return row!;
	};

	it('keeps what was decided on other entries about the entry’s own saves', async () => {
		const mill = await place('The Mill');
		const ford = await place('The Ford', 'Shallow.');
		const [candidate] = (
			await createProposalPlan(db, {
				universeId,
				trigger: 'save',
				triggerEntityId: mill.id,
				summary: 'one change',
				candidateCap: 1,
				estimatedCredits: 0,
				status: 'spent',
				candidates: [
					{
						kind: 'update',
						targetEntityId: ford.id,
						rationale: 'because',
						evidence: [],
						patch: { summary: 'x', before: 'Shallow.', after: 'Deep.' },
						rank: 0
					}
				]
			})
		).proposals;
		await rejectProposal(db, { universeId, proposalId: candidate!.id });

		await deleteEntry(db, { universeId, entityId: mill.id });

		const [kept] = await db.select().from(proposal).where(eq(proposal.id, candidate!.id));
		expect(kept).toMatchObject({ outcome: 'rejected', targetEntityId: ford.id });
	});

	it('takes a deleted session’s name from the players and keeps their clock', async () => {
		const [session] = await db
			.insert(entity)
			.values({
				universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.session,
				name: 'The secret night',
				slug: unique('night')
			})
			.returning();
		const heard = await place('The Weir');
		await revealEntityLive(db, {
			universeId,
			entityId: session!.id,
			sessionEntityId: session!.id
		});
		await revealEntityLive(db, { universeId, entityId: heard.id, sessionEntityId: session!.id });
		const reached = await latestRevealedSession(db, universeId);
		expect(reached).toBe(session!.sessionOrdinal);

		await deleteEntry(db, { universeId, entityId: session!.id });

		expect(await latestRevealedSession(db, universeId)).toBe(reached);
		// A new session is numbered past the time players read at, never under it.
		const [next] = await db
			.insert(entity)
			.values({
				universeId,
				kindId: SHIPPED_ENTITY_KIND_ID.session,
				name: 'The night after',
				slug: unique('night')
			})
			.returning();
		expect(next!.sessionOrdinal).toBeGreaterThan(reached!);
		const names = await db
			.select({ name: revelation.sessionName })
			.from(revelation)
			.where(eq(revelation.entityId, heard.id));
		expect(names).toEqual([{ name: null }]);
	});

	it('settles a mention of a name another entry also goes by', async () => {
		const stair = await place('The Stair');
		await place('The Cellar', '', ['The Stair']);
		const inn = await place('The Heron', 'Down [[The Stair]].');

		const deleted = await deleteEntry(db, { universeId, entityId: stair.id });
		await acceptProposal(db, { proposalId: deleted!.proposalIds[0]! });

		const [after] = await db.select().from(entity).where(eq(entity.id, inn.id));
		expect(after!.body).toBe('Down The Stair.');
	});

	it('reads a shared name in the mentioning entry’s language, at the question and at the answer', async () => {
		const bridge = await place('Il Ponte Vecchio');
		for (const [name, language] of [
			['The Old Crossing', 'en'],
			['La Passerella', 'it']
		] as const) {
			const other = await place(name);
			await db
				.update(entity)
				.set({ aliases: [{ text: 'Il Ponte Vecchio', language }] })
				.where(eq(entity.id, other.id));
		}
		const inn = await place('La Locanda', 'Si scende dal [[Il Ponte Vecchio]].');
		await db.update(entity).set({ language: 'it' }).where(eq(entity.id, inn.id));

		const deleted = await deleteEntry(db, { universeId, entityId: bridge.id });
		await acceptProposal(db, { proposalId: deleted!.proposalIds[0]! });

		const [after] = await db.select().from(entity).where(eq(entity.id, inn.id));
		expect(after!.body).toBe('Si scende dal Il Ponte Vecchio.');
	});

	it('finds no entry of another universe', async () => {
		const place = await bySlug('cairnmouth');
		expect(await deleteEntry(db, { universeId: randomUUID(), entityId: place.id })).toBeNull();
	});
});
