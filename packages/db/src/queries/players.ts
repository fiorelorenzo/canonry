/**
 * SPEC.md §4.4 and §10, decisions E5 = C and E7 = C. Two halves:
 *
 * Write: `revealEntityLive` / `queueEntityForSessionLog` / `confirmSessionLog` (and their
 * claim siblings; LOR-1233 folded fact and relation into claim) are the two paths issue #82's own comment names - "the live tap
 * actually publish for what the GM taps during play, plus a one-tap confirmation from the
 * phone before leaving the table for the remainder" - both landing in the one `revelation`
 * table, `confirmed_at` recording which path a row took. A row with `confirmed_at` null is
 * a queued candidate: it exists (the table did bring it up) but has not been confirmed into
 * the players' wiki yet, which is G7's answer to the timing problem the issue comment raises
 * - "live for what the GM taps, the log for everything else" is exactly the `confirmed_at
 * is not null` predicate every read below filters on.
 *
 * Read: `listPublicEntities` / `publicEntityBySlug` are the players' wiki itself - a join
 * on `revelation`, never a per-entry flag (SPEC.md §4.4), with `entity.visibility =
 * 'gm_only'` excluded unconditionally as a second, independent guard so a bug that ever
 * managed to write a revelation row for a gm_only entity still could not surface it
 * (guardrail 6, defense in depth). An entity that exists and is revealable but carries no
 * confirmed 'entity' revelation renders as E7's gap page: name and type only, nothing else,
 * which is why `publicEntityBySlug` returns a `PublicGapEntity` rather than a partially
 * filled `PublicFullEntity` with fields hidden by the caller.
 *
 * Secrets (#84) are half this file's concern, and the halves split where the data does.
 * `entity.body` here is the raw stored markdown, fences and all: stripping prose for players
 * is `apps/web/src/lib/server/players.ts`'s job, one layer up, because that is where the one
 * body a page renders passes through. A fact's `sourceExcerpt` cannot wait for that layer.
 * Its offsets index the body of `claim.source_revision_id`, a string no caller of this
 * function ever sees, so a caller has nothing to filter against and every caller would have
 * to remember to. #306: this file drops any revealed fact whose span is not wholly inside a
 * player-visible part of that source body, using `@canonry/lang`'s `isPlayerVisibleSpan` -
 * the same parser `stripSecretsForPlayers` runs on, so there is one definition of what a
 * fence hides rather than two that can drift.
 */
import { isPlayerVisibleSpan, isStillPlayerVisible, type EntityAlias } from '@canonry/lang';
import {
	and,
	asc,
	desc,
	eq,
	getTableColumns,
	inArray,
	isNotNull,
	ne,
	not,
	or,
	sql,
	type SQL,
	type SQLWrapper
} from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { alias } from 'drizzle-orm/pg-core';
import type { Db } from '../client.js';
import { entity } from '../schema/entity.js';
import { entityKind } from '../schema/entity-kind.js';
import { entityKindIsUnder } from './entity-kinds.js';
import type { EntityVisibility, MediaKind, RevelationKind } from '../schema/enums.js';
import type { EntityKindKey } from '../schema/entity-kind.js';
import { claim } from '../schema/claim.js';
import { claimHoldsAtSql } from './claims.js';
import { latestRevealedSession } from './sessions.js';
import { mediaAsset } from '../schema/media.js';
import { revelation } from '../schema/players.js';
import { relationType, relationTypeLabel } from '../schema/relation.js';
import { revision } from '../schema/revision.js';

// -----------------------------------------------------------------------------------------
// Write: marking something revealed
// -----------------------------------------------------------------------------------------

export interface RevelationRow {
	id: string;
	universeId: string;
	kind: RevelationKind;
	entityId: string | null;
	claimId: string | null;
	sessionEntityId: string | null;
	confirmedAt: Date | null;
	confirmedBy: string | null;
	note: string;
	createdAt: Date;
}

interface RevealTarget {
	universeId: string;
	sessionEntityId: string;
	confirmedBy?: string | null;
	note?: string;
}

export type RevealEntityInput = RevealTarget & { entityId: string };
export type RevealClaimInput = RevealTarget & { claimId: string };

interface WriteRow {
	universeId: string;
	kind: RevelationKind;
	entityId: string | null;
	claimId: string | null;
	sessionEntityId: string;
	confirmedBy: string | null;
	note: string;
}

function toRow(kind: RevelationKind, target: RevealEntityInput | RevealClaimInput): WriteRow {
	return {
		universeId: target.universeId,
		kind,
		entityId: 'entityId' in target ? target.entityId : null,
		claimId: 'claimId' in target ? target.claimId : null,
		sessionEntityId: target.sessionEntityId,
		confirmedBy: target.confirmedBy ?? null,
		note: target.note ?? ''
	};
}

/** Decision E5's live path: a one-tap flag during play that publishes to the players' wiki
 * immediately. Idempotent per the unique index on (target, session): a second live tap in
 * the same session, or live-tapping a row the session log already queued, only ever moves
 * `confirmed_at` forward from null to now - it never overwrites an earlier confirmation, so
 * calling this twice never changes when the players' wiki says something was learned. */
async function revealLiveRow(
	db: Db,
	row: WriteRow,
	conflictTarget: PgColumn[]
): Promise<RevelationRow> {
	const now = new Date();
	const [written] = await db
		.insert(revelation)
		.values({ ...row, confirmedAt: now })
		.onConflictDoUpdate({
			target: conflictTarget,
			set: {
				confirmedAt: sql`coalesce(${revelation.confirmedAt}, excluded.confirmed_at)`,
				confirmedBy: sql`coalesce(${revelation.confirmedBy}, excluded.confirmed_by)`
			}
		})
		.returning();
	if (!written) throw new Error('revealLive: insert returned no row');
	return written;
}

export async function revealEntityLive(db: Db, input: RevealEntityInput): Promise<RevelationRow> {
	return revealLiveRow(db, toRow('entity', input), [
		revelation.entityId,
		revelation.sessionEntityId
	]);
}

/** A fact or a relation, both of which are claims. What a player then reads it as is the
 * claim's own object: an entry is a relation, a value is a fact. */
export async function revealClaimLive(db: Db, input: RevealClaimInput): Promise<RevelationRow> {
	return revealLiveRow(db, toRow('claim', input), [revelation.claimId, revelation.sessionEntityId]);
}

/** Decision E5's log path: something came up at the table without a live tap, queued as a
 * candidate for the session log the GM confirms after the table breaks. `confirmed_at`
 * stays null - not yet visible to players (G7) - until `confirmSessionLog` below runs. A
 * no-op against a row that already exists in any state, live-confirmed or already queued,
 * so queuing something twice never downgrades or duplicates it. */
async function queueRow(db: Db, row: WriteRow): Promise<void> {
	await db
		.insert(revelation)
		.values({ ...row, confirmedAt: null })
		.onConflictDoNothing();
}

export async function queueEntityForSessionLog(db: Db, input: RevealEntityInput): Promise<void> {
	await queueRow(db, toRow('entity', input));
}

export async function queueClaimForSessionLog(db: Db, input: RevealClaimInput): Promise<void> {
	await queueRow(db, toRow('claim', input));
}

/** The GM's one-tap confirmation "before leaving the table" (#82's comment): every row
 * this session queued and never live-tapped becomes visible at once. Returns the rows it
 * confirmed, so a caller can show what just became visible. */
export async function confirmSessionLog(
	db: Db,
	input: { sessionEntityId: string; confirmedBy?: string | null }
): Promise<RevelationRow[]> {
	return db
		.update(revelation)
		.set({ confirmedAt: new Date(), confirmedBy: input.confirmedBy ?? null })
		.where(
			and(
				eq(revelation.sessionEntityId, input.sessionEntityId),
				sql`${revelation.confirmedAt} is null`
			)
		)
		.returning();
}

// -----------------------------------------------------------------------------------------
// Read: the players' wiki
// -----------------------------------------------------------------------------------------

export interface PublicMentionTarget {
	name: string;
	slug: string;
	/** Empty for an entry the players have not discovered (LOR-1232, B54): an alias is a name
	 * the GM may have kept for the plot, and the page data ships this list to every player. */
	aliases: EntityAlias[];
}

/** The one definition of "is this entity's mention public". `publicMentionTargets`'s own
 * WHERE clause below is built from this constant rather than a second `'gm_only'` literal,
 * and `apps/web`'s `EntryProseWithSecrets.svelte` (#220, via `publicMentionTargetsFrom` in
 * `apps/web/src/lib/components/players/playerPreview.ts`) filters the GM route's own
 * unfiltered mention-target list through this same exported function before rendering its
 * player preview. One predicate instead of two rules that happen to agree today: a third
 * `entity_visibility` value would need this file to change once, not the GM route's query
 * and this query independently and hopefully in step. */
const GM_ONLY_VISIBILITY = 'gm_only' satisfies EntityVisibility;

export function isPubliclyVisible(visibility: EntityVisibility): boolean {
	return visibility !== GM_ONLY_VISIBILITY;
}

/** The SQL form of `isPubliclyVisible`, for any entry column: the one place a query says "not
 * `gm_only`". Used by every players' query below and by `@canonry/tools`, so a read that must
 * keep GM-only entries from a non-GM cannot restate the literal and drift from this file. */
export function publiclyVisible(visibility: PgColumn): SQL<unknown> {
	return ne(visibility, GM_ONLY_VISIBILITY);
}

/** "The players have discovered this entry": a confirmed `entity` revelation exists. */
export function entityRevealedExists(entityId: SQLWrapper): SQL<boolean> {
	return sql<boolean>`exists (
		select 1 from ${revelation} rv
		where rv.entity_id = ${entityId} and rv.kind = 'entity' and rv.confirmed_at is not null
	)`;
}

/** The same for a claim: a confirmed `claim` revelation exists. */
export function claimRevealedExists(claimId: SQLWrapper): SQL<boolean> {
	return sql<boolean>`exists (
		select 1 from ${revelation} rv
		where rv.claim_id = ${claimId} and rv.kind = 'claim' and rv.confirmed_at is not null
	)`;
}

/** Every mention target a player-facing render is allowed to resolve against: every
 * `revealable` entity, gap or full alike (E7: a mention inside revealed prose is always a
 * real link, whether its destination fills in or not). `gm_only` entities are never in this
 * list, so a mention of one resolves exactly like a name nothing owns - unresolved, no
 * differential signal that it exists at all. */
export async function publicMentionTargets(
	db: Db,
	universeId: string
): Promise<PublicMentionTarget[]> {
	return db
		.select({
			name: entity.name,
			slug: entity.slug,
			// Aliases only for an entry the players have discovered: the name of an undiscovered
			// one is already in this list (E7), its aliases are not theirs to read yet.
			aliases: sql<
				EntityAlias[]
			>`case when ${entityRevealedExists(entity.id)} then ${entity.aliases} else '[]'::jsonb end`.mapWith(
				entity.aliases
			)
		})
		.from(entity)
		.where(and(eq(entity.universeId, universeId), publiclyVisible(entity.visibility)));
}

/** What the GM route needs to resolve `[[Name]]` mentions and to preview the players' view of
 * them (LOR-1232): every entry's names, its visibility and whether the players have discovered
 * it, so `publicMentionTargetsFrom` can leave out the aliases of an undiscovered one exactly as
 * `publicMentionTargets` does. */
export interface GmMentionTargetRow extends PublicMentionTarget {
	visibility: EntityVisibility;
	revealed: boolean;
}

export async function gmMentionTargets(db: Db, universeId: string): Promise<GmMentionTargetRow[]> {
	return db
		.select({
			name: entity.name,
			slug: entity.slug,
			aliases: entity.aliases,
			visibility: entity.visibility,
			// Qualified by hand: a single-table select renders `entity.id` bare, and inside the
			// subquery a bare `id` is the revelation's own.
			revealed: entityRevealedExists(sql`"entity"."id"`)
		})
		.from(entity)
		.where(eq(entity.universeId, universeId));
}

export interface RevealedEntityListItem {
	id: string;
	name: string;
	type: EntityKindKey;
	slug: string;
	status: 'full' | 'gap';
	revealedAt: Date | null;
}

/** The players' wiki index: every `revealable` entity in the universe, `gm_only` excluded
 * entirely (not even as a name), each carrying whether it has a confirmed 'entity'
 * revelation. E7's gap page is reachable by browsing this list, not only by following a
 * mention out of already-revealed prose (see the E7 artifact's own cost note on option C).
 * #537: a `'session'` entity is excluded too, here rather than in either caller - a
 * session is not a thing the party discovers by name the way a person or a place is, it
 * is when they discovered things, so it never belongs in a list of what may still be
 * revealed (the GM's own players page) or of what already has been (the public index). */
export async function listPublicEntities(
	db: Db,
	universeId: string
): Promise<RevealedEntityListItem[]> {
	const revealedAt = sql<Date | null>`max(${revelation.confirmedAt})`;
	const rows = await db
		.select({
			id: entity.id,
			name: entity.name,
			type: entityKind.key,
			rootType: sql<string>`entity_kind_root_key(${entity.kindId})`,
			slug: entity.slug,
			revealedAt
		})
		.from(entity)
		.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
		.leftJoin(
			revelation,
			and(
				eq(revelation.entityId, entity.id),
				eq(revelation.kind, 'entity'),
				isNotNull(revelation.confirmedAt)
			)
		)
		.where(
			and(
				eq(entity.universeId, universeId),
				publiclyVisible(entity.visibility),
				not(entityKindIsUnder(entity.kindId, 'session'))
			)
		)
		.groupBy(entity.id, entityKind.key)
		.orderBy(asc(entity.name));

	return rows.map(({ rootType, ...row }) => ({
		...row,
		// Guardrail 6: an undiscovered entry is a name and a shipped kind, never a kind the GM
		// wrote ("Lich" says more than the table has found out).
		type: row.revealedAt ? row.type : rootType,
		status: row.revealedAt ? 'full' : 'gap',
		// postgres.js only auto-decodes timestamptz for a plain column reference; a raw
		// `max(...)` aggregate comes back as the wire text form, not a parsed Date.
		revealedAt: row.revealedAt ? new Date(row.revealedAt as unknown as string) : null
	}));
}

export interface PublicGapEntity {
	status: 'gap';
	name: string;
	type: EntityKindKey;
}

/** #306: a row here is a fact a player may read in full. A revealed fact whose evidence span
 * touches a `:::secret` or `:::gmnote` fence in its source revision has no row at all - not
 * the excerpt, and not the `statement` either, which is drawn from that same fenced sentence
 * and would republish it in paraphrase. Guardrail 3 wants a claim shown with its evidence,
 * so a claim whose evidence has to be withheld is withheld with it. */
export interface PublicFactRow {
	id: string;
	statement: string;
	spanStart: number;
	spanEnd: number;
	sourceExcerpt: string;
}

export interface PublicRelationRow {
	/** Stable identity (decision L1, #195) - display keys off this plus `direction`, never
	 * off `label`. */
	key: string;
	/** Perspective-resolved display word: the authored text, or #198's saved translation
	 * for the locale `publicEntityBySlug` was called with, when one exists - see this
	 * file's own comment on that function. The shipped ten still repaint from the i18n
	 * bundle by `key` regardless (#196); this field only carries the final word for a
	 * universe's own type. */
	label: string;
	direction: 'from' | 'to';
	other: { id: string; name: string; type: EntityKindKey; slug: string; status: 'full' | 'gap' };
}

export interface PublicImageRow {
	id: string;
	kind: MediaKind;
}

export interface PublicFullEntity {
	status: 'full';
	id: string;
	name: string;
	type: EntityKindKey;
	slug: string;
	aliases: EntityAlias[];
	/** Raw stored markdown, secret and GM-note fences included - #83's caller in apps/web is
	 * responsible for running this through `@canonry/lang`'s `stripSecretsForPlayers` before
	 * it ever reaches a page's data. See this file's module doc. */
	body: string;
	revealedAt: Date;
	revealedInSession: string | null;
	facts: PublicFactRow[];
	relations: PublicRelationRow[];
	images: PublicImageRow[];
	/** O2 (#284): the entry's cover, or null. Guardrail 6 has no exception for images, so
	 * this is the entity's `cover_asset_id` only when that asset is one of `images` above,
	 * meaning it cleared the same published/gm_only/revelation gate every other picture on
	 * this page did. A cover a GM set but never published is null here, exactly as if the
	 * entry had none: `/p/<slug>` does not get to show unreviewed content because it
	 * happens to sit at the top of the document. */
	coverImageId: string | null;
}

export type PublicEntity = PublicFullEntity | PublicGapEntity;

const otherEntity = alias(entity, 'players_other_entity');
const otherEntityKind = alias(entityKind, 'players_other_entity_kind');
const sessionEntity = alias(entity, 'players_session_entity');
const claimSourceEntity = alias(entity, 'players_claim_source');

/** A relation read from a sentence (LOR-1299) is shown while the entry still says it, as a fact
 * is. One with no text behind it (asserted or accepted) has nothing to check. */
function edgeStillSaid(row: {
	sourceBody: string | null;
	spanStart: number | null;
	spanEnd: number | null;
	entryBody: string | null;
}): boolean {
	if (row.sourceBody === null) return true;
	return isStillPlayerVisible(
		row.entryBody ?? '',
		row.sourceBody.slice(row.spanStart!, row.spanEnd!)
	);
}

/** #83 acceptance and #85's contract: an entity that does not exist, or exists as
 * `gm_only`, returns undefined - a caller renders both identically (a plain 404), so
 * neither response distinguishes "never existed" from "exists but is the GM's". An entity
 * that exists and is revealable but carries no confirmed 'entity' revelation returns E7's
 * sparse gap shape: name and type, nothing else - no id, no aliases, no body, no facts, no
 * relations, no images, matching the E7 artifact's own lock-in list precisely. */
export async function publicEntityBySlug(
	db: Db,
	universeId: string,
	slug: string,
	locale?: string
): Promise<PublicEntity | undefined> {
	const [row] = await db
		.select({
			...getTableColumns(entity),
			type: entityKind.key,
			rootType: sql<string>`entity_kind_root_key(${entity.kindId})`
		})
		.from(entity)
		.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
		.where(
			and(
				eq(entity.universeId, universeId),
				eq(entity.slug, slug),
				publiclyVisible(entity.visibility)
			)
		)
		.limit(1);
	if (!row) return undefined;

	const [revealRow] = await db
		.select({ confirmedAt: revelation.confirmedAt, sessionName: sessionEntity.name })
		.from(revelation)
		.leftJoin(sessionEntity, eq(sessionEntity.id, revelation.sessionEntityId))
		.where(
			and(
				eq(revelation.entityId, row.id),
				eq(revelation.kind, 'entity'),
				isNotNull(revelation.confirmedAt)
			)
		)
		.orderBy(desc(revelation.confirmedAt))
		.limit(1);

	if (!revealRow?.confirmedAt) {
		// Guardrail 6: the gap page names the shipped kind only; a GM's own kind is revealed
		// with the entry, not before it.
		return { status: 'gap', name: row.name, type: row.rootType };
	}

	// LOR-1234 (B22, B23): a claim that ended at session 5 is not current at 6, and one that
	// starts at 7 is not current at 3, so every claim below is held against the latest session
	// the table has revealed something in. A claim outside its interval is not shown at all, not
	// as history either: an end is part of what the GM has not necessarily told the players,
	// and the diary keeps the session the claim was learned in. With nothing revealed in any
	// session there is nothing to hold an interval against, and none is applied.
	const currentSession = await latestRevealedSession(db, universeId);

	// The source body comes back whole rather than as a `substring()`, because the excerpt is
	// only safe to cut once something has parsed that body for fences (this file's own doc,
	// #306), and there is one parser for that, in JS. It costs the body of each revealed
	// fact's source revision per read, which is a handful of rows and a few kilobytes each on
	// the widest entry the fixture has. Slicing in JS also lines the excerpt up with how the
	// spans were produced: `packages/copilot` writes them with `String.prototype.indexOf` on
	// a JS string, so they count UTF-16 code units, while `substring()` counts characters -
	// the two disagree by one per astral character (an emoji in a body) before any fence is
	// involved.
	const factRows = await db
		.select({
			id: claim.id,
			literal: claim.objectLiteral,
			spanStart: claim.spanStart,
			spanEnd: claim.spanEnd,
			sourceBody: revision.body,
			predicate: relationType.key,
			entryBody: claimSourceEntity.body
		})
		.from(claim)
		.innerJoin(revision, eq(revision.id, claim.sourceRevisionId))
		.innerJoin(relationType, eq(relationType.id, claim.predicateId))
		.innerJoin(claimSourceEntity, eq(claimSourceEntity.id, revision.entityId))
		.innerJoin(
			revelation,
			and(
				eq(revelation.claimId, claim.id),
				eq(revelation.kind, 'claim'),
				isNotNull(revelation.confirmedAt)
			)
		)
		.where(
			and(
				eq(claim.subjectEntityId, row.id),
				eq(claim.status, 'active'),
				isNotNull(claim.objectLiteral),
				claimHoldsAtSql(currentSession)
			)
		)
		.orderBy(asc(claim.spanStart));

	// Guardrail 6: withheld here, not by the caller. `sourceBody` never leaves this function,
	// so no shape a route serialises can carry a fenced sentence even by accident.
	const facts: PublicFactRow[] = [];
	for (const factRow of factRows) {
		// A claim revealed in two sessions joins twice; it is one fact.
		if (facts.some((known) => known.id === factRow.id)) continue;
		const spanStart = factRow.spanStart ?? 0;
		const spanEnd = factRow.spanEnd ?? 0;
		if (!isPlayerVisibleSpan(factRow.sourceBody, spanStart, spanEnd)) continue;
		// A migrated fact keeps the sentence it was written from; a reading is shown only while
		// the entry still says its sentence.
		if (
			factRow.predicate !== 'statement' &&
			!isStillPlayerVisible(factRow.entryBody, factRow.sourceBody.slice(spanStart, spanEnd))
		) {
			continue;
		}
		facts.push({
			id: factRow.id,
			statement: String(factRow.literal?.value ?? ''),
			spanStart,
			spanEnd,
			sourceExcerpt: factRow.sourceBody.slice(spanStart, spanEnd)
		});
	}

	const otherRevealedAt = sql<Date | null>`(
		select max(inner_rev.confirmed_at) from revelation inner_rev
		where inner_rev.entity_id = ${otherEntity.id}
			and inner_rev.kind = 'entity'
			and inner_rev.confirmed_at is not null
	)`;
	const ownLabel = sql`case when ${claim.subjectEntityId} = ${row.id} then ${relationType.label} else ${relationType.inverseLabel} end`;
	const translatedLabel = sql`case when ${claim.subjectEntityId} = ${row.id} then ${relationTypeLabel.label} else ${relationTypeLabel.inverseLabel} end`;
	const relationLabel =
		locale === undefined
			? sql<string>`${ownLabel}`
			: sql<string>`coalesce(${translatedLabel}, ${ownLabel})`;
	let relationQuery = db
		.select({
			key: relationType.key,
			label: relationLabel,
			direction: sql<
				'from' | 'to'
			>`case when ${claim.subjectEntityId} = ${row.id} then 'from' else 'to' end`,
			other: {
				id: otherEntity.id,
				name: otherEntity.name,
				type: otherEntityKind.key,
				rootType: sql<string>`entity_kind_root_key(${otherEntity.kindId})`,
				slug: otherEntity.slug
			},
			otherRevealedAt,
			sourceBody: revision.body,
			spanStart: claim.spanStart,
			spanEnd: claim.spanEnd,
			entryBody: claimSourceEntity.body
		})
		.from(claim)
		.innerJoin(relationType, eq(relationType.id, claim.predicateId))
		.leftJoin(revision, eq(revision.id, claim.sourceRevisionId))
		.leftJoin(claimSourceEntity, eq(claimSourceEntity.id, revision.entityId))
		.innerJoin(
			revelation,
			and(
				eq(revelation.claimId, claim.id),
				eq(revelation.kind, 'claim'),
				isNotNull(revelation.confirmedAt)
			)
		)
		.innerJoin(
			otherEntity,
			sql`${otherEntity.id} = case when ${claim.subjectEntityId} = ${row.id} then ${claim.objectEntityId} else ${claim.subjectEntityId} end`
		)
		.innerJoin(otherEntityKind, eq(otherEntityKind.id, otherEntity.kindId))
		.$dynamic();
	if (locale !== undefined) {
		relationQuery = relationQuery.leftJoin(
			relationTypeLabel,
			and(
				eq(relationTypeLabel.relationTypeId, relationType.id),
				eq(relationTypeLabel.locale, locale)
			)
		);
	}
	const relationRowsAll = await relationQuery
		.where(
			and(
				eq(claim.status, 'active'),
				isNotNull(claim.objectEntityId),
				or(eq(claim.subjectEntityId, row.id), eq(claim.objectEntityId, row.id)),
				publiclyVisible(otherEntity.visibility),
				claimHoldsAtSql(currentSession)
			)
		)
		.orderBy(asc(otherEntity.name));
	// Two revealed claims that say the same edge (two sources, or one claim revealed in two
	// sessions) are one relationship to a player.
	const seenRelations = new Set<string>();
	const relationRows = relationRowsAll.filter(edgeStillSaid).filter((r) => {
		const identity = `${r.key}|${r.direction}|${r.other.id}`;
		if (seenRelations.has(identity)) return false;
		seenRelations.add(identity);
		return true;
	});

	const imageRows = await db
		.select({ id: mediaAsset.id, kind: mediaAsset.kind })
		.from(mediaAsset)
		.where(and(eq(mediaAsset.entityId, row.id), eq(mediaAsset.gmOnly, false)));

	// O2 (#284): resolved against the visible rows just fetched rather than by a second
	// query on `cover_asset_id`, so the cover cannot pass a weaker gate than the gallery
	// does - it is a cover only if it is already one of the pictures this player may see
	// (guardrail 6). `kind === 'image'` because an audio asset has no business in an
	// `<img>`, the same local filter `PublicImages` applies.
	const cover =
		row.coverAssetId === null
			? null
			: (imageRows.find((image) => image.id === row.coverAssetId && image.kind === 'image') ??
				null);

	return {
		status: 'full',
		id: row.id,
		name: row.name,
		type: row.type,
		slug: row.slug,
		aliases: row.aliases,
		body: row.body,
		revealedAt: revealRow.confirmedAt,
		revealedInSession: revealRow.sessionName ?? null,
		facts,
		relations: relationRows.map((r) => ({
			key: r.key,
			label: r.label,
			direction: r.direction,
			other: {
				id: r.other.id,
				name: r.other.name,
				slug: r.other.slug,
				// Guardrail 6, as above: an undiscovered neighbour carries its shipped kind only.
				type: r.otherRevealedAt ? r.other.type : r.other.rootType,
				status: r.otherRevealedAt ? 'full' : 'gap'
			}
		})),
		images: imageRows,
		coverImageId: cover?.id ?? null
	};
}

export interface PublicMediaAssetRow {
	path: string;
	mimeType: string;
}

/** #254's `GET /p/[universe]/media/[id]` route gate, and its own body-image resolver in
 * `apps/web/src/lib/server/players.ts`. Deliberately built as the same two steps
 * `publicEntityBySlug` above already takes for its own entity - first the row joined
 * against `entity.visibility != 'gm_only'`, then a confirmed `'entity'` revelation check
 * - plus one more leg, the image's own `gm_only`, since #382 keeps that one exception
 * standing beside "attaching is the accept": a GM can still hold a single picture back
 * from an otherwise-visible entry. The inner join against `entity` on `entity_id` is what
 * makes an unattached image (`entity_id` null) fail this query structurally, not by
 * convention - there is no separate "attached" leg to check once the join itself
 * requires it. Undefined for any leg failing: wrong universe, unattached, the image
 * marked `gm_only`, a `gm_only` entity, or an unrevealed entity - a caller renders all of
 * those identically, the same "nothing here" `publicEntityBySlug`'s own doc comment
 * describes for its entity lookup. */
export async function publicMediaAssetById(
	db: Db,
	universeId: string,
	id: string
): Promise<PublicMediaAssetRow | undefined> {
	const [row] = await db
		.select({
			path: mediaAsset.path,
			mimeType: mediaAsset.mimeType,
			entityId: mediaAsset.entityId
		})
		.from(mediaAsset)
		.innerJoin(entity, eq(entity.id, mediaAsset.entityId))
		.where(
			and(
				eq(mediaAsset.id, id),
				eq(mediaAsset.universeId, universeId),
				eq(mediaAsset.gmOnly, false),
				publiclyVisible(entity.visibility)
			)
		)
		.limit(1);
	if (!row) return undefined;

	const [revealRow] = await db
		.select({ confirmedAt: revelation.confirmedAt })
		.from(revelation)
		.where(
			and(
				eq(revelation.entityId, row.entityId!),
				eq(revelation.kind, 'entity'),
				isNotNull(revelation.confirmedAt)
			)
		)
		.limit(1);
	if (!revealRow?.confirmedAt) return undefined;

	return { path: row.path, mimeType: row.mimeType };
}

// -----------------------------------------------------------------------------------------
// Read: the campaign diary (issue #530, decision "W2 = A rebuild the players' wiki as
// sessions"). `listPublicEntities` above lists entities; this groups the same underlying
// `revelation` rows by the session they happened in and pairs each with the session's own
// body - a session is an entity like any other (SPEC.md §4.2), so its prose is written by
// the GM and gated by exactly the same rules, nothing bespoke.
// -----------------------------------------------------------------------------------------

export interface DiaryEntryRef {
	slug: string;
	name: string;
}

/** A relation row names two entries, and unlike `entity`/`fact` above, either one can
 * still be a gap - matching `publicEntityBySlug`'s own relations (E7's point that a name
 * reached by following a revealed link is not the index enumerating it). `status` is what
 * lets a caller render the same "(not yet discovered)" annotation the entity page already
 * does, rather than a plain link that promises more than the destination has. */
export interface DiaryRelationParty extends DiaryEntryRef {
	status: 'full' | 'gap';
}

/** One line of "what the party learned" under a session, filtered for guardrail 6 rather
 * than for a GM's eyes the way `revelationLogForUniverse` below is. An `'entity'` row's
 * target is player-safe by construction (a `kind: 'entity'` revelation *is* that entity
 * becoming visible) - excluded only if it targets another `'session'`, which would just be
 * one diary entry citing itself or a neighbour as if it were something learned. A `'fact'`
 * row is dropped entirely unless its own subject entity is independently revealed too:
 * without that, `entity` would name a still-undiscovered entry, which is the leak an
 * unrevealed entity's fact could cause that an unrevealed entity's own row never can (a
 * `kind: 'fact'` revelation does not imply a `kind: 'entity'` one - see this file's own
 * comment on `revelationLogForUniverse`'s fact branch). A `'relation'` row is kept even
 * where one party is still a gap, but dropped outright where either party is `gm_only`.
 * LOR-1233: `kind` is how a player reads the thing, not a revelation kind (those are `entity`
 * and `claim` now): a `'fact'` is a revealed claim whose object is a value, a `'relation'` one
 * whose object is an entry. */
export type DiaryRevelation =
	| { id: string; kind: 'entity'; confirmedAt: Date; label: string; entity: DiaryEntryRef }
	| { id: string; kind: 'fact'; confirmedAt: Date; label: string; entity: DiaryEntryRef }
	| {
			id: string;
			kind: 'relation';
			confirmedAt: Date;
			relationLabel: string;
			from: DiaryRelationParty;
			to: DiaryRelationParty;
	  };

export interface PublicDiarySession {
	id: string;
	slug: string;
	name: string;
	/** Raw stored markdown, `:::secret`/`:::gmnote` fences included - the same contract as
	 * `PublicFullEntity.body`: `apps/web/src/lib/server/players.ts` runs it through
	 * `stripSecretsForPlayers` before it ever reaches a page's data. See this file's module
	 * doc; a session's body is canon prose and gets no second filter. */
	body: string;
	/** The earliest confirmed reveal touching this session: its own `'entity'` revelation
	 * when the GM tapped the session itself (identical to any other entry), or - the
	 * seeded world's own state, where session-1 was never separately revealed even though
	 * five things were confirmed inside it - the first of those things instead. Either way
	 * this is "when the table first knew this session happened", not a stored play date:
	 * there is no such column, and #530's own brief is explicit that this needs none. */
	revealedAt: Date;
	images: PublicImageRow[];
	coverImageId: string | null;
	revelations: DiaryRevelation[];
}

const diaryEntityRef = alias(entity, 'diary_entity_ref');
const diaryFactEntity = alias(entity, 'diary_fact_entity');
const diaryRelFrom = alias(entity, 'diary_rel_from');
const diaryRelTo = alias(entity, 'diary_rel_to');

/** #530's diary: every `'session'`-type entity the party has actually met, newest first,
 * each carrying its own player-visible prose and what was learned inside it. "Met" is a
 * union of two things, both real states #530's acceptance render proves distinct: the
 * session itself carries a confirmed `'entity'` revelation (E5's live tap or the log
 * confirm, run against the session exactly like any other entry), or at least one
 * player-safe revelation names it as the session it happened in - E7's rule applied to a
 * session rather than suspended for one, per this round's own guardrail 6 note. Neither on
 * its own: a session with nothing confirmed anywhere near it does not appear at all, same
 * as an entity nobody has revealed. A `gm_only` session is excluded outright, the same
 * defense-in-depth every other read in this file applies. */
export async function publicSessionDiary(
	db: Db,
	universeId: string,
	opts?: { locale?: string }
): Promise<PublicDiarySession[]> {
	const locale = opts?.locale;

	const sessions = await db
		.select({
			id: entity.id,
			slug: entity.slug,
			name: entity.name,
			body: entity.body,
			coverAssetId: entity.coverAssetId
		})
		.from(entity)
		.where(
			and(
				eq(entity.universeId, universeId),
				entityKindIsUnder(entity.kindId, 'session'),
				publiclyVisible(entity.visibility)
			)
		);
	if (sessions.length === 0) return [];
	const sessionIds = sessions.map((row) => row.id);

	const selfRevealRows = await db
		.select({
			sessionId: revelation.entityId,
			revealedAt: sql<Date>`min(${revelation.confirmedAt})`
		})
		.from(revelation)
		.where(
			and(
				eq(revelation.universeId, universeId),
				eq(revelation.kind, 'entity'),
				isNotNull(revelation.confirmedAt),
				inArray(revelation.entityId, sessionIds)
			)
		)
		.groupBy(revelation.entityId);
	// See `listPublicEntities`'s own comment: postgres.js only auto-decodes a plain column
	// reference, not a raw `min(...)` aggregate, which comes back as wire text.
	const selfRevealedAtBySession = new Map(
		selfRevealRows.map((row) => [
			row.sessionId as string,
			new Date(row.revealedAt as unknown as string)
		])
	);

	const entityChildRows = await db
		.select({
			id: revelation.id,
			sessionId: revelation.sessionEntityId,
			confirmedAt: revelation.confirmedAt,
			slug: diaryEntityRef.slug,
			name: diaryEntityRef.name
		})
		.from(revelation)
		.innerJoin(diaryEntityRef, eq(diaryEntityRef.id, revelation.entityId))
		.where(
			and(
				eq(revelation.universeId, universeId),
				eq(revelation.kind, 'entity'),
				isNotNull(revelation.confirmedAt),
				inArray(revelation.sessionEntityId, sessionIds),
				publiclyVisible(diaryEntityRef.visibility),
				not(entityKindIsUnder(diaryEntityRef.kindId, 'session'))
			)
		);

	// #306: a revealed fact whose evidence span reaches into a `:::secret`/`:::gmnote`
	// fence in its source revision is dropped whole, statement included - the same
	// `isPlayerVisibleSpan` filter `publicEntityBySlug` runs, on the same raw source body,
	// so there is one definition of what a fence hides rather than two that can drift.
	// The subject-revealed gate is a second, independent condition: `exists(...)` rather
	// than a join, so a subject revealed under more than one session container (the
	// schema allows it) can never duplicate this row.
	const factChildRowsRaw = await db
		.select({
			id: revelation.id,
			sessionId: revelation.sessionEntityId,
			confirmedAt: revelation.confirmedAt,
			literal: claim.objectLiteral,
			spanStart: claim.spanStart,
			spanEnd: claim.spanEnd,
			sourceBody: revision.body,
			predicate: relationType.key,
			entryBody: claimSourceEntity.body,
			slug: diaryFactEntity.slug,
			name: diaryFactEntity.name
		})
		.from(revelation)
		.innerJoin(claim, eq(claim.id, revelation.claimId))
		.innerJoin(revision, eq(revision.id, claim.sourceRevisionId))
		.innerJoin(relationType, eq(relationType.id, claim.predicateId))
		.innerJoin(claimSourceEntity, eq(claimSourceEntity.id, revision.entityId))
		.innerJoin(diaryFactEntity, eq(diaryFactEntity.id, claim.subjectEntityId))
		.where(
			and(
				eq(revelation.universeId, universeId),
				eq(revelation.kind, 'claim'),
				eq(claim.status, 'active'),
				isNotNull(claim.objectLiteral),
				isNotNull(revelation.confirmedAt),
				inArray(revelation.sessionEntityId, sessionIds),
				publiclyVisible(diaryFactEntity.visibility),
				sql`exists (
					select 1 from ${revelation} as diary_fact_subject_reveal
					where diary_fact_subject_reveal.entity_id = ${diaryFactEntity.id}
						and diary_fact_subject_reveal.kind = 'entity'
						and diary_fact_subject_reveal.confirmed_at is not null
				)`
			)
		);
	// Withheld here, not by the caller (same guarantee `publicEntityBySlug` gives): a
	// fenced sentence never leaves this function, so `sourceBody` is never carried into
	// `factChildRows` below.
	const factChildRows = factChildRowsRaw.filter((row) => {
		const spanStart = row.spanStart ?? 0;
		const spanEnd = row.spanEnd ?? 0;
		return (
			isPlayerVisibleSpan(row.sourceBody, spanStart, spanEnd) &&
			(row.predicate === 'statement' ||
				isStillPlayerVisible(row.entryBody, row.sourceBody.slice(spanStart, spanEnd)))
		);
	});

	const relationLabel =
		locale === undefined
			? sql<string>`${relationType.label}`
			: sql<string>`coalesce(${relationTypeLabel.label}, ${relationType.label})`;
	// Mirrors `publicEntityBySlug`'s own `otherRevealedAt`: whether a party has its own
	// confirmed `'entity'` revelation, independent of this relation's - a relation being
	// revealed does not itself reveal either party (E7).
	const fromRevealedAt = sql<Date | null>`(
		select max(diary_rel_from_reveal.confirmed_at) from ${revelation} as diary_rel_from_reveal
		where diary_rel_from_reveal.entity_id = ${diaryRelFrom.id}
			and diary_rel_from_reveal.kind = 'entity'
			and diary_rel_from_reveal.confirmed_at is not null
	)`;
	const toRevealedAt = sql<Date | null>`(
		select max(diary_rel_to_reveal.confirmed_at) from ${revelation} as diary_rel_to_reveal
		where diary_rel_to_reveal.entity_id = ${diaryRelTo.id}
			and diary_rel_to_reveal.kind = 'entity'
			and diary_rel_to_reveal.confirmed_at is not null
	)`;
	let relationQuery = db
		.select({
			id: revelation.id,
			sessionId: revelation.sessionEntityId,
			confirmedAt: revelation.confirmedAt,
			fromSlug: diaryRelFrom.slug,
			fromName: diaryRelFrom.name,
			fromRevealedAt,
			toSlug: diaryRelTo.slug,
			toName: diaryRelTo.name,
			toRevealedAt,
			relationLabel,
			sourceBody: revision.body,
			spanStart: claim.spanStart,
			spanEnd: claim.spanEnd,
			entryBody: claimSourceEntity.body
		})
		.from(revelation)
		.innerJoin(claim, eq(claim.id, revelation.claimId))
		.innerJoin(relationType, eq(relationType.id, claim.predicateId))
		.innerJoin(diaryRelFrom, eq(diaryRelFrom.id, claim.subjectEntityId))
		.innerJoin(diaryRelTo, eq(diaryRelTo.id, claim.objectEntityId))
		.leftJoin(revision, eq(revision.id, claim.sourceRevisionId))
		.leftJoin(claimSourceEntity, eq(claimSourceEntity.id, revision.entityId))
		.$dynamic();
	if (locale !== undefined) {
		relationQuery = relationQuery.leftJoin(
			relationTypeLabel,
			and(
				eq(relationTypeLabel.relationTypeId, relationType.id),
				eq(relationTypeLabel.locale, locale)
			)
		);
	}
	const relationChildRows = await relationQuery.where(
		and(
			eq(revelation.universeId, universeId),
			eq(revelation.kind, 'claim'),
			eq(claim.status, 'active'),
			isNotNull(claim.objectEntityId),
			isNotNull(revelation.confirmedAt),
			inArray(revelation.sessionEntityId, sessionIds),
			publiclyVisible(diaryRelFrom.visibility),
			publiclyVisible(diaryRelTo.visibility)
		)
	);

	const imageRows = await db
		.select({ id: mediaAsset.id, kind: mediaAsset.kind, entityId: mediaAsset.entityId })
		.from(mediaAsset)
		.where(and(inArray(mediaAsset.entityId, sessionIds), eq(mediaAsset.gmOnly, false)));
	const imagesBySession = new Map<string, PublicImageRow[]>();
	for (const row of imageRows) {
		const list = imagesBySession.get(row.entityId!) ?? [];
		list.push({ id: row.id, kind: row.kind });
		imagesBySession.set(row.entityId!, list);
	}

	const revelationsBySession = new Map<string, DiaryRevelation[]>();
	const earliestChildAtBySession = new Map<string, Date>();
	const noteChild = (sessionId: string | null, at: Date | null, entry: DiaryRevelation) => {
		if (!sessionId || !at) return;
		const list = revelationsBySession.get(sessionId) ?? [];
		list.push(entry);
		revelationsBySession.set(sessionId, list);
		const earliest = earliestChildAtBySession.get(sessionId);
		if (!earliest || at < earliest) earliestChildAtBySession.set(sessionId, at);
	};
	for (const row of entityChildRows) {
		if (!row.confirmedAt) continue;
		noteChild(row.sessionId, row.confirmedAt, {
			id: row.id,
			kind: 'entity',
			confirmedAt: row.confirmedAt,
			label: row.name,
			entity: { slug: row.slug, name: row.name }
		});
	}
	for (const row of factChildRows) {
		if (!row.confirmedAt) continue;
		noteChild(row.sessionId, row.confirmedAt, {
			id: row.id,
			kind: 'fact',
			confirmedAt: row.confirmedAt,
			label: String(row.literal?.value ?? ''),
			entity: { slug: row.slug, name: row.name }
		});
	}
	for (const row of relationChildRows) {
		if (!row.confirmedAt || !edgeStillSaid(row)) continue;
		noteChild(row.sessionId, row.confirmedAt, {
			id: row.id,
			kind: 'relation',
			confirmedAt: row.confirmedAt,
			relationLabel: row.relationLabel,
			from: { slug: row.fromSlug, name: row.fromName, status: row.fromRevealedAt ? 'full' : 'gap' },
			to: { slug: row.toSlug, name: row.toName, status: row.toRevealedAt ? 'full' : 'gap' }
		});
	}

	const result: PublicDiarySession[] = [];
	for (const row of sessions) {
		const revealedAt = selfRevealedAtBySession.get(row.id) ?? earliestChildAtBySession.get(row.id);
		if (!revealedAt) continue; // E7: unrevealed, does not appear at all.

		const images = imagesBySession.get(row.id) ?? [];
		const cover =
			row.coverAssetId === null
				? null
				: (images.find((image) => image.id === row.coverAssetId && image.kind === 'image') ?? null);
		const revelations = (revelationsBySession.get(row.id) ?? []).sort(
			(a, b) => a.confirmedAt.getTime() - b.confirmedAt.getTime()
		);

		result.push({
			id: row.id,
			slug: row.slug,
			name: row.name,
			body: row.body,
			revealedAt,
			images,
			coverImageId: cover?.id ?? null,
			revelations
		});
	}

	return result.sort((a, b) => b.revealedAt.getTime() - a.revealedAt.getTime());
}

// -----------------------------------------------------------------------------------------
// Read: the GM's side of the same table (issue R11, round thirteen). `listPublicEntities`
// above answers "what does a player see"; this answers "what happened and when" - every
// confirmed `revelation` row, whatever it targets, with the session it was confirmed in.
// Guardrail 6 does not apply here the way it applies to `/p/**`: this is GM chrome, read
// by a member only (`/w/[universe]/players`'s own load), never rendered to a player.
// -----------------------------------------------------------------------------------------

export interface RevelationLogEntityRef {
	slug: string;
	name: string;
}

/** Issue #492: what a row's entry name(s) link to. `'entity'`/`'fact'` name exactly one
 * entry - the fact's own subject, `fact.entity_id`, since a fact is by construction
 * (SPEC.md §4.2) extracted from one entry's body and never carries a second one. A
 * `'relation'` row names two, so it carries both rather than picking a side.
 *
 * Issue #537: `sessionId` travels beside `sessionName` here now, not only in the loader
 * that groups by it. The query already joins to the session entity for its name, so the
 * real foreign key (`revelation.session_entity_id`) costs nothing extra to select, and a
 * display string was never a safe grouping key - two sessions named "Session 1" in two
 * different arcs merge under it. The grouping itself stays where #536 put it, in
 * `apps/web`'s own loader: this route is still the only reader that needs groups, and the
 * query's flat, ungrouped shape is still what a future universe-wide feed would want. What
 * moved is only the column a caller groups on. */
export type RevelationLogEntry =
	| {
			id: string;
			kind: 'entity';
			confirmedAt: Date;
			sessionId: string | null;
			sessionName: string | null;
			label: string;
			entity: RevelationLogEntityRef;
	  }
	| {
			id: string;
			kind: 'fact';
			confirmedAt: Date;
			sessionId: string | null;
			sessionName: string | null;
			label: string;
			entity: RevelationLogEntityRef;
	  }
	| {
			id: string;
			kind: 'relation';
			confirmedAt: Date;
			sessionId: string | null;
			sessionName: string | null;
			label: string;
			relationLabel: string;
			from: RevelationLogEntityRef;
			to: RevelationLogEntityRef;
	  };

const revelationLogSession = alias(entity, 'revelation_log_session');
const revelationLogFromEntity = alias(entity, 'revelation_log_from_entity');
const revelationLogToEntity = alias(entity, 'revelation_log_to_entity');

/** Every confirmed `revelation` row for a universe, newest first, merged in TypeScript
 * from three small per-kind selects rather than a `union all` whose branches share
 * nothing but `id`/`confirmedAt`/session - the same call `recentActivity`
 * (`queries/activity.ts`) makes for the same reason. `locale`, when given, resolves a
 * relation's own #198 per-locale label exactly as `publicEntityBySlug`/`recentActivity`
 * already do. */
export async function revelationLogForUniverse(
	db: Db,
	universeId: string,
	opts?: { limit?: number; locale?: string }
): Promise<RevelationLogEntry[]> {
	const limit = opts?.limit ?? 200;
	const locale = opts?.locale;

	const entityRowsRaw = await db
		.select({
			id: revelation.id,
			confirmedAt: revelation.confirmedAt,
			sessionId: revelationLogSession.id,
			sessionName: revelationLogSession.name,
			label: entity.name,
			slug: entity.slug
		})
		.from(revelation)
		.innerJoin(entity, eq(entity.id, revelation.entityId))
		.leftJoin(revelationLogSession, eq(revelationLogSession.id, revelation.sessionEntityId))
		.where(
			and(
				eq(revelation.universeId, universeId),
				eq(revelation.kind, 'entity'),
				isNotNull(revelation.confirmedAt)
			)
		)
		.orderBy(desc(revelation.confirmedAt))
		.limit(limit);

	// The fact's own entity is a second join, not a re-derivation of `entityRowsRaw`'s:
	// a fact can be revealed without the entity revelation ever having been confirmed
	// (the fixture in `players.test.ts` covers exactly that), so this row needs its
	// subject's slug independently.
	const factRowsRaw = await db
		.select({
			id: revelation.id,
			confirmedAt: revelation.confirmedAt,
			sessionId: revelationLogSession.id,
			sessionName: revelationLogSession.name,
			literal: claim.objectLiteral,
			entitySlug: entity.slug,
			entityName: entity.name
		})
		.from(revelation)
		.innerJoin(claim, eq(claim.id, revelation.claimId))
		.innerJoin(entity, eq(entity.id, claim.subjectEntityId))
		.leftJoin(revelationLogSession, eq(revelationLogSession.id, revelation.sessionEntityId))
		.where(
			and(
				eq(revelation.universeId, universeId),
				eq(revelation.kind, 'claim'),
				eq(claim.status, 'active'),
				isNotNull(claim.objectLiteral),
				isNotNull(revelation.confirmedAt)
			)
		)
		.orderBy(desc(revelation.confirmedAt))
		.limit(limit);

	const relationLabel =
		locale === undefined
			? sql<string>`${relationType.label}`
			: sql<string>`coalesce(${relationTypeLabel.label}, ${relationType.label})`;
	let relationQuery = db
		.select({
			id: revelation.id,
			confirmedAt: revelation.confirmedAt,
			sessionId: revelationLogSession.id,
			sessionName: revelationLogSession.name,
			fromName: revelationLogFromEntity.name,
			fromSlug: revelationLogFromEntity.slug,
			toName: revelationLogToEntity.name,
			toSlug: revelationLogToEntity.slug,
			relationLabel
		})
		.from(revelation)
		.innerJoin(claim, eq(claim.id, revelation.claimId))
		.innerJoin(relationType, eq(relationType.id, claim.predicateId))
		.innerJoin(revelationLogFromEntity, eq(revelationLogFromEntity.id, claim.subjectEntityId))
		.innerJoin(revelationLogToEntity, eq(revelationLogToEntity.id, claim.objectEntityId))
		.leftJoin(revelationLogSession, eq(revelationLogSession.id, revelation.sessionEntityId))
		.$dynamic();
	if (locale !== undefined) {
		relationQuery = relationQuery.leftJoin(
			relationTypeLabel,
			and(
				eq(relationTypeLabel.relationTypeId, relationType.id),
				eq(relationTypeLabel.locale, locale)
			)
		);
	}
	const relationRowsRaw = await relationQuery
		.where(
			and(
				eq(revelation.universeId, universeId),
				eq(revelation.kind, 'claim'),
				eq(claim.status, 'active'),
				isNotNull(claim.objectEntityId),
				isNotNull(revelation.confirmedAt)
			)
		)
		.orderBy(desc(revelation.confirmedAt))
		.limit(limit);

	const items: RevelationLogEntry[] = [
		...entityRowsRaw.flatMap((row) =>
			row.confirmedAt
				? [
						{
							id: row.id,
							kind: 'entity' as const,
							confirmedAt: row.confirmedAt,
							sessionId: row.sessionId,
							sessionName: row.sessionName,
							label: row.label,
							entity: { slug: row.slug, name: row.label }
						}
					]
				: []
		),
		...factRowsRaw.flatMap((row) =>
			row.confirmedAt
				? [
						{
							id: row.id,
							kind: 'fact' as const,
							confirmedAt: row.confirmedAt,
							sessionId: row.sessionId,
							sessionName: row.sessionName,
							label: String(row.literal?.value ?? ''),
							entity: { slug: row.entitySlug, name: row.entityName }
						}
					]
				: []
		),
		...relationRowsRaw.flatMap((row) =>
			row.confirmedAt
				? [
						{
							id: row.id,
							kind: 'relation' as const,
							confirmedAt: row.confirmedAt,
							sessionId: row.sessionId,
							sessionName: row.sessionName,
							label: `${row.fromName} ${row.relationLabel} ${row.toName}`,
							relationLabel: row.relationLabel,
							from: { slug: row.fromSlug, name: row.fromName },
							to: { slug: row.toSlug, name: row.toName }
						}
					]
				: []
		)
	];

	return items.sort((a, b) => b.confirmedAt.getTime() - a.confirmedAt.getTime()).slice(0, limit);
}

export interface EntityRevelationRow {
	confirmedAt: Date;
	sessionName: string | null;
}

/** Issue #530 (round eighteen, GM half): the one line the GM entry page needs - when this
 * specific entity's own 'entity' revelation was confirmed, and in which session, or
 * `undefined` if it never has been. Same shape as `publicEntityBySlug`'s own inline lookup
 * above (`revealRow`): the latest confirmed row, since the unique index on
 * (entity, session) above allows more than one confirmation of the same entity across
 * different sessions, and "revealed" already means "as of the most recent one" everywhere
 * else this file answers that question. Deliberately its own query rather than a filter
 * over `revelationLogForUniverse`'s full-universe result: that call is a member's own
 * page-load cost already, and this one is one entity's. */
export async function latestEntityRevelation(
	db: Db,
	entityId: string
): Promise<EntityRevelationRow | undefined> {
	const [row] = await db
		.select({ confirmedAt: revelation.confirmedAt, sessionName: revelationLogSession.name })
		.from(revelation)
		.leftJoin(revelationLogSession, eq(revelationLogSession.id, revelation.sessionEntityId))
		.where(
			and(
				eq(revelation.entityId, entityId),
				eq(revelation.kind, 'entity'),
				isNotNull(revelation.confirmedAt)
			)
		)
		.orderBy(desc(revelation.confirmedAt))
		.limit(1);

	return row?.confirmedAt
		? { confirmedAt: row.confirmedAt, sessionName: row.sessionName }
		: undefined;
}
