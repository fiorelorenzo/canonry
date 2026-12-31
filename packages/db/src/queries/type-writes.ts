// What an accept changed in the link types, and how its undo puts them back (LOR-2249). The accept
// records each row as it was and as it left it, in `proposal.patch.applied`; the undo restores
// only while the row still reads as the accept left it and nothing written since stands on the
// change. Callers hold the derivation lock, which every writer of claims takes too, so what is
// judged here cannot move underneath.
import { and, eq, inArray, ne, notInArray, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Db } from '../client.js';
import { claim } from '../schema/claim.js';
import { entity } from '../schema/entity.js';
import { entityKind, entityKindAdmitted, type EntityKindKey } from '../schema/entity-kind.js';
import { proposal } from '../schema/proposal.js';
import { readingCorrection } from '../schema/reading-correction.js';
import { relationType, relationTypeLabel } from '../schema/relation.js';
import { refreshDerivedClaims } from './derived-claims.js';
import { entityKindIndexForUniverse } from './entity-kinds.js';

type Tx = Pick<Db, 'select' | 'update' | 'delete' | 'insert' | 'execute' | 'transaction'>;

interface TypeSnapshot {
	label: string;
	inverseLabel: string;
	allowedFrom: EntityKindKey[];
	allowedTo: EntityKindKey[];
	inverseOf: string | null;
}

export interface TypeChange {
	id: string;
	/** Null for a type the accept created. */
	before: TypeSnapshot | null;
	after: TypeSnapshot;
}

export interface AcceptedWrite {
	types: TypeChange[];
	/** The relation proposals a vocabulary accept put in the queue, and how many later sightings
	 * each had then. */
	unblocked?: { id: string; seen: number }[];
}

export async function snapshotTypes(
	tx: Pick<Db, 'select'>,
	ids: readonly (string | null | undefined)[]
): Promise<Map<string, TypeSnapshot>> {
	const wanted = ids.filter((id): id is string => typeof id === 'string');
	if (wanted.length === 0) return new Map();
	const rows = await tx
		.select({
			id: relationType.id,
			label: relationType.label,
			inverseLabel: relationType.inverseLabel,
			allowedFrom: relationType.allowedFrom,
			allowedTo: relationType.allowedTo,
			inverseOf: relationType.inverseOf
		})
		.from(relationType)
		.where(inArray(relationType.id, wanted));
	return new Map(rows.map(({ id, ...snapshot }) => [id, snapshot]));
}

const sameShape = (a: TypeSnapshot, b: TypeSnapshot): boolean =>
	a.inverseOf === b.inverseOf &&
	JSON.stringify(a.allowedFrom) === JSON.stringify(b.allowedFrom) &&
	JSON.stringify(a.allowedTo) === JSON.stringify(b.allowedTo);

/** The types that read differently now than in `before`, and the one `createdId` names. */
export async function typeChanges(
	tx: Pick<Db, 'select'>,
	before: Map<string, TypeSnapshot>,
	createdId?: string
): Promise<TypeChange[]> {
	const after = await snapshotTypes(tx, [...before.keys(), createdId]);
	return [...after].flatMap(([id, now]) => {
		const was = before.get(id) ?? null;
		return was && sameShape(was, now) ? [] : [{ id, before: was, after: now }];
	});
}

/** Whether a claim the GM has now fits the widened type and not the one before. */
async function claimNeedsWidening(
	tx: Tx,
	universeId: string,
	change: TypeChange & { before: TypeSnapshot }
): Promise<boolean> {
	const object = alias(entity, 'undo_object');
	const objectKind = alias(entityKind, 'undo_object_kind');
	const rows = await tx
		.select({ from: entityKind.key, to: objectKind.key })
		.from(claim)
		.innerJoin(entity, eq(entity.id, claim.subjectEntityId))
		.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
		.leftJoin(object, eq(object.id, claim.objectEntityId))
		.leftJoin(objectKind, eq(objectKind.id, object.kindId))
		.where(
			and(
				eq(claim.universeId, universeId),
				eq(claim.predicateId, change.id),
				ne(claim.sourceKind, 'derived')
			)
		);
	if (rows.length === 0) return false;
	const kinds = await entityKindIndexForUniverse(tx, universeId);
	const admits = (type: TypeSnapshot, row: (typeof rows)[number]) =>
		entityKindAdmitted(type.allowedFrom, row.from, kinds) &&
		(row.to === null || entityKindAdmitted(type.allowedTo, row.to, kinds));
	return rows.some((row) => admits(change.after, row) && !admits(change.before, row));
}

/** Whether anything besides the accept's own proposals names a type it created. */
async function typeIsNamed(tx: Tx, id: string, own: string[]): Promise<boolean> {
	const stated = await tx
		.select({ id: claim.id })
		.from(claim)
		.where(and(eq(claim.predicateId, id), ne(claim.sourceKind, 'derived')))
		.limit(1);
	const corrected = await tx
		.select({ id: readingCorrection.id })
		.from(readingCorrection)
		.where(eq(readingCorrection.predicateId, id))
		.limit(1);
	const translated = await tx
		.select({ id: relationTypeLabel.id })
		.from(relationTypeLabel)
		.where(eq(relationTypeLabel.relationTypeId, id))
		.limit(1);
	const proposed = await tx
		.select({ id: proposal.id })
		.from(proposal)
		.where(
			and(
				notInArray(proposal.id, own),
				inArray(proposal.outcome, ['pending', 'accepted']),
				or(
					eq(proposal.relationTypeId, id),
					sql`${proposal.patch} ->> 'existingTypeId' = ${id}`,
					sql`${proposal.patch} ->> 'inverseOfTypeId' = ${id}`
				)
			)
		)
		.limit(1);
	return [stated, corrected, translated, proposed].some((rows) => rows.length > 0);
}

/**
 * Puts the link types back as they were before an accept. Answers false, having written nothing,
 * when one has changed since or something written since stands on the change. `own` are the
 * accept's proposals, which the caller settles itself.
 */
export async function revertTypeChanges(
	tx: Tx,
	universeId: string,
	changes: TypeChange[],
	own: string[]
): Promise<boolean> {
	if (changes.length === 0) return true;
	const ids = changes.map((change) => change.id);
	await tx
		.select({ id: relationType.id })
		.from(relationType)
		.where(inArray(relationType.id, ids))
		.orderBy(relationType.id)
		.for('update');
	const current = await snapshotTypes(tx, ids);
	for (const change of changes) {
		const now = current.get(change.id);
		if (!now || !sameShape(now, change.after)) return false;
		if (change.before) {
			if (await claimNeedsWidening(tx, universeId, { ...change, before: change.before })) {
				return false;
			}
		} else if (
			// Renamed since: it is the GM's type now.
			now.label !== change.after.label ||
			now.inverseLabel !== change.after.inverseLabel ||
			(await typeIsNamed(tx, change.id, own))
		) {
			return false;
		}
	}
	for (const { id, before } of changes) {
		if (!before) continue;
		await tx
			.update(relationType)
			.set({
				allowedFrom: before.allowedFrom,
				allowedTo: before.allowedTo,
				inverseOf: before.inverseOf
			})
			.where(eq(relationType.id, id));
	}
	const created = changes.filter((change) => !change.before).map((change) => change.id);
	if (created.length > 0) {
		// Only derived claims are left on them, which the rules wrote and derive no more.
		await tx.delete(claim).where(inArray(claim.predicateId, created));
		await tx.delete(relationType).where(inArray(relationType.id, created));
	}
	await refreshDerivedClaims(tx, universeId);
	return true;
}
