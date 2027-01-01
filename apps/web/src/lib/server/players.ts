/**
 * The one seam between `@canonry/db`'s revelation-filtered reads and #83's `/p/**` routes.
 * `+page.server.ts` files stay thin wrappers over the two functions below, which is what
 * lets #85's leak test call exactly what a page's `load` calls - same function, same
 * return shape - rather than re-deriving it against a duplicated query.
 *
 * `stripSecretsForPlayers` (decision E6) runs here, once, on the way out of
 * `publicEntityBySlug`'s raw markdown, which is the copy taken at the last reveal (LOR-1583):
 * this is the only place in the request path a secret or GM-note fence is ever removed from an
 * entry's prose for a player. It comes from `@canonry/lang`, which since #306 owns the single
 * definition of what those fences hide, so the quoted evidence withheld one layer down and the
 * prose stripped here can never disagree about where a secret starts.
 */
import {
	entryAt,
	isPubliclyVisible,
	playerAddresses,
	playersKnowledge,
	publicEntityBySlug,
	publicMediaAssetIds,
	publicSessionDiary,
	universeForExport,
	type Db,
	type DiaryRevelation,
	type PublicFactRow,
	type PublicFullEntity,
	type PublicGapEntity,
	type PublicMentionTarget
} from '@canonry/db';
import type { EntityVisibility, ShippedEntityKind } from '@canonry/db/schema';
import {
	detectLanguage,
	addressKey,
	mentionKey,
	mentionNames,
	stripSecretsForPlayers,
	type Locale,
	type MentionTarget
} from '@canonry/lang';
import type { EntryNameRow } from '#lib/entry-names.ts';
import { messages } from '#lib/i18n/index.ts';
import { matchImageToken } from '#lib/markdown.ts';

export interface PublicUniverse {
	id: string;
	name: string;
	slug: string;
}

/** #83's `/p/<slug>` route: the one link a GM shares outside the product, so it cannot
 * mean different things to different readers. Delegates to `universeForExport`, whose
 * doc comment has the reasoning - `universe.slug` is globally unique (decision J1, issue
 * #153), so this is unambiguous with no owner filter needed. */
export async function loadPublicUniverse(
	db: Db,
	universeSlug: string
): Promise<PublicUniverse | undefined> {
	return universeForExport(db, universeSlug);
}

/** #530's index page, decision "W2 = A the campaign diary" (round eighteen): the sessions
 * the party has actually met, newest first, each carrying its own player-visible prose.
 * `publicSessionDiary` already applies guardrail 6 to *who* qualifies and to *which*
 * revelations under a qualifying session are safe to name; the one thing left for this
 * seam - the same seam `loadPublicEntity` below already owns for a single entry - is the
 * two things that only ever happen at the point a body leaves the database: stripping
 * `:::secret`/`:::gmnote` fences (a session's body is canon prose exactly like an entry's,
 * so it gets the identical filter, not a second one) and rewriting an in-body image
 * reference to its public URL. */
export interface PlayerDiarySession {
	id: string;
	slug: string;
	name: string;
	body: string;
	language: Locale | null;
	revealedAt: Date;
	images: PublicFullEntity['images'];
	coverImageId: string | null;
	revelations: DiaryRevelation[];
}

export interface PlayerDiaryData {
	sessions: PlayerDiarySession[];
	mentionTargets: PublicMentionTarget[];
}

export async function loadPlayerDiary(
	db: Db,
	universeId: string,
	universeSlug: string,
	locale?: Locale
): Promise<PlayerDiaryData> {
	const rawSessions = await publicSessionDiary(db, universeId, { locale });
	// One list for the page; a name two recaps wrote for different entries resolves to the
	// newer session's, which comes first.
	const mentionTargets = new Map<string, PublicMentionTarget>();
	for (const session of rawSessions) {
		for (const target of session.mentionTargets) {
			if (!mentionTargets.has(target.name)) mentionTargets.set(target.name, target);
		}
	}

	const sessions = await Promise.all(
		rawSessions.map(async (session) => {
			const strippedBody = stripSecretsForPlayers(session.body);
			const body = await resolvePublicBodyImages(db, universeId, universeSlug, strippedBody);
			return {
				id: session.id,
				slug: session.slug,
				name: session.name,
				body,
				language: detectLanguage(body),
				revealedAt: session.revealedAt,
				images: session.images,
				coverImageId: session.coverImageId,
				revelations: session.revelations
			};
		})
	);

	return { sessions, mentionTargets: [...mentionTargets.values()] };
}

export type { PublicMentionTarget };

export interface CastMember {
	slug: string;
	name: string;
	kind: ShippedEntityKind;
}

/** Who and what came up in each session of the diary, by the session's id: the entries something
 * was learned about and those its recap names, each as the players know it. `outside` is every
 * entry they have discovered that came up in none, so what was revealed with no session is on the
 * front page too. */
export async function loadPlayerNights(
	db: Db,
	universeId: string,
	sessions: readonly PlayerDiarySession[],
	mentionTargets: readonly PublicMentionTarget[]
): Promise<{ cast: Record<string, CastMember[]>; outside: CastMember[] }> {
	const { entries } = await playersKnowledge(db, universeId);
	// By what their addresses carry of the id, which a link written under another name shares.
	const known = new Map(
		entries.map(({ slug, name, kind }) => [addressKey(slug)!, { slug, name, kind }])
	);
	const named = new Map(
		mentionTargets.map((target) => [mentionKey(target.name), addressKey(target.slug)!])
	);
	const came = new Set<string>();
	const cast = Object.fromEntries(
		sessions.map((session) => {
			const ids = new Set([
				...mentionNames(session.body).flatMap((name) => named.get(mentionKey(name)) ?? []),
				...session.revelations.flatMap((revelation) =>
					(revelation.kind === 'relation'
						? [revelation.from, revelation.to]
						: [revelation.entity]
					).map((ref) => addressKey(ref.slug)!)
				)
			]);
			for (const id of ids) came.add(id);
			return [session.id, [...ids].flatMap((id) => known.get(id) ?? [])];
		})
	);
	const outside = entries
		.filter((entry) => entry.status === 'full' && !came.has(addressKey(entry.slug)!))
		.map(({ slug, name, kind }) => ({ slug, name, kind }))
		.sort((a, b) => a.name.localeCompare(b.name));
	return { cast, outside };
}

/** #220: the editor already fetches every entity in the universe to resolve `[[Name]]`
 * mentions against (#105/#15), so it costs nothing to carry `visibility` along too. Its
 * preview of an unsaved draft needs the list a reveal would link against - this filters the
 * one already-fetched list down to that, with `isPubliclyVisible` (the predicate the players'
 * queries are built from) deciding, not a second copy of the `gm_only` rule. Runs here, server-side, in the
 * same `load` that already ran the one query: no second round trip, and this module (under
 * `#lib/server/`) never ships to the client, so `@canonry/db`'s runtime - the `postgres`
 * driver included - never has to either. */
export interface GmMentionTarget extends PublicMentionTarget {
	visibility: EntityVisibility;
	/** Whether the players have discovered the entry (a confirmed revelation exists). */
	revealed: boolean;
}

/** The mention targets out of the GM's list that a reveal would link: an undiscovered entry by
 * its name (E7) and not by its aliases (LOR-1232, B55). */
export function publicMentionTargetsFrom(targets: GmMentionTarget[]): PublicMentionTarget[] {
	return targets
		.filter((target) => isPubliclyVisible(target.visibility))
		.map(({ name, slug, aliases, revealed }) => ({
			name,
			slug,
			aliases: revealed ? aliases : []
		}));
}

/** The targets `names` could mean, in the list's order: every entry going by one of them, so each
 * resolves as it would against the whole list. The entry page sends these rather than the world's
 * every name (LOR-1994). */
export function targetsNamed<T extends MentionTarget>(
	targets: readonly T[],
	names: readonly string[]
): T[] {
	const keys = new Set(names.map(mentionKey));
	return targets.filter(
		(target) =>
			keys.has(mentionKey(target.name)) ||
			target.aliases.some((alias) => keys.has(mentionKey(alias.text)))
	);
}

/** The whole list as `names` sends it. */
export function entryNameRows(
	targets: readonly GmMentionTarget[],
	/** The kind's token a mention of each is drawn with in the editor. */
	kinds: ReadonlyMap<string, ShippedEntityKind> = new Map()
): EntryNameRow[] {
	return targets.map(({ name, slug, aliases }) => [name, slug, aliases, kinds.get(slug)]);
}

/**
 * #127: the `lang` attribute a revealed entry's prose carries, so a screen reader
 * pronounces it in the right language. Detected fresh from the *player-visible* body on
 * every request, deliberately never read off `entity.language` (packages/db/src/schema
 * /entity.ts): that column may have been written from the raw source, secret and GM-note
 * fences included, and reusing it here would let a hidden block's language leak through
 * the one attribute this route exposes about content the filter was supposed to hide.
 * `detectLanguage` is the same conservative heuristic that column itself is written with
 * (@canonry/lang, SPEC.md §17) - short or genuinely mixed text answers null here exactly
 * like it does at save time, and null means "no attribute", inheriting the page's own
 * chrome language rather than guessing. A `gap` entity never reaches this at all: it has
 * no body to detect from, and guessing one from nothing would itself be a leak of whether
 * undiscovered content exists in some particular language.
 */
export type PublicEntityView =
	| (Omit<PublicFullEntity, 'mentionTargets' | 'facts'> & {
			facts: Pick<PublicFactRow, 'id' | 'statement'>[];
			language: Locale | null;
	  })
	| PublicGapEntity;

export interface PublicEntityPageData {
	entity: PublicEntityView;
	mentionTargets: PublicMentionTarget[];
}

/**
 * #254: an entry body may carry a GM-authored image reference, contract #1's
 * `![alt](/w/<universeSlug>/e/<entrySlug>/media/<assetId>)` - the GM surface's own URL,
 * which sits behind universe membership and a signed-out player's browser can never
 * load. Rewrites every such reference to the public route, `/p/<universeSlug>/media
 * /<assetId>`, but only for an asset `publicMediaAssetById` actually clears - the same
 * double gate a direct request to that route applies. Anything that does not clear it is
 * removed from the body outright, alt text included: an unpublished picture referenced
 * from a published body degrades to nothing, never a broken `<img>` and never a leaked
 * filename hinting at what a player has not been shown (guardrail 6).
 */
interface BodyImageToken {
	start: number;
	end: number;
	assetId: string;
	widthPercent: number | null;
}

/** Issue #385: rewritten to share `matchImageToken` with `markdown.ts`'s own render
 * rule and `imageUrlsIn` (the delete route's in-body check) instead of a second,
 * looser regex - the old one captured up to the closing `)`, which happily swallowed
 * R9's `=NN%` width suffix (#384) into the "asset id" and sent a malformed uuid
 * straight into `publicMediaAssetById`. One grammar, so a body a GM can save is a
 * body this route can always parse. */
function bodyImageTokens(body: string): BodyImageToken[] {
	const tokens: BodyImageToken[] = [];
	for (let i = 0; i < body.length; i++) {
		if (body.charCodeAt(i) !== 0x21 /* ! */) continue;
		const matched = matchImageToken(body, i);
		if (!matched) continue;
		const assetId = matched.url.split('/').pop();
		if (assetId)
			tokens.push({ start: i, end: matched.end, assetId, widthPercent: matched.widthPercent });
	}
	return tokens;
}

async function resolvePublicBodyImages(
	db: Db,
	universeId: string,
	universeSlug: string,
	body: string
): Promise<string> {
	const tokens = bodyImageTokens(body);
	if (tokens.length === 0) return body;

	const visible = await publicMediaAssetIds(db, universeId, [
		...new Set(tokens.map((token) => token.assetId))
	]);

	let result = '';
	let cursor = 0;
	for (const token of tokens) {
		result += body.slice(cursor, token.start);
		if (visible.has(token.assetId)) {
			const suffix = token.widthPercent ? ` =${token.widthPercent}%` : '';
			result += `![](/p/${universeSlug}/media/${token.assetId}${suffix})`;
		}
		cursor = token.end;
	}
	result += body.slice(cursor);
	return result;
}

export interface PlayersKind {
	typeLabel: string;
	coverKind: ShippedEntityKind;
}

export interface PublicEntryPage extends PublicEntityPageData {
	/** The entry's player address, which the route sends any other spelling to. */
	address: string;
	/** The entry's kind in the reader's language, and the shipped kind it renders as. */
	kind: PlayersKind;
	/** The sessions of their diary in which it came up, newest first. */
	sessions: { slug: string; name: string }[];
}

/** A kind's word as it heads a page or a row. */
export function capitalised(word: string, locale: Locale): string {
	return word.charAt(0).toLocaleUpperCase(locale) + word.slice(1);
}

/** The word for the kind of an entry on the players' wiki and the shipped kind it renders as,
 * both as revealed: no players' page reads the live catalogue (LOR-1583), and sending one the
 * whole catalogue would name kinds no published entry uses (LOR-1230). A gap is only ever a
 * shipped kind. */
export function playersKind(entity: PublicEntityView, locale: Locale): PlayersKind {
	const words = messages(locale).proposals.diffCard.entityTypeLabel;
	const coverKind = entity.status === 'full' ? entity.rootKind : (entity.type as ShippedEntityKind);
	return {
		typeLabel: capitalised(
			(entity.status === 'full' && entity.kindLabel) || words(coverKind),
			locale
		),
		coverKind
	};
}

/** An entry as `/p/<universe>/<entry>` shows it. The route's `load` and the GM's "Players view"
 * of the entry both call this and draw it with `PublicEntryView.svelte`, so the preview is the
 * page itself (LOR-1581). */
export async function loadPublicEntryPage(
	db: Db,
	universeId: string,
	universeSlug: string,
	entitySlug: string,
	locale: Locale
): Promise<PublicEntryPage | undefined> {
	const result = await loadPublicEntity(db, universeId, universeSlug, entitySlug, locale);
	if (!result) return undefined;
	const { entity } = result;
	const { id } = (await entryAt(db, universeId, entitySlug))!;
	const address = (await playerAddresses(db, universeId))(entity.name, id);
	return {
		...result,
		address,
		kind: playersKind(entity, locale),
		sessions: await sessionsNaming(db, universeId, id, address, locale)
	};
}

/** The sessions of the diary where something of the entry was learned, or whose recap names it. */
async function sessionsNaming(
	db: Db,
	universeId: string,
	entryId: string,
	entryAddress: string,
	locale: Locale
): Promise<{ slug: string; name: string }[]> {
	const names = (address: string) => addressKey(address) === addressKey(entryAddress);
	const sessions = await publicSessionDiary(db, universeId, { locale });
	return sessions
		.filter(
			(session) =>
				session.id !== entryId &&
				(session.mentionTargets.some((target) => names(target.slug)) ||
					session.revelations.some((revelation) =>
						revelation.kind === 'relation'
							? revelation.from.id === entryId || revelation.to.id === entryId
							: revelation.entity.id === entryId
					))
		)
		.map(({ slug, name }) => ({ slug, name }));
}

/** #83's detail page and #85's leak test both call this. `entity.body` on the returned
 * value, when `entity.status === 'full'`, has already been through
 * `stripSecretsForPlayers` - a secret or GM-note block is not merely styled invisible, its
 * text is not in this object at all, which is what a `JSON.stringify` of the return value
 * (exactly what SvelteKit serialises as page data) never contains. `entity.language`
 * alongside it is detected from that same stripped string, for the reason in this file's
 * own doc comment on `PublicEntityView` above. */
export async function loadPublicEntity(
	db: Db,
	universeId: string,
	universeSlug: string,
	entitySlug: string,
	locale?: Locale
): Promise<PublicEntityPageData | undefined> {
	const found = await publicEntityBySlug(db, universeId, entitySlug, locale);
	if (!found) return undefined;

	if (found.status === 'gap') {
		return { entity: found, mentionTargets: [] };
	}

	const { mentionTargets, facts, ...entity } = found;
	const strippedBody = stripSecretsForPlayers(entity.body);
	const body = await resolvePublicBodyImages(db, universeId, universeSlug, strippedBody);
	return {
		entity: {
			...entity,
			// A fact is revealed on its own, so the sentence it was read from is not sent with it: the
			// GM may have left that sentence out (LOR-1601).
			facts: facts.map(({ id, statement }) => ({ id, statement })),
			body,
			language: detectLanguage(body)
		},
		mentionTargets
	};
}
