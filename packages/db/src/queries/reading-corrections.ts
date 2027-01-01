import { createHash } from 'node:crypto';
import { isRuleFlagEvidence } from '@canonry/canon';
import { sentenceKey, sentenceSpans, wholeTableSpans, type SentenceSpan } from '@canonry/lang';
import { and, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import type { Db } from '../client.js';
import { claim, type ClaimLiteral } from '../schema/claim.js';
import { proposal } from '../schema/proposal.js';
import { readingCorrection } from '../schema/reading-correction.js';
import { revision } from '../schema/revision.js';
import { lockDerivation, refreshDerivedClaims } from './derived-claims.js';

// LOR-1306 (decision B94), design "Readings, and why they need no accept": "the reading is wrong".
// A flag that stands on a reading (a claim whose source is the GM's own sentence) offers it, and
// the answer is a **reading correction**: the claim is retracted, the entry and the triple it said
// are written down so that no later reading of that text writes it again, and the flag is
// dismissed with that reason. One transaction, under the derivation lock like every writer of
// claims, so what stood on the claim is retracted with it and every flag over the entries it joined
// is brought up to date.
//
// This works on any claim of source `reading`: what the reading pass writes (`readings.ts`) and
// the sentences that migrated into `statement` claims. The pass holds every reading against the
// entry's corrections before it writes a claim.
//
// LOR-1301: a correction covers the sentences that said the triple, and a later one that says it
// in their place, a typo fixed for one. Once none of them is in the entry and the new text has
// been read without saying it again, the correction lapses: the sentence says something else
// now. A lapsed correction holds again only where one of its sentences stands word for word.

export type ReadingCorrectionRefusal =
	| 'flagNotFound'
	| 'flagNotOpen'
	| 'claimNotInFlag'
	| 'claimNotFound'
	| 'notAReading'
	| 'notCorrected'
	| 'textChanged';

/** Why a correction was refused, a code and not a sentence because the message belongs to the
 * reader's language. */
export class ReadingCorrectionError extends Error {
	constructor(
		readonly code: ReadingCorrectionRefusal,
		message: string
	) {
		super(message);
		this.name = 'ReadingCorrectionError';
	}
}

/** md5 of a sentence's words, what `entry_reading` and a reading correction keep of it. */
export function sentenceHash(sentence: string): string {
	return createHash('md5').update(sentenceKey(sentence)).digest('hex');
}

/** In `reading_correction.sentence_hash`, after the hashes, on a correction that has lapsed. */
const LAPSED = 'lapsed';

/** The reject reason a flag carries when it was answered by telling a reading it was wrong. */
export const READING_WRONG_REASON = 'reading_wrong';

export interface MarkReadingWrongInput {
	universeId: string;
	/** The flag the GM is looking at. */
	flagProposalId: string;
	/** The claim of that flag that was read wrongly. */
	claimId: string;
	decidedBy?: string | null;
}

/**
 * The GM says a reading was wrong. Retracts the claim, writes the correction (keyed to the entry
 * whose text was read and the triple the reading produced), dismisses the flag and brings the
 * derived claims and the flags of the entries it joined up to date. Idempotent for the correction:
 * telling the same reading it is wrong twice is once.
 */
export async function markReadingWrong(db: Db, input: MarkReadingWrongInput): Promise<void> {
	await db.transaction(async (tx) => {
		await lockDerivation(tx, input.universeId);

		const [flag] = await tx
			.select()
			.from(proposal)
			.where(
				and(
					eq(proposal.id, input.flagProposalId),
					eq(proposal.universeId, input.universeId),
					eq(proposal.kind, 'flag')
				)
			)
			.for('update')
			.limit(1);
		if (!flag) throw new ReadingCorrectionError('flagNotFound', 'There is no such flag.');
		if (flag.outcome !== 'pending') {
			throw new ReadingCorrectionError('flagNotOpen', 'That flag has already been answered.');
		}
		if (
			!isRuleFlagEvidence(flag.evidence) ||
			!flag.evidence.claims.some((c) => c.claimId === input.claimId)
		) {
			throw new ReadingCorrectionError(
				'claimNotInFlag',
				'That claim is not one of this flag\u2019s.'
			);
		}

		const [row] = await tx
			.select()
			.from(claim)
			.where(
				and(
					eq(claim.id, input.claimId),
					eq(claim.universeId, input.universeId),
					eq(claim.status, 'active')
				)
			)
			.for('update')
			.limit(1);
		if (!row) throw new ReadingCorrectionError('claimNotFound', 'That claim is no longer there.');
		if (row.sourceKind !== 'reading' || row.sourceRevisionId === null) {
			throw new ReadingCorrectionError('notAReading', 'That claim was not read from the text.');
		}

		const [source] = await tx
			.select({ entityId: revision.entityId })
			.from(revision)
			.where(eq(revision.id, row.sourceRevisionId))
			.limit(1);
		if (!source)
			throw new ReadingCorrectionError('claimNotFound', 'That claim is no longer there.');

		// Answered before the claim goes, so that the run below, which settles every flag that no
		// longer applies, finds this one decided and leaves it as the GM's answer. The claims and
		// the flag carry the same instant, which is how `unmarkReadingWrong` finds them again.
		const now = new Date();
		await tx
			.update(proposal)
			.set({
				outcome: 'rejected',
				rejectReason: READING_WRONG_REASON,
				decidedAt: now,
				decidedBy: input.decidedBy ?? null
			})
			.where(eq(proposal.id, flag.id));
		await correctReading(tx, {
			row,
			entityId: source.entityId,
			flagProposalId: flag.id,
			decidedBy: input.decidedBy ?? null,
			now
		});
		await refreshDerivedClaims(tx, input.universeId, {
			entityIds: row.objectEntityId
				? [row.subjectEntityId, row.objectEntityId]
				: [row.subjectEntityId]
		});
	});
}

/**
 * Retracts every reading of the triple `row` says that was read from the text of `entityId`, and
 * writes the correction that keeps a later reading from writing it again. Returns the ids it
 * retracted, all stamped `now`. The caller holds the derivation lock and derives again.
 */
export async function correctReading(
	tx: Pick<Db, 'select' | 'insert' | 'update'>,
	input: {
		row: typeof claim.$inferSelect;
		entityId: string;
		flagProposalId: string | null;
		decidedBy: string | null;
		now: Date;
	}
): Promise<string[]> {
	const { row, entityId, now } = input;
	// Every sentence of that entry that was read into the same triple goes with it.
	const retracted = await tx
		.update(claim)
		.set({ status: 'retracted', updatedAt: now })
		.where(
			and(
				eq(claim.status, 'active'),
				eq(claim.sourceKind, 'reading'),
				inArray(
					claim.sourceRevisionId,
					tx.select({ id: revision.id }).from(revision).where(eq(revision.entityId, entityId))
				),
				eq(claim.subjectEntityId, row.subjectEntityId),
				eq(claim.predicateId, row.predicateId),
				row.objectEntityId === null
					? sql`${claim.objectLiteral} -> 'value' = ${JSON.stringify(row.objectLiteral?.value)}::text::jsonb`
					: eq(claim.objectEntityId, row.objectEntityId)
			)
		)
		.returning({
			id: claim.id,
			revisionId: claim.sourceRevisionId,
			spanStart: claim.spanStart
		});
	const sentences = await claimSentenceHashes(tx, retracted);
	const known = await findCorrection(tx, entityId, row);
	if (known) {
		await setCorrection(
			tx,
			known.id,
			[...parseSentences(known.sentenceHash).sentences, ...sentences],
			false
		);
	} else {
		await tx.insert(readingCorrection).values({
			universeId: row.universeId,
			entityId,
			subjectEntityId: row.subjectEntityId,
			predicateId: row.predicateId,
			objectEntityId: row.objectEntityId,
			objectLiteral: row.objectLiteral,
			sentenceHash: formatSentences(sentences, false),
			flagProposalId: input.flagProposalId,
			createdBy: input.decidedBy
		});
	}
	return retracted.map((each) => each.id);
}

/** Takes the sentences of `restored`, claims of one triple read from `entityId`, out of that
 * triple's correction, which goes once it covers none. */
export async function liftCorrection(
	tx: Pick<Db, 'select' | 'update' | 'delete'>,
	entityId: string,
	restored: readonly (typeof claim.$inferSelect)[]
): Promise<void> {
	const known = await findCorrection(tx, entityId, restored[0]!);
	if (!known) return;
	const back = new Set(
		await claimSentenceHashes(
			tx,
			restored.map((c) => ({ revisionId: c.sourceRevisionId, spanStart: c.spanStart }))
		)
	);
	const stored = parseSentences(known.sentenceHash);
	const sentences = stored.sentences.filter((hash) => !back.has(hash));
	if (sentences.length > 0) {
		await setCorrection(tx, known.id, sentences, stored.lapsed);
	} else {
		await tx.delete(readingCorrection).where(eq(readingCorrection.id, known.id));
	}
}

/** The hashes of the sentences these claims were read from. */
async function claimSentenceHashes(
	tx: Pick<Db, 'select'>,
	claims: readonly { revisionId: string | null; spanStart: number | null }[]
): Promise<string[]> {
	const revisions = await tx
		.select({ id: revision.id, body: revision.body })
		.from(revision)
		.where(inArray(revision.id, [...new Set(claims.map((c) => c.revisionId!))]));
	const bodies = new Map(revisions.map((r) => [r.id, sentenceSpans(r.body)]));
	return claims.flatMap((c) => {
		const span = bodies
			.get(c.revisionId!)!
			.find((s) => c.spanStart! >= s.start && c.spanStart! < s.end);
		return span ? [sentenceHash(span.text)] : [];
	});
}

/** The correction an entry holds for one triple, if any. */
async function findCorrection(
	tx: Pick<Db, 'select'>,
	entityId: string,
	triple: Omit<ReadingTriple, 'entityId'>
): Promise<{ id: string; sentenceHash: string } | undefined> {
	const [known] = await tx
		.select({ id: readingCorrection.id, sentenceHash: readingCorrection.sentenceHash })
		.from(readingCorrection)
		.where(
			and(
				eq(readingCorrection.entityId, entityId),
				eq(readingCorrection.subjectEntityId, triple.subjectEntityId),
				eq(readingCorrection.predicateId, triple.predicateId),
				triple.objectEntityId === null
					? isNull(readingCorrection.objectEntityId)
					: eq(readingCorrection.objectEntityId, triple.objectEntityId),
				triple.objectLiteral === null
					? isNull(readingCorrection.objectLiteral)
					: sql`${readingCorrection.objectLiteral} = ${JSON.stringify(triple.objectLiteral)}::text::jsonb`
			)
		)
		.limit(1);
	return known;
}

/**
 * Takes "the reading is wrong" back: the claims it retracted hold again, the sentences leave the
 * correction, and the flag waits. Refused once the entry has been saved since, because the text
 * has been read again without them.
 */
export async function unmarkReadingWrong(
	db: Db,
	input: { universeId: string; flagProposalId: string }
): Promise<void> {
	await db.transaction(async (tx) => {
		await lockDerivation(tx, input.universeId);

		const [flag] = await tx
			.select()
			.from(proposal)
			.where(and(eq(proposal.id, input.flagProposalId), eq(proposal.universeId, input.universeId)))
			.for('update')
			.limit(1);
		if (!flag) throw new ReadingCorrectionError('flagNotFound', 'There is no such flag.');
		if (
			flag.outcome !== 'rejected' ||
			flag.rejectReason !== READING_WRONG_REASON ||
			!flag.decidedAt
		) {
			throw new ReadingCorrectionError('notCorrected', 'No reading was corrected on that flag.');
		}

		const restored = await tx
			.update(claim)
			.set({ status: 'active', updatedAt: new Date() })
			.where(
				and(
					eq(claim.universeId, input.universeId),
					eq(claim.status, 'retracted'),
					eq(claim.sourceKind, 'reading'),
					eq(claim.updatedAt, flag.decidedAt)
				)
			)
			.returning();
		if (restored.length === 0) {
			throw new ReadingCorrectionError('claimNotFound', 'That claim is no longer there.');
		}
		const [source] = await tx
			.select({ entityId: revision.entityId })
			.from(revision)
			.where(eq(revision.id, restored[0]!.sourceRevisionId!));
		const [later] = await tx
			.select({ id: revision.id })
			.from(revision)
			.where(and(eq(revision.entityId, source!.entityId), gt(revision.createdAt, flag.decidedAt)))
			.limit(1);
		if (later) {
			throw new ReadingCorrectionError('textChanged', 'The entry has been saved since.');
		}

		await liftCorrection(tx, source!.entityId, restored);
		await tx
			.update(proposal)
			.set({ outcome: 'pending', rejectReason: null, decidedAt: null, decidedBy: null })
			.where(eq(proposal.id, flag.id));
		const { subjectEntityId, objectEntityId } = restored[0]!;
		await refreshDerivedClaims(tx, input.universeId, {
			entityIds: objectEntityId ? [subjectEntityId, objectEntityId] : [subjectEntityId]
		});
	});
}

export interface ReadingTriple {
	/** The entry whose text was read. */
	entityId: string;
	subjectEntityId: string;
	predicateId: string;
	objectEntityId: string | null;
	objectLiteral: ClaimLiteral | null;
}

function parseSentences(stored: string): { sentences: string[]; lapsed: boolean } {
	const tokens = stored.split(' ');
	return {
		sentences: tokens.filter((token) => token !== LAPSED),
		lapsed: tokens.includes(LAPSED)
	};
}

function formatSentences(sentences: readonly string[], lapsed: boolean): string {
	return [...new Set(sentences), ...(lapsed ? [LAPSED] : [])].join(' ');
}

export interface ReadingCorrection extends ReadingTriple {
	id: string;
	/** Hashes of the sentences it covers. */
	sentences: string[];
	lapsed: boolean;
}

/** Every correction of one entry's text, lapsed ones included, for the reading pass to hold a
 * whole reading against at once. */
export async function readingCorrections(
	db: Pick<Db, 'select'>,
	entityId: string
): Promise<ReadingCorrection[]> {
	const rows = await db
		.select({
			id: readingCorrection.id,
			entityId: readingCorrection.entityId,
			subjectEntityId: readingCorrection.subjectEntityId,
			predicateId: readingCorrection.predicateId,
			objectEntityId: readingCorrection.objectEntityId,
			objectLiteral: readingCorrection.objectLiteral,
			sentenceHash: readingCorrection.sentenceHash
		})
		.from(readingCorrection)
		.where(eq(readingCorrection.entityId, entityId));
	const corrections = rows.map(({ sentenceHash: stored, ...row }) => ({
		...row,
		...parseSentences(stored)
	}));
	return corrections.length === 0 ? corrections : coveringRows(db, entityId, corrections);
}

/**
 * A correction written when a whole table was one sentence covers its rows too. Found in the
 * entry's versions and added as it is read, so nothing stored is rewritten for it.
 */
async function coveringRows(
	db: Pick<Db, 'select'>,
	entityId: string,
	corrections: ReadingCorrection[]
): Promise<ReadingCorrection[]> {
	const versions = await db
		.select({ body: revision.body })
		.from(revision)
		.where(eq(revision.entityId, entityId));
	const rowsOf = new Map<string, string[]>();
	for (const { body } of versions) {
		const tables = wholeTableSpans(body);
		if (tables.length === 0) continue;
		const spans = sentenceSpans(body);
		for (const table of tables) {
			const rows = spans.filter((span) => span.start < table.end && span.end > table.start);
			const hashes = rows.map((span) => sentenceHash(span.text));
			for (const old of sentenceHashes([table])) {
				rowsOf.set(old, [...new Set([...(rowsOf.get(old) ?? []), ...hashes])]);
			}
		}
	}
	return corrections.map((correction) => ({
		...correction,
		sentences: [
			...new Set(correction.sentences.flatMap((hash) => [hash, ...(rowsOf.get(hash) ?? [])]))
		]
	}));
}

/** What a body's sentences are known by. A correction written before LOR-1301 hashed its
 * sentence as it stood, so a body says both. */
export function sentenceHashes(spans: readonly SentenceSpan[]): Set<string> {
	return new Set(
		spans.flatMap((span) => [
			sentenceHash(span.text),
			createHash('md5').update(span.text).digest('hex')
		])
	);
}

/** Whether a correction holds over an entry whose sentences are `body` (`sentenceHashes`). */
export function correctionHolds(correction: ReadingCorrection, body: ReadonlySet<string>): boolean {
	return !correction.lapsed || correction.sentences.some((hash) => body.has(hash));
}

/** Writes what a correction covers now, and whether it has lapsed. */
export async function setCorrection(
	tx: Pick<Db, 'update'>,
	id: string,
	sentences: readonly string[],
	lapsed: boolean
): Promise<void> {
	await tx
		.update(readingCorrection)
		.set({ sentenceHash: formatSentences(sentences, lapsed) })
		.where(eq(readingCorrection.id, id));
}

/**
 * LOR-1299: what the GM told a reading it got wrong is keyed by predicate, and follows a merge of
 * predicates, or the reading would be written again. One already said of the surviving type
 * stands for both, covering what either covered.
 */
export async function moveReadingCorrections(
	tx: Pick<Db, 'select' | 'update' | 'delete'>,
	fromPredicateId: string,
	intoPredicateId: string
): Promise<void> {
	const rows = await tx
		.select()
		.from(readingCorrection)
		.where(inArray(readingCorrection.predicateId, [fromPredicateId, intoPredicateId]));
	const keyOf = (r: (typeof rows)[number]) =>
		`${r.entityId}|${r.subjectEntityId}|${r.objectEntityId}|${JSON.stringify(r.objectLiteral)}`;
	const surviving = new Map(
		rows.filter((r) => r.predicateId === intoPredicateId).map((r) => [keyOf(r), r])
	);
	for (const row of rows) {
		if (row.predicateId !== fromPredicateId) continue;
		const stays = surviving.get(keyOf(row));
		if (!stays) {
			await tx
				.update(readingCorrection)
				.set({ predicateId: intoPredicateId })
				.where(eq(readingCorrection.id, row.id));
			continue;
		}
		const a = parseSentences(stays.sentenceHash);
		const b = parseSentences(row.sentenceHash);
		await setCorrection(tx, stays.id, [...a.sentences, ...b.sentences], a.lapsed && b.lapsed);
		await tx.delete(readingCorrection).where(eq(readingCorrection.id, row.id));
	}
}
