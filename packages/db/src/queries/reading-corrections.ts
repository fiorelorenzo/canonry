import { createHash } from 'node:crypto';
import { isRuleFlagEvidence } from '@canonry/canon';
import { and, eq, inArray, sql } from 'drizzle-orm';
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
// the sentences that migrated into `statement` claims. The pass holds every reading against
// `correctedTriples` before it writes a claim.

export type ReadingCorrectionRefusal =
	'flagNotFound' | 'flagNotOpen' | 'claimNotInFlag' | 'claimNotFound' | 'notAReading';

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
			.select({ entityId: revision.entityId, body: revision.body })
			.from(revision)
			.where(eq(revision.id, row.sourceRevisionId))
			.limit(1);
		if (!source)
			throw new ReadingCorrectionError('claimNotFound', 'That claim is no longer there.');
		const sentence = source.body.slice(row.spanStart ?? 0, row.spanEnd ?? 0);

		await tx
			.insert(readingCorrection)
			.values({
				universeId: input.universeId,
				entityId: source.entityId,
				subjectEntityId: row.subjectEntityId,
				predicateId: row.predicateId,
				objectEntityId: row.objectEntityId,
				objectLiteral: row.objectLiteral,
				sentenceHash: createHash('md5').update(sentence).digest('hex'),
				flagProposalId: flag.id,
				createdBy: input.decidedBy ?? null
			})
			.onConflictDoNothing();

		// Answered before the claim goes, so that the run below, which settles every flag that no
		// longer applies, finds this one decided and leaves it as the GM's answer.
		await tx
			.update(proposal)
			.set({
				outcome: 'rejected',
				rejectReason: READING_WRONG_REASON,
				decidedAt: new Date(),
				decidedBy: input.decidedBy ?? null
			})
			.where(eq(proposal.id, flag.id));
		// Every sentence of that entry that was read into the same triple goes with it.
		await tx
			.update(claim)
			.set({ status: 'retracted', updatedAt: new Date() })
			.where(
				and(
					eq(claim.status, 'active'),
					eq(claim.sourceKind, 'reading'),
					inArray(
						claim.sourceRevisionId,
						tx
							.select({ id: revision.id })
							.from(revision)
							.where(eq(revision.entityId, source.entityId))
					),
					eq(claim.subjectEntityId, row.subjectEntityId),
					eq(claim.predicateId, row.predicateId),
					row.objectEntityId === null
						? sql`${claim.objectLiteral} -> 'value' = ${JSON.stringify(row.objectLiteral?.value)}::text::jsonb`
						: eq(claim.objectEntityId, row.objectEntityId)
				)
			);
		await refreshDerivedClaims(tx, input.universeId, {
			entityIds: row.objectEntityId
				? [row.subjectEntityId, row.objectEntityId]
				: [row.subjectEntityId]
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

/** Every triple the GM corrected in one entry's text, for the reading pass to hold a whole reading
 * against at once: a corrected triple is not written again while the entry's text still says it (a
 * sentence edited into another triple lapses the correction). */
export async function correctedTriples(
	db: Pick<Db, 'select'>,
	entityId: string
): Promise<ReadingTriple[]> {
	return db
		.select({
			entityId: readingCorrection.entityId,
			subjectEntityId: readingCorrection.subjectEntityId,
			predicateId: readingCorrection.predicateId,
			objectEntityId: readingCorrection.objectEntityId,
			objectLiteral: readingCorrection.objectLiteral
		})
		.from(readingCorrection)
		.where(eq(readingCorrection.entityId, entityId));
}
