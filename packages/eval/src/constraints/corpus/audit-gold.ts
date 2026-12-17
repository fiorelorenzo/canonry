import type { LabelledPairClaimForm } from '../types.js';

/**
 * What the rules can see of the ten contradictions that `packages/bench`'s labelled audit pairs
 * plant (`AUDIT_PAIRS` in `corpus/gold.ts`, the ones with `disagree: true`). Those are pairs of
 * sentences from the world's entries, written for the model audit, and most of them are not claims
 * at all: saying so here is the point, because a planted case with no claim form that "raised a
 * flag" would be a case the corpus was bent to fit.
 *
 * - `seen`: a case of `valdoria-reach.ts` carries it and the rules raise its flag (1 of 10).
 * - `claim_not_seen`: it is claims, and no rule looks at that shape.
 * - `none`: it is a disagreement between two pieces of prose that no claim says (7 of 10).
 * - `claim_not_seen` is 2 of 10.
 */
export const AUDIT_GOLD_CLAIM_FORMS: readonly LabelledPairClaimForm[] = [
	{
		id: 'audit-01',
		verdict: 'none',
		note: 'Dismissed before the thaw against still leading the watch the winter after it: a role that ends against a role that goes on, and "commands" is not one-valued, so there is no second value to put against the first.'
	},
	{
		id: 'audit-02',
		verdict: 'none',
		note: 'Whether a watch has a captain at all: the absence of a claim against a claim that there is one.'
	},
	{
		id: 'audit-03',
		verdict: 'none',
		note: 'Whether the Drowned Concord is still a live secret or already displaced: a status in prose with no claim behind it.'
	},
	{
		id: 'audit-04',
		verdict: 'seen',
		note: 'Sera Voss works the Cistern Quarter / is posted to the Bell Quarter: `located in` twice, one-valued. Case sera-voss-in-two-quarters.'
	},
	{
		id: 'audit-05',
		verdict: 'none',
		note: 'Present through the Sable Winter or absent until it ended: no claim says where she was during an event.'
	},
	{
		id: 'audit-06',
		verdict: 'none',
		note: 'A month later against the same week, an appointment against a purchase: a timeline and a mechanism in prose.'
	},
	{
		id: 'audit-07',
		verdict: 'claim_not_seen',
		note: 'Who owns the harbour seal: `owns` twice with different owners, but `owns` is one-to-many from the owner and not one-valued per subject, and no rule reads the object end of a cardinality.'
	},
	{
		id: 'audit-08',
		verdict: 'claim_not_seen',
		note: 'Who owns the Brackish Hand: the same shape as audit-07, `owns` with two owners.'
	},
	{
		id: 'audit-09',
		verdict: 'none',
		note: 'Whether Corvin Ashe still holds the Lantern Quarter debt or forgave it: an amount and an act, in prose.'
	},
	{
		id: 'audit-10',
		verdict: 'none',
		note: 'Whether the ice cracked all at once or melted over two seasons: how fast, which is no predicate.'
	}
];
