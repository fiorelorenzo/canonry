/**
 * RD8 (LOR-1595): what waits for a decision, stated once. The queue lists exactly these rows,
 * and every count of them (the rail, the phone bar, the world home, the entry list's filter,
 * the Loremaster's face) is a count of the same set.
 */
import { and, eq, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Db } from '../client.js';
import { entity } from '../schema/entity.js';
import { entityKind } from '../schema/entity-kind.js';
import { proposal, proposalPlan } from '../schema/proposal.js';
import { relationType } from '../schema/relation.js';
import { importJob } from '../schema/source.js';

/** A candidate whose diff has not been generated: its patch holds no drafted text. */
const undrafted = (p: string): SQL =>
	sql.raw(
		`(jsonb_typeof(${p}.patch -> 'after') is distinct from 'string' and jsonb_typeof(${p}.patch -> 'body') is distinct from 'string')`
	);

/**
 * The ids of what waits in one universe: every pending proposal, flags of both producers
 * included, except an undrafted candidate that a later save of the same entry lists again for
 * the same other entry. The GM sees, pays for and drops that pair once (LOR-1594).
 */
export function waitingProposalIds(universeId: string): SQL {
	return sql`
		select p.id from ${proposal} p
		where p.universe_id = ${universeId} and p.outcome = 'pending'
			and not exists (
				select 1
				from ${proposalPlan} mine
				join ${proposalPlan} later on later.trigger = 'save'
					and later.trigger_entity_id = mine.trigger_entity_id
				join ${proposal} q on q.plan_id = later.id and q.outcome = 'pending'
					and q.target_entity_id = p.target_entity_id
				where mine.id = p.plan_id and mine.trigger = 'save'
					and ${undrafted('p')} and ${undrafted('q')}
					and (later.created_at, later.id) > (mine.created_at, mine.id)
			)`;
}

export async function waitingCount(db: Db, universeId: string): Promise<number> {
	const rows = await db.execute<{ n: number }>(
		sql`select count(*)::int as n from (${waitingProposalIds(universeId)}) waiting`
	);
	return rows[0]?.n ?? 0;
}

const trigger = alias(entity, 'trigger_entity');
const target = alias(entity, 'target_entity');
const related = alias(entity, 'related_entity');
const named = alias(entity, 'name_source');
const targetEnd = alias(proposal, 'target_end');
const relatedEnd = alias(proposal, 'related_end');

/** One thing that waits, as little of it as the list shows. The card is read one at a time. */
export type WaitingRow = Awaited<ReturnType<typeof waitingRows>>[number];

/** Everything that waits, in one read: newest plan first, then the plan's own order. */
export async function waitingRows(db: Db, universeId: string) {
	return db
		.select({
			id: proposal.id,
			kind: proposal.kind,
			trigger: proposal.trigger,
			origin: proposal.origin,
			createdAt: proposal.createdAt,
			rank: proposal.rank,
			planId: proposal.planId,
			targetEntityId: proposal.targetEntityId,
			planTrigger: proposalPlan.trigger,
			planCreatedAt: proposalPlan.createdAt,
			triggerEntityId: proposalPlan.triggerEntityId,
			triggerEntityName: trigger.name,
			importJobId: proposalPlan.importJobId,
			playbook: importJob.playbook,
			jobCreatedAt: importJob.createdAt,
			targetName: sql<string | null>`coalesce(${target.name}, ${targetEnd.patch} ->> 'name')`,
			targetKind: entityKind.key,
			relatedName: sql<string | null>`coalesce(${related.name}, ${relatedEnd.patch} ->> 'name')`,
			patchName: sql<string | null>`${proposal.patch} ->> 'name'`,
			patchType: sql<string | null>`${proposal.patch} ->> 'type'`,
			patchLabel: sql<string | null>`${proposal.patch} ->> 'label'`,
			// A flag over more than two statements: three holders of one group (LOR-2172).
			manySides: sql<boolean>`coalesce(jsonb_array_length(${proposal.evidence} -> 'claims') > 2, false)`,
			// A card that ends a tie rather than adding one (LOR-2172).
			endsTie: sql<boolean>`${proposal.patch} ->> 'ends' is not null`,
			// The deleted entry whose mentions this one asks about (LOR-1319).
			deletedName: sql<string | null>`${proposal.patch} -> 'mention' ->> 'deletedName'`,
			relationKey: relationType.key,
			relationLabel: relationType.label,
			drafted: sql<boolean>`not ${undrafted('"proposal"')}`,
			// The entry a reading found an unknown name in (LOR-1594).
			sourceEntityId: named.id,
			sourceEntityName: named.name
		})
		.from(proposal)
		.leftJoin(proposalPlan, eq(proposal.planId, proposalPlan.id))
		.leftJoin(importJob, eq(proposalPlan.importJobId, importJob.id))
		.leftJoin(trigger, eq(proposalPlan.triggerEntityId, trigger.id))
		.leftJoin(relationType, eq(proposal.relationTypeId, relationType.id))
		.leftJoin(target, eq(proposal.targetEntityId, target.id))
		.leftJoin(entityKind, eq(target.kindId, entityKind.id))
		.leftJoin(related, eq(proposal.relatedEntityId, related.id))
		.leftJoin(targetEnd, eq(proposal.targetEntityProposalId, targetEnd.id))
		.leftJoin(relatedEnd, eq(proposal.relatedEntityProposalId, relatedEnd.id))
		.leftJoin(
			named,
			and(
				eq(proposal.trigger, 'save'),
				eq(proposal.kind, 'draft_entity'),
				sql`${named.id}::text = ${proposal.evidence} -> 0 ->> 'entityId'`
			)
		)
		.where(sql`${proposal.id} in (${waitingProposalIds(universeId)})`)
		.orderBy(
			sql`coalesce(${proposalPlan.createdAt}, ${proposal.createdAt}) desc`,
			proposal.rank,
			proposal.createdAt,
			proposal.id
		);
}
