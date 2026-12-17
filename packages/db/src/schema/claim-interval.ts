// LOR-1234 (decisions B18 to B22): the one definition of when a claim holds, written once like
// `validateClaim` so the places that have to agree cannot drift: the database's CHECK
// constraints (`claim_valid_from_positive`, `claim_valid_to_positive`, `claim_interval_ordered`),
// the form that edits an interval, the players' wiki, table mode and `claimsHoldingAt`, whose
// SQL twin is `claimHoldsAtSql` (`queries/claims.ts`). `claim-interval.test.ts` walks the two
// against each other.
//
// Pure and free of drizzle's table types, like `claim-rules.ts` beside it.

/** What a claim says about when. Ordinals are `entity.session_ordinal`; both ends are inclusive
 * and either is null for "as far as the canon says" on that side. */
export interface ClaimInterval {
	validFrom: number | null;
	validTo: number | null;
}

/** The ordinal a session number can be, one a Postgres `integer` holds. */
export const MAX_SESSION_ORDINAL = 2_147_483_647;

/** Whether `value` is a session ordinal: a whole number from 1. */
export function isSessionOrdinal(value: unknown): value is number {
	return (
		Number.isInteger(value) && (value as number) >= 1 && (value as number) <= MAX_SESSION_ORDINAL
	);
}

/** Why an interval is refused, a code and not a sentence because the message belongs to the
 * reader's language. */
export type ClaimIntervalViolation =
	'fromNotOrdinal' | 'toNotOrdinal' | 'endsBeforeItStarts' | 'labelTooLong';

/** The longest in-world date label (`claim_valid_label_shape`). */
export const MAX_CLAIM_LABEL_LENGTH = 200;

/** Every way `interval` contradicts what the database holds, in a stable order; an empty list
 * is an interval it takes. */
export function validateClaimInterval(
	interval: ClaimInterval & { validLabel?: string | null }
): ClaimIntervalViolation[] {
	const out: ClaimIntervalViolation[] = [];
	if (interval.validFrom !== null && !isSessionOrdinal(interval.validFrom)) {
		out.push('fromNotOrdinal');
	}
	if (interval.validTo !== null && !isSessionOrdinal(interval.validTo)) out.push('toNotOrdinal');
	if (
		out.length === 0 &&
		interval.validFrom !== null &&
		interval.validTo !== null &&
		interval.validFrom > interval.validTo
	) {
		out.push('endsBeforeItStarts');
	}
	if ((interval.validLabel?.trim().length ?? 0) > MAX_CLAIM_LABEL_LENGTH) out.push('labelTooLong');
	return out;
}

/** Whether a claim with this interval holds at `session`. With no session (the table has not
 * declared one, nothing has been revealed to the players yet) there is nothing to hold it
 * against and it does: an interval is only ever applied against a session the data names. */
export function claimHoldsAt(interval: ClaimInterval, session: number | null): boolean {
	if (session === null) return true;
	return (
		(interval.validFrom === null || interval.validFrom <= session) &&
		(interval.validTo === null || interval.validTo >= session)
	);
}

/** Where `session` stands against the interval: still to come, holding, or over. */
export function claimPhaseAt(
	interval: ClaimInterval,
	session: number
): 'upcoming' | 'current' | 'ended' {
	if (interval.validFrom !== null && interval.validFrom > session) return 'upcoming';
	if (interval.validTo !== null && interval.validTo < session) return 'ended';
	return 'current';
}
