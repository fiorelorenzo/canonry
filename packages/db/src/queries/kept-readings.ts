/**
 * LOR-2277: a reading becomes a premise only once the GM kept it (guardrail 1). It is kept by
 * saying it is right, or by saving its entry again while it stands under the text, unrejected and
 * with its sentence still there. Until then it shows, marked as read, and no rule builds on it.
 */
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { Db } from '../client.js';
import { claim } from '../schema/claim.js';
import { revision } from '../schema/revision.js';
import { lockDerivation, refreshDerivedClaims } from './derived-claims.js';

type KeepDb = Pick<Db, 'select' | 'update' | 'execute' | 'transaction' | 'insert' | 'delete'>;

const unkept = and(
	eq(claim.sourceKind, 'reading'),
	eq(claim.status, 'active'),
	isNull(claim.keptAt)
);

/** The readings of this entry's own sentences that a save with `body` leaves standing. */
export async function standingReadings(
	db: Pick<Db, 'select'>,
	entityId: string,
	body: string
): Promise<string[]> {
	const rows = await db
		.select({
			id: claim.id,
			start: claim.spanStart,
			end: claim.spanEnd,
			source: revision.body
		})
		.from(claim)
		.innerJoin(revision, eq(revision.id, claim.sourceRevisionId))
		.where(and(unkept, eq(revision.entityId, entityId)));
	return rows
		.filter((row) => body.includes(row.source.slice(row.start!, row.end!)))
		.map((row) => row.id);
}

/** Keeps these readings and derives over the entries they join. Answers those it kept. */
export async function keepReadings(
	db: KeepDb,
	universeId: string,
	claimIds: readonly string[]
): Promise<string[]> {
	if (claimIds.length === 0) return [];
	return db.transaction(async (tx) => {
		await lockDerivation(tx, universeId);
		const rows = await tx
			.update(claim)
			.set({ keptAt: new Date() })
			.where(and(unkept, eq(claim.universeId, universeId), inArray(claim.id, [...claimIds])))
			.returning({
				id: claim.id,
				subjectId: claim.subjectEntityId,
				objectId: claim.objectEntityId
			});
		await refreshDerivedClaims(tx, universeId, {
			entityIds: [
				...new Set(rows.flatMap((row) => (row.objectId ? [row.subjectId, row.objectId] : [])))
			]
		});
		return rows.map((row) => row.id);
	});
}

/** "Right" taken back: these readings wait again, and what was derived from them goes. */
export async function unkeepReadings(
	db: KeepDb,
	universeId: string,
	claimIds: readonly string[]
): Promise<void> {
	if (claimIds.length === 0) return;
	await db.transaction(async (tx) => {
		await lockDerivation(tx, universeId);
		const rows = await tx
			.update(claim)
			.set({ keptAt: null })
			.where(
				and(
					eq(claim.universeId, universeId),
					eq(claim.sourceKind, 'reading'),
					inArray(claim.id, [...claimIds])
				)
			)
			.returning({ subjectId: claim.subjectEntityId, objectId: claim.objectEntityId });
		await refreshDerivedClaims(tx, universeId, {
			entityIds: [
				...new Set(rows.flatMap((row) => (row.objectId ? [row.subjectId, row.objectId] : [])))
			]
		});
	});
}
