import { createHash } from 'node:crypto';
import {
	entriesNamed,
	nameKey,
	sentenceKey,
	sentenceSpans,
	type EntityAlias,
	type SentenceSpan
} from '@canonry/lang';
import { and, asc, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { Db } from '../client.js';
import { claim, type ClaimLiteral } from '../schema/claim.js';
import { entity } from '../schema/entity.js';
import type { EntityKindKey } from '../schema/entity-kind.js';
import { entityKind } from '../schema/entity-kind.js';
import { entryReading, type UnresolvedName } from '../schema/entry-reading.js';
import { proposal } from '../schema/proposal.js';
import { relationType } from '../schema/relation.js';
import { revision } from '../schema/revision.js';
import { lockDerivation, refreshDerivedClaims } from './derived-claims.js';
import { slugifyEntityName } from './entities.js';
import { correctedTriples } from './reading-corrections.js';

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
// because a player sees no words of the sentence behind it, while a value claim shows them.

/** Whether a proposal is a draft a reading filed: a new name, saved by the GM, with no plan. */
export function isReadingDraft(row: {
	kind: string;
	trigger: string;
	planId: string | null;
}): boolean {
	return row.kind === 'draft_entity' && row.trigger === 'save' && row.planId === null;
}

/** The entry a reading's draft was read in, from its evidence. */
export function readingDraftSource(row: { evidence: unknown }): string | null {
	const [first] = Array.isArray(row.evidence) ? row.evidence : [];
	return typeof first === 'object' && first !== null && 'entityId' in first
		? String(first.entityId)
		: null;
}

/** md5 of a sentence's words, what `entry_reading` and a reading correction keep of it. */
export function sentenceHash(sentence: string): string {
	return createHash('md5').update(sentenceKey(sentence)).digest('hex');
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
	read: { sentences: string[]; unresolved: UnresolvedName[]; version: number } | null;
}

/** What a reading of this entry reads now. Null for an entry that is gone, or whose body no
 * revision holds (nothing was ever saved into it). */
export async function readingTarget(db: Db, entityId: string): Promise<ReadingTarget | null> {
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
	return { ...row, entityId, revisionId: latest.id, read: read ?? null };
}

export interface ReadableName {
	id: string;
	name: string;
	aliases: EntityAlias[];
	kind: EntityKindKey;
}

/** Every entry of a universe by the names it goes by, which is what a mention resolves against. */
export async function readableNames(
	db: Pick<Db, 'select'>,
	universeId: string
): Promise<ReadableName[]> {
	return db
		.select({ id: entity.id, name: entity.name, aliases: entity.aliases, kind: entityKind.key })
		.from(entity)
		.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
		.where(eq(entity.universeId, universeId));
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

		// Two claims say the same thing when their canonical keys agree: a symmetric predicate
		// reads both ways, and an inverse pair is one fact.
		const predicates = new Map(
			(
				await tx
					.select({
						id: relationType.id,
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
		const corrections = new Set((await correctedTriples(tx, entityId)).map(tripleKey));

		const existing = await tx
			.select({
				id: claim.id,
				subjectEntityId: claim.subjectEntityId,
				predicateId: claim.predicateId,
				objectEntityId: claim.objectEntityId,
				objectLiteral: claim.objectLiteral,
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
			.where(
				and(
					eq(claim.sourceKind, 'reading'),
					eq(claim.status, 'active'),
					eq(revision.entityId, entityId)
				)
			)
			.orderBy(asc(claim.createdAt), asc(claim.id));

		// Where each claim's sentence is now: the same sentence, the nth of its kind for the nth of
		// its kind.
		const bySentence = new Map<string, SentenceSpan[]>();
		for (const span of spans) {
			const key = sentenceKey(span.text);
			(bySentence.get(key) ?? bySentence.set(key, []).get(key)!).push(span);
		}
		const oldSpansOf = new Map<string, SentenceSpan[]>();
		const place = (row: (typeof existing)[number]): (Placed & { sentence: number }) | null => {
			const start = row.spanStart!;
			const excerpt = row.sourceBody.slice(start, row.spanEnd!);
			let old = oldSpansOf.get(row.revisionId!);
			if (!old) {
				old = sentenceSpans(row.sourceBody);
				oldSpansOf.set(row.revisionId!, old);
			}
			const at = old.findIndex((span) => start >= span.start && row.spanEnd! <= span.end);
			if (at >= 0) {
				const was = old[at]!;
				const key = sentenceKey(was.text);
				const nth = old.slice(0, at).filter((span) => sentenceKey(span.text) === key).length;
				const now = bySentence.get(key)?.[nth];
				if (!now) return null;
				if (now.text === was.text) {
					const from = now.start + (start - was.start);
					return { start: from, end: from + excerpt.length, sentence: now.start };
				}
				// Rewrapped: the excerpt is looked for in the sentence, else the sentence is it.
				const found = now.text.indexOf(excerpt);
				return found >= 0
					? {
							start: now.start + found,
							end: now.start + found + excerpt.length,
							sentence: now.start
						}
					: { start: now.start, end: now.end, sentence: now.start };
			}
			// A span over more than one sentence, as a migrated fact can have.
			const found = target.body.indexOf(excerpt);
			if (found < 0) return null;
			const within = spans.findLast((span) => span.start <= found);
			return { start: found, end: found + excerpt.length, sentence: within?.start ?? found };
		};

		const moved: { id: string; start: number; end: number }[] = [];
		const gone: (typeof existing)[number][] = [];
		const retracted: (typeof existing)[number][] = [];
		/** `sentence start|triple` of every claim that stays. */
		const standing = new Set<string>();
		for (const row of existing) {
			const at = place(row);
			const key = tripleKey(row);
			if (corrections.has(key)) retracted.push(row);
			else if (!at) gone.push(row);
			else {
				standing.add(`${at.sentence}|${key}`);
				if (
					row.revisionId !== target.revisionId ||
					row.spanStart !== at.start ||
					row.spanEnd !== at.end
				) {
					moved.push({ id: row.id, start: at.start, end: at.end });
				}
			}
		}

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
			if (standing.has(identity)) continue;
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
		retracted.push(...gone.filter((row) => !movedIds.has(row.id)));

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

		if (result || read) {
			const before = new Map<string, number>();
			for (const hash of read?.sentences ?? []) before.set(hash, (before.get(hash) ?? 0) + 1);
			const given = new Set(result?.sentenceStarts ?? []);
			const sentences: string[] = [];
			const present = new Set<string>();
			const reread = new Set<string>();
			for (const span of spans) {
				const hash = sentenceHash(span.text);
				present.add(hash);
				const left = before.get(hash) ?? 0;
				if (left > 0) before.set(hash, left - 1);
				if (given.has(span.start)) reread.add(hash);
				if (left > 0 || given.has(span.start)) sentences.push(hash);
			}
			const unresolved = new Map<string, UnresolvedName>();
			for (const item of read?.unresolved ?? []) {
				if (present.has(item.sentence) && !reread.has(item.sentence)) {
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
			drafts
		};
	});
}

/** One planless `draft_entity` proposal per new name, unless an entry goes by it by now or the GM
 * has already been asked (and has not answered, or said no). Its body is the sentence it came
 * from, fenced as it was. Runs under the derivation lock, so two readings cannot both ask. */
async function fileDrafts(
	tx: Pick<Db, 'select' | 'insert'>,
	input: ApplyReadingInput,
	drafts: ReadingDraft[],
	spanAt: ReadonlyMap<number, SentenceSpan>,
	model: ReadingResult['model']
): Promise<number> {
	const { universeId, entityId, entityName } = input.target;
	const entries = await readableNames(tx, universeId);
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
				inArray(proposal.outcome, ['pending', 'rejected'])
			)
		);
	const asked = new Set(proposed.flatMap((row) => (row.name ? [nameKey(row.name)] : [])));
	const slugs = new Set(proposed.flatMap((row) => (row.slug ? [row.slug] : [])));
	const held = await tx
		.select({ slug: entity.slug })
		.from(entity)
		.where(eq(entity.universeId, universeId));
	for (const row of held) slugs.add(row.slug);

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
				body: span.block === 'body' ? span.text : `:::${span.block}\n${span.text}\n:::`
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
