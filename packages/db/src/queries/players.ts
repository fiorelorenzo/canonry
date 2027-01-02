/**
 * SPEC.md §4.4 and §10, decisions E5 = C and E7 = C. Two halves:
 *
 * Write: `revealEntityLive` / `revealClaimLive` give a whole entry or a claim, and land in
 * `revelation`; players read only a row with `confirmed_at` set. The first confirmed reveal of
 * an entry or claim also copies it (`revealed.ts`, LOR-1583).
 *
 * Read: `publicEntityBySlug` / `publicSessionDiary` are the players' wiki. **Every word they
 * return comes from the copies**, `revealed_entry` and `revealed_claim`: an edit to an entry the
 * players know reaches them only when the GM reveals it again. The live tables are read for what
 * only ever takes away (`entity.visibility`, an image's `gm_only`, a deletion) and for identity
 * (the slug, whether an entry is a session, a session's number).
 *
 * Secrets (#84): the copy's body is raw stored markdown, fences and all, and stripping it for
 * players is `apps/web/src/lib/server/players.ts`'s job, one layer up. A claim's sentence cannot
 * wait for that layer, so this file checks it against the text it was copied from with
 * `@canonry/lang`'s `isPlayerVisibleSpan`, the parser `stripSecretsForPlayers` runs on.
 */
import {
	isPlayerVisibleSpan,
	mentionNames,
	stripSecretsForPlayers,
	type EntityAlias,
	ADDRESS_ID_LENGTH,
	addressKey,
	playerAddress,
	slugifyEntityName
} from '@canonry/lang';
import {
	and,
	asc,
	desc,
	eq,
	getTableColumns,
	gte,
	inArray,
	isNotNull,
	isNull,
	lte,
	ne,
	not,
	or,
	sql,
	type SQL
} from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { alias } from 'drizzle-orm/pg-core';
import type { Db } from '../client.js';
import { entity } from '../schema/entity.js';
import { entityKind } from '../schema/entity-kind.js';
import { entityKindIsUnder, entityKindRootKey } from './entity-kinds.js';
import type { ShippedEntityKind } from '../schema/entity-kind.js';
import type { EntityVisibility, MediaKind, RevelationKind } from '../schema/enums.js';
import type { EntityKindKey } from '../schema/entity-kind.js';
import { claim } from '../schema/claim.js';
import { latestRevealedSession } from './sessions.js';
import { mediaAsset } from '../schema/media.js';
import { revelation, revealedClaim, revealedEntry, type RevealedLink } from '../schema/players.js';
import { relationType, relationTypeLabel } from '../schema/relation.js';
import {
	ensureClaimVersion,
	ensureEntryVersion,
	ensureSessionVersion,
	holdText
} from './revealed.js';
import { entityRevealedExists, isPubliclyVisible, publiclyVisible } from './visibility.js';

export { entityRevealedExists, isPubliclyVisible, publiclyVisible };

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
	/** The session it was learned in, when there is one. */
	sessionEntityId?: string | null;
	confirmedBy?: string | null;
	note?: string;
}

export type RevealEntityInput = RevealTarget & {
	entityId: string;
	/** Its pictures go with it. Without it, none the players do not have does. */
	pictures?: boolean;
};
export type RevealClaimInput = RevealTarget & { claimId: string };

export function toRow(kind: RevelationKind, target: RevealEntityInput | RevealClaimInput) {
	return {
		universeId: target.universeId,
		kind,
		entityId: 'entityId' in target ? target.entityId : null,
		claimId: 'claimId' in target ? target.claimId : null,
		sessionEntityId: target.sessionEntityId ?? null,
		sessionName: sql<
			string | null
		>`(select "name" from "entity" where "id" = ${target.sessionEntityId ?? null}::uuid)`,
		confirmedBy: target.confirmedBy ?? null,
		note: target.note ?? ''
	};
}

type WriteRow = ReturnType<typeof toRow>;

/** Decision E5's live path: a one-tap flag during play that publishes to the players' wiki
 * immediately. Idempotent per the unique index on (target, session): a second live tap in
 * the same session only ever moves `confirmed_at` forward from null to now - it never overwrites
 * an earlier confirmation, so calling this twice never changes when the players' wiki says
 * something was learned. Nor what it says: a tap on something they already know leaves their copy alone. */
export async function revealLiveRow(
	db: Pick<Db, 'insert'>,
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
	return db.transaction(async (tx) => {
		// The entry and the session together, in id order, before a copy is written or deleted: a
		// renumber holds the session while it rewrites copies.
		await holdText(
			tx,
			input.sessionEntityId ? [input.entityId, input.sessionEntityId] : [input.entityId]
		);
		await ensureEntryVersion(tx, input.entityId, input.pictures);
		if (input.sessionEntityId) await ensureSessionVersion(tx, input.sessionEntityId);
		return revealLiveRow(tx, toRow('entity', input), [
			revelation.entityId,
			revelation.sessionEntityId
		]);
	});
}

/** A fact or a relation, both of which are claims. What a player then reads it as is the
 * claim's own object: an entry is a relation, a value is a fact. Throws
 * `ClaimSentenceHiddenError` for one whose sentence they cannot be shown. */
export async function revealClaimLive(db: Db, input: RevealClaimInput): Promise<RevelationRow> {
	return db.transaction(async (tx) => {
		await ensureClaimVersion(tx, input.claimId);
		if (input.sessionEntityId) await ensureSessionVersion(tx, input.sessionEntityId);
		return revealLiveRow(tx, toRow('claim', input), [
			revelation.claimId,
			revelation.sessionEntityId
		]);
	});
}

// -----------------------------------------------------------------------------------------
// Read: the players' wiki
// -----------------------------------------------------------------------------------------

export interface PublicMentionTarget {
	name: string;
	slug: string;
	/** Empty on the players' wiki, whose links are resolved when the text is revealed; the GM's
	 * preview list below carries a discovered entry's (LOR-1232, B54). */
	aliases: EntityAlias[];
}

/** The links of revealed texts that a player-facing render may draw: each `[[Name]]` the text
 * still shows, to the entry it named when it was revealed. A name written only inside a fence is
 * not listed, since the list ships with the page, and an entry that is now GM-only or deleted is
 * not either, so its mention renders like a name nothing owns. */
async function mentionTargetsOf(
	db: Db,
	texts: readonly { body: string; links: RevealedLink[] }[],
	address: (shownName: string, entityId: string) => string
): Promise<PublicMentionTarget[]> {
	const shown = texts.flatMap(shownLinks);
	return targetsOf(shown, await visibleSlugs(db, shown), address);
}

function shownLinks({ body, links }: { body: string; links: RevealedLink[] }): RevealedLink[] {
	const names = new Set(mentionNames(stripSecretsForPlayers(body)));
	return links.filter((link) => names.has(link.written));
}

/** An id as addresses write it. */
const idText = sql<string>`replace(${entity.id}::text, '-', '')`;

/** Makes the addresses of one world: a short start of the id, and the whole of it for the entries
 * whose starts are the same. Only entries players may be led to count, so a hidden one never shows
 * in an address. */
export async function playerAddresses(
	db: Pick<Db, 'select'>,
	universeId: string
): Promise<(shownName: string, entityId: string) => string> {
	const start = sql<string>`left(${idText}, ${sql.raw(String(ADDRESS_ID_LENGTH))})`;
	const shared = await db
		.select({ start })
		.from(entity)
		.where(and(eq(entity.universeId, universeId), publiclyVisible(entity.visibility)))
		.groupBy(start)
		.having(sql`count(*) > 1`);
	const starts = new Set(shared.map((row) => row.start));
	return (shownName, entityId) => {
		const clashes = starts.has(entityId.replaceAll('-', '').slice(0, ADDRESS_ID_LENGTH));
		return playerAddress(shownName, entityId, clashes ? 32 : ADDRESS_ID_LENGTH);
	};
}

/** The entry an address is of: the one whose id it starts, or else the one whose live slug it is,
 * which is what an address was before LOR-2273. */
export async function entryAt(
	db: Pick<Db, 'select'>,
	universeId: string,
	address: string
): Promise<{ id: string; slug: string; byId: boolean } | undefined> {
	const found = (which: SQL) =>
		db
			.select({ id: entity.id, slug: entity.slug })
			.from(entity)
			.where(and(eq(entity.universeId, universeId), which, publiclyVisible(entity.visibility)))
			.limit(2);
	const key = addressKey(address);
	if (key) {
		const rows = await found(sql`${idText} like ${`${key}%`}`);
		if (rows.length === 1) return { ...rows[0]!, byId: true };
	}
	const [row] = await found(eq(entity.slug, address));
	return row && { ...row, byId: false };
}

/** The entries `links` point at that players may still be led to. */
async function visibleSlugs(db: Db, links: readonly RevealedLink[]): Promise<Set<string>> {
	if (links.length === 0) return new Set();
	const rows = await db
		.select({ id: entity.id })
		.from(entity)
		.where(
			and(
				inArray(entity.id, [...new Set(links.map((link) => link.entityId))]),
				publiclyVisible(entity.visibility)
			)
		);
	return new Set(rows.map((row) => row.id));
}

function targetsOf(
	links: readonly RevealedLink[],
	visible: ReadonlySet<string>,
	address: (shownName: string, entityId: string) => string
): PublicMentionTarget[] {
	const targets = new Map<string, PublicMentionTarget>();
	for (const link of links) {
		if (!visible.has(link.entityId)) continue;
		const slug = address(link.written, link.entityId);
		targets.set(link.written, { name: link.written, slug, aliases: [] });
	}
	return [...targets.values()];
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

/** For the GM's players page, not a player: every `revealable` entity in the universe, `gm_only` excluded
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
			rootType: entityKindRootKey(entity.kindId),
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
	 * for the locale `publicEntityBySlug` was called with, when one had been saved at the
	 * reveal. The shipped ten still repaint from the i18n bundle by `key` regardless (#196). */
	label: string;
	direction: 'from' | 'to';
	other: {
		id: string;
		name: string;
		type: EntityKindKey;
		/** The shipped kind it renders as (decision B1): a GM's own kind takes its parent's. */
		rootKind: ShippedEntityKind;
		slug: string;
		status: 'full' | 'gap';
	};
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
	/** The shipped kind it renders as, and its own kind's word in the reader's language (null for
	 * a shipped one), both as revealed. */
	rootKind: ShippedEntityKind;
	kindLabel: string | null;
	slug: string;
	aliases: EntityAlias[];
	/** What the `[[Name]]`s of `body` link to. */
	mentionTargets: PublicMentionTarget[];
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

/** A copy's columns as a player's page reads them: never what it withholds (LOR-2291). */
const { withheld: _hiddenThen, ...entryCopy } = getTableColumns(revealedEntry);
const { withheld: _hiddenFrom, ...claimCopy } = getTableColumns(revealedClaim);

const otherEntity = alias(entity, 'players_other_entity');
const claimSubject = alias(entity, 'players_claim_subject');
const otherCopy = alias(revealedEntry, 'players_other_copy');
const sessionCopy = alias(revealedEntry, 'players_session_copy');
const sessionNight = alias(entity, 'players_session_night');
const claimSourceEntity = alias(entity, 'players_claim_source');

/** An entry's copy, unless a change to its text has not been checked for new fences. */
async function copyOf(db: Db, entityId: string) {
	const [copy] = await db
		.select(entryCopy)
		.from(revealedEntry)
		.where(and(eq(revealedEntry.entityId, entityId), not(revealedEntry.secretsPending)));
	return copy;
}

/** A revealed claim a player may be shown at `session`: checked for fences, read from an entry
 * that is not GM-only now, and holding then (LOR-1234: an end is part of what the GM has not
 * necessarily told the players, so a claim outside its interval is not shown at all). Joined with
 * `claimSourceEntity` on the claim's source. */
function claimShownAt(session: number | null): SQL {
	return and(
		not(revealedClaim.secretsPending),
		// LOR-1895: a link marked since it was revealed leaves at once, as a GM-only entry does.
		not(revealedClaim.kept),
		or(isNull(revealedClaim.sourceEntityId), publiclyVisible(claimSourceEntity.visibility)),
		session === null
			? undefined
			: and(
					or(isNull(revealedClaim.validFrom), lte(revealedClaim.validFrom, session)),
					or(isNull(revealedClaim.validTo), gte(revealedClaim.validTo, session))
				)
	)!;
}

/** What an entry's page holds a claim to: an end the table has not reached, or one it has
 * passed, is not theirs. */
async function claimsShown(db: Pick<Db, 'select'>, universeId: string): Promise<SQL> {
	return claimShownAt(await latestRevealedSession(db, universeId));
}

/** Whether a claim was told in a session players' diaries show. Read against `revealed_claim`. */
const toldInASession = sql<boolean>`exists (
	select 1 from ${revelation} rv
	join ${entity} night on night.id = rv.session_entity_id
	where rv.claim_id = ${revealedClaim.claimId} and rv.confirmed_at is not null
		and night.visibility <> 'gm_only'
)`;

/** The claims some page shows, which is what a name may be made from: an entry's page at the
 * present moment, or the diary of the session one was told in, which keeps it. */
async function claimsOnAPage(db: Pick<Db, 'select'>, universeId: string): Promise<SQL> {
	return or(await claimsShown(db, universeId), and(claimShownAt(null), toldInASession))!;
}

/** The sentence a claim was read from, `null` for a claim without one and `false` for one whose
 * sentence a fence covers. */
function sentenceOf(row: {
	sourceBody: string | null;
	spanStart: number | null;
	spanEnd: number | null;
}): string | null | false {
	if (row.sourceBody === null) return null;
	return (
		isPlayerVisibleSpan(row.sourceBody, row.spanStart!, row.spanEnd!) &&
		row.sourceBody.slice(row.spanStart!, row.spanEnd!)
	);
}

/** What players call an entry they have not discovered, and the shipped kind they take it for. */
export interface SeenEntry {
	name: string;
	type: string;
}

/** The names players have read, by entry id (one entry, or every entry of the universe): from
 * the newest revealed text that links to it or revealed claim that names it, and for a session in
 * their diary from its copy. A claim counts where a page shows it: on an entry they have
 * discovered, or in their diary. Renaming an entry tells them nothing. An entry nothing they read
 * names is absent. */
export async function namesPlayersHaveSeen(
	db: Pick<Db, 'select'>,
	universeId: string,
	entityId?: string
): Promise<Map<string, SeenEntry & { at: Date }>> {
	const seen = new Map<string, SeenEntry & { at: Date }>();
	const note = (id: string, entry: SeenEntry & { at: Date }) => {
		if (entityId !== undefined && id !== entityId) return;
		const known = seen.get(id);
		if (!known || entry.at > known.at) seen.set(id, entry);
	};

	const linking = await db
		.select({ body: revealedEntry.body, links: revealedEntry.links, at: revealedEntry.revealedAt })
		.from(revealedEntry)
		.innerJoin(entity, eq(entity.id, revealedEntry.entityId))
		.where(
			and(
				eq(revealedEntry.universeId, universeId),
				not(revealedEntry.secretsPending),
				publiclyVisible(entity.visibility),
				entityId === undefined
					? undefined
					: sql`${revealedEntry.links} @> ${JSON.stringify([{ entityId }])}::text::jsonb`
			)
		);
	for (const row of linking) {
		const shown = new Set(mentionNames(stripSecretsForPlayers(row.body)));
		for (const link of row.links) {
			if (shown.has(link.written)) {
				note(link.entityId, { name: link.written, type: link.kind, at: row.at });
			}
		}
	}

	const claimed = await db
		.select(claimCopy)
		.from(revealedClaim)
		.innerJoin(otherEntity, eq(otherEntity.id, revealedClaim.objectEntityId))
		.innerJoin(claimSubject, eq(claimSubject.id, revealedClaim.subjectEntityId))
		.leftJoin(claimSourceEntity, eq(claimSourceEntity.id, revealedClaim.sourceEntityId))
		.where(
			and(
				eq(revealedClaim.universeId, universeId),
				await claimsOnAPage(db, universeId),
				publiclyVisible(otherEntity.visibility),
				publiclyVisible(claimSubject.visibility),
				// A link between two undiscovered entries, told outside any session, is on no page.
				or(
					entityRevealedExists(otherEntity.id),
					entityRevealedExists(claimSubject.id),
					toldInASession
				),
				entityId === undefined
					? undefined
					: or(
							eq(revealedClaim.subjectEntityId, entityId),
							eq(revealedClaim.objectEntityId, entityId)
						)
			)
		);
	for (const row of claimed) {
		if (sentenceOf(row) === false) continue;
		const at = row.revealedAt;
		note(row.subjectEntityId, { name: row.subjectName, type: row.subjectKind, at });
		note(row.objectEntityId!, { name: row.objectName!, type: row.objectKind!, at });
	}

	// The diary names a session by its copy, whatever else names it.
	const nights = await db
		.select({ id: revealedEntry.entityId, name: revealedEntry.name, at: revealedEntry.revealedAt })
		.from(revealedEntry)
		.where(
			and(
				eq(revealedEntry.universeId, universeId),
				eq(revealedEntry.rootKindKey, 'session'),
				not(revealedEntry.secretsPending),
				entityId === undefined ? undefined : eq(revealedEntry.entityId, entityId)
			)
		);
	for (const night of nights)
		seen.set(night.id, { name: night.name, type: 'session', at: night.at });

	return seen;
}

/** E7's gap page: the name and kind the players have been shown for an entry they have not
 * discovered. `undefined` when nothing they read names it: an address is easy to guess, and
 * answering would say the entry exists and what it is (LOR-1975). */
export async function playersGapOf(
	db: Pick<Db, 'select'>,
	universeId: string,
	entityId: string
): Promise<PublicGapEntity | undefined> {
	const seen = (await namesPlayersHaveSeen(db, universeId, entityId)).get(entityId);
	return seen && { status: 'gap', name: seen.name, type: seen.type };
}

/** Whether every word of a live slug is in a name the players were shown, so that answering to it
 * tells them nothing. */
function namedBy(slug: string, copy: { name: string; aliases: EntityAlias[] }): boolean {
	const shown = new Set(
		[copy.name, ...copy.aliases.map((alias) => alias.text)].flatMap((name) =>
			slugifyEntityName(name).split('-')
		)
	);
	return slug
		.replace(/-\d+$/, '')
		.split('-')
		.every((word) => shown.has(word));
}

/** #83 acceptance and #85's contract: an entity that does not exist, or exists as `gm_only`,
 * returns undefined - a caller renders both identically (a plain 404), so neither response
 * distinguishes "never existed" from "exists but is the GM's". The same goes for an entity nothing
 * the players read names. One they have heard of, with no confirmed 'entity' revelation, returns
 * E7's gap shape (`playersGapOf`): name and type, nothing else - no id, no aliases, no body, no
 * facts, no relations, no images. Everything a discovered entry returns is its copy (this file's
 * own doc).
 *
 * `address` is a player address (`playerAddress`), which finds the entry by its id. A live slug,
 * what an address was before LOR-2273, still finds a discovered entry when its words are all in the
 * names shown; any other answers as if nothing were there, since answering would tie that name to the
 * entry. */
export async function publicEntityBySlug(
	db: Db,
	universeId: string,
	address: string,
	locale?: string
): Promise<PublicEntity | undefined> {
	const row = await entryAt(db, universeId, address);
	if (!row) return undefined;

	const [revealRow] = await db
		.select({
			confirmedAt: revelation.confirmedAt,
			// A session the GM keeps is named nowhere, as the diary leaves it out (LOR-1679).
			sessionName: sql<string | null>`case
				when ${sessionNight.id} is null or ${publiclyVisible(sessionNight.visibility)}
				then coalesce(${sessionCopy.name}, ${revelation.sessionName})
			end`
		})
		.from(revelation)
		.leftJoin(sessionCopy, eq(sessionCopy.entityId, revelation.sessionEntityId))
		.leftJoin(sessionNight, eq(sessionNight.id, revelation.sessionEntityId))
		.where(
			and(
				eq(revelation.entityId, row.id),
				eq(revelation.kind, 'entity'),
				isNotNull(revelation.confirmedAt)
			)
		)
		// When they first knew it: telling them more later does not move it (LOR-2272).
		.orderBy(asc(revelation.confirmedAt))
		.limit(1);
	const copy = revealRow?.confirmedAt ? await copyOf(db, row.id) : undefined;
	if (!revealRow?.confirmedAt || !copy) {
		return row.byId ? playersGapOf(db, universeId, row.id) : undefined;
	}
	if (!row.byId && !namedBy(row.slug, copy)) return undefined;

	// LOR-1234 (B22, B23): every claim below is held against the latest session the table has
	// revealed something in. With nothing revealed in any session there is nothing to hold an
	// interval against, and none is applied.
	const shown = await claimsShown(db, universeId);
	const addressOf = await playerAddresses(db, universeId);

	const factRows = await db
		.select(claimCopy)
		.from(revealedClaim)
		.leftJoin(claimSourceEntity, eq(claimSourceEntity.id, revealedClaim.sourceEntityId))
		.where(and(eq(revealedClaim.subjectEntityId, row.id), isNotNull(revealedClaim.value), shown))
		.orderBy(asc(revealedClaim.spanStart), asc(revealedClaim.claimId));
	const facts: PublicFactRow[] = factRows.flatMap((fact) => {
		// Guardrail 3 and #306: a fact is shown with the sentence it came from or not at all.
		const sentence = sentenceOf(fact);
		if (!sentence) return [];
		return [
			{
				id: fact.claimId,
				statement: String(fact.value!.value),
				spanStart: fact.spanStart!,
				spanEnd: fact.spanEnd!,
				sourceExcerpt: sentence
			}
		];
	});

	const edgeRows = await db
		.select({
			edge: claimCopy,
			other: { id: otherEntity.id },
			copy: {
				name: otherCopy.name,
				kindKey: otherCopy.kindKey,
				rootKindKey: otherCopy.rootKindKey
			},
			discovered: entityRevealedExists(otherEntity.id)
		})
		.from(revealedClaim)
		.innerJoin(
			otherEntity,
			sql`${otherEntity.id} = case when ${revealedClaim.subjectEntityId} = ${row.id} then ${revealedClaim.objectEntityId} else ${revealedClaim.subjectEntityId} end`
		)
		.leftJoin(otherCopy, and(eq(otherCopy.entityId, otherEntity.id), not(otherCopy.secretsPending)))
		.leftJoin(claimSourceEntity, eq(claimSourceEntity.id, revealedClaim.sourceEntityId))
		.where(
			and(
				isNotNull(revealedClaim.objectEntityId),
				or(eq(revealedClaim.subjectEntityId, row.id), eq(revealedClaim.objectEntityId, row.id)),
				publiclyVisible(otherEntity.visibility),
				shown
			)
		)
		.orderBy(asc(revealedClaim.revealedAt), asc(revealedClaim.claimId));
	// Two revealed claims that say the same edge (two sources) are one relationship to a player.
	const relations = new Map<string, PublicRelationRow>();
	for (const { edge, other, copy: otherRead, discovered } of edgeRows) {
		if (sentenceOf(edge) === false) continue;
		const direction = edge.subjectEntityId === row.id ? 'from' : 'to';
		const identity = `${edge.predicateKey}|${direction}|${other.id}`;
		if (relations.has(identity)) continue;
		const worded = (locale === undefined ? undefined : edge.translations[locale]) ?? edge;
		const full = discovered && otherRead !== null;
		const name = otherRead?.name ?? (direction === 'from' ? edge.objectName! : edge.subjectName);
		relations.set(identity, {
			key: edge.predicateKey,
			label: direction === 'from' ? worded.label : worded.inverseLabel,
			direction,
			other: {
				id: other.id,
				slug: addressOf(name, other.id),
				name,
				// Guardrail 6: an undiscovered neighbour carries its shipped kind only.
				type: full ? otherRead.kindKey : direction === 'from' ? edge.objectKind! : edge.subjectKind,
				rootKind: (full
					? otherRead.rootKindKey
					: direction === 'from'
						? edge.objectKind!
						: edge.subjectKind) as ShippedEntityKind,
				status: full ? 'full' : 'gap'
			}
		});
	}

	// A picture hidden or deleted since the reveal is gone at once; one added since waits.
	const images = copy.imageIds.length
		? await db
				.select({ id: mediaAsset.id, kind: mediaAsset.kind })
				.from(mediaAsset)
				.where(
					and(
						inArray(mediaAsset.id, copy.imageIds),
						eq(mediaAsset.entityId, row.id),
						eq(mediaAsset.gmOnly, false)
					)
				)
				.orderBy(asc(mediaAsset.createdAt), asc(mediaAsset.id))
		: [];
	// O2 (#284): a cover only if it is already one of the pictures this player may see.
	const cover = images.find((image) => image.id === copy.coverAssetId && image.kind === 'image');

	return {
		status: 'full',
		id: row.id,
		name: copy.name,
		type: copy.kindKey,
		rootKind: copy.rootKindKey as ShippedEntityKind,
		kindLabel: (locale && copy.kindTranslations[locale]) || copy.kindLabel,
		slug: addressOf(copy.name, row.id),
		aliases: copy.aliases,
		body: copy.body,
		mentionTargets: await mentionTargetsOf(db, [copy], addressOf),
		revealedAt: revealRow.confirmedAt,
		revealedInSession: revealRow.sessionName,
		facts,
		relations: [...relations.values()].sort((a, b) => a.other.name.localeCompare(b.other.name)),
		images,
		coverImageId: cover?.id ?? null
	};
}

export interface PublicMediaAssetRow {
	path: string;
	mimeType: string;
}

/** #254's gate on a player's picture: it is one the entry had when it was last revealed
 * (LOR-1583), it is not `gm_only` now, neither is its entry, and the entry carries a confirmed
 * revelation. An unattached image fails the join structurally. */
async function publicMediaAssets(db: Db, universeId: string, ids: readonly string[]) {
	const rows = await db
		.select({
			id: mediaAsset.id,
			path: mediaAsset.path,
			mimeType: mediaAsset.mimeType,
			revealed: revealedEntry.imageIds
		})
		.from(mediaAsset)
		.innerJoin(entity, eq(entity.id, mediaAsset.entityId))
		.innerJoin(revealedEntry, eq(revealedEntry.entityId, entity.id))
		.where(
			and(
				inArray(mediaAsset.id, [...ids]),
				eq(mediaAsset.universeId, universeId),
				eq(mediaAsset.gmOnly, false),
				publiclyVisible(entity.visibility),
				entityRevealedExists(entity.id)
			)
		);
	return rows.filter((row) => row.revealed.includes(row.id));
}

/** #254's `GET /p/[universe]/media/[id]`: undefined for any leg failing, which a caller renders
 * identically. */
export async function publicMediaAssetById(
	db: Db,
	universeId: string,
	id: string
): Promise<PublicMediaAssetRow | undefined> {
	const [row] = await publicMediaAssets(db, universeId, [id]);
	return row && { path: row.path, mimeType: row.mimeType };
}

/** Which of the pictures a body names a player may be shown, for its links. */
export async function publicMediaAssetIds(
	db: Db,
	universeId: string,
	ids: readonly string[]
): Promise<Set<string>> {
	return new Set((await publicMediaAssets(db, universeId, ids)).map((row) => row.id));
}

// -----------------------------------------------------------------------------------------
// Read: the campaign diary (issue #530, decision "W2 = A rebuild the players' wiki as
// sessions"). `listPublicEntities` above lists entities; this groups the same underlying
// `revelation` rows by the session they happened in and pairs each with the session's own
// body - a session is an entity like any other (SPEC.md §4.2), so its prose is written by
// the GM and gated by exactly the same rules, nothing bespoke.
// -----------------------------------------------------------------------------------------

export interface DiaryEntryRef {
	id: string;
	/** The live slug in `sessionDiscoveries`, which the GM's pages link by; the player address
	 * in `publicSessionDiary`. */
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
	| {
			id: string;
			kind: 'fact';
			confirmedAt: Date;
			/** The value as revealed, and the predicate it is a value of. */
			label: string;
			predicateKey: string;
			predicateLabel: string;
			/** Read from a sentence by the machine (RD3). */
			read: boolean;
			entity: DiaryEntryRef;
	  }
	| {
			id: string;
			kind: 'relation';
			confirmedAt: Date;
			/** The predicate's key and its authored words, for `relationWord`. */
			relationKey: string;
			relationLabel: string;
			read: boolean;
			from: DiaryRelationParty;
			to: DiaryRelationParty;
	  };

export interface PublicDiarySession {
	id: string;
	slug: string;
	name: string;
	/** The recap as revealed, empty when the session's own entry never was (B1100). Raw stored markdown,
	 * fences included - the same contract as `PublicFullEntity.body`. */
	body: string;
	mentionTargets: PublicMentionTarget[];
	/** The earliest confirmed reveal touching this session: its own `'entity'` revelation
	 * when the GM tapped the session itself (identical to any other entry), or, for one never
	 * revealed itself, the first thing confirmed inside it. Either way
	 * this is "when the table first knew this session happened", not a stored play date:
	 * there is no such column, and #530's own brief is explicit that this needs none. */
	revealedAt: Date;
	images: PublicImageRow[];
	coverImageId: string | null;
	revelations: DiaryRevelation[];
}

const diaryEntityRef = alias(entity, 'diary_entity_ref');
const diaryCopy = alias(revealedEntry, 'diary_copy');
const diaryFromCopy = alias(revealedEntry, 'diary_from_copy');
const diaryToCopy = alias(revealedEntry, 'diary_to_copy');
const diaryFactEntity = alias(entity, 'diary_fact_entity');
const diaryRelFrom = alias(entity, 'diary_rel_from');
const diaryRelTo = alias(entity, 'diary_rel_to');

/** What the players discovered in each of `sessionIds`, in the order they did: the copies
 * they read, under every filter their wiki applies (LOR-1583). The players' session diary and
 * the GM's Campaign page both read it, so the two cannot disagree about what was found out. */
export async function sessionDiscoveries(
	db: Db,
	universeId: string,
	sessionIds: string[],
	locale?: string
): Promise<Map<string, DiaryRevelation[]>> {
	if (sessionIds.length === 0) return new Map();

	const entityChildRows = await db
		.select({
			id: revelation.id,
			sessionId: revelation.sessionEntityId,
			confirmedAt: revelation.confirmedAt,
			entityId: diaryEntityRef.id,
			slug: diaryEntityRef.slug,
			name: diaryCopy.name
		})
		.from(revelation)
		.innerJoin(diaryEntityRef, eq(diaryEntityRef.id, revelation.entityId))
		.innerJoin(
			diaryCopy,
			and(eq(diaryCopy.entityId, diaryEntityRef.id), not(diaryCopy.secretsPending))
		)
		.where(
			and(
				eq(revelation.universeId, universeId),
				eq(revelation.kind, 'entity'),
				isNotNull(revelation.confirmedAt),
				inArray(revelation.sessionEntityId, sessionIds),
				publiclyVisible(diaryEntityRef.visibility),
				ne(diaryCopy.rootKindKey, 'session'),
				// An entry is listed in the session they first knew it in, not again.
				sql`not exists (
					select 1 from ${revelation} earlier
					where earlier.entity_id = ${revelation.entityId}
						and earlier.confirmed_at < ${revelation.confirmedAt}
				)`
			)
		);

	// A fact needs its subject discovered: without that the diary would name an entry the party
	// has not found. A claim's revelation never implies its subject's.
	// A diary keeps what was told that night, whenever its time is.
	const shown = claimShownAt(null);

	const factChildRows = await db
		.select({
			id: revelation.id,
			sessionId: revelation.sessionEntityId,
			confirmedAt: revelation.confirmedAt,
			fact: claimCopy,
			entityId: diaryEntityRef.id,
			slug: diaryEntityRef.slug,
			name: diaryCopy.name
		})
		.from(revelation)
		.innerJoin(revealedClaim, eq(revealedClaim.claimId, revelation.claimId))
		.innerJoin(diaryEntityRef, eq(diaryEntityRef.id, revealedClaim.subjectEntityId))
		.innerJoin(
			diaryCopy,
			and(eq(diaryCopy.entityId, diaryEntityRef.id), not(diaryCopy.secretsPending))
		)
		.leftJoin(claimSourceEntity, eq(claimSourceEntity.id, revealedClaim.sourceEntityId))
		.where(
			and(
				eq(revelation.universeId, universeId),
				eq(revelation.kind, 'claim'),
				isNotNull(revealedClaim.value),
				isNotNull(revelation.confirmedAt),
				inArray(revelation.sessionEntityId, sessionIds),
				publiclyVisible(diaryEntityRef.visibility),
				entityRevealedExists(diaryEntityRef.id),
				shown
			)
		);

	// Either party of a relation can still be a gap (a revealed relation does not reveal them).
	const relationChildRows = await db
		.select({
			id: revelation.id,
			sessionId: revelation.sessionEntityId,
			confirmedAt: revelation.confirmedAt,
			edge: claimCopy,
			fromSlug: diaryRelFrom.slug,
			fromName: diaryFromCopy.name,
			fromDiscovered: entityRevealedExists(diaryRelFrom.id),
			toSlug: diaryRelTo.slug,
			toName: diaryToCopy.name,
			toDiscovered: entityRevealedExists(diaryRelTo.id)
		})
		.from(revelation)
		.innerJoin(revealedClaim, eq(revealedClaim.claimId, revelation.claimId))
		.innerJoin(diaryRelFrom, eq(diaryRelFrom.id, revealedClaim.subjectEntityId))
		.innerJoin(diaryRelTo, eq(diaryRelTo.id, revealedClaim.objectEntityId))
		.leftJoin(diaryFromCopy, eq(diaryFromCopy.entityId, diaryRelFrom.id))
		.leftJoin(diaryToCopy, eq(diaryToCopy.entityId, diaryRelTo.id))
		.leftJoin(claimSourceEntity, eq(claimSourceEntity.id, revealedClaim.sourceEntityId))
		.where(
			and(
				eq(revelation.universeId, universeId),
				eq(revelation.kind, 'claim'),
				isNotNull(revelation.confirmedAt),
				inArray(revelation.sessionEntityId, sessionIds),
				publiclyVisible(diaryRelFrom.visibility),
				publiclyVisible(diaryRelTo.visibility),
				shown
			)
		);

	const revelationsBySession = new Map<string, DiaryRevelation[]>();
	const noteChild = (sessionId: string | null, at: Date | null, entry: DiaryRevelation) => {
		if (!sessionId || !at) return;
		const list = revelationsBySession.get(sessionId) ?? [];
		list.push(entry);
		revelationsBySession.set(sessionId, list);
	};
	for (const row of entityChildRows) {
		if (!row.confirmedAt) continue;
		noteChild(row.sessionId, row.confirmedAt, {
			id: row.id,
			kind: 'entity',
			confirmedAt: row.confirmedAt,
			label: row.name,
			entity: { id: row.entityId, slug: row.slug, name: row.name }
		});
	}
	for (const row of factChildRows) {
		if (!row.confirmedAt || !sentenceOf(row.fact)) continue;
		noteChild(row.sessionId, row.confirmedAt, {
			id: row.id,
			kind: 'fact',
			confirmedAt: row.confirmedAt,
			label: String(row.fact.value!.value),
			predicateKey: row.fact.predicateKey,
			predicateLabel: ((locale && row.fact.translations[locale]) || row.fact).label,
			read: row.fact.sourceKind === 'reading',
			entity: { id: row.entityId, slug: row.slug, name: row.name }
		});
	}
	for (const row of relationChildRows) {
		const { edge } = row;
		if (!row.confirmedAt || sentenceOf(edge) === false) continue;
		const worded = (locale === undefined ? undefined : edge.translations[locale]) ?? edge;
		noteChild(row.sessionId, row.confirmedAt, {
			id: row.id,
			kind: 'relation',
			confirmedAt: row.confirmedAt,
			relationKey: edge.predicateKey,
			relationLabel: worded.label,
			read: edge.sourceKind === 'reading',
			from: {
				id: edge.subjectEntityId,
				slug: row.fromSlug,
				name: row.fromName ?? edge.subjectName,
				status: row.fromDiscovered && row.fromName !== null ? 'full' : 'gap'
			},
			to: {
				id: edge.objectEntityId!,
				slug: row.toSlug,
				name: row.toName ?? edge.objectName!,
				status: row.toDiscovered && row.toName !== null ? 'full' : 'gap'
			}
		});
	}

	for (const list of revelationsBySession.values()) {
		list.sort((a, b) => a.confirmedAt.getTime() - b.confirmedAt.getTime());
	}
	return revelationsBySession;
}

/** A discovery as a player's page links it. */
function addressed(
	found: DiaryRevelation,
	address: (shownName: string, entityId: string) => string
): DiaryRevelation {
	const at = <T extends DiaryEntryRef>(ref: T): T => ({
		...ref,
		slug: address(ref.name, ref.id)
	});
	return found.kind === 'relation'
		? { ...found, from: at(found.from), to: at(found.to) }
		: { ...found, entity: at(found.entity) };
}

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

	// The kind as revealed: a session is one the players were told of as a session.
	const sessions = await db
		.select({ id: entity.id, slug: entity.slug })
		.from(revealedEntry)
		.innerJoin(entity, eq(entity.id, revealedEntry.entityId))
		.where(
			and(
				eq(revealedEntry.universeId, universeId),
				eq(revealedEntry.rootKindKey, 'session'),
				publiclyVisible(entity.visibility)
			)
		);
	if (sessions.length === 0) return [];
	const sessionIds = sessions.map((row) => row.id);
	const copies = new Map(
		(
			await db
				.select(entryCopy)
				.from(revealedEntry)
				.where(and(inArray(revealedEntry.entityId, sessionIds), not(revealedEntry.secretsPending)))
		).map((row) => [row.entityId, row])
	);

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

	// What the session was called when the first thing was revealed in it, for one whose own
	// entry never was.
	const seenNames = new Map(
		(
			await db
				.selectDistinctOn([revelation.sessionEntityId], {
					sessionId: revelation.sessionEntityId,
					name: revelation.sessionName
				})
				.from(revelation)
				.where(
					and(
						inArray(revelation.sessionEntityId, sessionIds),
						isNotNull(revelation.confirmedAt),
						isNotNull(revelation.sessionName)
					)
				)
				.orderBy(revelation.sessionEntityId, asc(revelation.confirmedAt))
		).map((row) => [row.sessionId, row.name])
	);

	const imageIds = [...copies.values()].flatMap((copy) => copy.imageIds);
	const imageRows = imageIds.length
		? await db
				.select({ id: mediaAsset.id, kind: mediaAsset.kind, entityId: mediaAsset.entityId })
				.from(mediaAsset)
				.where(and(inArray(mediaAsset.id, imageIds), eq(mediaAsset.gmOnly, false)))
				.orderBy(asc(mediaAsset.createdAt), asc(mediaAsset.id))
		: [];

	const discovered = await sessionDiscoveries(db, universeId, sessionIds, locale);
	// Every session's links are looked up at once: one read, not one per session.
	const links = new Map([...copies].map(([id, copy]) => [id, shownLinks(copy)]));
	const slugs = await visibleSlugs(db, [...links.values()].flat());
	const addressOf = await playerAddresses(db, universeId);

	const result: PublicDiarySession[] = [];
	for (const row of sessions) {
		const revelations = (discovered.get(row.id) ?? []).map((found) => addressed(found, addressOf));
		const revealedAt = selfRevealedAtBySession.get(row.id) ?? revelations[0]?.confirmedAt;
		if (!revealedAt) continue; // E7: unrevealed, does not appear at all.

		const copy = copies.get(row.id);
		const name = copy?.name ?? seenNames.get(row.id);
		if (!name) continue;
		const images = imageRows
			.filter((image) => image.entityId === row.id)
			.map((image) => ({ id: image.id, kind: image.kind }));
		const cover = images.find((image) => image.id === copy?.coverAssetId && image.kind === 'image');

		result.push({
			id: row.id,
			slug: addressOf(name, row.id),
			name,
			body: copy?.body ?? '',
			mentionTargets: targetsOf(links.get(row.id) ?? [], slugs, addressOf),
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
			/** The predicate's key and its authored words, for `relationWord`. */
			relationKey: string;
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
			relationKey: relationType.key,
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
							relationKey: row.relationKey,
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
	/** Only some of the entry's sentences were revealed. */
	partial: boolean;
}

/** The pictures the players' copy of an entry holds, none before a reveal: one added since
 * waits for the next (LOR-2265). */
export async function revealedImageIds(db: Db, entityId: string): Promise<string[]> {
	const [copy] = await db
		.select({ imageIds: revealedEntry.imageIds })
		.from(revealedEntry)
		.where(eq(revealedEntry.entityId, entityId));
	return copy?.imageIds ?? [];
}

/** Issue #530 (round eighteen, GM half): the one line the GM entry page needs - when this
 * specific entity's own 'entity' revelation was confirmed, and in which session, or
 * `undefined` if it never has been. Same shape as `publicEntityBySlug`'s own inline lookup
 * above (`revealRow`): the first confirmed row, since the unique index on
 * (entity, session) above allows more than one confirmation of the same entity across
 * different sessions. Deliberately its own query rather than a filter
 * over `revelationLogForUniverse`'s full-universe result: that call is a member's own
 * page-load cost already, and this one is one entity's. */
export async function firstEntityRevelation(
	db: Db,
	entityId: string
): Promise<EntityRevelationRow | undefined> {
	const [row] = await db
		.select({
			confirmedAt: revelation.confirmedAt,
			sessionName: revelationLogSession.name,
			partial: sql<boolean>`${revealedEntry.told} is not null`
		})
		.from(revelation)
		.leftJoin(revealedEntry, eq(revealedEntry.entityId, revelation.entityId))
		.leftJoin(revelationLogSession, eq(revelationLogSession.id, revelation.sessionEntityId))
		.where(
			and(
				eq(revelation.entityId, entityId),
				eq(revelation.kind, 'entity'),
				isNotNull(revelation.confirmedAt)
			)
		)
		.orderBy(asc(revelation.confirmedAt))
		.limit(1);

	return row?.confirmedAt
		? { confirmedAt: row.confirmedAt, sessionName: row.sessionName, partial: row.partial }
		: undefined;
}

// -----------------------------------------------------------------------------------------
// Read: everything the players know, for the wiki's lists and search (LOR-2273)
// -----------------------------------------------------------------------------------------

/** One entry the players know, as far as they know it. */
export interface KnownEntryRow {
	id: string;
	slug: string;
	/** As they last read it, never the live one. */
	name: string;
	/** `full` for an entry they have discovered, `gap` for one whose name they have only heard. */
	status: 'full' | 'gap';
	/** The shipped kind it renders as, and a universe's own kind's word (null for a shipped one
	 * and for a gap). */
	kind: ShippedEntityKind;
	kindLabel: string | null;
	/** When the words they have of it were last revealed. */
	at: Date;
	/** The revealed markdown, fences included like `PublicFullEntity.body`; empty for a gap. */
	body: string;
	/** The revealed cover, null unless the caller's picture gate may still drop it. */
	coverImageId: string | null;
	/** The revealed facts about it, none for a gap. */
	facts: string[];
}

/** A revealed link between two entries the players know. */
export interface KnownLinkRow {
	from: string;
	to: string;
	key: string;
	label: string;
	read: boolean;
}

/**
 * Every entry the players know, sessions left out (their diary holds those), and the links they
 * know between them. Built from the copies and the names they have read, under the same filters as
 * `publicEntityBySlug`, so nothing here, not even a count, depends on what they were never shown.
 */
export async function playersKnowledge(
	db: Db,
	universeId: string,
	locale?: string
): Promise<{ entries: KnownEntryRow[]; links: KnownLinkRow[] }> {
	const discovered = await db
		.select({ id: entity.id, copy: entryCopy })
		.from(revealedEntry)
		.innerJoin(entity, eq(entity.id, revealedEntry.entityId))
		.where(
			and(
				eq(revealedEntry.universeId, universeId),
				not(revealedEntry.secretsPending),
				ne(revealedEntry.rootKindKey, 'session'),
				publiclyVisible(entity.visibility),
				entityRevealedExists(entity.id)
			)
		);
	const addressOf = await playerAddresses(db, universeId);
	const entries = new Map<string, KnownEntryRow>(
		discovered.map(({ id, copy }) => [
			id,
			{
				id,
				slug: addressOf(copy.name, id),
				name: copy.name,
				status: 'full',
				kind: copy.rootKindKey as ShippedEntityKind,
				kindLabel: (locale && copy.kindTranslations[locale]) || copy.kindLabel,
				at: copy.revealedAt,
				body: copy.body,
				coverImageId:
					copy.coverAssetId && copy.imageIds.includes(copy.coverAssetId) ? copy.coverAssetId : null,
				facts: []
			}
		])
	);

	const seen = await namesPlayersHaveSeen(db, universeId);
	const heard = [...seen].filter(([id, entry]) => !entries.has(id) && entry.type !== 'session');
	if (heard.length > 0) {
		// A name written in a revealed text can be of an entry the GM has since kept to himself.
		const rows = await db
			.select({ id: entity.id })
			.from(entity)
			.where(
				and(
					eq(entity.universeId, universeId),
					inArray(
						entity.id,
						heard.map(([id]) => id)
					),
					publiclyVisible(entity.visibility)
				)
			);
		const open = new Set(rows.map((row) => row.id));
		for (const [id, entry] of heard) {
			if (!open.has(id)) continue;
			entries.set(id, {
				id,
				slug: addressOf(entry.name, id),
				name: entry.name,
				status: 'gap',
				kind: entry.type as ShippedEntityKind,
				kindLabel: null,
				at: entry.at,
				body: '',
				coverImageId: null,
				facts: []
			});
		}
	}

	const claims = await db
		.select({ ...claimCopy, toldInASession })
		.from(revealedClaim)
		.leftJoin(claimSourceEntity, eq(claimSourceEntity.id, revealedClaim.sourceEntityId))
		.where(and(eq(revealedClaim.universeId, universeId), await claimsShown(db, universeId)))
		.orderBy(asc(revealedClaim.spanStart), asc(revealedClaim.claimId));
	const links = new Map<string, KnownLinkRow>();
	for (const claimRow of claims) {
		const subject = entries.get(claimRow.subjectEntityId);
		if (!subject) continue;
		if (claimRow.objectEntityId === null) {
			// Guardrail 3: a fact is shown with the sentence it came from or not at all.
			if (subject.status === 'full' && claimRow.value !== null && sentenceOf(claimRow)) {
				subject.facts.push(String(claimRow.value.value));
			}
			continue;
		}
		const object = entries.get(claimRow.objectEntityId);
		if (!object || sentenceOf(claimRow) === false) continue;
		// Only a link a page shows: an entry's, once one end is discovered, or a diary's.
		if (subject.status !== 'full' && object.status !== 'full' && !claimRow.toldInASession) continue;
		const worded = (locale === undefined ? undefined : claimRow.translations[locale]) ?? claimRow;
		links.set(`${subject.id}|${claimRow.predicateKey}|${claimRow.objectEntityId}`, {
			from: subject.id,
			to: claimRow.objectEntityId,
			key: claimRow.predicateKey,
			label: worded.label,
			read: claimRow.sourceKind === 'reading'
		});
	}

	return { entries: [...entries.values()], links: [...links.values()] };
}
