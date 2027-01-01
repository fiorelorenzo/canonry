/**
 * LOR-2263: an entry's name and kind, changed after it was made.
 *
 * A rename moves the name and nothing else. The address stays, claims point at the entry and not
 * at its words, and players read their own copy until the GM reveals again (B160). No other
 * entry's text is rewritten: a `[[link]]` with the old name resolves through the other names, as
 * any alias does (B133 already reads a sentence whose link names no entry any more).
 *
 * A change of kind keeps every claim somebody made. One the new kind does not admit stays and is
 * flagged by the rules (`domain_range`); what a rule derived is derived again, so a derived link
 * the kind does not admit goes. Both are shown before anything changes.
 */
import { normalizeAliases, mentionKey, type EntityAlias } from '@canonry/lang';
import { and, desc, eq, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Db } from '../client.js';
import { claim, type ClaimLiteral } from '../schema/claim.js';
import { entity } from '../schema/entity.js';
import { entityKind, entityKindAdmitted, type EntityKindKey } from '../schema/entity-kind.js';
import { relationType } from '../schema/relation.js';
import { revision } from '../schema/revision.js';
import { lockDerivation, refreshDerivedClaims } from './derived-claims.js';
import { entityByNameOrAlias, lockEntryName, type EntityNeighbour } from './entities.js';
import { entityKindIndexForUniverse, resolveEntityKindId } from './entity-kinds.js';

/** Another entry already goes by the name, as at creation. */
export class EntryNameTakenError extends Error {
	constructor(readonly existing: EntityNeighbour) {
		super(`an entry already goes by this name: ${existing.name}`);
		this.name = 'EntryNameTakenError';
	}
}

/** The entry has been edited since the change an undo would take back. */
export class EntryChangedError extends Error {
	constructor() {
		super('the entry has changed since');
		this.name = 'EntryChangedError';
	}
}

/** A session's kind is its place on the table's timeline, which nothing else can take. */
export class EntryKindFixedError extends Error {
	constructor() {
		super('a session stays a session, and no entry becomes one');
		this.name = 'EntryKindFixedError';
	}
}

export interface RenameEntityInput {
	universeId: string;
	entityId: string;
	name: string;
	/** The other names it has afterwards. Without it, the ones it had, with the old name first. */
	aliases?: EntityAlias[];
	/** Refused unless this revision is still the entry's newest: how an undo names what it undoes. */
	after?: string;
	authorUserId: string;
}

export interface EntryRename {
	/** Null when nothing changed. */
	revisionId: string | null;
	before: { name: string; aliases: EntityAlias[] };
	name: string;
	aliases: EntityAlias[];
	/** The old name is one of the other names now. */
	kept: boolean;
}

/** Renames an entry, under the same rule as creating one: no other entry goes by the name, as its
 * name or an alias. The name, the other names and the revision that says so move together. Null
 * for an entry that is not in the universe. */
export async function renameEntity(db: Db, input: RenameEntityInput): Promise<EntryRename | null> {
	return db.transaction(async (tx) => {
		await lockEntryName(tx, input.universeId, input.name);
		const [current] = await tx
			.select({ name: entity.name, aliases: entity.aliases, body: entity.body })
			.from(entity)
			.where(and(eq(entity.id, input.entityId), eq(entity.universeId, input.universeId)))
			.for('update');
		if (!current) return null;
		const [parent] = await tx
			.select({ id: revision.id })
			.from(revision)
			.where(eq(revision.entityId, input.entityId))
			.orderBy(desc(revision.createdAt))
			.limit(1);
		if (input.after !== undefined && parent?.id !== input.after) throw new EntryChangedError();
		const existing = await entityByNameOrAlias(tx, input.universeId, input.name, input.entityId);
		if (existing) throw new EntryNameTakenError(existing);

		const aliases = normalizeAliases(
			input.aliases ?? [{ text: current.name, language: null }, ...current.aliases],
			input.name
		);
		const old = mentionKey(current.name);
		const before = { name: current.name, aliases: current.aliases };
		const kept = aliases.some((each) => mentionKey(each.text) === old);
		const after = { before, name: input.name, aliases, kept };
		if (
			current.name === input.name &&
			JSON.stringify(aliases) === JSON.stringify(current.aliases)
		) {
			return { revisionId: null, ...after };
		}
		const [written] = await tx
			.insert(revision)
			.values({
				universeId: input.universeId,
				entityId: input.entityId,
				parentRevisionId: parent?.id,
				authorKind: 'human',
				authorUserId: input.authorUserId,
				name: input.name,
				aliases,
				body: current.body
			})
			.returning({ id: revision.id });
		await tx
			.update(entity)
			.set({ name: input.name, aliases, updatedAt: new Date() })
			.where(eq(entity.id, input.entityId));
		return { revisionId: written!.id, ...after };
	});
}

/** A claim of the entry that its predicate admits now and would not under another kind. */
export interface MisfitClaim {
	claimId: string;
	/** A rule worked it out: it goes with the change. A stated one stays and is flagged. */
	derived: boolean;
	predicate: { key: string; label: string; inverseLabel: string };
	/** `from` when the entry is the claim's subject. */
	direction: 'from' | 'to';
	/** The other entry's name, or the value. */
	other: string;
}

const subjectEntry = alias(entity, 'kind_subject');
const objectEntry = alias(entity, 'kind_object');
const subjectKind = alias(entityKind, 'kind_subject_kind');
const objectKind = alias(entityKind, 'kind_object_kind');

async function misfits(
	db: Pick<Db, 'select'>,
	universeId: string,
	entityId: string,
	kind: EntityKindKey
): Promise<MisfitClaim[]> {
	const kinds = await entityKindIndexForUniverse(db, universeId);
	const rows = await db
		.select({
			claimId: claim.id,
			sourceKind: claim.sourceKind,
			subjectId: claim.subjectEntityId,
			literal: claim.objectLiteral,
			key: relationType.key,
			label: relationType.label,
			inverseLabel: relationType.inverseLabel,
			allowedFrom: relationType.allowedFrom,
			allowedTo: relationType.allowedTo,
			subjectName: subjectEntry.name,
			subjectKind: subjectKind.key,
			objectName: objectEntry.name,
			objectKind: objectKind.key
		})
		.from(claim)
		.innerJoin(relationType, eq(relationType.id, claim.predicateId))
		.innerJoin(subjectEntry, eq(subjectEntry.id, claim.subjectEntityId))
		.innerJoin(subjectKind, eq(subjectKind.id, subjectEntry.kindId))
		.leftJoin(objectEntry, eq(objectEntry.id, claim.objectEntityId))
		.leftJoin(objectKind, eq(objectKind.id, objectEntry.kindId))
		.where(
			and(
				eq(claim.universeId, universeId),
				eq(claim.status, 'active'),
				or(eq(claim.subjectEntityId, entityId), eq(claim.objectEntityId, entityId))
			)
		)
		.orderBy(relationType.label, sql`${claim.createdAt}`, claim.id);
	return rows.flatMap((row) => {
		const direction = row.subjectId === entityId ? ('from' as const) : ('to' as const);
		const allowed = direction === 'from' ? row.allowedFrom : row.allowedTo;
		const was = direction === 'from' ? row.subjectKind : row.objectKind!;
		if (!entityKindAdmitted(allowed, was, kinds) || entityKindAdmitted(allowed, kind, kinds)) {
			return [];
		}
		const value = (row.literal as ClaimLiteral | null)?.value;
		return [
			{
				claimId: row.claimId,
				derived: row.sourceKind === 'derived',
				predicate: { key: row.key, label: row.label, inverseLabel: row.inverseLabel },
				direction,
				other: direction === 'to' ? row.subjectName : (row.objectName ?? String(value))
			}
		];
	});
}

/** The change needs the GM's yes to these claims first. */
export class EntryKindUnconfirmedError extends Error {
	constructor(readonly misfits: MisfitClaim[]) {
		super(`the new kind does not admit ${misfits.length} claim(s)`);
		this.name = 'EntryKindUnconfirmedError';
	}
}

export interface SetEntityKindInput {
	universeId: string;
	entityId: string;
	/** The new kind's key, shipped or the universe's own. */
	kind: EntityKindKey;
	/** The claims the GM was shown as not fitting, or `'all'` to take the change back. */
	accepted: readonly string[] | 'all';
	/** Refused unless the entry is still as the change left it: how an undo names what it undoes.
	 * The `stamp` that change answered. */
	after?: string;
}

/** Changes an entry's kind, deriving and flagging again in the same transaction. Refused while a
 * claim the new kind does not admit has not been shown. Answers the kind it had and when the entry
 * was left so, and null for an entry that is not in the universe. */
export async function setEntityKind(
	db: Db,
	input: SetEntityKindInput
): Promise<{ from: EntityKindKey; stamp: string } | null> {
	return db.transaction(async (tx) => {
		await lockDerivation(tx, input.universeId);
		const [current] = await tx
			.select({ kindId: entity.kindId, updatedAt: entity.updatedAt })
			.from(entity)
			.where(and(eq(entity.id, input.entityId), eq(entity.universeId, input.universeId)))
			.for('no key update');
		if (!current) return null;
		const stamp = current.updatedAt.toISOString();
		if (input.after !== undefined && stamp !== input.after) throw new EntryChangedError();
		const [{ key: from } = { key: '' }] = await tx
			.select({ key: entityKind.key })
			.from(entityKind)
			.where(eq(entityKind.id, current.kindId));
		const kinds = await entityKindIndexForUniverse(tx, input.universeId);
		const kindId = await resolveEntityKindId(tx, input.universeId, input.kind);
		if (kindId === current.kindId) return { from, stamp };
		if (kinds.isUnder(from, 'session') || kinds.isUnder(input.kind, 'session')) {
			throw new EntryKindFixedError();
		}
		if (input.accepted !== 'all') {
			const seen = new Set(input.accepted);
			const found = await misfits(tx, input.universeId, input.entityId, input.kind);
			if (found.some((each) => !seen.has(each.claimId))) throw new EntryKindUnconfirmedError(found);
		}
		const now = new Date();
		await tx.update(entity).set({ kindId, updatedAt: now }).where(eq(entity.id, input.entityId));
		await refreshDerivedClaims(tx, input.universeId, { entityIds: [input.entityId] });
		return { from, stamp: now.toISOString() };
	});
}
