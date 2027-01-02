import { randomUUID } from 'node:crypto';
import {
	entriesNamed,
	mentionNames,
	nameKey,
	sentenceKey,
	sentenceSpans,
	type EntityAlias,
	type SentenceSpan,
	hiddenSentences,
	detectLanguage
} from '@canonry/lang';
import {
	and,
	asc,
	desc,
	eq,
	gte,
	inArray,
	isNull,
	ne,
	notInArray,
	or,
	sql,
	type SQL
} from 'drizzle-orm';
import type { Db } from '../client.js';
import { claim, type ClaimLiteral } from '../schema/claim.js';
import { entity } from '../schema/entity.js';
import type { EntityKindKey } from '../schema/entity-kind.js';
import { entityKind } from '../schema/entity-kind.js';
import { entryReading, type UnresolvedName } from '../schema/entry-reading.js';
import { proposal } from '../schema/proposal.js';
import { relationType } from '../schema/relation.js';
import { revision } from '../schema/revision.js';
import { gmSentences } from './authorship.js';
import { lockDerivation, refreshDerivedClaims } from './derived-claims.js';
import { entriesGoingBy, nameKeySql, textList, type ReadableName } from './entry-names.js';
import { slugifyEntityName } from './entities.js';
import {
	correctionHolds,
	readingCorrections,
	sentenceHash,
	sentenceHashes,
	setCorrection,
	type ReadingCorrection
} from './reading-corrections.js';
import { noteClaimSuccessor } from './revealed.js';
import { quoted } from './stale-quotes.js';

// LOR-1299, design "Readings, and why they need no accept": the one writer of `reading` claims.
// A reading writes no prose and adds nothing the GM did not say, so it needs no accept, and what
// keeps that true is here and in the caller: the span is a sentence of the stored body that code
// located, a corrected triple is never written again, no entry is created or edited (a new name is
// a `draft_entity` proposal the GM confirms), and nothing reaches players, who see a claim only
// once it is revealed.
//
// Everything is compared sentence by sentence. A claim whose sentence is still in the entry keeps
// its row and id and follows the sentence to the new revision; a claim whose sentence is gone is
// retracted. A sentence that was edited is a new sentence: its claims are written again, and only
// an edge between two entries takes over the old row (with its interval and any revelation),
// because a player sees no words of the sentence behind it, while a value claim shows them. Until
// something reads the edited sentence, its claims stay as they were, on the revision and sentence
// they were read from.
//
// A reading is made only from the GM's own text (SPEC §3): a sentence that entered through an
// accepted proposal, an import's included, is not read until the GM edits it.
//
// The `statement` claims that migrated in as readings follow their sentences and are never
// retracted here: nothing could write them again.

/** Whether a proposal is a draft a reading filed: a new name, saved by the GM, with no plan. */
export function isReadingDraft(row: {
	kind: string;
	trigger: string;
	planId: string | null;
}): boolean {
	return row.kind === 'draft_entity' && row.trigger === 'save' && row.planId === null;
}

/** The entry a reading's draft was read in, and the sentence, from its evidence. */
export function readingDraftSource(row: {
	evidence: unknown;
}): { entityId: string; quote: string } | null {
	const [first] = Array.isArray(row.evidence) ? row.evidence : [];
	return typeof first === 'object' && first !== null && 'entityId' in first && 'quote' in first
		? { entityId: String(first.entityId), quote: String(first.quote) }
		: null;
}

/** What a reading already asked about a name (a pending `draft_entity`): the kind it read and
 * the sentence, which a new entry by that name shows as where its kind comes from. */
export async function pendingReadingDraftNamed(
	db: Db,
	universeId: string,
	name: string
): Promise<{ kind: EntityKindKey; quote: string; entryName: string } | null> {
	const [row] = await db
		.select({
			kind: sql<EntityKindKey | null>`${proposal.patch} ->> 'type'`,
			quote: sql<string | null>`${proposal.evidence} -> 0 ->> 'quote'`,
			entryName: sql<string | null>`${proposal.evidence} -> 0 ->> 'entityName'`
		})
		.from(proposal)
		.where(
			and(
				eq(proposal.universeId, universeId),
				eq(proposal.kind, 'draft_entity'),
				eq(proposal.trigger, 'save'),
				isNull(proposal.planId),
				eq(proposal.outcome, 'pending'),
				sql`lower(${proposal.patch} ->> 'name') = lower(${name})`
			)
		)
		.orderBy(desc(proposal.createdAt))
		.limit(1);
	return row?.kind && row.quote && row.entryName
		? { kind: row.kind, quote: row.quote, entryName: row.entryName }
		: null;
}

/** The sentences of a body the reading pass reads: every one but the headings. */
export function readableSentences(body: string): SentenceSpan[] {
	return sentenceSpans(body).filter((span) => !span.text.startsWith('#'));
}

export interface ReadingTarget {
	universeId: string;
	entityId: string;
	entityName: string;
	aliases: EntityAlias[];
	kind: EntityKindKey;
	body: string;
	language: string | null;
	/** The revision whose body is `body`: what a span written now indexes. */
	revisionId: string;
	/** The readable sentences the GM wrote, which are the only ones a reading is made from. */
	own: SentenceSpan[];
	read: { sentences: string[]; unresolved: UnresolvedName[]; version: number } | null;
}

/** The readable sentences of `body` that the GM wrote (`gmSentences`). A revision an accepted
 * proposal wrote is not the GM's for this, whoever it says wrote it: what a parser read from
 * their notes is stored as theirs (B199) and still waits until they edit it (B133). */
async function ownSentences(
	db: Db,
	universeId: string,
	entityId: string,
	revisionId: string,
	body: string
): Promise<SentenceSpan[]> {
	const spans = readableSentences(body);
	const authors = await db
		.selectDistinct({
			authorKind: revision.authorKind,
			proposed: sql<boolean>`${revision.proposalId} is not null`
		})
		.from(revision)
		.where(eq(revision.entityId, entityId));
	if (authors.every((row) => row.authorKind === 'human' && !row.proposed)) return spans;

	const history = await db
		.select({
			id: revision.id,
			body: revision.body,
			authorKind: sql<
				'human' | 'ai_accepted'
			>`case when ${revision.proposalId} is null then ${revision.authorKind}::text else 'ai_accepted' end`
		})
		.from(revision)
		.where(eq(revision.entityId, entityId))
		.orderBy(asc(revision.createdAt));
	const names = await entriesGoingBy(
		db,
		universeId,
		history.flatMap((row) => mentionNames(row.body))
	);
	const named = new Map<string, string | null>();
	return gmSentences(history, revisionId, spans, (written) => {
		let found = named.get(written);
		if (found === undefined) {
			const matches = entriesNamed(names, written);
			found = matches.length === 1 ? matches[0]!.id : null;
			named.set(written, found);
		}
		return found;
	});
}

/** What a reading needs to know about the entry it reads in, saved or not. */
export type ReadingSubject = Pick<
	ReadingTarget,
	'universeId' | 'entityId' | 'entityName' | 'aliases' | 'kind' | 'body' | 'language'
>;

export async function readingSubject(db: Db, entityId: string): Promise<ReadingSubject | null> {
	const [row] = await db
		.select({
			universeId: entity.universeId,
			entityName: entity.name,
			aliases: entity.aliases,
			kind: entityKind.key,
			body: entity.body,
			language: entity.language
		})
		.from(entity)
		.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
		.where(eq(entity.id, entityId))
		.limit(1);
	return row ? { ...row, entityId } : null;
}

/** What a reading of this entry reads now. Null for an entry that is gone, or whose body no
 * revision holds (nothing was ever saved into it). */
export async function readingTarget(db: Db, entityId: string): Promise<ReadingTarget | null> {
	const row = await readingSubject(db, entityId);
	if (!row) return null;
	const [latest] = await db
		.select({ id: revision.id })
		.from(revision)
		.where(and(eq(revision.entityId, entityId), eq(revision.body, row.body)))
		.orderBy(desc(revision.createdAt))
		.limit(1);
	if (!latest) return null;
	const [read] = await db
		.select({
			sentences: entryReading.sentences,
			unresolved: entryReading.unresolved,
			version: entryReading.version
		})
		.from(entryReading)
		.where(eq(entryReading.entityId, entityId))
		.limit(1);
	const own = await ownSentences(db, row.universeId, entityId, latest.id, row.body);
	return { ...row, revisionId: latest.id, own, read: read ?? null };
}

/** One claim a model read and code checked: the sentence by where it starts in the body. */
export interface ReadingClaim {
	sentenceStart: number;
	subjectEntityId: string;
	predicateId: string;
	objectEntityId: string | null;
	objectLiteral: ClaimLiteral | null;
}

/** A name no entry goes by, to be asked of the GM as a `draft_entity` proposal. */
export interface ReadingDraft {
	name: string;
	kind: EntityKindKey;
	sentenceStart: number;
	rationale: string;
}

export interface ReadingResult {
	/** The sentences the model was given. */
	sentenceStarts: number[];
	claims: ReadingClaim[];
	drafts: ReadingDraft[];
	unresolved: { sentenceStart: number; name: string }[];
	/** Who read, for the drafts' own record. Null when there was nothing to read. */
	model: { provider: string; modelId: string } | null;
}

export interface ApplyReadingInput {
	target: ReadingTarget;
	/** Null when no model read this body (generation off, or the call failed): the claims still
	 * follow their sentences, and nothing is added. */
	result: ReadingResult | null;
	/** The language of the drafts' rationale. */
	locale: string;
}

export type ApplyReadingOutcome =
	/** The entry, or what has been read of it, moved on: nothing was written. */
	| { status: 'stale' }
	| {
			status: 'applied';
			added: number;
			retracted: number;
			/** Claims not written because the GM had said that reading was wrong. */
			corrected: number;
			drafts: number;
			/** A correction lapsed over sentences already read: reading again writes their claims. */
			reread?: boolean;
	  };

interface Triple {
	subjectEntityId: string;
	predicateId: string;
	objectEntityId: string | null;
	objectLiteral: ClaimLiteral | null;
}

interface Placed {
	start: number;
	end: number;
}

interface SourcedSpan {
	revisionId: string | null;
	spanStart: number | null;
	spanEnd: number | null;
	sourceBody: string;
}

/** Where a claim's span is in a new body, and the start of every sentence there it stands for. */
interface Standing extends Placed {
	sentences: number[];
}

/** A claim whose span covers several sentences, one of which is gone: the ones still there. */
interface Split {
	remaining: SentenceSpan[];
}

const overlapping = (spans: readonly SentenceSpan[], start: number, end: number) =>
	spans.filter((span) => span.start < end && span.end > start);

/** Where the sentence of a claim's span is in `body`, by the same sentence, the nth of its kind
 * for the nth of its kind. Null when the sentence is not there. A span over more than one
 * sentence (a migrated fact, or a claim read before a sentence was cut in two) stands for every
 * one it covers, and when only some are still there it is for the caller to say which says it. */
function sentencePlacer(body: string) {
	const spans = readableSentences(body);
	const bySentence = new Map<string, SentenceSpan[]>();
	for (const span of spans) {
		const key = sentenceKey(span.text);
		(bySentence.get(key) ?? bySentence.set(key, []).get(key)!).push(span);
	}
	const oldSpansOf = new Map<string, SentenceSpan[]>();
	return (row: SourcedSpan): Standing | Split | null => {
		const start = row.spanStart!;
		const excerpt = row.sourceBody.slice(start, row.spanEnd!);
		let old = oldSpansOf.get(row.revisionId!);
		if (!old) {
			old = sentenceSpans(row.sourceBody);
			oldSpansOf.set(row.revisionId!, old);
		}
		const sameAs = (was: SentenceSpan): SentenceSpan | undefined => {
			const key = sentenceKey(was.text);
			const nth = old
				.slice(0, old.indexOf(was))
				.filter((span) => sentenceKey(span.text) === key).length;
			return bySentence.get(key)?.[nth];
		};
		const was = old.find((span) => start >= span.start && row.spanEnd! <= span.end);
		if (was) {
			const now = sameAs(was);
			if (!now) return null;
			if (now.text === was.text) {
				const from = now.start + (start - was.start);
				return { start: from, end: from + excerpt.length, sentences: [now.start] };
			}
			// Rewrapped: the excerpt is looked for in the sentence, else the sentence is it.
			const found = now.text.indexOf(excerpt);
			return found >= 0
				? {
						start: now.start + found,
						end: now.start + found + excerpt.length,
						sentences: [now.start]
					}
				: { start: now.start, end: now.end, sentences: [now.start] };
		}
		const found = body.indexOf(excerpt);
		if (found >= 0) {
			const end = found + excerpt.length;
			return {
				start: found,
				end,
				sentences: overlapping(spans, found, end).map((span) => span.start)
			};
		}
		const remaining = overlapping(old, start, row.spanEnd!).flatMap((span) => sameAs(span) ?? []);
		return remaining.length > 0 ? { remaining } : null;
	};
}

/** The first of a split claim's remaining sentences that still says what the claim is about: each
 * of `ends`, the names or words a side of it goes by, that the whole span said. */
function stillSaying(
	remaining: readonly SentenceSpan[],
	excerpt: string,
	ends: readonly string[][]
): Standing | null {
	const says = (text: string, end: readonly string[]) =>
		end.some((name) => nameKey(text).includes(nameKey(name)));
	const said = ends.filter((end) => says(excerpt, end));
	const span = remaining.find((one) => said.every((end) => says(one.text, end)));
	return span ? { start: span.start, end: span.end, sentences: [span.start] } : null;
}

/** What each side of a claim goes by, other than the entry whose text it was read from, which its
 * own sentences need not name. */
function endsOf(
	row: {
		subjectEntityId: string;
		objectEntityId: string | null;
		objectLiteral: ClaimLiteral | null;
	},
	entityId: string,
	namesOf: ReadonlyMap<string, string[]>
): string[][] {
	const ends = row.subjectEntityId === entityId ? [] : [namesOf.get(row.subjectEntityId) ?? []];
	if (row.objectEntityId === null) ends.push([String(row.objectLiteral!.value)]);
	else if (row.objectEntityId !== entityId) ends.push(namesOf.get(row.objectEntityId) ?? []);
	return ends;
}

/** By id, the names each of these entries goes by. */
const namesBy = (entries: ReadableName[]): Map<string, string[]> =>
	new Map(
		entries.map((entry) => [entry.id, [entry.name, ...entry.aliases.map((alias) => alias.text)]])
	);

/** The entries a claim is about. */
const endIds = (row: { subjectEntityId: string; objectEntityId: string | null }): string[] =>
	row.objectEntityId === null ? [row.subjectEntityId] : [row.subjectEntityId, row.objectEntityId];

const words = new Intl.Segmenter(undefined, { granularity: 'word' });

function wordsOf(text: string): Set<string> {
	const found = new Set<string>();
	for (const part of words.segment(nameKey(text))) if (part.isWordLike) found.add(part.segment);
	return found;
}

/** Whether `sentence` has one of the names or words of each of `ends`. */
function saysEach(sentence: string, ends: readonly string[][]): boolean {
	const key = nameKey(sentence);
	return ends.every((end) => end.some((name) => key.includes(nameKey(name))));
}

/** The text an entry's revisions held, newest first, read once and only when a correction asks. */
function correctionHistory(tx: Pick<Db, 'select'>, entityId: string) {
	let bodies: { body: string }[] | undefined;
	return {
		/** The sentences of `spans` that replaced a covered sentence gone from the body: ones its
		 * revision did not hold, edited from it as `editedInto` judges. */
		async replacements(
			covered: readonly string[],
			inBody: ReadonlySet<string>,
			spans: readonly SentenceSpan[],
			ends: readonly string[][]
		): Promise<SentenceSpan[]> {
			const missing = new Set(covered.filter((hash) => !inBody.has(hash)));
			if (missing.size === 0) return [];
			bodies ??= await tx
				.select({ body: revision.body })
				.from(revision)
				.where(eq(revision.entityId, entityId))
				.orderBy(desc(revision.createdAt));
			const found = new Set<SentenceSpan>();
			for (const { body } of bodies) {
				const old = sentenceSpans(body);
				const hashed = old.map((span) => [span, sentenceHashes([span])] as const);
				const had = new Set(old.map((span) => sentenceKey(span.text)));
				for (const [was, hashes] of hashed) {
					const hash = [...hashes].find((h) => missing.has(h));
					if (hash === undefined) continue;
					missing.delete(hash);
					for (const span of spans) {
						if (!had.has(sentenceKey(span.text)) && editedInto(was.text, [span], ends)) {
							found.add(span);
						}
					}
				}
				if (missing.size === 0) break;
			}
			return [...found];
		}
	};
}

/** Whether a sentence that is gone was edited rather than removed: one of `candidates` holds most
 * of its words (at least half of the two sentences' words are shared) and still says each of
 * `ends`, the names or words one side of a claim goes by, that the sentence said. */
function editedInto(
	sentence: string,
	candidates: readonly SentenceSpan[],
	ends: readonly string[][]
): boolean {
	const was = wordsOf(sentence);
	const says = (key: string, end: string[]) => end.some((name) => key.includes(nameKey(name)));
	const said = ends.filter((end) => says(nameKey(sentence), end));
	return candidates.some((candidate) => {
		const now = wordsOf(candidate.text);
		let shared = 0;
		for (const word of was) if (now.has(word)) shared++;
		if (shared === 0 || 4 * shared < was.size + now.size) return false;
		const key = nameKey(candidate.text);
		return said.every((end) => says(key, end));
	});
}

/** The predicates a universe's claims use, and the key two claims share when they say the same
 * thing: a symmetric predicate reads both ways, and an inverse pair is one fact. */
async function tripleKeys(tx: Pick<Db, 'select'>, universeId: string) {
	const predicates = new Map(
		(
			await tx
				.select({
					id: relationType.id,
					key: relationType.key,
					universeId: relationType.universeId,
					symmetric: relationType.symmetric,
					inverseOf: relationType.inverseOf,
					temporal: relationType.temporal
				})
				.from(relationType)
				.where(or(isNull(relationType.universeId), eq(relationType.universeId, universeId)))
		).map((row) => [row.id, row])
	);
	const tripleKey = (t: Triple): string => {
		if (t.objectLiteral !== null) {
			const value = sentenceKey(String(t.objectLiteral.value))
				.toLowerCase()
				.replace(/[.!]+$/, '');
			return `${t.predicateId}|${t.subjectEntityId}|=${value}`;
		}
		const keys = [`${t.predicateId}|${t.subjectEntityId}|${t.objectEntityId}`];
		const predicate = predicates.get(t.predicateId);
		const backwards = predicate?.symmetric ? t.predicateId : predicate?.inverseOf;
		if (backwards) keys.push(`${backwards}|${t.objectEntityId}|${t.subjectEntityId}`);
		return keys.sort()[0]!;
	};
	return { predicates, tripleKey };
}

/** The claims of an entry's text, with the text each was read from. */
function claimsOfEntry(tx: Pick<Db, 'select'>, entityId: string, status: SQL) {
	return tx
		.select({
			id: claim.id,
			subjectEntityId: claim.subjectEntityId,
			predicateId: claim.predicateId,
			objectEntityId: claim.objectEntityId,
			objectLiteral: claim.objectLiteral,
			status: claim.status,
			revisionId: claim.sourceRevisionId,
			spanStart: claim.spanStart,
			spanEnd: claim.spanEnd,
			validFrom: claim.validFrom,
			validTo: claim.validTo,
			validLabel: claim.validLabel,
			sourceBody: revision.body
		})
		.from(claim)
		.innerJoin(revision, eq(revision.id, claim.sourceRevisionId))
		.where(and(eq(claim.sourceKind, 'reading'), status, eq(revision.entityId, entityId)))
		.orderBy(asc(claim.createdAt), asc(claim.id));
}

const WRITE_BATCH = 1000;

function* batches<T>(list: readonly T[]): Generator<T[]> {
	for (let at = 0; at < list.length; at += WRITE_BATCH) yield list.slice(at, at + WRITE_BATCH);
}

/**
 * Brings an entry's `reading` claims to its body, in one transaction under the derivation lock:
 * moves the claims whose sentence is still there, retracts the rest and the ones the GM corrected,
 * writes what the model read of the sentences it was given, files a draft for a name nothing goes
 * by, and derives and flags over the entries touched.
 */
export async function applyReading(db: Db, input: ApplyReadingInput): Promise<ApplyReadingOutcome> {
	const { target, result } = input;
	const { universeId, entityId } = target;
	return db.transaction(async (tx): Promise<ApplyReadingOutcome> => {
		await lockDerivation(tx, universeId);

		// The entry is locked against a save until this commits, and a save or a reading that got in
		// first makes this one stale: the job of that save reads what it left.
		const [current] = await tx
			.select({ body: entity.body, sessionOrdinal: entity.sessionOrdinal })
			.from(entity)
			.where(eq(entity.id, entityId))
			.for('no key update');
		const [read] = await tx
			.select()
			.from(entryReading)
			.where(eq(entryReading.entityId, entityId))
			.for('update');
		if (
			!current ||
			current.body !== target.body ||
			(read?.version ?? null) !== (target.read?.version ?? null)
		) {
			return { status: 'stale' };
		}

		const spans = readableSentences(target.body);
		const spanAt = new Map(spans.map((span) => [span.start, span]));

		const { predicates, tripleKey } = await tripleKeys(tx, universeId);

		// The sentences of this body that nothing has read once this run is done: an edited sentence
		// among them keeps the claims of the one it was.
		const readBefore = new Set(read?.sentences);
		const given = new Set(result?.sentenceStarts);
		const unread = spans.filter(
			(span) => !given.has(span.start) && !readBefore.has(sentenceHash(span.text))
		);
		const existing = await claimsOfEntry(tx, entityId, eq(claim.status, 'active'));
		const place = sentencePlacer(target.body);
		const own = new Set(target.own.map((span) => span.start));
		// What of the GM's nothing has read: the entry waits for it (LOR-1303).
		let waiting = unread.some((span) => own.has(span.start));
		const correctionRows = await readingCorrections(tx, entityId);
		let entryNames: ReadableName[] | undefined;
		let namesOf: Map<string, string[]> | undefined;
		const loadNames = async (): Promise<void> => {
			if (entryNames) return;
			// Only what this run can ask about: the ends of the claims in play and the names a
			// sentence left unresolved.
			entryNames = await entriesGoingBy(
				tx,
				universeId,
				[...(result?.unresolved ?? []), ...(read?.unresolved ?? [])].map((item) => item.name),
				[entityId, ...[...existing, ...correctionRows, ...(result?.claims ?? [])].flatMap(endIds)]
			);
			namesOf = namesBy(entryNames);
		};
		/** The names or words each side of a claim goes by, the entry's own included. */
		const bothEnds = (row: Triple): string[][] => [
			namesOf!.get(row.subjectEntityId) ?? [],
			row.objectEntityId === null
				? [String(row.objectLiteral!.value)]
				: (namesOf!.get(row.objectEntityId) ?? [])
		];

		// LOR-1301: by triple, the corrections that hold over this reading. One holds while a
		// sentence it covers is in the body. Once none is, it lapses only if nothing can still be
		// saying it: no unread words name both ends, nothing the GM wrote is unread, and no
		// sentence that replaced a covered one says it or names what nothing resolves yet.
		const inBody = sentenceHashes(spans);
		const corrections = new Map<string, { row: ReadingCorrection; adopted: string[] }[]>();
		const lapsed: ReadingCorrection[] = [];
		const history = correctionHistory(tx, entityId);
		/** Sentences to read again because what kept their claim out has lapsed. */
		const reread = new Set<string>();
		for (const row of correctionRows) {
			if (!correctionHolds(row, inBody)) continue;
			const key = tripleKey(row);
			const present = row.sentences.some((hash) => inBody.has(hash));
			const said = new Set(
				(result?.claims ?? [])
					.filter((claimed) => tripleKey(claimed) === key)
					.map((claimed) => claimed.sentenceStart)
			);
			// The sentences that replaced a covered one, when that can matter.
			let replacements: SentenceSpan[] = [];
			if (!present || said.size > 0) {
				await loadNames();
				replacements = await history.replacements(row.sentences, inBody, spans, bothEnds(row));
			}
			const adopted = replacements
				.filter((span) => said.has(span.start))
				.map((span) => sentenceHash(span.text));
			if (!present && adopted.length === 0 && result !== null && !waiting) {
				await loadNames();
				// The entry itself is meant without being named.
				const others = bothEnds(row).filter(
					(_, side) => (side === 0 ? row.subjectEntityId : row.objectEntityId) !== entityId
				);
				const namesBoth = (span: SentenceSpan) => saysEach(span.text, others);
				const unresolved = replacements.some((span) =>
					[
						...result.unresolved.filter((item) => item.sentenceStart === span.start),
						...(read?.unresolved ?? []).filter((item) => item.sentence === sentenceHash(span.text))
					].some((item) => entriesNamed(entryNames!, item.name).length !== 1)
				);
				if (
					!unread.some(namesBoth) &&
					!unresolved &&
					!existing.some((c) => tripleKey(c) === key && place(c))
				) {
					lapsed.push(row);
					for (const span of spans) {
						if (own.has(span.start) && !given.has(span.start) && namesBoth(span)) {
							reread.add(sentenceHash(span.text));
						}
					}
					continue;
				}
			}
			(corrections.get(key) ?? corrections.set(key, []).get(key)!).push({ row, adopted });
		}
		const awaiting = (row: (typeof existing)[number]): boolean => {
			const old = sentenceSpans(row.sourceBody);
			const had = new Set(old.map((span) => sentenceKey(span.text)));
			return overlapping(old, row.spanStart!, row.spanEnd!).some((was) =>
				editedInto(
					was.text,
					// Only a sentence that will be read can be awaited: one an accepted proposal wrote
					// never is, unless the old sentence still stands whole inside it.
					unread.filter(
						(span) =>
							!had.has(sentenceKey(span.text)) &&
							(own.has(span.start) || span.text.includes(was.text))
					),
					bothEnds(row)
				)
			);
		};

		const moved: { id: string; start: number; end: number }[] = [];
		const gone: (typeof existing)[number][] = [];
		const retracted: (typeof existing)[number][] = [];
		/** `sentence start|triple` of every claim that stays. */
		const standing = new Set<string>();
		const stays = (row: (typeof existing)[number], at: Standing): void => {
			for (const sentence of at.sentences) standing.add(`${sentence}|${tripleKey(row)}`);
			if (
				row.revisionId !== target.revisionId ||
				row.spanStart !== at.start ||
				row.spanEnd !== at.end
			) {
				moved.push({ id: row.id, start: at.start, end: at.end });
			}
		};
		const lose = (row: (typeof existing)[number]): void => {
			if (predicates.get(row.predicateId)?.key !== 'statement') gone.push(row);
		};
		const split: { row: (typeof existing)[number]; remaining: SentenceSpan[] }[] = [];
		for (const row of existing) {
			const at = place(row);
			const key = tripleKey(row);
			if (corrections.has(key)) {
				retracted.push(row);
				// A claim read before the correction applied to it, after a merge say: it said it too.
				if (at) {
					const starts = 'remaining' in at ? at.remaining.map((s) => s.start) : at.sentences;
					for (const held of corrections.get(key)!) {
						// A lapsed correction is restored by its own sentence alone: what was said while
						// it did not hold is not part of it.
						if (held.row.lapsed) continue;
						held.adopted.push(...starts.map((start) => sentenceHash(spanAt.get(start)!.text)));
					}
				}
			} else if (!at) lose(row);
			else if ('remaining' in at) split.push({ row, remaining: at.remaining });
			else stays(row, at);
		}
		if (split.length > 0) await loadNames();
		for (const { row, remaining } of split) {
			const excerpt = row.sourceBody.slice(row.spanStart!, row.spanEnd!);
			const at = stillSaying(remaining, excerpt, endsOf(row, entityId, namesOf!));
			if (at) stays(row, at);
			else lose(row);
		}

		// LOR-2272: a link or a fact the GM stated and that still holds is not read a second time.
		const about = [...new Set((result?.claims ?? []).flatMap(endIds))];
		const stated = new Set(
			about.length
				? (
						await tx
							.select({
								subjectEntityId: claim.subjectEntityId,
								predicateId: claim.predicateId,
								objectEntityId: claim.objectEntityId,
								objectLiteral: claim.objectLiteral
							})
							.from(claim)
							.where(
								and(
									eq(claim.universeId, universeId),
									eq(claim.status, 'active'),
									notInArray(claim.sourceKind, ['reading', 'derived']),
									isNull(claim.validTo),
									or(inArray(claim.subjectEntityId, about), inArray(claim.objectEntityId, about))
								)
							)
					).map(tripleKey)
				: []
		);

		let corrected = 0;
		const inserts: (typeof claim.$inferInsert)[] = [];
		const taken = new Set<string>();
		for (const claimed of result?.claims ?? []) {
			const span = spanAt.get(claimed.sentenceStart);
			if (!span) continue;
			const key = tripleKey(claimed);
			if (corrections.has(key)) {
				corrected++;
				continue;
			}
			const identity = `${span.start}|${key}`;
			if (stated.has(key) || standing.has(identity)) continue;
			standing.add(identity);

			// What the GM set on the claim of the sentence this one replaces.
			const replaced = gone.find(
				(row) =>
					!taken.has(row.id) &&
					row.predicateId === claimed.predicateId &&
					row.subjectEntityId === claimed.subjectEntityId &&
					row.objectEntityId === claimed.objectEntityId &&
					tripleKey(row) === key
			);
			if (replaced) taken.add(replaced.id);
			if (replaced && claimed.objectEntityId !== null) {
				moved.push({ id: replaced.id, start: span.start, end: span.end });
				continue;
			}
			// A session's own entry says what holds from that session on (design, "Claims").
			const session = predicates.get(claimed.predicateId)?.temporal ? current.sessionOrdinal : null;
			inserts.push({
				universeId,
				subjectEntityId: claimed.subjectEntityId,
				predicateId: claimed.predicateId,
				objectEntityId: claimed.objectEntityId,
				objectLiteral: claimed.objectLiteral,
				sourceKind: 'reading',
				sourceRevisionId: target.revisionId,
				spanStart: span.start,
				spanEnd: span.end,
				authorKind: 'human',
				validFrom: replaced ? replaced.validFrom : session,
				validTo: replaced?.validTo ?? null,
				validLabel: replaced?.validLabel ?? null
			});
		}
		const movedIds = new Set(moved.map((row) => row.id));
		const lost = gone.filter((row) => !movedIds.has(row.id));
		if (lost.length > 0) await loadNames();
		retracted.push(...lost.filter((row) => !awaiting(row)));

		// LOR-1583: a player who was told one of the retracted claims gets its replacement when the
		// GM reveals again. The replacement is the claim this run writes for the same subject and
		// predicate, when that leaves no doubt; the GM sees it before it reaches anybody.
		const successions: { claimId: string; successorId: string }[] = [];
		for (const row of retracted) {
			const alike = inserts.filter(
				(next) =>
					next.id === undefined &&
					next.predicateId === row.predicateId &&
					next.subjectEntityId === row.subjectEntityId &&
					(next.objectEntityId == null) === (row.objectEntityId === null)
			);
			const same = alike.find((next) => tripleKey(next as Triple) === tripleKey(row));
			const next = same ?? (alike.length === 1 ? alike[0] : undefined);
			if (!next) continue;
			next.id = randomUUID();
			successions.push({ claimId: row.id, successorId: next.id });
		}

		for (const { row, adopted } of [...corrections.values()].flat()) {
			const added = adopted.filter((hash) => !row.sentences.includes(hash));
			if (row.lapsed || added.length > 0) {
				await setCorrection(tx, row.id, [...row.sentences, ...added], false);
			}
		}
		for (const row of lapsed) await setCorrection(tx, row.id, row.sentences, true);

		// Retract, then move, then add: each step frees what the next one takes in the unique index.
		for (const batch of batches(retracted)) {
			await tx
				.update(claim)
				.set({ status: 'retracted', updatedAt: new Date() })
				.where(
					inArray(
						claim.id,
						batch.map((row) => row.id)
					)
				);
		}
		for (const batch of batches(moved)) {
			const values = sql.join(
				batch.map((row) => sql`(${row.id}::uuid, ${row.start}::int, ${row.end}::int)`),
				sql`, `
			);
			await tx.execute(sql`
				update ${claim} set source_revision_id = ${target.revisionId}::uuid,
					span_start = v.span_start, span_end = v.span_end, updated_at = now()
				from (values ${values}) as v(id, span_start, span_end)
				where ${claim.id} = v.id
			`);
		}
		const added: { subjectEntityId: string; objectEntityId: string | null }[] = [];
		for (const batch of batches(inserts)) {
			added.push(
				...(await tx.insert(claim).values(batch).onConflictDoNothing().returning({
					subjectEntityId: claim.subjectEntityId,
					objectEntityId: claim.objectEntityId
				}))
			);
		}

		for (const { claimId, successorId } of successions) {
			await noteClaimSuccessor(tx, claimId, successorId);
		}

		if (result || read || waiting) {
			const before = new Map<string, number>();
			for (const hash of read?.sentences ?? []) before.set(hash, (before.get(hash) ?? 0) + 1);
			const sentences: string[] = [];
			const present = new Set<string>();
			const givenHashes = new Set<string>();
			for (const span of spans) {
				const hash = sentenceHash(span.text);
				present.add(hash);
				const left = before.get(hash) ?? 0;
				if (left > 0) before.set(hash, left - 1);
				if (given.has(span.start)) givenHashes.add(hash);
				if (reread.has(hash)) waiting = true;
				else if (left > 0 || given.has(span.start)) sentences.push(hash);
			}
			const unresolved = new Map<string, UnresolvedName>();
			for (const item of read?.unresolved ?? []) {
				if (present.has(item.sentence) && !givenHashes.has(item.sentence)) {
					unresolved.set(`${item.sentence}|${item.name}`, item);
				}
			}
			for (const item of result?.unresolved ?? []) {
				const span = spanAt.get(item.sentenceStart);
				if (!span) continue;
				const sentence = sentenceHash(span.text);
				unresolved.set(`${sentence}|${item.name}`, { sentence, name: item.name });
			}
			const next = {
				sentences,
				unresolved: [...unresolved.values()],
				version: (read?.version ?? 0) + 1,
				waiting,
				readAt: new Date()
			};
			await tx
				.insert(entryReading)
				.values({ entityId, universeId, ...next })
				.onConflictDoUpdate({ target: entryReading.entityId, set: next });
		}

		const touched = new Set<string>();
		for (const row of [...retracted, ...added]) {
			touched.add(row.subjectEntityId);
			if (row.objectEntityId !== null) touched.add(row.objectEntityId);
		}
		await refreshDerivedClaims(tx, universeId, { entityIds: [...touched] });

		const drafts = result?.drafts.length
			? await fileDrafts(tx, input, result.drafts, spanAt, result.model)
			: 0;

		return {
			status: 'applied',
			added: added.length,
			retracted: retracted.length,
			corrected,
			drafts,
			...(reread.size > 0 ? { reread: true } : {})
		};
	});
}

/**
 * The entry's body is going back to `revisionId`'s, because an accept is being undone and the
 * revision it wrote is about to be deleted, taking the claims that point at it (and their
 * intervals and revelations) with it. Moves the entry's claims onto the restored text, sentence by
 * sentence, and brings back the ones a reading of the accepted text retracted since `since`. The
 * caller holds the derivation lock. Returns the entries whose claims came back.
 */
export async function restoreReadings(
	tx: Pick<Db, 'select' | 'update'>,
	input: { universeId: string; entityId: string; revisionId: string; body: string; since: Date }
): Promise<string[]> {
	const { universeId, entityId, revisionId } = input;
	const rows = await claimsOfEntry(
		tx,
		entityId,
		or(
			eq(claim.status, 'active'),
			and(eq(claim.status, 'retracted'), gte(claim.updatedAt, input.since))
		)!
	);
	if (rows.length === 0) return [];
	const { tripleKey } = await tripleKeys(tx, universeId);
	const inBody = sentenceHashes(readableSentences(input.body));
	const corrections = new Set(
		(await readingCorrections(tx, entityId))
			.filter((row) => correctionHolds(row, inBody))
			.map(tripleKey)
	);
	const place = sentencePlacer(input.body);

	let namesOf: Map<string, string[]> | undefined;
	const standing = new Set<string>();
	const touched = new Set<string>();
	// The active ones first: a retracted twin of one comes back only where nothing stands.
	rows.sort((a, b) => Number(a.status !== 'active') - Number(b.status !== 'active'));
	for (const row of rows) {
		let at = place(row);
		if (at && 'remaining' in at) {
			namesOf ??= namesBy(await entriesGoingBy(tx, universeId, [], rows.flatMap(endIds)));
			const excerpt = row.sourceBody.slice(row.spanStart!, row.spanEnd!);
			at = stillSaying(at.remaining, excerpt, endsOf(row, entityId, namesOf));
		}
		if (!at) continue;
		const key = tripleKey(row);
		const identities = at.sentences.map(
			(sentence) => `${sentence}|${key}|${row.validFrom}|${row.validTo}`
		);
		const free = !identities.some((identity) => standing.has(identity));
		const revived = row.status !== 'active' && free && !corrections.has(key);
		// Two active claims cannot land on one sentence and triple.
		const status = revived ? 'active' : row.status === 'active' && !free ? 'retracted' : row.status;
		if (status === 'active') for (const identity of identities) standing.add(identity);
		if (status !== row.status) {
			touched.add(row.subjectEntityId);
			if (row.objectEntityId !== null) touched.add(row.objectEntityId);
		}
		await tx
			.update(claim)
			.set({
				sourceRevisionId: revisionId,
				spanStart: at.start,
				spanEnd: at.end,
				status,
				updatedAt: new Date()
			})
			.where(eq(claim.id, row.id));
	}
	return [...touched];
}

/**
 * An entry is about to be deleted (an accept that created it is being undone), and the claims of
 * other entries that name it go with it. Forgets that their sentences were read, and the sentence
 * a reading's draft came from, so the next reading of those entries reads them again. The caller
 * holds the derivation lock.
 */
export async function forgetSentencesNaming(
	tx: Pick<Db, 'select' | 'update'>,
	entityId: string,
	draft: { entityId: string; quote: string } | null
): Promise<void> {
	const forget = new Map<string, Set<string>>();
	const add = (source: string, sentence: string): void => {
		(forget.get(source) ?? forget.set(source, new Set()).get(source)!).add(sentenceHash(sentence));
	};
	if (draft) add(draft.entityId, draft.quote);
	const rows = await tx
		.select({
			sourceEntityId: revision.entityId,
			sourceBody: revision.body,
			spanStart: claim.spanStart,
			spanEnd: claim.spanEnd
		})
		.from(claim)
		.innerJoin(revision, eq(revision.id, claim.sourceRevisionId))
		.where(
			and(
				eq(claim.status, 'active'),
				eq(claim.sourceKind, 'reading'),
				or(eq(claim.subjectEntityId, entityId), eq(claim.objectEntityId, entityId)),
				ne(revision.entityId, entityId)
			)
		);
	for (const row of rows) {
		for (const span of overlapping(sentenceSpans(row.sourceBody), row.spanStart!, row.spanEnd!)) {
			add(row.sourceEntityId, span.text);
		}
	}
	for (const [source, hashes] of forget) {
		const [read] = await tx
			.select({ sentences: entryReading.sentences, version: entryReading.version })
			.from(entryReading)
			.where(eq(entryReading.entityId, source))
			.for('update');
		if (!read) continue;
		await tx
			.update(entryReading)
			.set({
				sentences: read.sentences.filter((hash) => !hashes.has(hash)),
				version: read.version + 1
			})
			.where(eq(entryReading.entityId, source));
	}
}

/** One planless `draft_entity` proposal per new name, unless an entry goes by it by now or the GM
 * has already been asked (and has not answered, or said no). It carries no text: the sentence is
 * where the entry comes from, not what it says. Runs under the derivation lock, so two readings cannot both ask. */
async function fileDrafts(
	tx: Pick<Db, 'select' | 'insert'>,
	input: ApplyReadingInput,
	drafts: ReadingDraft[],
	spanAt: ReadonlyMap<number, SentenceSpan>,
	model: ReadingResult['model']
): Promise<number> {
	const { universeId, entityId, entityName } = input.target;
	if (drafts.length === 0) return 0;
	const entries = await entriesGoingBy(
		tx,
		universeId,
		drafts.map((draft) => draft.name)
	);
	// Only the proposals and slugs a new draft could collide with.
	const roots = drafts.map((draft) => slugifyEntityName(draft.name));
	const under = textList(roots.map((root) => `${root}-%`));
	const clashes = (slug: SQL) =>
		sql`(${slug} = any(${textList(roots)}) or ${slug} like any(${under}))`;
	const proposed = await tx
		.select({
			name: sql<string | null>`${proposal.patch} ->> 'name'`,
			slug: sql<string | null>`${proposal.patch} ->> 'slug'`
		})
		.from(proposal)
		.where(
			and(
				eq(proposal.universeId, universeId),
				inArray(proposal.kind, ['create', 'draft_entity']),
				inArray(proposal.outcome, ['pending', 'rejected']),
				or(
					sql`${nameKeySql(sql`(${proposal.patch} ->> 'name')`)} = any(${textList(
						drafts.map((draft) => nameKey(draft.name))
					)})`,
					clashes(sql`(${proposal.patch} ->> 'slug')`)
				)
			)
		);
	const asked = new Set(proposed.flatMap((row) => (row.name ? [nameKey(row.name)] : [])));
	const slugs = new Set(proposed.flatMap((row) => (row.slug ? [row.slug] : [])));
	const held = await tx
		.select({ slug: entity.slug })
		.from(entity)
		.where(and(eq(entity.universeId, universeId), clashes(sql`${entity.slug}`)));
	for (const row of held) slugs.add(row.slug);

	const [source] = await tx
		.select({ language: entity.language })
		.from(entity)
		.where(eq(entity.id, entityId));
	const rows: (typeof proposal.$inferInsert)[] = [];
	for (const draft of drafts) {
		const span = spanAt.get(draft.sentenceStart);
		const key = nameKey(draft.name);
		if (!span || asked.has(key) || entriesNamed(entries, draft.name).length > 0) continue;
		asked.add(key);
		const root = slugifyEntityName(draft.name);
		let slug = root;
		for (let n = 2; slugs.has(slug); n++) slug = `${root}-${n}`;
		slugs.add(slug);
		rows.push({
			universeId,
			trigger: 'save',
			kind: 'draft_entity',
			patch: {
				type: draft.kind,
				name: draft.name,
				slug,
				aliases: [],
				...draftLanguage(span.text, source?.language ?? null),
				// LOR-1979: a name a secret gave is one the players must not meet.
				...(span.block === 'body' ? {} : { visibility: 'gm_only' })
			},
			rationale: draft.rationale,
			evidence: [{ kind: 'entry_quote', entityId, entityName, quote: span.text }],
			locale: input.locale,
			provider: model?.provider,
			modelId: model?.modelId
		});
	}
	for (const batch of batches(rows)) await tx.insert(proposal).values(batch);
	return rows.length;
}

/** An empty entry has no words to tell its language by, so the sentence it comes from says it,
 * or the entry that sentence is in where one sentence is too little to tell. */
function draftLanguage(sentence: string, source: string | null): { language?: string } {
	const language = detectLanguage(sentence) ?? source;
	return language ? { language } : {};
}

/** The sentence an entry was made from, and the entry it is in (guardrail 3): the draft of a new
 * name the GM confirmed. Null for any other entry, and once the source entry is gone. */
export async function entryOrigin(
	db: Pick<Db, 'select'>,
	universeId: string,
	entityId: string
): Promise<{ quote: string; entry: { name: string; slug: string } } | null> {
	const [made] = await db
		.select({ evidence: proposal.evidence })
		.from(revision)
		.innerJoin(proposal, eq(proposal.id, revision.proposalId))
		.where(
			and(
				eq(revision.universeId, universeId),
				eq(revision.entityId, entityId),
				eq(proposal.kind, 'draft_entity'),
				eq(proposal.trigger, 'save'),
				isNull(proposal.planId)
			)
		)
		.limit(1);
	const source = made ? readingDraftSource(made) : null;
	if (!source) return null;
	const [entry] = await db
		.select({ name: entity.name, slug: entity.slug, body: entity.body })
		.from(entity)
		.where(and(eq(entity.universeId, universeId), eq(entity.id, source.entityId)))
		.limit(1);
	// LOR-2277: a sentence the source no longer holds is not quoted.
	if (!entry || !quoted(entry.body)(source.quote)) return null;
	return { quote: source.quote, entry: { name: entry.name, slug: entry.slug } };
}

/**
 * LOR-1257: the draft for one name the GM confirmed in a chip, for the caller to accept with that
 * same click. It holds what the chip showed and nothing else: a draft a reading already filed for
 * the name (from another entry's sentence) is rewritten whole, and becomes the GM's. Nothing is
 * made until it is accepted.
 */
export async function draftNamedEntry(
	db: Db,
	input: {
		universeId: string;
		/** The entry being written, and the sentence of it that names the new one. */
		entityId: string;
		entityName: string;
		sentence: string;
		name: string;
		kind: EntityKindKey;
		rationale: string;
		locale: 'en' | 'it';
	}
): Promise<string> {
	const { universeId, name, kind } = input;
	return db.transaction(async (tx) => {
		await lockDerivation(tx, universeId);
		const root = slugifyEntityName(name);
		const held = await tx
			.select({
				id: entity.id,
				slug: entity.slug,
				body: entity.body,
				language: entity.language
			})
			.from(entity)
			.where(eq(entity.universeId, universeId));
		const slugs = new Set(held.map((row) => row.slug));
		// LOR-1979: a sentence of a secret stays one in the new entry, and its name with it.
		const from = held.find((row) => row.id === input.entityId);
		const secret = hiddenSentences(from?.body ?? '').includes(input.sentence.trim());
		let slug = root;
		for (let n = 2; slugs.has(slug); n++) slug = `${root}-${n}`;
		const shown = {
			origin: 'gm' as const,
			authorKind: 'human' as const,
			patch: {
				type: kind,
				name,
				slug,
				aliases: [],
				...draftLanguage(input.sentence, from?.language ?? null),
				...(secret ? { visibility: 'gm_only' } : {})
			},
			rationale: input.rationale,
			evidence: [
				{
					kind: 'entry_quote',
					entityId: input.entityId,
					entityName: input.entityName,
					quote: input.sentence
				}
			],
			locale: input.locale,
			provider: null,
			modelId: null
		};

		const [pending] = await tx
			.update(proposal)
			.set(shown)
			.where(
				and(
					eq(proposal.universeId, universeId),
					eq(proposal.kind, 'draft_entity'),
					eq(proposal.trigger, 'save'),
					isNull(proposal.planId),
					eq(proposal.outcome, 'pending'),
					sql`lower(${proposal.patch} ->> 'name') = lower(${name})`
				)
			)
			.returning({ id: proposal.id });
		if (pending) return pending.id;

		const [row] = await tx
			.insert(proposal)
			.values({ universeId, trigger: 'save', kind: 'draft_entity', ...shown })
			.returning({ id: proposal.id });
		return row!.id;
	});
}

/** Which of these entries have something of the GM's that nothing has read yet. */
export async function entriesNotReadYet(
	db: Pick<Db, 'select'>,
	entityIds: readonly string[]
): Promise<Set<string>> {
	if (entityIds.length === 0) return new Set();
	const rows = await db
		.select({ entityId: entryReading.entityId })
		.from(entryReading)
		.where(and(inArray(entryReading.entityId, [...entityIds]), entryReading.waiting));
	return new Set(rows.map((row) => row.entityId));
}

/** Every entry of a universe that waits to be read, with the revision a job can name to do it. */
export async function readingsWaiting(
	db: Pick<Db, 'selectDistinctOn'>,
	universeId: string
): Promise<{ entityId: string; entityName: string; revisionId: string }[]> {
	return db
		.selectDistinctOn([entryReading.entityId], {
			entityId: entryReading.entityId,
			entityName: entity.name,
			revisionId: revision.id
		})
		.from(entryReading)
		.innerJoin(entity, eq(entity.id, entryReading.entityId))
		.innerJoin(revision, eq(revision.entityId, entryReading.entityId))
		.where(and(eq(entryReading.universeId, universeId), entryReading.waiting))
		.orderBy(entryReading.entityId, desc(revision.createdAt));
}
