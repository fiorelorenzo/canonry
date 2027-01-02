// LOR-1583, SPEC.md §10: what the players read is a copy taken at the reveal (`revealed_entry`,
// `revealed_claim`). This file is its only writer: a reveal fills it (`replaceCopy`), brings it up
// to date after the GM has seen the difference (`revealedDrift`, `updateClaimCopies`), and takes
// one thing out again or undoes the lot (`hideFromPlayers`, `restorePlayers`). The one change
// that reaches players with no press of the GM's is `withdrawHiddenText`.
import { createHash } from 'node:crypto';
import {
	composeRevealed,
	isPlayerVisibleSpan,
	locateVisibleSentence,
	mentionNames,
	newlyFenced,
	redactWithdrawn,
	resolveMentionName,
	revealParts,
	sentenceKey,
	spanWithdrawn,
	stripSecretsForPlayers,
	hiddenBlocks,
	type EntityAlias,
	mentionKey
} from '@canonry/lang';
import { and, asc, eq, inArray, isNotNull, ne, not, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Db } from '../client.js';
import { claim } from '../schema/claim.js';
import { entity } from '../schema/entity.js';
import { entityKind, entityKindLabel } from '../schema/entity-kind.js';
import { mediaAsset } from '../schema/media.js';
import { revelation, revealedClaim, revealedEntry, type RevealedLink } from '../schema/players.js';
import { relationType, relationTypeLabel } from '../schema/relation.js';
import { revision } from '../schema/revision.js';
import { entityKindRootKey } from './entity-kinds.js';
import { keptToGm } from './link-marks.js';
import { entityRevealedExists, publiclyVisible } from './visibility.js';

type Tx = Pick<Db, 'select' | 'insert' | 'update' | 'delete'>;

const subject = alias(entity, 'revealed_subject');
const object = alias(entity, 'revealed_object');

/** An entry as a copy holds it, `told` aside: which of its sentences a copy holds is the GM's
 * choice, not the entry's. */
export type EntryVersion = Omit<
	typeof revealedEntry.$inferSelect,
	'revealedAt' | 'secretsPending' | 'told' | 'withheld'
>;
export type ClaimVersion = Omit<
	typeof revealedClaim.$inferSelect,
	'revealedAt' | 'secretsPending' | 'successorClaimId' | 'kept'
>;

/** A version as a copy stores it (LOR-2291): nothing hidden in its text, and what was hidden
 * beside it for the GM's side. */
export const asStored = <T extends { body: string }>(version: T) => ({
	...version,
	body: stripSecretsForPlayers(version.body),
	withheld: hiddenBlocks(version.body)
});

/** A copy's text with what it left out, as it compares with a later text of the entry. */
const whole = (body: string, withheld: string) => (withheld ? `${body}\n\n${withheld}` : body);

/** The GM keeps this entry to themselves (`gm_only`), so it, and nothing about it, can be
 * revealed: a record made meanwhile would publish it the moment they allowed it again. */
export class EntryHiddenError extends Error {
	constructor(readonly entityId: string) {
		super(`entry ${entityId} is kept to the GM and cannot be revealed`);
		this.name = 'EntryHiddenError';
	}
}

export async function refuseKept(tx: Tx, entityIds: readonly string[]): Promise<void> {
	const [kept] = await tx
		.select({ id: entity.id })
		.from(entity)
		.where(and(inArray(entity.id, [...entityIds]), not(publiclyVisible(entity.visibility))))
		.limit(1);
	if (kept) throw new EntryHiddenError(kept.id);
}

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
			kindId: entity.kindId,
			kindKey: entityKind.key,
			kindOwner: entityKind.universeId,
			kindAuthored: entityKind.label,
			rootKindKey: entityKindRootKey(entity.kindId)
		})
		.from(entity)
		.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
		.where(inArray(entity.id, [...entityIds]));
	const kindLabels = rows.length
		? await db
				.select()
				.from(entityKindLabel)
				.where(inArray(entityKindLabel.entityKindId, [...new Set(rows.map((row) => row.kindId))]))
				.orderBy(asc(entityKindLabel.locale))
		: [];
	const images = await db
		.select({ id: mediaAsset.id, entityId: mediaAsset.entityId })
		.from(mediaAsset)
		.where(
			and(
				inArray(mediaAsset.entityId, [...entityIds]),
				eq(mediaAsset.gmOnly, false),
				eq(mediaAsset.kind, 'image')
			)
		)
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
					kind: entityKindRootKey(entity.kindId),
					discovered: entityRevealedExists(sql`"entity"."id"`)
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
	const copied = new Map(
		(
			await db
				.select({ entityId: revealedEntry.entityId, links: revealedEntry.links })
				.from(revealedEntry)
				.where(inArray(revealedEntry.entityId, [...entityIds]))
		).map((copy) => [copy.entityId, copy.links])
	);
	for (const { id, language, coverAssetId, kindId, kindOwner, kindAuthored, ...row } of rows) {
		const known = byUniverse.get(row.universeId) ?? [];
		const links: RevealedLink[] = mentionNames(row.body).flatMap((written) => {
			const target = resolveMentionName(written, known, language);
			if (target) return [{ written, entityId: target.id, kind: target.kind }];
			// Nothing goes by it now, after a rename say: it keeps pointing where the copy points,
			// while that entry is still one players may be led to (B165).
			const was = copied
				.get(id)
				?.find((link) => link.written.toLowerCase() === written.toLowerCase());
			return was && known.some((entry) => entry.id === was.entityId) ? [{ ...was, written }] : [];
		});
		const imageIds = images.filter((image) => image.entityId === id).map((image) => image.id);
		versions.set(id, {
			...row,
			entityId: id,
			kindLabel: kindOwner === null ? null : kindAuthored,
			kindTranslations: Object.fromEntries(
				kindLabels
					.filter((label) => label.entityKindId === kindId)
					.map((label) => [label.locale, label.label])
			),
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
			// LOR-1895: a link the GM keeps is one they cannot be shown.
			kept: keptToGm(claim.id),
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
			subjectKind: entityKindRootKey(subject.kindId),
			objectName: object.name,
			objectKind: sql<
				string | null
			>`case when ${object.id} is not null then ${entityKindRootKey(object.kindId)} end`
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
			kept,
			...rest
		} = row;
		if (kept) {
			versions.set(row.claimId, 'hidden');
			continue;
		}
		let source: Pick<ClaimVersion, 'sourceBody' | 'withheld' | 'spanStart' | 'spanEnd'> = {
			sourceBody: null,
			withheld: '',
			spanStart: null,
			spanEnd: null
		};
		if (sourceRevisionId !== null) {
			// The sentence has to stand in the entry as it reads now, whole and outside every fence,
			// and the copy is of that text.
			const { body: read, withheld } = asStored({ body: sourceLiveBody! });
			const at = locateVisibleSentence(revisionBody!, spanStart!, spanEnd!, read);
			if (!at) {
				versions.set(row.claimId, 'hidden');
				continue;
			}
			source = { sourceBody: read, withheld, spanStart: at.start, spanEnd: at.end };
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

/** Holds these entries' text until the transaction ends: a save waits, so a copy is never of a
 * text that a save has since fenced off and already looked for copies of. */
export async function holdText(tx: Tx, entityIds: readonly string[]): Promise<void> {
	if (entityIds.length === 0) return;
	await tx
		.select({ id: entity.id })
		.from(entity)
		.where(inArray(entity.id, [...entityIds]))
		.orderBy(asc(entity.id))
		.for('share');
}

/** The sentences of `body` outside every fence, by `revealParts` key, in order. */
export function readableKeys(body: string): string[] {
	return revealParts(body).flatMap((part) =>
		part.kind === 'sentence' && part.fence === null ? [part.key] : []
	);
}

/** `version` holding only the sentences `chosen` names and those the copy `read` holds
 * (`keptSentences`), under the headings `headings` names or that copy has (`keptHeadings`), and
 * the links the text still writes. */
export function partOf(
	version: EntryVersion,
	chosen: ReadonlySet<string>,
	read: string,
	headings: ReadonlySet<string> = new Set()
): EntryVersion {
	const body = composeRevealed(version.body, chosen, read, headings);
	const written = new Set(mentionNames(stripSecretsForPlayers(body)));
	return { ...version, body, links: version.links.filter((link) => written.has(link.written)) };
}

/** What the players of an entry have been given it goes by, from their copy of it. */
export const namesHad = (copy: { name: string; aliases: EntityAlias[] } | null | undefined) =>
	new Set((copy ? [copy.name, ...copy.aliases.map((alias) => alias.text)] : []).map(mentionKey));

/** The cover players get with `imageIds`: the entry's (`now`) where they have that picture, or
 * else the one they had (`was`), and none where the entry shows them none. */
export const coverAmong = (
	imageIds: readonly string[],
	now: string | null,
	was: string | null = null
): string | null =>
	now === null ? null : ([now, was].find((id) => id !== null && imageIds.includes(id)) ?? null);

/** `version` without the other names its players never had (LOR-2263): only a reveal that lists
 * them sends one. A name changed in secret stays as another name. The title goes with the
 * entry. */
function withoutNewNames(
	version: EntryVersion,
	copy: { name: string; aliases: EntityAlias[] } | null | undefined
): EntryVersion {
	const had = namesHad(copy);
	return {
		...version,
		aliases: version.aliases.filter((alias) => had.has(mentionKey(alias.text)))
	};
}

/** `version` without the pictures its players do not have (LOR-2272). */
function withoutNewPictures(
	version: EntryVersion,
	copy: Pick<EntryVersion, 'imageIds' | 'coverAssetId'> | null | undefined
): EntryVersion {
	const imageIds = version.imageIds.filter((id) => copy?.imageIds.includes(id));
	return {
		...version,
		imageIds,
		coverAssetId: coverAmong(imageIds, version.coverAssetId, copy?.coverAssetId)
	};
}

/** Writes the entry's copy whole or in part (`told`), in place of any it has. */
export async function replaceCopy(
	tx: Tx,
	version: EntryVersion & { told: Record<string, string | null> | null }
): Promise<void> {
	const copy = asStored(version);
	await tx
		.insert(revealedEntry)
		.values(copy)
		.onConflictDoUpdate({
			target: revealedEntry.entityId,
			// The database's clock, as a picture's own: which one is newer says what is new.
			set: { ...copy, revealedAt: sql`now()`, secretsPending: false }
		});
	await dropStaleClaims(tx, version.entityId);
}

/** A whole reveal copies the entry, and gives the rest of one revealed in part; a copy of the
 * whole entry is left alone. Called before the revelation is recorded: a session whose copy was
 * only taken for the diary (`ensureSessionVersion`) is copied afresh when it is revealed itself.
 * No name the players never had goes with it, and no picture unless `pictures`. */
export async function ensureEntryVersion(
	tx: Tx,
	entityId: string,
	pictures = false
): Promise<void> {
	await holdText(tx, [entityId]);
	await refuseKept(tx, [entityId]);
	const [copy] = await tx
		.select({
			told: revealedEntry.told,
			name: revealedEntry.name,
			aliases: revealedEntry.aliases,
			imageIds: revealedEntry.imageIds,
			coverAssetId: revealedEntry.coverAssetId,
			revealed: entityRevealedExists(sql`"revealed_entry"."entity_id"`)
		})
		.from(revealedEntry)
		.where(eq(revealedEntry.entityId, entityId));
	const known = copy?.revealed ? copy : undefined;
	if (known && known.told === null) return;
	const version = (await currentEntryVersions(tx, [entityId])).get(entityId);
	if (!version) return;
	const named = withoutNewNames(version, copy);
	await replaceCopy(tx, {
		...(pictures ? named : withoutNewPictures(named, copy)),
		// A new name of an entry they know is one they never had: the reveal page gives it.
		name: known?.name ?? named.name,
		told: null
	});
}

/** The first thing learned in a session puts it in the players' diary, under its name as it reads
 * then. Not a word of its recap, no alias and no picture: those take revealing the session entry
 * itself (B1100). */
export async function ensureSessionVersion(tx: Tx, sessionEntityId: string): Promise<void> {
	await holdText(tx, [sessionEntityId]);
	const version = (await currentEntryVersions(tx, [sessionEntityId])).get(sessionEntityId);
	if (!version) return;
	await tx
		.insert(revealedEntry)
		.values({
			...version,
			body: '',
			aliases: [],
			links: [],
			imageIds: [],
			coverAssetId: null
		})
		.onConflictDoNothing();
}

/** Claims told before their entry had a page that would now put on it what is taken back: one
 * since retracted or deleted, and one now read from a sentence in a fence. A sentence only
 * reworded changes nothing players read until the GM reveals again. The copy goes; a claim a
 * reading wrote in a retracted one's place is offered by the difference, not shown. */
async function dropStaleClaims(tx: Tx, entityId: string): Promise<void> {
	const copies = await tx
		.select({ claimId: revealedClaim.claimId, successorId: revealedClaim.successorClaimId })
		.from(revealedClaim)
		.where(
			or(eq(revealedClaim.subjectEntityId, entityId), eq(revealedClaim.objectEntityId, entityId))
		);
	const ids = copies.flatMap((row) =>
		row.successorId ? [row.claimId, row.successorId] : [row.claimId]
	);
	if (ids.length === 0) return;
	const rows = await tx
		.select({
			id: claim.id,
			body: revision.body,
			start: claim.spanStart,
			end: claim.spanEnd
		})
		.from(claim)
		.leftJoin(revision, eq(revision.id, claim.sourceRevisionId))
		.where(
			and(inArray(claim.id, ids), eq(claim.status, 'active'), ne(claim.sourceKind, 'derived'))
		);
	/** Every claim that is still one, and whether its sentence is out of every fence. */
	const open = new Map(
		rows.map((row) => [
			row.id,
			row.body === null || isPlayerVisibleSpan(row.body, row.start!, row.end!)
		])
	);
	for (const { claimId, successorId } of copies) {
		if (open.get(claimId)) continue;
		await tx.delete(revealedClaim).where(eq(revealedClaim.claimId, claimId));
		if (successorId && !open.has(claimId) && open.has(successorId)) {
			await moveRevelations(tx, claimId, successorId);
		}
	}
}

/** What was learned in a session is now said by the claim that replaced `from`. Where `to` was
 * already learned in the same session, the two records become that one. */
async function moveRevelations(tx: Tx, from: string, to: string): Promise<void> {
	const same = sql`exists (
		select 1 from "revelation" other
		where other."claim_id" = ${to}
			and other."session_entity_id" is not distinct from "revelation"."session_entity_id"
	)`;
	const merged = await tx
		.delete(revelation)
		.where(and(eq(revelation.claimId, from), same))
		.returning({
			sessionEntityId: revelation.sessionEntityId,
			confirmedAt: revelation.confirmedAt
		});
	for (const row of merged) {
		if (!row.confirmedAt) continue;
		await tx
			.update(revelation)
			.set({
				confirmedAt: sql`coalesce(${revelation.confirmedAt}, ${row.confirmedAt.toISOString()})`
			})
			.where(
				and(
					eq(revelation.claimId, to),
					sql`${revelation.sessionEntityId} is not distinct from ${row.sessionEntityId}::uuid`
				)
			);
	}
	await tx.update(revelation).set({ claimId: to }).where(eq(revelation.claimId, from));
}

/** The same for a claim. Throws `ClaimSentenceHiddenError` when there is nothing they could be
 * shown, so the GM is told rather than left to think they were. */
export async function ensureClaimVersion(tx: Tx, claimId: string): Promise<void> {
	const [ends] = await tx
		.select({
			subject: claim.subjectEntityId,
			object: claim.objectEntityId,
			source: revision.entityId
		})
		.from(claim)
		.leftJoin(revision, eq(revision.id, claim.sourceRevisionId))
		.where(eq(claim.id, claimId));
	if (ends) {
		if (ends.source) await holdText(tx, [ends.source]);
		await refuseKept(
			tx,
			[ends.subject, ends.object, ends.source].filter((id) => id !== null)
		);
	}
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
		.select({ body: revealedEntry.body, withheld: revealedEntry.withheld })
		.from(revealedEntry)
		.where(eq(revealedEntry.entityId, entityId))
		.for('update');
	if (version) {
		const kept = redactWithdrawn(whole(version.body, version.withheld), body);
		await tx
			.update(revealedEntry)
			.set({ body: stripSecretsForPlayers(kept), secretsPending: false })
			.where(eq(revealedEntry.entityId, entityId));
	}
	const claims = await tx
		.select({
			claimId: revealedClaim.claimId,
			sourceBody: revealedClaim.sourceBody,
			withheld: revealedClaim.withheld,
			spanStart: revealedClaim.spanStart,
			spanEnd: revealedClaim.spanEnd
		})
		.from(revealedClaim)
		.where(eq(revealedClaim.sourceEntityId, entityId));
	const gone = claims
		.filter(
			(row) =>
				row.sourceBody !== null &&
				spanWithdrawn(whole(row.sourceBody, row.withheld), row.spanStart!, row.spanEnd!, body)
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

const holds = (bounds: { validFrom: number | null; validTo: number | null }, at: number | null) =>
	at === null ||
	((bounds.validFrom === null || bounds.validFrom <= at) &&
		(bounds.validTo === null || bounds.validTo >= at));

/** A renumbered session is the same session, so renumbering is no edit and shows players nothing
 * new and takes nothing from them: the copies' bounds move with the session, and one the new order
 * would flip is set so that it does not. `renumbered` maps each old number to its new one, and
 * `current` is the players' current session before and after. */
export async function keepRevealedIntervals(
	tx: Tx,
	universeId: string,
	renumbered: ReadonlyMap<number, number>,
	current: { before: number | null; after: number | null }
): Promise<void> {
	const rows = await tx
		.select({
			claimId: revealedClaim.claimId,
			validFrom: revealedClaim.validFrom,
			validTo: revealedClaim.validTo
		})
		.from(revealedClaim)
		.where(
			and(
				eq(revealedClaim.universeId, universeId),
				or(isNotNull(revealedClaim.validFrom), isNotNull(revealedClaim.validTo))
			)
		);
	for (const row of rows) {
		const moved = {
			validFrom: row.validFrom === null ? null : (renumbered.get(row.validFrom) ?? row.validFrom),
			validTo: row.validTo === null ? null : (renumbered.get(row.validTo) ?? row.validTo)
		};
		const shown = holds(row, current.before);
		if (current.after !== null && holds(moved, current.after) !== shown) {
			if (shown) {
				if (moved.validFrom !== null) moved.validFrom = Math.min(moved.validFrom, current.after);
				if (moved.validTo !== null) moved.validTo = Math.max(moved.validTo, current.after);
			} else if (row.validFrom !== null && row.validFrom > current.before!) {
				moved.validFrom = current.after + 1;
			} else {
				moved.validTo = current.after - 1;
			}
		}
		if (moved.validFrom === row.validFrom && moved.validTo === row.validTo) continue;
		await tx.update(revealedClaim).set(moved).where(eq(revealedClaim.claimId, row.claimId));
	}
}

/** One side of the difference: what players read of an entry, or what they would. */
export interface PlayersReading {
	name: string;
	aliases: string[];
	kindKey: string;
	/** A universe's own kind as it is worded, null for a shipped one; `kindTranslations` per
	 * locale. */
	kindLabel: string | null;
	kindTranslations: Record<string, string>;
	/** Stripped of secret and GM-note blocks. */
	text: string;
	facts: PlayersFact[];
	relations: PlayersRelation[];
	/** Where each `[[Name]]` the text shows leads. */
	links: PlayersLink[];
	imageIds: string[];
	coverAssetId: string | null;
}

export interface PlayersLink {
	written: string;
	entityId: string;
	/** What that entry goes by. */
	name: string;
}

/** A fact as players read it: its value. The sentence it was read from is not sent to them. */
export interface PlayersFact {
	value: string;
	validFrom: number | null;
	validTo: number | null;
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
	/** The entry has no page or diary copy for players: only claims about it were told. */
	claimsOnly: boolean;
	/** Only some of the entry's sentences were revealed: the rest are not yet revealed, which is
	 * no older version, and revealing again never adds one of them. */
	partial: boolean;
	/** Text has been put in a secret or GM-note block since the reveal, and players still read
	 * something the entry no longer says in the open: a sentence reworded before it was fenced
	 * cannot be told apart, so it may be that. */
	fencedSince: boolean;
	before: PlayersReading;
	/** What they would read: with the pictures added since the reveal, which are theirs only when
	 * the GM ticks them. */
	after: PlayersReading;
}

interface DriftState extends RevealedDrift {
	changed: boolean;
	/** What a reveal does to the copy of each claim players were told about the entry. */
	claims: ClaimChange[];
}

/** The copy is replaced with `next`, or goes; what was learned under `claimId` is then said by
 * `movedTo`, a claim with no copy yet. `stays` leaves the copy as players last read it. */
interface ClaimChange {
	claimId: string;
	next: ClaimVersion | null;
	movedTo?: string;
	stays?: true;
}

/** An entry with no copy, as both sides of its claims' difference see it. */
const claimsOnlyEntry = (version: EntryVersion): EntryVersion => ({
	...version,
	aliases: [],
	body: '',
	links: [],
	imageIds: [],
	coverAssetId: null
});

/** The claims players were told that have no copy: withdrawn with their sentence, or skipped
 * because it could not be shown. Revealing again offers them once it can. */
async function toldWithoutCopy(
	db: Pick<Db, 'select'>,
	universeId: string,
	entityId?: string
): Promise<string[]> {
	const rows = await db
		.select({ claimId: claim.id })
		.from(revelation)
		.innerJoin(claim, eq(claim.id, revelation.claimId))
		.where(
			and(
				eq(revelation.universeId, universeId),
				eq(revelation.kind, 'claim'),
				isNotNull(revelation.confirmedAt),
				entityId === undefined
					? undefined
					: or(eq(claim.subjectEntityId, entityId), eq(claim.objectEntityId, entityId)),
				sql`not exists (select 1 from ${revealedClaim} rc where rc.claim_id = "claim"."id")`
			)
		);
	return [...new Set(rows.map((row) => row.claimId))];
}

async function driftStates(
	db: Pick<Db, 'select'>,
	universeId: string,
	entityId?: string
): Promise<DriftState[]> {
	const claimCopies = await db
		.select()
		.from(revealedClaim)
		.where(
			and(
				eq(revealedClaim.universeId, universeId),
				entityId === undefined
					? undefined
					: or(
							eq(revealedClaim.subjectEntityId, entityId),
							eq(revealedClaim.objectEntityId, entityId)
						)
			)
		)
		.orderBy(asc(revealedClaim.spanStart), asc(revealedClaim.claimId));
	const told = await toldWithoutCopy(db, universeId, entityId);
	const claims = await currentClaimVersions(db, [
		...claimCopies.flatMap((row) =>
			row.successorClaimId ? [row.claimId, row.successorClaimId] : [row.claimId]
		),
		...told
	]);
	const returning = told.flatMap((id) => {
		const version = claims.get(id);
		return version === undefined || version === 'hidden' ? [] : [version];
	});

	const copies = await db
		.select({
			copy: revealedEntry,
			slug: entity.slug,
			currentName: entity.name,
			discovered: entityRevealedExists(sql`"entity"."id"`)
		})
		.from(revealedEntry)
		.innerJoin(entity, eq(entity.id, revealedEntry.entityId))
		.where(
			and(
				eq(revealedEntry.universeId, universeId),
				publiclyVisible(entity.visibility),
				entityId === undefined ? undefined : eq(revealedEntry.entityId, entityId)
			)
		);
	// A relation between two entries with no copy has no difference to hang from, so each end
	// offers it.
	const relations = [...claimCopies, ...returning].filter((row) => row.objectEntityId !== null);
	const relationEnds = [
		...new Set(relations.flatMap((row) => [row.subjectEntityId, row.objectEntityId!]))
	];
	const copied = new Set(
		relationEnds.length
			? (
					await db
						.select({ id: revealedEntry.entityId })
						.from(revealedEntry)
						.where(inArray(revealedEntry.entityId, relationEnds))
				).map((row) => row.id)
			: []
	);
	const uncopied = [
		...new Set(
			relations
				.filter((row) => !copied.has(row.subjectEntityId) && !copied.has(row.objectEntityId!))
				.flatMap((row) => [row.subjectEntityId, row.objectEntityId!])
		)
	].filter((id) => entityId === undefined || id === entityId);
	const claimOnly = uncopied.length
		? await db
				.select({ id: entity.id, slug: entity.slug, name: entity.name })
				.from(entity)
				.where(and(inArray(entity.id, uncopied), publiclyVisible(entity.visibility)))
		: [];
	if (copies.length === 0 && claimOnly.length === 0) return [];

	const ids = [...copies.map((row) => row.copy.entityId), ...claimOnly.map((row) => row.id)];
	const current = await currentEntryVersions(db, ids);
	const pictured = [...current.values()].flatMap((version) => version.imageIds);
	const drawn = new Map(
		pictured.length
			? (
					await db
						.select({ id: mediaAsset.id, createdAt: mediaAsset.createdAt })
						.from(mediaAsset)
						.where(inArray(mediaAsset.id, pictured))
				).map((row) => [row.id, row.createdAt])
			: []
	);
	const nextOf = (copy: (typeof claimCopies)[number]): ClaimVersion | null => {
		const found =
			claims.get(copy.claimId) ??
			(copy.successorClaimId ? claims.get(copy.successorClaimId) : undefined);
		return found === undefined || found === 'hidden' ? null : found;
	};
	// Nothing about an entry the GM keeps may be written now (LOR-1679): allowing the entry would
	// publish it, and neither they nor the players have been shown it.
	const namedIds = [
		...new Set(
			[...claims.values()].flatMap((row) =>
				row === 'hidden'
					? []
					: [row.subjectEntityId, row.objectEntityId, row.sourceEntityId].filter(
							(id) => id !== null
						)
			)
		)
	];
	const keptIds = new Set(
		namedIds.length
			? (
					await db
						.select({ id: entity.id })
						.from(entity)
						.where(and(inArray(entity.id, namedIds), not(publiclyVisible(entity.visibility))))
				).map((row) => row.id)
			: []
	);
	const isKept = (row: ClaimVersion) =>
		[row.subjectEntityId, row.objectEntityId, row.sourceEntityId].some(
			(id) => id !== null && keptIds.has(id)
		);
	const change = (copy: (typeof claimCopies)[number]): ClaimChange => {
		const next = nextOf(copy);
		if (!next || !isKept(next)) return { claimId: copy.claimId, next };
		return next.claimId === copy.claimId
			? { claimId: copy.claimId, next: copy, stays: true }
			: { claimId: copy.claimId, next: null, movedTo: next.claimId };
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
	// Where the texts' links lead, then and now.
	const linkedIds = [
		...new Set(
			[...copies.map((row) => row.copy), ...current.values()].flatMap((version) =>
				version.links.map((link) => link.entityId)
			)
		)
	];
	const linked = new Map(
		linkedIds.length
			? (
					await db
						.select({ id: entity.id, name: entity.name, seen: revealedEntry.name })
						.from(entity)
						.leftJoin(revealedEntry, eq(revealedEntry.entityId, entity.id))
						// A GM-only target leads players nowhere already, so losing it is no change.
						.where(and(inArray(entity.id, linkedIds), publiclyVisible(entity.visibility)))
				).map((row) => [row.id, row.seen ?? row.name])
			: []
	);
	// The text of the entries a claim was read from, as it is now, to see what has been fenced.
	const sourceIds = [
		...new Set(claimCopies.flatMap((row) => (row.sourceEntityId ? [row.sourceEntityId] : [])))
	];
	const sourceBodies = new Map(
		sourceIds.length
			? (
					await db
						.select({ id: entity.id, body: entity.body })
						.from(entity)
						.where(inArray(entity.id, sourceIds))
				).map((row) => [row.id, row.body])
			: []
	);

	const reading = (
		version: EntryVersion,
		rows: ClaimVersion[],
		imageIds: string[],
		withFacts: boolean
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
		const facts = withFacts
			? read
					.filter((row) => row.value !== null && row.subjectEntityId === own)
					.map((row) => ({
						value: String(row.value!.value),
						validFrom: row.validFrom,
						validTo: row.validTo
					}))
					.sort((a, b) => `${a.value}|${a.validFrom}`.localeCompare(`${b.value}|${b.validFrom}`))
			: [];
		const text = stripSecretsForPlayers(version.body);
		const written = new Set(mentionNames(text));
		return {
			name: version.name,
			aliases: version.aliases.map((alias: EntityAlias) => alias.text),
			kindKey: version.kindKey,
			kindLabel: version.kindLabel,
			kindTranslations: version.kindTranslations,
			text,
			facts,
			relations,
			// A link to an entry deleted or made GM-only since leads nowhere already.
			links: version.links
				.filter((link) => written.has(link.written) && linked.has(link.entityId))
				.map((link) => ({
					written: link.written,
					entityId: link.entityId,
					name: linked.get(link.entityId)!
				}))
				.sort((a, b) => a.written.localeCompare(b.written)),
			imageIds,
			coverAssetId:
				version.coverAssetId !== null && imageIds.includes(version.coverAssetId)
					? version.coverAssetId
					: null
		};
	};

	/** The text players read holds a sentence that `live` no longer says in the open. */
	const saysMore = (read: string, live: string) => {
		const open = new Set(readableKeys(live));
		return readableKeys(read).some((key) => !open.has(key));
	};

	const state = (
		entry: { id: string; slug: string; name: string },
		copy: (EntryVersion & { withheld: string }) | null,
		next: EntryVersion,
		liveBody: string,
		partial = false
	): DriftState => {
		const touches = (row: { subjectEntityId: string; objectEntityId: string | null }) =>
			row.subjectEntityId === entry.id || row.objectEntityId === entry.id;
		const own = claimCopies.filter(touches);
		const replacements: ClaimChange[] = [
			...own.map(change),
			...returning
				.filter((row) => touches(row) && !isKept(row))
				.map((row) => ({ claimId: row.claimId, next: row }))
		];
		const shownAfter = new Map(
			replacements.flatMap((row) => (row.next ? [[row.next.claimId, row.next] as const] : []))
		);
		const before = copy
			? reading(
					copy,
					own,
					// A picture hidden or deleted since has already left the wiki.
					copy.imageIds.filter((id) => next.imageIds.includes(id)),
					true
				)
			: reading(claimsOnlyEntry(next), own, [], false);
		const after = copy
			? reading(next, [...shownAfter.values()], next.imageIds, true)
			: reading(claimsOnlyEntry(next), [...shownAfter.values()], [], false);
		// Of an entry revealed in part, the lines around what players read may move without them
		// being told anything new: only its headings and sentences count.
		const said = (side: PlayersReading) =>
			JSON.stringify(
				partial
					? {
							...side,
							text: revealParts(side.text).map((part) =>
								part.kind === 'heading' ? `${part.level} ${part.text}` : sentenceKey(part.text)
							)
						}
					: side
			);
		const changed = said(before) !== said(after);
		return {
			entityId: entry.id,
			slug: entry.slug,
			name: entry.name,
			claimsOnly: copy === null,
			partial: partial,
			fencedSince:
				(copy !== null &&
					newlyFenced(whole(copy.body, copy.withheld), liveBody).length > 0 &&
					saysMore(copy.body, liveBody)) ||
				own.some((row) => {
					if (row.sourceBody === null) return false;
					const live = sourceBodies.get(row.sourceEntityId!)!;
					return (
						newlyFenced(whole(row.sourceBody, row.withheld), live).length > 0 &&
						saysMore(row.sourceBody.slice(row.spanStart!, row.spanEnd!), live)
					);
				}),
			before,
			after,
			changed,
			claims: replacements
		};
	};

	return [
		...copies.flatMap(({ copy, slug, currentName, discovered: hasPage }) => {
			const found = current.get(copy.entityId);
			if (!found) return [];
			const { revealedAt, secretsPending: _pending, told, ...version } = copy;
			// A name they never had, and a picture left out of the last reveal, are still to reveal
			// and make nothing older. One added since does.
			const imageIds = found.imageIds.filter(
				(id) => copy.imageIds.includes(id) || drawn.get(id)! > revealedAt
			);
			const next = withoutNewNames(
				{
					...found,
					imageIds,
					coverAssetId: coverAmong(imageIds, found.coverAssetId, copy.coverAssetId)
				},
				copy
			);
			// Of an entry revealed in part, only the sentences players read are compared.
			const theirs = told === null ? next : partOf(next, new Set(), copy.body);
			// A diary-only session copy has no page, so no pictures. One that holds no text has
			// none to be older: only revealing the session entry gives it some (B1101).
			const diary =
				copy.body === ''
					? { ...theirs, body: '', aliases: copy.aliases, links: copy.links }
					: theirs;
			return [
				state(
					{ id: copy.entityId, slug, name: currentName },
					version,
					hasPage ? theirs : { ...diary, imageIds: [], coverAssetId: null },
					found.body,
					told !== null
				)
			];
		}),
		...claimOnly.flatMap((entry) => {
			const next = current.get(entry.id);
			return next ? [state(entry, null, next, next.body)] : [];
		})
	].sort((a, b) => a.name.localeCompare(b.name));
}

/** The entries whose players still read an older version, with both versions. One entry, or every
 * entry of the universe. For the GM only. */
export async function revealedDrift(
	db: Pick<Db, 'select'>,
	universeId: string,
	entityId?: string
): Promise<RevealedDrift[]> {
	const changed = (await driftStates(db, universeId, entityId)).filter((state) => state.changed);
	return changed.map(({ changed: _changed, claims: _claims, ...drift }) => drift);
}

/** Brings the copies of the claims players were told about an entry to what they are now: one
 * retracted, or whose sentence is gone, leaves, and one a reading rewrote is replaced by its
 * successor. Whether anything was written. */
export async function updateClaimCopies(
	tx: Tx & Pick<Db, 'selectDistinct'>,
	universeId: string,
	entityId: string
): Promise<boolean> {
	// A save of an entry a claim was read from waits, so what is written is what was compared.
	const sources = await tx
		.selectDistinct({ entityId: revision.entityId })
		.from(claim)
		.innerJoin(revision, eq(revision.id, claim.sourceRevisionId))
		.where(or(eq(claim.subjectEntityId, entityId), eq(claim.objectEntityId, entityId)));
	await holdText(
		tx,
		sources.map((row) => row.entityId)
	);
	const [state] = await driftStates(tx, universeId, entityId);
	const before = new Map(
		(
			await tx
				.select()
				.from(revealedClaim)
				.where(
					or(
						eq(revealedClaim.subjectEntityId, entityId),
						eq(revealedClaim.objectEntityId, entityId)
					)
				)
		).map((row) => [row.claimId, row])
	);
	let wrote = false;
	for (const { claimId, next, movedTo, stays } of state?.claims ?? []) {
		if (stays) continue;
		const was = before.get(claimId);
		if (was && next && sameCopy(was, next)) continue;
		wrote ||= was !== undefined || next !== null;
		await tx.delete(revealedClaim).where(eq(revealedClaim.claimId, claimId));
		if (movedTo) await moveRevelations(tx, claimId, movedTo);
		if (!next) continue;
		await tx
			.insert(revealedClaim)
			.values(next)
			.onConflictDoUpdate({
				target: revealedClaim.claimId,
				set: { ...next, revealedAt: sql`now()`, secretsPending: false }
			});
		if (next.claimId !== claimId) await moveRevelations(tx, claimId, next.claimId);
	}
	return wrote;
}

const stable = (value: unknown): string =>
	JSON.stringify(value, (_key, v) =>
		v !== null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date)
			? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
			: v
	);

/** Whether the copy `was` already says all of `next`. */
export function sameCopy(was: object, next: object): boolean {
	return Object.entries(next).every(
		([key, value]) => stable((was as Record<string, unknown>)[key]) === stable(value)
	);
}

/** The first confirmed revelation of the entry itself: when its players first knew it. */
export async function firstReveal(db: Pick<Db, 'select'>, entityId: string) {
	const [row] = await db
		.select({
			sessionEntityId: revelation.sessionEntityId,
			sessionName: revelation.sessionName
		})
		.from(revelation)
		.where(and(eq(revelation.entityId, entityId), isNotNull(revelation.confirmedAt)))
		.orderBy(asc(revelation.confirmedAt))
		.limit(1);
	return row;
}

/** One thing players have been given of an entry. `page` is the entry itself: its name, kind and
 * everything under them. */
export type PlayersThing =
	| { kind: 'sentence'; key: string }
	| { kind: 'heading'; key: string }
	| { kind: 'picture'; id: string }
	| { kind: 'name'; text: string }
	| { kind: 'claim'; claimId: string }
	| { kind: 'page' };

/** Takes one thing back from the players of an entry (LOR-2272). What was taken is still to be
 * revealed, never an older version. False when they did not have it. */
export async function hideFromPlayers(
	db: Db,
	{ universeId, entityId, thing }: { universeId: string; entityId: string; thing: PlayersThing }
): Promise<boolean> {
	return db.transaction(async (tx) => {
		await holdText(tx, [entityId]);
		if (thing.kind === 'claim') {
			const gone = await tx
				.delete(revealedClaim)
				.where(
					and(
						eq(revealedClaim.universeId, universeId),
						eq(revealedClaim.claimId, thing.claimId),
						or(
							eq(revealedClaim.subjectEntityId, entityId),
							eq(revealedClaim.objectEntityId, entityId)
						)
					)
				)
				.returning({ claimId: revealedClaim.claimId });
			if (gone.length === 0) return false;
			// Without its record it is not offered back as a claim they were told.
			await tx.delete(revelation).where(eq(revelation.claimId, thing.claimId));
			return true;
		}

		const [copy] = await tx
			.select()
			.from(revealedEntry)
			.where(and(eq(revealedEntry.universeId, universeId), eq(revealedEntry.entityId, entityId)))
			.for('update');
		if (!copy) return false;
		const write = async (set: Partial<typeof revealedEntry.$inferInsert>) => {
			await tx.update(revealedEntry).set(set).where(eq(revealedEntry.entityId, entityId));
			return true;
		};

		if (thing.kind === 'page') {
			await tx
				.delete(revelation)
				.where(and(eq(revelation.entityId, entityId), eq(revelation.universeId, universeId)));
			// The diary still names a session things were learned in.
			const [night] = await tx
				.select({ id: revelation.id })
				.from(revelation)
				.where(eq(revelation.sessionEntityId, entityId))
				.limit(1);
			if (night) {
				return write({
					body: '',
					told: null,
					aliases: [],
					links: [],
					imageIds: [],
					coverAssetId: null
				});
			}
			await tx.delete(revealedEntry).where(eq(revealedEntry.entityId, entityId));
			return true;
		}
		if (thing.kind === 'picture') {
			if (!copy.imageIds.includes(thing.id)) return false;
			const imageIds = copy.imageIds.filter((id) => id !== thing.id);
			return write({ imageIds, coverAssetId: coverAmong(imageIds, copy.coverAssetId) });
		}
		if (thing.kind === 'name') {
			const aliases = copy.aliases.filter(
				(alias) => mentionKey(alias.text) !== mentionKey(thing.text)
			);
			return aliases.length === copy.aliases.length ? false : write({ aliases });
		}

		const parts = revealParts(copy.body);
		const keys = (kind: 'sentence' | 'heading') =>
			new Set(
				parts.flatMap((part) =>
					part.kind === kind && (part.kind === 'heading' || part.fence === null) ? [part.key] : []
				)
			);
		const sentences = keys('sentence');
		const headings = keys('heading');
		if (!(thing.kind === 'sentence' ? sentences : headings).delete(thing.key)) return false;
		const body = composeRevealed(copy.body, sentences, '', headings);
		const written = new Set(mentionNames(stripSecretsForPlayers(body)));
		const first = await firstReveal(tx, entityId);
		return write({
			body,
			links: copy.links.filter((link) => written.has(link.written)),
			told: Object.fromEntries(
				readableKeys(body).map((key) => [key, copy.told?.[key] ?? first?.sessionEntityId ?? null])
			)
		});
	});
}

/** Everything a reveal of one entry writes. */
async function playersState(
	tx: Pick<Db, 'select'>,
	universeId: string,
	entityIds: readonly string[]
) {
	const [entityId] = entityIds;
	const entries = await tx
		.select()
		.from(revealedEntry)
		.where(inArray(revealedEntry.entityId, [...entityIds]))
		.orderBy(asc(revealedEntry.entityId));
	const touches = or(
		eq(revealedClaim.subjectEntityId, entityId!),
		eq(revealedClaim.objectEntityId, entityId!)
	);
	const claims = await tx
		.select()
		.from(revealedClaim)
		.where(and(eq(revealedClaim.universeId, universeId), touches))
		.orderBy(asc(revealedClaim.claimId));
	const revelations = await tx
		.select()
		.from(revelation)
		.where(
			and(
				eq(revelation.universeId, universeId),
				or(
					eq(revelation.entityId, entityId!),
					sql`${revelation.claimId} in (
						select id from ${claim} where subject_entity_id = ${entityId!} or object_entity_id = ${entityId!}
						union select claim_id from ${revealedClaim} where subject_entity_id = ${entityId!} or object_entity_id = ${entityId!}
					)`
				)
			)
		)
		.orderBy(asc(revelation.id));
	return { entries, claims, revelations };
}

const stateHash = (state: Awaited<ReturnType<typeof playersState>>): string =>
	createHash('sha256').update(stable(state)).digest('hex');

/** What a reveal replaced, to put back. */
export interface PlayersSnapshot {
	universeId: string;
	/** The entry, then the session it was revealed in. */
	entityIds: string[];
	before: Awaited<ReturnType<typeof playersState>>;
	/** Names what the reveal left, so nothing done since is undone with it. */
	after: string;
}

/** Runs a reveal of one entry and keeps what it replaced, for `restorePlayers`. */
export async function undoable<T>(
	db: Db,
	input: { universeId: string; entityId: string; sessionEntityId?: string | null },
	write: (tx: Db) => Promise<T>
): Promise<{ result: T; snapshot: PlayersSnapshot }> {
	const { universeId } = input;
	const entityIds = input.sessionEntityId
		? [input.entityId, input.sessionEntityId]
		: [input.entityId];
	return db.transaction(async (transaction) => {
		const tx = transaction as unknown as Db;
		await holdText(tx, entityIds);
		const before = await playersState(tx, universeId, entityIds);
		const result = await write(tx);
		const after = stateHash(await playersState(tx, universeId, entityIds));
		return { result, snapshot: { universeId, entityIds, before, after } };
	});
}

/** Undoes a reveal. False, and nothing written, when what players have was changed since. */
export async function restorePlayers(db: Db, snapshot: PlayersSnapshot): Promise<boolean> {
	const { universeId, entityIds, before, after } = snapshot;
	return db.transaction(async (tx) => {
		await holdText(tx, entityIds);
		const now = await playersState(tx, universeId, entityIds);
		if (stateHash(now) !== after) return false;
		if (now.revelations.length > 0) {
			await tx.delete(revelation).where(
				inArray(
					revelation.id,
					now.revelations.map((row) => row.id)
				)
			);
		}
		if (now.claims.length > 0) {
			await tx.delete(revealedClaim).where(
				inArray(
					revealedClaim.claimId,
					now.claims.map((row) => row.claimId)
				)
			);
		}
		await tx.delete(revealedEntry).where(inArray(revealedEntry.entityId, entityIds));
		if (before.entries.length > 0) await tx.insert(revealedEntry).values(before.entries);
		if (before.claims.length > 0) await tx.insert(revealedClaim).values(before.claims);
		if (before.revelations.length > 0) await tx.insert(revelation).values(before.revelations);
		// What the GM has fenced off since the copy that is back was taken stays off it.
		const live = await tx
			.select({ id: entity.id, body: entity.body })
			.from(entity)
			.where(
				inArray(entity.id, [
					...new Set([
						...entityIds,
						...before.claims.flatMap((row) => (row.sourceEntityId ? [row.sourceEntityId] : []))
					])
				])
			);
		for (const row of live) await withdrawHiddenText(tx, row.id, row.body);
		return true;
	});
}
