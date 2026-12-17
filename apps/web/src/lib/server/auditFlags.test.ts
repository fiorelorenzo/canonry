/**
 * LOR-1306: the entry page's flag list reads the flags the rules raise over claims beside the
 * model audit's (one list, one badge), a rule flag carries the names and slugs of every entry it
 * names so its links are current, and the proposal inbox neither counts nor renders it: a rule's
 * flag is a question about two claims with no change to decide, shown on the entry and listed by
 * `open_flags`, so the inbox's count and its cards still agree.
 */
import { randomUUID } from 'node:crypto';
import { closeDb, createDb, eq, lockDerivation, refreshDerivedClaims, type Db } from '@canonry/db';
import {
	SHIPPED_ENTITY_KIND_ID,
	claim,
	entity,
	proposal,
	relationType,
	universe,
	universeMember,
	user
} from '@canonry/db/schema';
import { and, isNull } from '@canonry/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openAuditFlagsForEntity } from './auditFlags';
import {
	importGroupsForInbox,
	pendingProposalCount,
	planlessCandidatesForInbox,
	propagationGroupsForInbox
} from './proposals';

const DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	process.env.DATABASE_URL ??
	'postgres://canonry:canonry@127.0.0.1:55432/canonry';
process.env.DATABASE_URL ??= DATABASE_URL;

const unique = (prefix: string) => `${prefix}-${randomUUID().slice(0, 8)}`;

describe('rule flags on the entry page and in the inbox (LOR-1306)', () => {
	let db: Db;
	let ownerId: string;
	let universeId: string;
	const ids: Record<string, string> = {};

	beforeAll(async () => {
		db = createDb(DATABASE_URL, { max: 3 });
		const ownerKey = unique('rule-flag-owner');
		await db.insert(user).values({ id: ownerKey, name: 'GM', email: `${ownerKey}@example.test` });
		ownerId = ownerKey;
		const [uni] = await db
			.insert(universe)
			.values({ ownerUserId: ownerId, name: 'Flags', slug: unique('rule-flags'), kind: 'homebrew' })
			.returning({ id: universe.id });
		universeId = uni!.id;
		await db.insert(universeMember).values({ universeId, userId: ownerId, role: 'owner' });
		for (const [name, kind] of [
			['Aldric Vane', 'character'],
			['Valdoria', 'place'],
			['Cairnmouth', 'place']
		] as const) {
			const [row] = await db
				.insert(entity)
				.values({
					universeId,
					kindId: SHIPPED_ENTITY_KIND_ID[kind],
					name,
					slug: unique(name.toLowerCase().replace(/ /g, '-'))
				})
				.returning({ id: entity.id });
			ids[name] = row!.id;
		}
		const [located] = await db
			.select({ id: relationType.id })
			.from(relationType)
			.where(and(eq(relationType.key, 'located_in'), isNull(relationType.universeId)));
		await db.transaction(async (tx) => {
			await lockDerivation(tx, universeId);
			// The one that starts later is the second claim, and its place is the flag's other entry.
			for (const [from, place] of [
				[1, 'Valdoria'],
				[2, 'Cairnmouth']
			] as const) {
				await tx.insert(claim).values({
					universeId,
					subjectEntityId: ids['Aldric Vane']!,
					predicateId: located!.id,
					objectEntityId: ids[place]!,
					sourceKind: 'gm',
					authorKind: 'human',
					validFrom: from
				});
			}
			await refreshDerivedClaims(tx, universeId, { entityIds: Object.values(ids) });
		});
	});

	afterAll(async () => {
		await db.delete(universe).where(eq(universe.id, universeId));
		await db.delete(user).where(eq(user.id, ownerId));
		await closeDb(db);
	});

	it('lists the rule flag on either entry it names, with each entry as it is named now', async () => {
		for (const name of ['Aldric Vane', 'Cairnmouth']) {
			const flags = await openAuditFlagsForEntity(db, universeId, ids[name]!);
			expect(flags).toHaveLength(1);
			const [flag] = flags;
			expect(flag!.kind).toBe('rules');
			if (flag!.kind !== 'rules') throw new Error('unreachable');
			expect(flag!.evidence.rule).toBe('two_places');
			expect(flag!.entities.get(ids['Valdoria']!)).toMatchObject({ name: 'Valdoria' });
			expect(flag!.entities.get(ids['Aldric Vane']!)?.slug).toMatch(/^aldric-vane-/);
		}
		expect(await openAuditFlagsForEntity(db, universeId, ids['Valdoria']!)).toEqual([]);
	});

	it('is not in the inbox, whose count and cards still agree', async () => {
		const [pending] = await db
			.select({ id: proposal.id })
			.from(proposal)
			.where(and(eq(proposal.universeId, universeId), eq(proposal.trigger, 'rules')));
		expect(pending).toBeDefined();
		expect(await pendingProposalCount(db, universeId)).toBe(0);
		expect(await planlessCandidatesForInbox(db, universeId)).toEqual([]);
		expect(await propagationGroupsForInbox(db, universeId)).toEqual([]);
		expect(await importGroupsForInbox(db, universeId)).toEqual([]);
	});
});
