// LOR-1601, SPEC.md §10: what a GM can reveal of one entry, sentence by sentence, link by link,
// picture by picture and name by name, what they chose, and how much of each revealed entry is
// left to tell.
import { createHash } from 'node:crypto';
import {
	keptHeadings,
	keptSentences,
	mentionKey,
	pointsAt,
	revealParts,
	secretSentences,
	type EntityAlias,
	type RevealHeading,
	type RevealSentence
} from '@canonry/lang';
import { and, asc, eq, inArray, isNotNull, ne, not, or, sql } from 'drizzle-orm';
import type { Db } from '../client.js';
import { claim } from '../schema/claim.js';
import { entity } from '../schema/entity.js';
import { mediaAsset } from '../schema/media.js';
import { revelation, revealedClaim, revealedEntry } from '../schema/players.js';
import { revealClaimLive, revealLiveRow, toRow } from './players.js';
import {
	coverAmong,
	currentClaimVersions,
	currentEntryVersions,
	ensureSessionVersion,
	firstReveal,
	holdText,
	namesHad,
	partOf,
	readableKeys,
	refuseKept,
	replaceCopy,
	asStored,
	sameCopy,
	updateClaimCopies,
	type ClaimVersion
} from './revealed.js';
import { plotMarks } from './plot.js';
import { latestRevealedSession, runningTableSession, sessionsForUniverse } from './sessions.js';
import { entityKind } from '../schema/entity-kind.js';
import { entityKindIsUnder } from './entity-kinds.js';
import { entityRevealedExists, isPubliclyVisible, publiclyVisible } from './visibility.js';

/** A sentence of the entry, and whether players already read it and since which session.
 * `pictures` names the pictures of a sentence that is nothing else: it goes with them, and is not
 * chosen on its own. */
export type RevealOfferPart =
	| (RevealHeading & { known: boolean })
	| (RevealSentence & { known: boolean; since: string | null; pictures: string[] | null });

export interface RevealOfferClaim {
	claimId: string;
	kind: 'fact' | 'relation';
	/** The predicate's key, which end of it the entry is, and its authored word. */
	key: string;
	direction: 'from' | 'to';
	label: string;
	/** The other entry of a relation. */
	otherName: string | null;
	/** The value of a fact. */
	value: string | null;
	known: boolean;
	since: string | null;
}

export interface RevealOffer {
	entity: { id: string; slug: string; name: string };
	/** The name players know it by, when the entry has another now: the new one is given only
	 * when ticked. */
	formerName: string | null;
	/** LOR-2263: the entry's other names, and whether players have been given each: a name changed
	 * in secret stays as another name. */
	nameSeen: boolean;
	otherNames: (EntityAlias & { seen: boolean })[];
	/** The pictures of the entry not kept from players, and whether they have each. */
	pictures: { id: string; known: boolean; cover: boolean }[];
	/** The GM keeps the entry to themselves, so nothing of it can be revealed. */
	kept: boolean;
	revealed: 'none' | 'part' | 'whole';
	parts: RevealOfferPart[];
	claims: RevealOfferClaim[];
	/** LOR-2289: the secret sentences that can be given one at a time: each as players would
	 * read it, and what names it, as the entry reads now, for the press that gives it. */
	secrets: { text: string; asked: string }[];
	/** Sentences players read that the entry no longer says. Revealing more drops them. */
	stale: { key: string; text: string }[];
	/** `kept`: the GM keeps the session, so the players' diary shows nothing of it. */
	sessions: { id: string; name: string; kept: boolean }[];
	/** The session the table is running, or the last one anything was revealed in. */
	sessionId: string | null;
}

/** Names the secret sentences of `body` by where each stands, so a press is held to the text that
 * was shown. */
export function secretNames(body: string): (from: number) => string {
	const text = createHash('sha256').update(body).digest('base64url');
	return (from) => `${from}.${text}`;
}

const askable = (secrets: { text: string; from: number }[], name: (from: number) => string) =>
	secrets.map(({ text, from }) => ({ text, asked: name(from) }));

const PICTURE = /!\[[^\]]*\]\(([^)\s]+)[^)]*\)/g;

/** The pictures of a sentence that is nothing but pictures, or null. */
function picturesOf(text: string): string[] | null {
	if (text.replace(PICTURE, '').trim() !== '') return null;
	const ids = [...text.matchAll(PICTURE)].map((match) => match[1]!.split('/').pop()!);
	return ids.length > 0 ? ids : null;
}

/** The headings of `body` and its sentences that say something in words, fenced ones too. */
const wordParts = (body: string) =>
	revealParts(body).filter(
		(part) => part.kind === 'heading' || part.fence !== null || picturesOf(part.text) === null
	);

/** The entry's copy when players read its text: it has a page, or it is a session whose recap the
 * diary shows. A session the diary only names has none. */
async function readCopy(db: Pick<Db, 'select'>, entityId: string) {
	const [copy] = await db
		.select()
		.from(revealedEntry)
		.where(
			and(
				eq(revealedEntry.entityId, entityId),
				or(
					entityRevealedExists(sql`"revealed_entry"."entity_id"`),
					and(
						ne(revealedEntry.body, ''),
						sql`exists (
							select 1 from ${revelation} r
							where r.confirmed_at is not null and r.session_entity_id = "revealed_entry"."entity_id"
						)`
					)
				)
			)
		);
	return copy;
}

/** The claims a GM can tell about these entries today: active and stated, holding at `at`, with no
 * end and no source they keep to themselves, and a sentence players could be shown. */
async function tellableClaims(
	db: Pick<Db, 'select'>,
	universeId: string,
	entityIds: readonly string[],
	at: number | null
): Promise<ClaimVersion[]> {
	const rows = await db
		.select({ id: claim.id })
		.from(claim)
		.where(
			and(
				eq(claim.universeId, universeId),
				eq(claim.status, 'active'),
				ne(claim.sourceKind, 'derived'),
				or(
					inArray(claim.subjectEntityId, [...entityIds]),
					inArray(claim.objectEntityId, [...entityIds])
				)
			)
		)
		.orderBy(asc(claim.createdAt), asc(claim.id));
	const versions = await currentClaimVersions(
		db,
		rows.map((row) => row.id)
	);
	const found = rows.flatMap(({ id }) => {
		const version = versions.get(id);
		return version === undefined || version === 'hidden' ? [] : [version];
	});
	const named = [
		...new Set(
			found.flatMap((row) =>
				[row.subjectEntityId, row.objectEntityId, row.sourceEntityId].filter((id) => id !== null)
			)
		)
	];
	const kept = new Set(
		named.length
			? (
					await db
						.select({ id: entity.id })
						.from(entity)
						.where(and(inArray(entity.id, named), not(publiclyVisible(entity.visibility))))
				).map((row) => row.id)
			: []
	);
	return found.filter(
		(row) =>
			// `/p` shows a fact only with a sentence it was read from, so one without is nothing to tell.
			(row.objectEntityId !== null || row.sourceBody !== null) &&
			(at === null ||
				((row.validFrom === null || row.validFrom <= at) &&
					(row.validTo === null || row.validTo >= at))) &&
			![row.subjectEntityId, row.objectEntityId, row.sourceEntityId].some(
				(id) => id !== null && kept.has(id)
			)
	);
}

/** Who was told what: the first confirmed revelation of each of these claims. */
async function toldClaims(
	db: Pick<Db, 'selectDistinctOn'>,
	claimIds: readonly string[]
): Promise<Map<string, string | null>> {
	if (claimIds.length === 0) return new Map();
	const rows = await db
		.selectDistinctOn([revelation.claimId], {
			claimId: revelation.claimId,
			sessionName: revelation.sessionName
		})
		.from(revelation)
		.where(and(inArray(revelation.claimId, [...claimIds]), isNotNull(revelation.confirmedAt)))
		.orderBy(revelation.claimId, asc(revelation.confirmedAt));
	return new Map(rows.map((row) => [row.claimId!, row.sessionName]));
}

/** Everything the GM can choose from for one entry, or undefined when the universe has no such
 * entry. */
export async function revealOffer(
	db: Db,
	universeId: string,
	entityId: string,
	locale?: string
): Promise<RevealOffer | undefined> {
	const [row] = await db
		.select({
			id: entity.id,
			slug: entity.slug,
			name: entity.name,
			aliases: entity.aliases,
			body: entity.body,
			visibility: entity.visibility,
			coverAssetId: entity.coverAssetId
		})
		.from(entity)
		.where(and(eq(entity.universeId, universeId), eq(entity.id, entityId)));
	if (!row) return undefined;

	const sessions = await sessionsForUniverse(db, universeId);
	const keptSessions = new Set(
		(
			await db
				.select({ id: entity.id })
				.from(entity)
				.where(
					and(
						inArray(
							entity.id,
							sessions.map((s) => s.id)
						),
						not(publiclyVisible(entity.visibility))
					)
				)
		).map((s) => s.id)
	);
	const running =
		(await runningTableSession(db, universeId)) ?? (await latestRevealedSession(db, universeId));
	const session = sessions.find((s) => s.ordinal === running) ?? sessions.at(-1);

	const copy = await readCopy(db, entityId);
	// A session the diary only names has been given its name and nothing else.
	const named =
		copy ?? (await db.select().from(revealedEntry).where(eq(revealedEntry.entityId, entityId)))[0];
	const given = namesHad(named);
	const read = copy ? keptSentences(row.body, new Set(), copy.body) : new Set<number>();
	const titles = copy ? keptHeadings(row.body, new Set(), copy.body) : new Set<number>();
	const first = copy ? await firstReveal(db, entityId) : undefined;
	const sessionNames = new Map(sessions.map((s) => [s.id, s.name]));
	const since = (key: string): string | null => {
		const id = copy?.told?.[key];
		return (id ? sessionNames.get(id) : first?.sessionName) ?? null;
	};
	const parts: RevealOfferPart[] = revealParts(row.body).map((part, at) => {
		if (part.kind === 'heading') return { ...part, known: titles.has(at) };
		const known = read.has(at);
		return {
			...part,
			known,
			since: known ? since(part.key) : null,
			pictures: part.fence === null ? picturesOf(part.text) : null
		};
	});

	const kept = !isPubliclyVisible(row.visibility);
	const tellable = kept
		? []
		: await tellableClaims(db, universeId, [entityId], session?.ordinal ?? null);
	// What they were told and could not be told again now, an ended link say, is still theirs.
	const held = kept
		? []
		: (
				await db
					.select()
					.from(revealedClaim)
					.where(
						and(
							eq(revealedClaim.universeId, universeId),
							or(
								eq(revealedClaim.subjectEntityId, entityId),
								eq(revealedClaim.objectEntityId, entityId)
							)
						)
					)
					.orderBy(asc(revealedClaim.revealedAt), asc(revealedClaim.claimId))
			).filter((copied) => !copied.kept && !tellable.some((c) => c.claimId === copied.claimId));
	const told = await toldClaims(
		db,
		[...tellable, ...held].map((c) => c.claimId)
	);
	const claims = [...tellable, ...held].flatMap((version): RevealOfferClaim[] => {
		const direction = version.subjectEntityId === entityId ? 'from' : 'to';
		// A value is a fact of its subject alone.
		if (version.objectEntityId === null && direction === 'to') return [];
		const worded = (locale === undefined ? undefined : version.translations[locale]) ?? version;
		const relation = version.objectEntityId !== null;
		return [
			{
				claimId: version.claimId,
				kind: relation ? 'relation' : 'fact',
				key: version.predicateKey,
				direction,
				label: direction === 'from' ? worded.label : worded.inverseLabel,
				otherName: relation
					? direction === 'from'
						? version.objectName
						: version.subjectName
					: null,
				value: relation ? null : String(version.value!.value),
				known: told.has(version.claimId),
				since: told.get(version.claimId) ?? null
			}
		];
	});

	const pictures = kept
		? []
		: (
				await db
					.select({ id: mediaAsset.id })
					.from(mediaAsset)
					.where(
						and(
							eq(mediaAsset.entityId, entityId),
							eq(mediaAsset.gmOnly, false),
							eq(mediaAsset.kind, 'image')
						)
					)
					.orderBy(asc(mediaAsset.createdAt), asc(mediaAsset.id))
			).map(({ id }) => ({
				id,
				known: copy?.imageIds.includes(id) ?? false,
				cover: row.coverAssetId === id
			}));

	const live = new Set(readableKeys(row.body));
	const stale = copy
		? revealParts(copy.body).flatMap((part) =>
				part.kind === 'sentence' && part.fence === null && !live.has(part.key)
					? [{ key: part.key, text: part.text }]
					: []
			)
		: [];

	return {
		entity: { id: row.id, slug: row.slug, name: row.name },
		formerName: named && named.name !== row.name ? named.name : null,
		nameSeen: given.has(mentionKey(row.name)),
		otherNames: row.aliases.map((alias) => ({ ...alias, seen: given.has(mentionKey(alias.text)) })),
		pictures,
		kept,
		revealed: !copy ? 'none' : copy.told === null ? 'whole' : 'part',
		secrets: kept ? [] : askable(secretSentences(row.body), secretNames(row.body)),
		parts,
		claims,
		stale,
		sessions: sessions.map(({ id, name }) => ({ id, name, kept: keptSessions.has(id) })),
		sessionId: session?.id ?? null
	};
}

/** The sentences in words players do not have and could be given. */
const newSentences = (offer: RevealOffer) =>
	offer.parts.flatMap((part) =>
		part.kind === 'sentence' && part.fence === null && part.pictures === null && !part.known
			? [part]
			: []
	);

const newHeadings = (offer: RevealOffer) => [
	...new Set(
		offer.parts.flatMap((part) => (part.kind === 'heading' && !part.known ? [part.key] : []))
	)
];

/** What brings an entry revealed whole up to what it says now: the sentences and titles written
 * since. A name or a picture they never had, and a sentence that may give the plot away
 * (`plot`), are ticked by the GM alone. */
export function newText(
	offer: RevealOffer,
	plot: readonly string[] = []
): { sentences: string[]; headings: string[] } {
	if (offer.revealed !== 'whole') return { sentences: [], headings: [] };
	return {
		sentences: [
			...new Set(
				newSentences(offer).flatMap((part) => (pointsAt(part.text, plot) ? [] : [part.key]))
			)
		],
		headings: newHeadings(offer)
	};
}

/** What a tap at the table offers of an entry: the sentences in words players lack, those that
 * may give the plot away apart, and the pictures and other names they lack. Of an entry they
 * know whole it offers nothing: a tap never publishes an edit (B160). `asked` names exactly
 * what could go, so a press can be held to the question the GM was shown. */
export async function tapOffer(db: Db, universeId: string, entityId: string) {
	const offer = await revealOffer(db, universeId, entityId);
	if (!offer) return undefined;
	const more = offer.revealed !== 'whole';
	const marks = (await plotMarks(db, universeId, [entityId], { atTable: true })).get(entityId);
	const sentences = new Map(
		(more ? newSentences(offer) : []).map((part) => [part.key, pointsAt(part.text, marks ?? [])])
	);
	const goes = {
		headings: more ? newHeadings(offer) : [],
		sentences: [...sentences].flatMap(([key, marked]) => (marked ? [] : [key])),
		marked: [...sentences].flatMap(([key, marked]) => (marked ? [key] : [])),
		pictures: more
			? offer.pictures.filter((picture) => !picture.known).map((picture) => picture.id)
			: []
	};
	return {
		offer,
		...goes,
		names: more ? offer.otherNames.filter((alias) => !alias.seen).length : 0,
		asked: createHash('sha256')
			.update(JSON.stringify([offer.revealed === 'none', goes]))
			.digest('base64url')
	};
}

/** A tap at the table: every sentence and title players lack, its pictures and what may give the
 * plot away only when the GM ticked them, and no name they never had. `'changed'`, with nothing
 * written, when what could go is no longer what the GM was asked about (`asked`). */
export async function revealTapped(
	db: Db,
	input: {
		universeId: string;
		entityId: string;
		sessionEntityId: string;
		confirmedBy: string;
		pictures: boolean;
		marked: boolean;
		asked: string;
	}
): Promise<RevealChosenOutcome> {
	const { pictures, marked, asked, ...target } = input;
	const tap = await tapOffer(db, input.universeId, input.entityId);
	if (tap?.asked !== asked) return 'changed';
	return revealChosen(db, { ...target, ...tapChoice(tap, { pictures, marked }) });
}

/** What a tap ticks of its offer: every sentence and title players lack, its pictures and what may
 * give the plot away only when the GM ticked them, and no name they never had. */
export function tapChoice(
	tap: NonNullable<Awaited<ReturnType<typeof tapOffer>>>,
	ticked: { pictures: boolean; marked: boolean }
) {
	return {
		sentences: ticked.marked ? [...tap.sentences, ...tap.marked] : tap.sentences,
		headings: tap.headings,
		claimIds: [] as string[],
		imageIds: ticked.pictures ? tap.pictures : [],
		// A page with nothing else on it is still the entry.
		title: tap.offer.revealed === 'none'
	};
}

export interface RevealChosenInput {
	universeId: string;
	entityId: string;
	sessionEntityId: string | null;
	/** `revealParts` keys of sentences outside every fence. */
	sentences: string[];
	/** `revealParts` keys of headings: players get one only when it is named here. */
	headings: string[];
	claimIds: string[];
	/** Pictures of the entry to give. */
	imageIds?: string[];
	/** Other names of the entry to give. */
	names?: string[];
	/** Give them the entry under the name it has now: a page with nothing else on it for one they
	 * have none of. */
	title?: boolean;
	/** Also bring what they were told up to what it says now: the copy's text and kind, and the
	 * links and facts. */
	update?: boolean;
	confirmedBy?: string | null;
}

/** `'changed'` when something chosen is no longer on offer, and nothing is written. `'nothing'`
 * when players already had all of it. */
export type RevealChosenOutcome = 'revealed' | 'changed' | 'nothing';

/** Reveals what the GM chose, and nothing else of what players do not have: no sentence, picture
 * or name left unticked goes with it. The entry gets a page when a sentence, a heading, a picture
 * or its name is chosen. Its copy holds those and what players already have that the entry still
 * has. */
export async function revealChosen(db: Db, input: RevealChosenInput): Promise<RevealChosenOutcome> {
	const { universeId, entityId, sessionEntityId, update = false } = input;
	return db.transaction(async (tx) => {
		await holdText(tx, sessionEntityId ? [entityId, sessionEntityId] : [entityId]);
		await refuseKept(tx, [entityId]);
		const offer = await revealOffer(tx as unknown as Db, universeId, entityId);
		if (!offer) return 'changed';
		if (sessionEntityId && !offer.sessions.some((s) => s.id === sessionEntityId)) return 'changed';

		// A sentence written twice is known only when players have every copy of it.
		const sentences = new Map<string, boolean>();
		for (const part of offer.parts) {
			if (part.kind !== 'sentence' || part.fence !== null) continue;
			sentences.set(part.key, part.known && (sentences.get(part.key) ?? true));
		}
		const headings = new Map<string, boolean>();
		for (const part of offer.parts) {
			if (part.kind !== 'heading') continue;
			headings.set(part.key, part.known && (headings.get(part.key) ?? true));
		}
		const claims = new Map(offer.claims.map((c) => [c.claimId, c.known]));
		const pictures = new Map(offer.pictures.map((picture) => [picture.id, picture.known]));
		const otherNames = new Map(offer.otherNames.map((alias) => [alias.text, alias.seen]));
		if (
			input.sentences.some((key) => !sentences.has(key)) ||
			input.headings.some((key) => !headings.has(key)) ||
			input.claimIds.some((id) => !claims.has(id)) ||
			input.imageIds?.some((id) => !pictures.has(id)) ||
			input.names?.some((text) => !otherNames.has(text))
		) {
			return 'changed';
		}
		const chosen = new Set(input.sentences.filter((key) => !sentences.get(key)));
		const titles = new Set(input.headings.filter((key) => !headings.get(key)));
		const chosenClaims = [...new Set(input.claimIds.filter((id) => !claims.get(id)))];
		const images = new Set(input.imageIds?.filter((id) => !pictures.get(id)));
		const names = new Set(input.names?.filter((text) => !otherNames.get(text)).map(mentionKey));
		const title = input.title === true && (offer.revealed === 'none' || offer.formerName !== null);

		let wrote = update && (await updateClaimCopies(tx, universeId, entityId));

		const copy = await readCopy(tx, entityId);
		const page = chosen.size > 0 || images.size > 0 || title;
		const more = page || titles.size > 0 || names.size > 0;
		if (copy ? more || update : page || titles.size > 0) {
			// A session the diary names and no more, whose new name is all there is to bring up to
			// date (B1101).
			const [diary] =
				copy || !update || offer.formerName === null
					? []
					: await tx.select().from(revealedEntry).where(eq(revealedEntry.entityId, entityId));
			if (diary && chosen.size === 0 && titles.size === 0 && images.size === 0) {
				if (title) {
					await tx
						.update(revealedEntry)
						.set({ name: offer.entity.name })
						.where(eq(revealedEntry.entityId, entityId));
					wrote = true;
				}
			} else {
				const live = (await currentEntryVersions(tx, [entityId])).get(entityId)!;
				const had = namesHad(copy);
				const imageIds = live.imageIds.filter(
					(id) => copy?.imageIds.includes(id) || images.has(id)
				);
				// A sentence that is only a picture goes with its pictures.
				const drawn = revealParts(live.body).flatMap((part) => {
					if (part.kind !== 'sentence' || part.fence !== null) return [];
					const ids = picturesOf(part.text);
					return ids?.every((id) => imageIds.includes(id)) ? [part.key] : [];
				});
				const part = partOf(live, new Set([...chosen, ...drawn]), copy?.body ?? '', titles);
				// A ticked heading that would stand over nothing they read gives no page and changes
				// none.
				if (page || (copy && (more || update) && (titles.size === 0 || part.body !== copy.body))) {
					// Whole only when no sentence in words and no heading of it is left to tell.
					const whole = wordParts(part.body).length === wordParts(live.body).length;
					const first = copy?.told === null ? await firstReveal(tx, entityId) : undefined;
					const next = {
						...(whole ? live : part),
						name: copy && !title ? copy.name : live.name,
						aliases: live.aliases.filter(
							(alias) => had.has(mentionKey(alias.text)) || names.has(mentionKey(alias.text))
						),
						imageIds,
						coverAssetId: coverAmong(imageIds, live.coverAssetId, copy?.coverAssetId),
						told: whole
							? null
							: Object.fromEntries(
									readableKeys(part.body).map((key) => [
										key,
										chosen.has(key)
											? sessionEntityId
											: copy
												? (copy.told?.[key] ?? first?.sessionEntityId ?? null)
												: sessionEntityId
									])
								)
					};
					// A copy written again with nothing new would lose which pictures are new.
					if (!copy || !sameCopy(copy, asStored(next))) {
						await replaceCopy(tx, next);
						wrote = true;
						if (more) {
							if (sessionEntityId) await ensureSessionVersion(tx, sessionEntityId);
							await revealLiveRow(tx, toRow('entity', { ...input, sessionEntityId }), [
								revelation.entityId,
								revelation.sessionEntityId
							]);
						}
					}
				}
			}
		}
		for (const claimId of chosenClaims) {
			await revealClaimLive(tx as unknown as Db, {
				universeId,
				sessionEntityId,
				confirmedBy: input.confirmedBy ?? null,
				claimId
			});
			wrote = true;
		}
		return wrote ? 'revealed' : 'nothing';
	});
}

export interface KnownEntry {
	id: string;
	slug: string;
	name: string;
	/** The key of its kind. */
	type: string;
	/** Some of its sentences were left out. */
	partial: boolean;
	/** What the entry holds that players have not been told. */
	left: {
		sentences: number;
		headings: number;
		relations: number;
		facts: number;
		pictures: number;
	};
}

/** The entries players have a page of, sessions aside, with what is left to tell of each. */
export async function knownEntries(db: Db, universeId: string): Promise<KnownEntry[]> {
	const rows = await db
		.select({
			id: entity.id,
			slug: entity.slug,
			name: entity.name,
			type: entityKind.key,
			body: entity.body,
			read: revealedEntry.body,
			told: revealedEntry.told,
			imageIds: revealedEntry.imageIds
		})
		.from(revealedEntry)
		.innerJoin(entity, eq(entity.id, revealedEntry.entityId))
		.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
		.where(
			and(
				eq(revealedEntry.universeId, universeId),
				publiclyVisible(entity.visibility),
				entityRevealedExists(sql`"entity"."id"`),
				not(entityKindIsUnder(entity.kindId, 'session'))
			)
		)
		.orderBy(asc(entity.name));
	if (rows.length === 0) return [];

	const at = await latestRevealedSession(db, universeId);
	const tellable = await tellableClaims(
		db,
		universeId,
		rows.map((row) => row.id),
		at
	);
	const told = await toldClaims(
		db,
		tellable.map((c) => c.claimId)
	);
	const untold = tellable.filter((c) => !told.has(c.claimId));
	const pictures = await db
		.select({ id: mediaAsset.id, entityId: mediaAsset.entityId })
		.from(mediaAsset)
		.where(
			and(
				inArray(
					mediaAsset.entityId,
					rows.map((row) => row.id)
				),
				eq(mediaAsset.gmOnly, false),
				eq(mediaAsset.kind, 'image')
			)
		);

	return rows.map(({ body, read, told: partial, imageIds, ...row }) => {
		const kept = keptSentences(body, new Set(), read);
		return {
			...row,
			partial: partial !== null,
			left: {
				sentences: revealParts(body).filter(
					(part, at) =>
						part.kind === 'sentence' &&
						part.fence === null &&
						picturesOf(part.text) === null &&
						!kept.has(at)
				).length,
				headings:
					revealParts(body).filter((part) => part.kind === 'heading').length -
					keptHeadings(body, new Set(), read).size,
				relations: untold.filter(
					(c) =>
						c.objectEntityId !== null &&
						(c.subjectEntityId === row.id || c.objectEntityId === row.id)
				).length,
				facts: untold.filter((c) => c.objectEntityId === null && c.subjectEntityId === row.id)
					.length,
				pictures: pictures.filter(
					(picture) => picture.entityId === row.id && !imageIds.includes(picture.id)
				).length
			}
		};
	});
}

/** Which of these entries players know only in part, so a reveal of the whole would give more. */
export async function entriesRevealedInPart(
	db: Pick<Db, 'select'>,
	entityIds: readonly string[]
): Promise<Set<string>> {
	if (entityIds.length === 0) return new Set();
	const rows = await db
		.select({ id: entity.id })
		.from(revealedEntry)
		.innerJoin(entity, eq(entity.id, revealedEntry.entityId))
		.where(
			and(
				inArray(entity.id, [...entityIds]),
				isNotNull(revealedEntry.told),
				publiclyVisible(entity.visibility),
				entityRevealedExists(sql`"entity"."id"`)
			)
		);
	return new Set(rows.map((row) => row.id));
}
