// LOR-1601, SPEC.md §10: what a GM can reveal of one entry, sentence by sentence, link by link and
// fact by fact, what they chose, and how much of each revealed entry is left to tell.
import {
	keptHeadings,
	keptSentences,
	mentionKey,
	revealParts,
	type EntityAlias,
	type RevealHeading,
	type RevealSentence
} from '@canonry/lang';
import { and, asc, eq, inArray, isNotNull, ne, not, or, sql } from 'drizzle-orm';
import type { Db } from '../client.js';
import { claim } from '../schema/claim.js';
import { entity } from '../schema/entity.js';
import { revelation, revealedEntry } from '../schema/players.js';
import { revealClaimLive, revealLiveRow, toRow } from './players.js';
import {
	currentClaimVersions,
	currentEntryVersions,
	ensureSessionVersion,
	holdText,
	partOf,
	readableKeys,
	refuseKept,
	replaceCopy,
	type ClaimVersion
} from './revealed.js';
import { latestRevealedSession, runningTableSession, sessionsForUniverse } from './sessions.js';
import { entityKind } from '../schema/entity-kind.js';
import { entityKindIsUnder } from './entity-kinds.js';
import { entityRevealedExists, isPubliclyVisible, publiclyVisible } from './visibility.js';

/** A sentence of the entry, and whether players already read it and since which session. */
export type RevealOfferPart =
	| (RevealHeading & { known: boolean })
	| (RevealSentence & { known: boolean; since: string | null });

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
	/** LOR-2263: the names that go with the entry's text when it is revealed, and whether players
	 * have been given each: a name changed in secret stays as another name. */
	nameSeen: boolean;
	otherNames: (EntityAlias & { seen: boolean })[];
	/** The GM keeps the entry to themselves, so nothing of it can be revealed. */
	kept: boolean;
	revealed: 'none' | 'part' | 'whole';
	parts: RevealOfferPart[];
	claims: RevealOfferClaim[];
	/** Sentences players read that the entry no longer says. Revealing more drops them. */
	stale: string[];
	/** `kept`: the GM keeps the session, so the players' diary shows nothing of it. */
	sessions: { id: string; name: string; kept: boolean }[];
	/** The session the table is running, or the last one anything was revealed in. */
	sessionId: string | null;
}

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

/** The first confirmed revelation of the entry itself. */
async function firstReveal(db: Pick<Db, 'select'>, entityId: string) {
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
			visibility: entity.visibility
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
	const given = new Set(
		(copy ? [copy.name, ...copy.aliases.map((alias) => alias.text)] : []).map(mentionKey)
	);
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
		return { ...part, known, since: known ? since(part.key) : null };
	});

	const kept = !isPubliclyVisible(row.visibility);
	const tellable = kept
		? []
		: await tellableClaims(db, universeId, [entityId], session?.ordinal ?? null);
	const told = await toldClaims(
		db,
		tellable.map((c) => c.claimId)
	);
	const claims = tellable.flatMap((version): RevealOfferClaim[] => {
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

	const live = new Set(readableKeys(row.body));
	const stale = copy
		? revealParts(copy.body).flatMap((part) =>
				part.kind === 'sentence' && part.fence === null && !live.has(part.key) ? [part.text] : []
			)
		: [];

	return {
		entity: { id: row.id, slug: row.slug, name: row.name },
		nameSeen: given.has(mentionKey(row.name)),
		otherNames: row.aliases.map((alias) => ({ ...alias, seen: given.has(mentionKey(alias.text)) })),
		kept,
		revealed: !copy ? 'none' : copy.told === null ? 'whole' : 'part',
		parts,
		claims,
		stale,
		sessions: sessions.map(({ id, name }) => ({ id, name, kept: keptSessions.has(id) })),
		sessionId: session?.id ?? null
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
	confirmedBy?: string | null;
}

/** `'changed'` when something chosen is no longer on offer, and nothing is written. `'nothing'`
 * when players already had all of it. */
export type RevealChosenOutcome = 'revealed' | 'changed' | 'nothing';

/** Reveals what the GM chose. The entry gets a page only when a sentence or a heading of it is
 * chosen: its copy then holds those and the ones players already read that it still says, never one
 * left out. */
export async function revealChosen(db: Db, input: RevealChosenInput): Promise<RevealChosenOutcome> {
	const { universeId, entityId, sessionEntityId } = input;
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
		if (
			input.sentences.some((key) => !sentences.has(key)) ||
			input.headings.some((key) => !headings.has(key)) ||
			input.claimIds.some((id) => !claims.has(id))
		) {
			return 'changed';
		}
		const chosen = new Set(input.sentences.filter((key) => !sentences.get(key)));
		const titles = new Set(input.headings.filter((key) => !headings.get(key)));
		const chosenClaims = [...new Set(input.claimIds.filter((id) => !claims.get(id)))];
		if (chosen.size === 0 && titles.size === 0 && chosenClaims.length === 0) return 'nothing';

		const target = {
			universeId,
			sessionEntityId,
			confirmedBy: input.confirmedBy ?? null
		};
		if (chosen.size > 0 || titles.size > 0) {
			const live = (await currentEntryVersions(tx, [entityId])).get(entityId)!;
			const copy = await readCopy(tx, entityId);
			const part = partOf(live, chosen, copy?.body ?? '', titles);
			// A ticked heading that would stand over nothing they read gives no page and changes none.
			if (chosen.size > 0 || (copy && part.body !== copy.body)) {
				const held = readableKeys(part.body);
				// Whole only when no sentence and no heading of it is left to tell.
				const whole = revealParts(part.body).length === revealParts(live.body).length;
				const first = copy?.told === null ? await firstReveal(tx, entityId) : undefined;
				const told = whole
					? null
					: Object.fromEntries(
							held.map((key) => [
								key,
								chosen.has(key)
									? sessionEntityId
									: (copy?.told?.[key] ?? first?.sessionEntityId ?? null)
							])
						);
				await replaceCopy(tx, { ...(whole ? live : part), told });
				if (sessionEntityId) await ensureSessionVersion(tx, sessionEntityId);
				await revealLiveRow(tx, toRow('entity', { ...target, entityId }), [
					revelation.entityId,
					revelation.sessionEntityId
				]);
			} else if (chosenClaims.length === 0) {
				return 'nothing';
			}
		}
		for (const claimId of chosenClaims) {
			await revealClaimLive(tx as unknown as Db, { ...target, claimId });
		}
		return 'revealed';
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
	left: { sentences: number; headings: number; relations: number; facts: number };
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
			told: revealedEntry.told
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

	return rows.map(({ body, read, told: partial, ...row }) => {
		return {
			...row,
			partial: partial !== null,
			left: {
				sentences: readableKeys(body).length - keptSentences(body, new Set(), read).size,
				headings:
					revealParts(body).filter((part) => part.kind === 'heading').length -
					keptHeadings(body, new Set(), read).size,
				relations: untold.filter(
					(c) =>
						c.objectEntityId !== null &&
						(c.subjectEntityId === row.id || c.objectEntityId === row.id)
				).length,
				facts: untold.filter((c) => c.objectEntityId === null && c.subjectEntityId === row.id)
					.length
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
