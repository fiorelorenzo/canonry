// LOR-1583, SPEC.md §10: what the players read is a copy taken at the reveal (`revealed_entry`,
// `revealed_claim`). This file is its only writer: a reveal fills it once, `revealAgain` replaces
// it after the GM has seen the difference (`revealedDrift`), and `withdrawHiddenText` takes out of
// it what the GM has since fenced off, the one change that reaches players with no reveal.
import { createHash } from 'node:crypto';
import {
	isPlayerVisibleSpan,
	mentionNames,
	redactWithdrawn,
	resolveMentionName,
	stripSecretsForPlayers,
	withdrawnFrom,
	type EntityAlias
} from '@canonry/lang';
import { and, asc, eq, inArray, isNotNull, ne, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Db } from '../client.js';
import { claim } from '../schema/claim.js';
import { entity } from '../schema/entity.js';
import { entityKind } from '../schema/entity-kind.js';
import { mediaAsset } from '../schema/media.js';
import { revelation, revealedClaim, revealedEntry, type RevealedLink } from '../schema/players.js';
import { relationType, relationTypeLabel } from '../schema/relation.js';
import { revision } from '../schema/revision.js';
import { publiclyVisible } from './visibility.js';

type Tx = Pick<Db, 'select' | 'insert' | 'update' | 'delete'>;

const subject = alias(entity, 'revealed_subject');
const object = alias(entity, 'revealed_object');

export type EntryVersion = Omit<typeof revealedEntry.$inferSelect, 'revealedAt' | 'secretsPending'>;
export type ClaimVersion = Omit<
	typeof revealedClaim.$inferSelect,
	'revealedAt' | 'secretsPending' | 'successorClaimId'
>;

/** A claim whose sentence players cannot be shown: it sits in a secret or GM-note block, or the
 * entry it was read from no longer says it. Revealing it would show them nothing. */
export class ClaimSentenceHiddenError extends Error {
	constructor(readonly claimId: string) {
		super(
			`claim ${claimId} cannot be revealed: its sentence is in a secret or GM-note block, or the entry no longer says it`
		);
		this.name = 'ClaimSentenceHiddenError';
	}
}

/** The entries as a reveal made now would copy them. */
export async function currentEntryVersions(
	db: Pick<Db, 'select'>,
	entityIds: readonly string[]
): Promise<Map<string, EntryVersion>> {
	const versions = new Map<string, EntryVersion>();
	if (entityIds.length === 0) return versions;
	const rows = await db
		.select({
			id: entity.id,
			universeId: entity.universeId,
			name: entity.name,
			aliases: entity.aliases,
			body: entity.body,
			language: entity.language,
			coverAssetId: entity.coverAssetId,
			kindKey: entityKind.key,
			rootKindKey: sql<string>`entity_kind_root_key(${entity.kindId})`
		})
		.from(entity)
		.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
		.where(inArray(entity.id, [...entityIds]));
	const images = await db
		.select({ id: mediaAsset.id, entityId: mediaAsset.entityId })
		.from(mediaAsset)
		.where(and(inArray(mediaAsset.entityId, [...entityIds]), eq(mediaAsset.gmOnly, false)))
		.orderBy(asc(mediaAsset.createdAt), asc(mediaAsset.id));
	const universeIds = [...new Set(rows.map((row) => row.universeId))];
	// What a `[[Name]]` may name, as the players' wiki has always resolved it: any entry that is not
	// GM-only by its name, and by an alias only one they have discovered (LOR-1232, B55).
	const targets = universeIds.length
		? await db
				.select({
					id: entity.id,
					universeId: entity.universeId,
					slug: entity.slug,
					name: entity.name,
					aliases: entity.aliases,
					kind: sql<string>`entity_kind_root_key(${entity.kindId})`,
					discovered: sql<boolean>`exists (
						select 1 from ${revelation} rv
						where rv.entity_id = "entity"."id" and rv.kind = 'entity' and rv.confirmed_at is not null
					)`
				})
				.from(entity)
				.where(and(inArray(entity.universeId, universeIds), publiclyVisible(entity.visibility)))
				.orderBy(asc(entity.createdAt), asc(entity.id))
		: [];
	const byUniverse = new Map(
		universeIds.map((id) => [
			id,
			targets
				.filter((target) => target.universeId === id)
				.map((target) => ({
					id: target.id,
					slug: target.slug,
					name: target.name,
					aliases: target.discovered ? target.aliases : [],
					kind: target.kind
				}))
		])
	);
	for (const { id, language, coverAssetId, ...row } of rows) {
		const known = byUniverse.get(row.universeId) ?? [];
		const links: RevealedLink[] = mentionNames(row.body).flatMap((written) => {
			const target = resolveMentionName(written, known, language);
			return target ? [{ written, entityId: target.id, kind: target.kind }] : [];
		});
		const imageIds = images.filter((image) => image.entityId === id).map((image) => image.id);
		versions.set(id, {
			...row,
			entityId: id,
			links,
			imageIds,
			coverAssetId: coverAssetId !== null && imageIds.includes(coverAssetId) ? coverAssetId : null
		});
	}
	return versions;
}

/** The claims as a reveal made now would copy them: a claim absent from the map is one players
 * would not read at all (retracted, deleted, derived), and `'hidden'` one whose sentence they
 * cannot be shown. */
export async function currentClaimVersions(
	db: Pick<Db, 'select'>,
	claimIds: readonly string[]
): Promise<Map<string, ClaimVersion | 'hidden'>> {
	const versions = new Map<string, ClaimVersion | 'hidden'>();
	if (claimIds.length === 0) return versions;
	const rows = await db
		.select({
			claimId: claim.id,
			universeId: claim.universeId,
			subjectEntityId: claim.subjectEntityId,
			objectEntityId: claim.objectEntityId,
			value: claim.objectLiteral,
			validFrom: claim.validFrom,
			validTo: claim.validTo,
			predicateId: claim.predicateId,
			sourceKind: claim.sourceKind,
			authorKind: claim.authorKind,
			predicateKey: relationType.key,
			predicateShipped: sql<boolean>`${relationType.universeId} is null`,
			label: relationType.label,
			inverseLabel: relationType.inverseLabel,
			sourceRevisionId: claim.sourceRevisionId,
			spanStart: claim.spanStart,
			spanEnd: claim.spanEnd,
			revisionBody: revision.body,
			sourceEntityId: entity.id,
			sourceLiveBody: entity.body,
			subjectName: subject.name,
			subjectKind: sql<string>`entity_kind_root_key(${subject.kindId})`,
			objectName: object.name,
			objectKind: sql<
				string | null
			>`case when ${object.id} is not null then entity_kind_root_key(${object.kindId}) end`
		})
		.from(claim)
		.innerJoin(relationType, eq(relationType.id, claim.predicateId))
		.innerJoin(subject, eq(subject.id, claim.subjectEntityId))
		.leftJoin(object, eq(object.id, claim.objectEntityId))
		.leftJoin(revision, eq(revision.id, claim.sourceRevisionId))
		.leftJoin(entity, eq(entity.id, revision.entityId))
		.where(
			and(
				inArray(claim.id, [...claimIds]),
				eq(claim.status, 'active'),
				ne(claim.sourceKind, 'derived')
			)
		);
	const labels = rows.length
		? await db
				.select()
				.from(relationTypeLabel)
				.where(
					inArray(relationTypeLabel.relationTypeId, [...new Set(rows.map((r) => r.predicateId))])
				)
				.orderBy(asc(relationTypeLabel.locale))
		: [];
	for (const row of rows) {
		const {
			predicateId,
			sourceRevisionId,
			revisionBody,
			sourceLiveBody,
			spanStart,
			spanEnd,
			...rest
		} = row;
		let source: Pick<ClaimVersion, 'sourceBody' | 'spanStart' | 'spanEnd'> = {
			sourceBody: null,
			spanStart: null,
			spanEnd: null
		};
		if (sourceRevisionId !== null) {
			// The sentence has to stand in the entry as it reads now, outside every fence, and the
			// copy is of that text.
			const sentence = revisionBody!.slice(spanStart!, spanEnd!);
			const at = sourceLiveBody!.indexOf(sentence);
			if (
				!isPlayerVisibleSpan(revisionBody!, spanStart!, spanEnd!) ||
				at < 0 ||
				!isPlayerVisibleSpan(sourceLiveBody!, at, at + sentence.length)
			) {
				versions.set(row.claimId, 'hidden');
				continue;
			}
			source = { sourceBody: sourceLiveBody!, spanStart: at, spanEnd: at + sentence.length };
		}
		versions.set(row.claimId, {
			...rest,
			...source,
			translations: Object.fromEntries(
				labels
					.filter((label) => label.relationTypeId === predicateId)
					.map((label) => [label.locale, { label: label.label, inverseLabel: label.inverseLabel }])
			)
		});
	}
	return versions;
}

/** A first reveal copies the entry; a later one leaves the copy alone (`revealAgain` is what
 * replaces it). Called before the revelation is recorded: a session whose copy was only taken for
 * the diary (`ensureSessionVersion`) is copied afresh when it is revealed itself. */
export async function ensureEntryVersion(tx: Tx, entityId: string): Promise<void> {
	const [known] = await tx
		.select({ entityId: revealedEntry.entityId })
		.from(revealedEntry)
		.innerJoin(
			revelation,
			and(
				eq(revelation.entityId, revealedEntry.entityId),
				eq(revelation.kind, 'entity'),
				isNotNull(revelation.confirmedAt)
			)
		)
		.where(eq(revealedEntry.entityId, entityId))
		.limit(1);
	if (known) return;
	const version = (await currentEntryVersions(tx, [entityId])).get(entityId);
	if (!version) return;
	await tx
		.insert(revealedEntry)
		.values(version)
		.onConflictDoUpdate({
			target: revealedEntry.entityId,
			set: { ...version, revealedAt: new Date(), secretsPending: false }
		});
}

/** The first thing learned in a session puts it in the players' diary, with its name and recap as
 * they read then. */
export async function ensureSessionVersion(tx: Tx, sessionEntityId: string): Promise<void> {
	const version = (await currentEntryVersions(tx, [sessionEntityId])).get(sessionEntityId);
	if (version) await tx.insert(revealedEntry).values(version).onConflictDoNothing();
}

/** The same for a claim. Throws `ClaimSentenceHiddenError` when there is nothing they could be
 * shown, so the GM is told rather than left to think they were. */
export async function ensureClaimVersion(tx: Tx, claimId: string): Promise<void> {
	const [known] = await tx
		.select({ claimId: revealedClaim.claimId })
		.from(revealedClaim)
		.where(eq(revealedClaim.claimId, claimId));
	if (known) return;
	const version = (await currentClaimVersions(tx, [claimId])).get(claimId);
	if (version === 'hidden') throw new ClaimSentenceHiddenError(claimId);
	if (version) await tx.insert(revealedClaim).values(version).onConflictDoNothing();
}

/** A reading rewrote a sentence and wrote `successorId` where `claimId` stood. */
export async function noteClaimSuccessor(
	tx: Tx,
	claimId: string,
	successorId: string
): Promise<void> {
	await tx
		.update(revealedClaim)
		.set({ successorClaimId: successorId })
		.where(or(eq(revealedClaim.claimId, claimId), eq(revealedClaim.successorClaimId, claimId)));
}

/** Takes out of the players' copies what `body`, the entry's text now, has fenced off since they
 * were taken. Every writer of an entry's body calls it in its own transaction. */
export async function withdrawHiddenText(tx: Tx, entityId: string, body: string): Promise<void> {
	const [version] = await tx
		.select({ body: revealedEntry.body })
		.from(revealedEntry)
		.where(eq(revealedEntry.entityId, entityId))
		.for('update');
	if (version) {
		await tx
			.update(revealedEntry)
			.set({ body: redactWithdrawn(version.body, body), secretsPending: false })
			.where(eq(revealedEntry.entityId, entityId));
	}
	const claims = await tx
		.select({
			claimId: revealedClaim.claimId,
			sourceBody: revealedClaim.sourceBody,
			spanStart: revealedClaim.spanStart,
			spanEnd: revealedClaim.spanEnd
		})
		.from(revealedClaim)
		.where(eq(revealedClaim.sourceEntityId, entityId));
	const gone = claims
		.filter(
			(row) =>
				row.sourceBody !== null &&
				withdrawnFrom(row.sourceBody, body)(row.sourceBody.slice(row.spanStart!, row.spanEnd!))
		)
		.map((row) => row.claimId);
	if (gone.length > 0) {
		await tx.delete(revealedClaim).where(inArray(revealedClaim.claimId, gone));
	}
	await tx
		.update(revealedClaim)
		.set({ secretsPending: false })
		.where(eq(revealedClaim.sourceEntityId, entityId));
}

/** One side of the difference: what players read of an entry, or what they would. */
export interface PlayersReading {
	name: string;
	aliases: string[];
	kindKey: string;
	/** Stripped of secret and GM-note blocks. */
	text: string;
	facts: string[];
	relations: PlayersRelation[];
	imageIds: string[];
	coverAssetId: string | null;
}

export interface PlayersRelation {
	/** The predicate's key and which end of it the entry is, for wording. */
	key: string;
	direction: 'from' | 'to';
	label: string;
	otherName: string;
	validFrom: number | null;
	validTo: number | null;
}

export interface RevealedDrift {
	entityId: string;
	slug: string;
	name: string;
	before: PlayersReading;
	after: PlayersReading;
	/** Names `after`, so a reveal publishes what the GM was shown and nothing later. */
	fingerprint: string;
}

interface DriftState extends RevealedDrift {
	changed: boolean;
	version: EntryVersion;
	/** The copy each revealed claim of the entry would be replaced with, null for one that goes. */
	claims: { claimId: string; next: ClaimVersion | null }[];
}

async function driftStates(
	db: Pick<Db, 'select'>,
	universeId: string,
	entityId?: string
): Promise<DriftState[]> {
	const copies = await db
		.select({ copy: revealedEntry, slug: entity.slug, currentName: entity.name })
		.from(revealedEntry)
		.innerJoin(entity, eq(entity.id, revealedEntry.entityId))
		.where(
			and(
				eq(revealedEntry.universeId, universeId),
				publiclyVisible(entity.visibility),
				entityId === undefined ? undefined : eq(revealedEntry.entityId, entityId)
			)
		)
		.orderBy(asc(entity.name));
	if (copies.length === 0) return [];
	const ids = copies.map((row) => row.copy.entityId);
	const claimCopies = await db
		.select()
		.from(revealedClaim)
		.where(
			or(inArray(revealedClaim.subjectEntityId, ids), inArray(revealedClaim.objectEntityId, ids))
		)
		.orderBy(asc(revealedClaim.spanStart), asc(revealedClaim.claimId));
	const current = await currentEntryVersions(db, ids);
	const claims = await currentClaimVersions(
		db,
		claimCopies.flatMap((row) =>
			row.successorClaimId ? [row.claimId, row.successorClaimId] : [row.claimId]
		)
	);
	const nextOf = (copy: (typeof claimCopies)[number]): ClaimVersion | null => {
		const found =
			claims.get(copy.claimId) ??
			(copy.successorClaimId ? claims.get(copy.successorClaimId) : undefined);
		return found === undefined || found === 'hidden' ? null : found;
	};
	// The other end of a relation: GM-only is shown to nobody, and a discovered entry goes by the
	// name players read of it, which revealing this one does not change.
	const otherIds = [
		...new Set(
			[...claimCopies, ...claims.values()].flatMap((row) =>
				row !== 'hidden' && row.objectEntityId ? [row.subjectEntityId, row.objectEntityId] : []
			)
		)
	];
	const others = new Map(
		otherIds.length
			? (
					await db
						.select({ id: entity.id, visibility: entity.visibility, seen: revealedEntry.name })
						.from(entity)
						.leftJoin(revealedEntry, eq(revealedEntry.entityId, entity.id))
						.where(inArray(entity.id, otherIds))
				).map((row) => [row.id, row])
			: []
	);

	const reading = (
		version: EntryVersion,
		rows: ClaimVersion[],
		imageIds: string[]
	): PlayersReading => {
		const own = version.entityId;
		// A claim whose sentence sits in a fence is in no player's page, so it is in neither reading.
		const read = rows.filter(
			(row) =>
				row.sourceBody === null || isPlayerVisibleSpan(row.sourceBody, row.spanStart!, row.spanEnd!)
		);
		const relations: PlayersRelation[] = [];
		for (const row of read) {
			if (row.objectEntityId === null) continue;
			const direction = row.subjectEntityId === own ? 'from' : 'to';
			const other = others.get(direction === 'from' ? row.objectEntityId : row.subjectEntityId);
			if (!other || other.visibility === 'gm_only') continue;
			relations.push({
				key: row.predicateKey,
				direction,
				label: direction === 'from' ? row.label : row.inverseLabel,
				otherName: other.seen ?? (direction === 'from' ? row.objectName! : row.subjectName),
				validFrom: row.validFrom,
				validTo: row.validTo
			});
		}
		relations.sort((a, b) =>
			`${a.key}|${a.otherName}|${a.validFrom}`.localeCompare(
				`${b.key}|${b.otherName}|${b.validFrom}`
			)
		);
		return {
			name: version.name,
			aliases: version.aliases.map((alias: EntityAlias) => alias.text),
			kindKey: version.kindKey,
			text: stripSecretsForPlayers(version.body),
			facts: read
				.filter((row) => row.value !== null && row.subjectEntityId === own)
				.map((row) => String(row.value!.value))
				.sort(),
			relations,
			imageIds,
			coverAssetId:
				version.coverAssetId !== null && imageIds.includes(version.coverAssetId)
					? version.coverAssetId
					: null
		};
	};

	return copies.flatMap(({ copy, slug, currentName }) => {
		const next = current.get(copy.entityId);
		if (!next) return [];
		const { revealedAt: _revealedAt, secretsPending: _pending, ...version } = copy;
		const own = claimCopies.filter(
			(row) => row.subjectEntityId === copy.entityId || row.objectEntityId === copy.entityId
		);
		const replacements = own.map((row) => ({ claimId: row.claimId, next: nextOf(row) }));
		const before = reading(
			version,
			own,
			// A picture hidden or deleted since has already left the wiki.
			version.imageIds.filter((id) => next.imageIds.includes(id))
		);
		const after = reading(
			next,
			replacements.flatMap((row) => (row.next ? [row.next] : [])),
			next.imageIds
		);
		const serialised = JSON.stringify(after);
		return [
			{
				entityId: copy.entityId,
				slug,
				name: currentName,
				before,
				after,
				fingerprint: createHash('sha256').update(serialised).digest('hex'),
				changed: JSON.stringify(before) !== serialised,
				version: next,
				claims: replacements
			}
		];
	});
}

/** The entries whose players still read an older version, with both versions. One entry, or every
 * entry of the universe. For the GM only. */
export async function revealedDrift(
	db: Pick<Db, 'select'>,
	universeId: string,
	entityId?: string
): Promise<RevealedDrift[]> {
	return (await driftStates(db, universeId, entityId))
		.filter((state) => state.changed)
		.map(({ entityId: id, slug, name, before, after, fingerprint }) => ({
			entityId: id,
			slug,
			name,
			before,
			after,
			fingerprint
		}));
}

export type RevealAgainOutcome = 'revealed' | 'changed' | 'not_revealed';

/** The GM reveals an entry again: its copy, and the copies of the revealed claims that touch it,
 * become what they are now. `'changed'` when that is no longer what `fingerprint` named, and
 * nothing is written. */
export async function revealAgain(
	db: Db,
	input: { universeId: string; entityId: string; fingerprint: string }
): Promise<RevealAgainOutcome> {
	return db.transaction(async (tx) => {
		// A save waits for this, so what is written is what was compared.
		await tx
			.select({ id: entity.id })
			.from(entity)
			.where(eq(entity.id, input.entityId))
			.for('no key update');
		const [state] = await driftStates(tx, input.universeId, input.entityId);
		if (!state) return 'not_revealed';
		if (state.fingerprint !== input.fingerprint) return 'changed';
		await tx
			.update(revealedEntry)
			.set({ ...state.version, revealedAt: new Date(), secretsPending: false })
			.where(eq(revealedEntry.entityId, input.entityId));
		for (const { claimId, next } of state.claims) {
			await tx.delete(revealedClaim).where(eq(revealedClaim.claimId, claimId));
			if (!next) continue;
			await tx.insert(revealedClaim).values(next).onConflictDoNothing();
			// What was learned in a session is now said by the claim that replaced it.
			if (next.claimId !== claimId) {
				await tx
					.update(revelation)
					.set({ claimId: next.claimId })
					.where(eq(revelation.claimId, claimId));
			}
		}
		return 'revealed';
	});
}
