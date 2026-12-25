/**
 * LOR-1895: a link the GM keeps to themselves ("Only you"). The mark covers the link, not the
 * one claim it was set on: every claim saying the same thing of the same two entries is kept,
 * whoever wrote it and whenever, and a claim a rule derived from a kept one is kept too.
 */
import { and, eq, inArray, or, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import type { Db } from '../client.js';
import { claim, claimPremise } from '../schema/claim.js';
import { revealedClaim } from '../schema/players.js';
import { relationType } from '../schema/relation.js';
import { ClaimDerivedError, ClaimNotFoundError } from './claims.js';
import { uuidArray } from './off-screen.js';

/** Two claim rows, `m` and `c`, say one link. `rt` is their predicate. */
const sameLink = sql`c.universe_id = m.universe_id and c.predicate_id = m.predicate_id
	and c.object_literal is not distinct from m.object_literal
	and ((c.subject_entity_id = m.subject_entity_id
			and c.object_entity_id is not distinct from m.object_entity_id)
		or (rt."symmetric" and c.subject_entity_id = m.object_entity_id
			and c.object_entity_id = m.subject_entity_id))`;

/** Whether the stated claim `claimId` says a link the GM keeps. Nothing derived is ever
 * revealed, so this does not walk premises. */
export function keptToGm(claimId: SQLWrapper): SQL<boolean> {
	return sql<boolean>`exists (
		select 1 from ${claim} c
		join ${relationType} rt on rt.id = c.predicate_id
		join ${claim} m on m.gm_only and ${sameLink}
		where c.id = ${claimId}
	)`;
}

/** Every claim of the world that says a kept link, derived ones included. */
export async function keptLinkIds(
	db: Pick<Db, 'execute'>,
	universeId: string
): Promise<Set<string>> {
	const rows = await db.execute<{ id: string }>(sql`
		with recursive kept(id) as (
			select c.id from ${claim} m
			join ${relationType} rt on rt.id = m.predicate_id
			join ${claim} c on ${sameLink}
			where m.universe_id = ${universeId} and m.gm_only
			union
			select p.claim_id from ${claimPremise} p join kept on p.premise_id = kept.id
		)
		select id from kept
	`);
	return new Set(rows.map((row) => row.id));
}

/** Brings the players' copies of the links these claims say in step with their marks. Whoever
 * changes a mark, or writes a marked claim, calls it in the same transaction. */
export async function syncKeptCopies(
	tx: Pick<Db, 'execute'>,
	claimIds: readonly string[]
): Promise<void> {
	if (claimIds.length === 0) return;
	await tx.execute(sql`
		update ${revealedClaim} r set kept = ${keptToGm(sql`r.claim_id`)}
		where r.claim_id in (
			select c.id from ${claim} m
			join ${relationType} rt on rt.id = m.predicate_id
			join ${claim} c on ${sameLink}
			where m.id = any(${uuidArray(claimIds)})
		)
	`);
}

/** After a marked claim is gone: the players' copies it alone kept are theirs again. A copy
 * whose own claim is gone stays as it is. */
export async function releaseKeptCopies(
	tx: Pick<Db, 'execute'>,
	universeId: string
): Promise<void> {
	await tx.execute(sql`
		update ${revealedClaim} r set kept = false
		where r.universe_id = ${universeId} and r.kept
			and exists (select 1 from ${claim} k where k.id = r.claim_id)
			and not ${keptToGm(sql`r.claim_id`)}
	`);
}

/** The GM's answer for the link the claims say, from the entry's own panel: kept, or not. */
export async function setLinkMark(
	db: Db,
	input: { universeId: string; entityId: string; claimIds: string[]; onlyYou: boolean }
): Promise<void> {
	const ids = [...new Set(input.claimIds)];
	await db.transaction(async (tx) => {
		const named = await tx
			.select({ id: claim.id, sourceKind: claim.sourceKind })
			.from(claim)
			.where(
				and(
					inArray(claim.id, ids),
					eq(claim.universeId, input.universeId),
					or(eq(claim.subjectEntityId, input.entityId), eq(claim.objectEntityId, input.entityId))
				)
			);
		if (named.length !== ids.length) {
			throw new ClaimNotFoundError(ids.filter((id) => !named.some((row) => row.id === id)));
		}
		const derived = named.filter((row) => row.sourceKind === 'derived');
		// A derived claim's mark follows what it stands on.
		if (derived.length > 0) throw new ClaimDerivedError(derived.map((row) => row.id));
		await tx.execute(sql`
			update ${claim} c set gm_only = ${input.onlyYou}, updated_at = now()
			from ${claim} m, ${relationType} rt
			where m.id = any(${uuidArray(ids)}) and rt.id = m.predicate_id
				and c.source_kind <> 'derived' and ${sameLink}
		`);
		await syncKeptCopies(tx, ids);
	});
}
