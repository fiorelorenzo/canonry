// SPEC.md §4.4, §5.1, guardrail 1. This module is the exclusive writer of canon from a
// proposal - "nothing else in the codebase may write canon from a proposal" - so every
// path that turns a proposal's outcome into a change lives here, in one transaction each,
// never split across a caller and this file.
import { and, eq, desc, inArray, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import {
	aliasKey,
	bareNameKey,
	entriesNamed,
	mergeAliasTexts,
	normalizeAliases,
	readAliases,
	removeMentionSentences,
	resolveMentionName,
	unlinkMentions,
	type MentionMatch,
	type EntityAlias
} from '@canonry/lang';
import type { Db } from '../client.js';
import { languageFromAcceptedPatch, uniqueEntitySlug } from './entities.js';
import {
	forgetSentencesNaming,
	isReadingDraft,
	readingDraftSource,
	restoreReadings
} from './readings.js';
import {
	NAME_TAKEN,
	rawAliasesOf,
	textOfAlias,
	withLeftOff,
	withoutTakenAliases,
	type LeftOffAlias
} from './taken-names.js';
import { bareKeyOf, entriesGoingBy } from './entry-names.js';
import {
	attachCardPictures,
	detachCardPictures,
	readCardPictures,
	takenPictures
} from './card-pictures.js';
import { keepPatch } from './kept.js';
import {
	leaveOffTakenNames,
	sightingsOf,
	type RelationTypeVocabPatch,
	type RelationTypeWaitingRelation
} from './import.js';
import { entity } from '../schema/entity.js';
import { importJob } from '../schema/source.js';
import { entityKind, entityKindAdmitted } from '../schema/entity-kind.js';
import { validateClaim, type ClaimViolation } from '../schema/claim-rules.js';
import { validateClaimInterval, type ClaimIntervalViolation } from '../schema/claim-interval.js';
import {
	defaultProposalOrigin,
	PARSED_IMPORT_MODEL_ID,
	type ProposalOrigin
} from '../schema/proposal-origin.js';
import { existingSessionOrdinals } from './sessions.js';
import { refreshConstraintFlags } from './constraint-flags.js';
import { entityNeighbourIds, lockDerivation, refreshDerivedClaims } from './derived-claims.js';
import {
	entityKindIndexForUniverse,
	resolveEntityKindId,
	UnknownEntityKindError
} from './entity-kinds.js';
import type {
	AuthorKind,
	ProposalKind,
	ProposalOutcome,
	ProposalPlanStatus,
	ProposalTrigger
} from '../schema/enums.js';
import type { EntityKindKey } from '../schema/entity-kind.js';
import { operationPrice } from '../schema/prices.js';
import { proposal, proposalPlan } from '../schema/proposal.js';
import { claim, type ClaimLiteral } from '../schema/claim.js';
import { relationType } from '../schema/relation.js';
import { revision } from '../schema/revision.js';
import {
	applyDraft,
	draftBase,
	type DraftText,
	type EntityUpdatePatchShape
} from './draft-base.js';
import { withdrawHiddenText } from './revealed.js';
import { cardPlot, keptFromPlayers } from './plot.js';
import {
	revertTypeChanges,
	snapshotTypes,
	typeChanges,
	type AcceptedWrite
} from './type-writes.js';
import { widenWithPartner } from './relation-types.js';
import { releaseKeptCopies, syncKeptCopies } from './link-marks.js';
import { READING_WRONG_REASON } from './reading-corrections.js';

export type ProposalRow = typeof proposal.$inferSelect;
export type ProposalPlanRow = typeof proposalPlan.$inferSelect;

export class ProposalNotFoundError extends Error {
	constructor(proposalId: string) {
		super(`no proposal row for id "${proposalId}"`);
		this.name = 'ProposalNotFoundError';
	}
}

/** LOR-1689: the entry has moved on from the text an `update` was drafted against, in a passage
 * the draft touches (`applyDraft`). Writing the draft would revert what came in between, so the
 * accept refuses and nothing is written. `currentText` is what the entry says now, for the card to
 * show beside the draft. A `ProposalNotFoundError` for the reason the ones below are. */
export class ProposalStaleError extends ProposalNotFoundError {
	constructor(
		proposalId: string,
		readonly currentText: string
	) {
		super(proposalId);
		this.message = `proposal "${proposalId}" rewrites a passage the entry has changed since it was drafted: reject it, or make the change in the entry`;
		this.name = 'ProposalStaleError';
	}
}

/** LOR-1313: a `value_claim` proposal, or a claim interval a proposal carries, that the world no
 * longer admits: the subject's kind left the predicate's domain, the predicate changed what it
 * holds, an end of the interval names a session that is gone. Nothing was written. A
 * `ProposalNotFoundError` for the reason `ProposalEntityKindMissingError` is one: every accept
 * route already answers that with a 409 and its message, and what the proposal needs to land is
 * gone in the same sense a proposal row that is gone is. The codes are the claim rules' own
 * (`validateClaim`, `validateClaimInterval`) so a surface can say which. */
export class ProposalClaimRefusedError extends ProposalNotFoundError {
	constructor(
		proposalId: string,
		readonly violations: readonly (
			ClaimViolation | ClaimIntervalViolation | 'sessionMissing' | 'alreadyStated'
		)[]
	) {
		super(proposalId);
		this.message = violations.includes('alreadyStated')
			? `proposal "${proposalId}" asserts a claim the world already says, from the same kind of source: reject it`
			: `proposal "${proposalId}" asserts a claim the world no longer admits (${violations.join(', ')}): reject it, or change the world and ask again`;
		this.name = 'ProposalClaimRefusedError';
	}
}

/** A `create`/`draft_entity` proposal names an entity kind its universe no longer has (the GM
 * deleted it after the proposal was drafted). Deleting a kind is refused while a pending
 * proposal names it, so this is the path a race or an older proposal takes. It is a
 * `ProposalNotFoundError` on purpose: every accept route already answers that with a 409 and
 * its message, and what the proposal needs to land (its kind) is gone in the same sense a
 * proposal row that is gone is. */
export class ProposalEntityKindMissingError extends ProposalNotFoundError {
	constructor(
		proposalId: string,
		readonly kindKey: string
	) {
		super(proposalId);
		this.message = `proposal "${proposalId}" files an entry under the kind "${kindKey}", which this universe no longer has: reject it, or add the kind back`;
		this.name = 'ProposalEntityKindMissingError';
	}
}

/** LOR-2006: an import rewrote or added to the card after the GM was shown it, so nothing is
 * accepted: the card is shown again. */
export class ProposalChangedError extends ProposalNotFoundError {
	constructor(proposalId: string) {
		super(proposalId);
		this.name = 'ProposalChangedError';
		this.message = `proposal "${proposalId}" changed since it was shown`;
	}
}

/** How many times a card's content was changed after it was filed. */
export function cardVersion(evidence: unknown): number {
	return (evidence as { version?: number } | null)?.version ?? 0;
}

/** Whether the GM rewrote a waiting card, its name and kind included (LOR-2258). */
export function gmEdits(row: { patch: unknown }): number {
	return (row.patch as { edits?: number } | null)?.edits ?? 0;
}

/** The version of a card as it is shown: what imports changed of it, and what the GM did. The
 * GM's count is in the patch, which every card has; the evidence of some is a list. */
export function shownVersion(row: { patch: unknown; evidence: unknown }): number {
	return cardVersion(row.evidence) + gmEdits(row);
}

export class ProposalPlanNotFoundError extends Error {
	constructor(planId: string) {
		super(`no proposal_plan row for id "${planId}"`);
		this.name = 'ProposalPlanNotFoundError';
	}
}

export class ProposalAlreadyDecidedError extends Error {
	constructor(proposalId: string, outcome: ProposalOutcome) {
		super(`proposal "${proposalId}" was already decided (outcome: ${outcome})`);
		this.name = 'ProposalAlreadyDecidedError';
	}
}

/** decision C3: a candidate is droppable only "before any diff is generated". Once
 * `recordProposalDiff` has written a real patch, the candidate has to be rejected instead
 * (SPEC.md §5.1 step 5), not dropped for free. */
export class ProposalHasDiffError extends Error {
	constructor(proposalId: string) {
		super(
			`proposal "${proposalId}" already has a diff; drop only applies before a diff is generated - reject it instead`
		);
		this.name = 'ProposalHasDiffError';
	}
}

/** Guardrail 7 (SPEC.md §5.2) and issue #55: an audit flag reports that two statements
 * disagree, it is a question addressed to the GM and never a change waiting to be
 * applied. `kind: 'flag'` therefore carries no patch and has no accept path at all -
 * refusing it here, rather than leaving the generic "unhandled kind" error to catch it
 * by accident, is what keeps a flag from ever picking up an "accepted" outcome the §14
 * accept-rate query would otherwise have to filter out by trigger to stay honest. The
 * only decision a flag can register is `rejectProposal` ("Dismiss"), which writes no
 * revision and touches no entity. */
export class ProposalCannotBeAcceptedError extends Error {
	constructor(proposalId: string, kind: ProposalKind) {
		super(
			`proposal "${proposalId}" is kind '${kind}' and carries no patch to apply; ` +
				`an audit flag is a question, not a change - dismiss it with rejectProposal instead`
		);
		this.name = 'ProposalCannotBeAcceptedError';
	}
}

/** issue #160: the fallback when a `create`/`draft_entity` accept loses a race onto
 * `entity_universe_slug_key` - two proposals, from the same import job or two different
 * ones, that both slugify to the same name. There is no "who is right" to compute here,
 * so this is only ever thrown when the fallback itself cannot find the entity that must
 * have just won the race (see `foldCreateProposalOntoExistingSlug`) - the ordinary case
 * never reaches it, the losing accept folds onto the winner's entity instead. */
export class EntitySlugCollisionUnresolvedError extends Error {
	constructor(proposalId: string, slug: string) {
		super(`proposal "${proposalId}" collided on slug "${slug}" but no entity holds that slug`);
		this.name = 'EntitySlugCollisionUnresolvedError';
	}
}

/** #191: `allowed_from`/`allowed_to` is a constraint, not a comment, with one meaning on
 * both the shipped catalogue and a universe's own types - a relation may only join entity
 * types the type admits. Enforced right here, where the row is actually written (this
 * module is the exclusive writer of canon from a proposal), not only checked earlier and
 * then trusted - a real error, never a silent drop. #189's resolver is what turns "this
 * pair is not admitted" into a `widen-proposed` a GM can accept instead of a proposal
 * failing here; this is the backstop for anything that reaches accept without having gone
 * through it.
 *
 * Issue #628: the refusal stays, and it now carries what a GM would need to act on it. The
 * check is right and the timing is not negotiable - the endpoints' types are only final
 * once the GM has accepted them, so this is the first moment the real pair is knowable -
 * but "cannot be accepted" with nothing else in it left the GM with a failed click and no
 * route. `addFrom`/`addTo` name exactly the widening that would admit this pair, and
 * `shipped` says whether that widening is possible at all: a `universe_id`-null row only
 * ever changes through a migration (`resolveAdmissionGap`'s own comment), so a gap on a
 * shipped type needs a universe-scoped fork rather than a widen. */
export class RelationTypeNotAdmittedError extends Error {
	constructor(
		proposalId: string,
		readonly relationTypeId: string,
		readonly typeLabel: string,
		readonly fromType: EntityKindKey,
		readonly toType: EntityKindKey,
		/** The entity type missing from `allowed_from`, absent when that end is admitted
		 * and only the other one is not. */
		readonly addFrom: EntityKindKey | null,
		readonly addTo: EntityKindKey | null,
		/** True for a shipped catalogue row (`universe_id` null), which cannot be widened. */
		readonly shipped: boolean,
		/** Issue #648: the type's `key` (#195) next to its stored label, because that is what
		 * every other surface renders one of the shipped ten through - their words come from
		 * the i18n bundle keyed on this (#196, decision L1: a shipped label is interface
		 * furniture, not the GM's writing). Without it the refusal's own sentence said
		 * `"member of"` in the middle of Italian prose, on a card whose heading two lines up
		 * read "membro di". A universe's own type has no bundle entry and falls back to
		 * `typeLabel`, which is the same chain `relationTypeDisplayLabel` already uses. */
		readonly typeKey: string = ''
	) {
		super(
			`proposal "${proposalId}" cannot be accepted: relation type "${typeLabel}" does not admit ${fromType} -> ${toType}`
		);
		this.name = 'RelationTypeNotAdmittedError';
	}
}

/** Issue #613: a relation whose endpoint entity is still one of an import's own pending
 * `create` proposals cannot be written, and refusing it here rather than at the FK is what
 * makes the queue's ordering legible: the message names the proposal the GM has to accept
 * first instead of a constraint name. */
export class RelationEndpointNotAcceptedError extends Error {
	constructor(
		proposalId: string,
		readonly waitingOnProposalIds: string[]
	) {
		super(
			`proposal "${proposalId}" is a relation whose endpoint entry does not exist yet: accept ${waitingOnProposalIds.join(', ')} first`
		);
		this.name = 'RelationEndpointNotAcceptedError';
	}
}

function isEmptyPatch(patch: unknown): boolean {
	return (
		typeof patch === 'object' &&
		patch !== null &&
		!Array.isArray(patch) &&
		Object.keys(patch).length === 0
	);
}

/** Issue #508: the one chargeable operation a plan's trigger prices *per candidate*. This
 * is the unit `proposal_plan.estimated_credits` is made of (see that column's own comment
 * in schema/proposal.ts), so it is also the amount every path that takes a candidate out
 * of `pending` has to move the column by. Null for a trigger whose plan carries no
 * per-candidate figure at all: an import's cost is per document rather than per proposal
 * (`import.document`, charged by the job runner), and a table quick action's plan is
 * written with an estimate of zero on purpose.
 *
 * Declared as a total record rather than a partial one so that adding a seventh trigger to
 * `proposal_trigger` fails to compile until somebody says which operation prices it - the
 * alternative is a new trigger silently getting a zero unit and a column that never moves.
 * The writers charge these same operations by name (`packages/copilot`'s propagate.ts,
 * audit.ts, complete.ts and ask.ts); this map is what keeps the arithmetic on the
 * column in one place instead of once per caller. */
const PER_CANDIDATE_OPERATION: Record<ProposalTrigger, string | null> = {
	save: 'propagate.diff',
	audit: 'audit.flag',
	complete: 'entry.complete',
	ask: 'propagate.diff',
	table: null,
	import: null,
	// A GM's own predicate: no model ran, so there is nothing to price (LOR-1231).
	manual: null,
	// A propose tool's text was drafted by the caller's own model, outside Canonry (LOR-1313).
	tool: null,
	// A constraint flag is raised by rules over claims: no model ran (LOR-1306).
	rules: null
};

/** A missing price row means the catalogue was edited by hand: `priceOf` throws for an
 * unpriced operation precisely so a silent zero cannot make something free by accident
 * (SPEC.md §15). Here it deliberately reads as zero instead of throwing, because the
 * caller is an accept, a reject or a drop: refusing a GM's decision over a pricing row is
 * worse than leaving one plan's estimate too high, and nothing about the decision itself
 * depends on the number. */
async function perCandidateCredits(tx: Queryable, trigger: ProposalTrigger): Promise<number> {
	const operation = PER_CANDIDATE_OPERATION[trigger];
	if (!operation) return 0;
	const [row] = await tx
		.select({ credits: operationPrice.credits })
		.from(operationPrice)
		.where(eq(operationPrice.operation, operation))
		.limit(1);
	return row?.credits ?? 0;
}

/** Issue #508: the single place `proposal_plan.estimated_credits` moves. Called with -1 by
 * every path that takes a candidate out of `pending` (accept, reject, drop) and with +1 by
 * the one path that puts it back (`undoAcceptedProposal`), always inside the caller's own
 * transaction and after the proposal row is already locked, so the two locks are always
 * taken in the same order (proposal, then plan) and a concurrent accept and drop on one
 * plan queue instead of deadlocking.
 *
 * Clamped at zero rather than allowed negative: a plan whose stored estimate was already
 * lower than its candidates are worth (every plan written before this issue) walks down to
 * zero and stops, instead of turning into a negative number no reader knows how to show. */
export async function shiftPlanEstimate(
	tx: Queryable,
	planId: string,
	openCandidateDelta: -1 | 1
): Promise<ProposalPlanRow> {
	const [plan] = await tx
		.select()
		.from(proposalPlan)
		.where(eq(proposalPlan.id, planId))
		.for('update')
		.limit(1);
	if (!plan) throw new ProposalPlanNotFoundError(planId);

	const unit = await perCandidateCredits(tx, plan.trigger);
	// Rounded to `estimated_credits`'s own numeric(12,4) scale: repeated float subtraction of
	// a price like 0.3 otherwise leaves 0.7999999999999999 in a column that holds four
	// decimals, and the difference reads as a figure that never quite reaches zero.
	const next =
		Math.round(Math.max(0, plan.estimatedCredits + openCandidateDelta * unit) * 10_000) / 10_000;
	if (next === plan.estimatedCredits) return plan;

	const [updated] = await tx
		.update(proposalPlan)
		.set({ estimatedCredits: next })
		.where(eq(proposalPlan.id, plan.id))
		.returning();
	if (!updated) throw new Error('shiftPlanEstimate: update returned no plan row');
	return updated;
}

// ---------------------------------------------------------------------------
// Issue #613: relation proposals whose endpoint entity is another proposal.
//
// One import writes the whole page tree at once, so on a first import both ends of every
// parent/subpage relation are entries the same job is only proposing. Such a relation is a
// real, pending `relation` proposal from the start, with the endpoint named by the proposal
// that will create the entity (`target_entity_proposal_id` /
// `related_entity_proposal_id`, whose own comment in schema/proposal.ts carries the state
// table). The three functions below are the whole lifecycle of that pointer, and every one
// of them is bookkeeping on a still-pending row rather than a write to canon:
//
//  - `resolveRelationEndpoints` runs inside an entity accept and fills in the entity id the
//    accept just created, which makes the relation acceptable and nothing more;
//  - `supersedeRelationsWaitingOn` runs inside a reject and settles the relations that can
//    now never resolve, as `superseded` rather than `rejected` (see the call site for the
//    argument);
//  - `unresolveRelationEndpoints` runs inside an undo and puts the pointer back, so C6's
//    few-seconds undo leaves the queue exactly where it was instead of letting the FK
//    cascade take the relation away with the entity.
// ---------------------------------------------------------------------------

/** Fills in `target_entity_id` / `related_entity_id` on every still-pending relation
 * proposal that named `endpointProposalId` as the proposal behind that end. The proposal id
 * stays where it is: it is the provenance a review screen shows and the key the undo below
 * reads. Returns how many rows moved, for a caller that wants to say so. */
async function resolveRelationEndpoints(
	tx: Queryable,
	endpointProposalId: string,
	entityId: string
): Promise<number> {
	const target = await tx
		.update(proposal)
		.set({ targetEntityId: entityId })
		.where(
			and(
				eq(proposal.targetEntityProposalId, endpointProposalId),
				eq(proposal.outcome, 'pending'),
				isNull(proposal.targetEntityId)
			)
		)
		.returning({ id: proposal.id });
	const related = await tx
		.update(proposal)
		.set({ relatedEntityId: entityId })
		.where(
			and(
				eq(proposal.relatedEntityProposalId, endpointProposalId),
				eq(proposal.outcome, 'pending'),
				isNull(proposal.relatedEntityId)
			)
		)
		.returning({ id: proposal.id });
	return new Set([...target, ...related].map((row) => row.id)).size;
}

/**
 * The other direction, and the one that is easy to miss: a relation proposal *written
 * after* the entry at one of its ends was already decided.
 *
 * `resolveRelationEndpoints` above only fires from inside an accept, so it can only reach
 * relations that already exist. Two paths write a relation proposal later than that. A
 * vocabulary accept (decision K1) unblocks relations that were held while the question was
 * open, and by then their endpoints have very often been accepted already: on the OneNote
 * notebook that was 164 of 203 relations left waiting on entries that existed, which is
 * the same silent loss this issue is about wearing a different hat. And the onboarding
 * live feed lets a GM accept or reject a `create` while the import is still running, so
 * even the plan's own insert can land after its endpoint was decided.
 *
 * So every path that writes a relation proposal with a proposal-shaped endpoint calls this
 * immediately afterwards, in the same transaction:
 *
 *  - endpoint accepted: fill in the entity id it produced, exactly as the accept would
 *    have. The entity is read through `applied_revision_id`, which is right for both a
 *    plain create and a create that folded onto an existing slug;
 *  - endpoint rejected or superseded: settle this relation `superseded` on the spot,
 *    rather than let it sit pending against an entry that is never coming;
 *  - endpoint still pending: leave it, which is the ordinary case.
 */
export async function reconcileRelationEndpoints(
	tx: Queryable,
	relationIds: string[]
): Promise<void> {
	if (relationIds.length === 0) return;
	const rows = await tx
		.select({
			id: proposal.id,
			targetEntityId: proposal.targetEntityId,
			relatedEntityId: proposal.relatedEntityId,
			targetEntityProposalId: proposal.targetEntityProposalId,
			relatedEntityProposalId: proposal.relatedEntityProposalId
		})
		.from(proposal)
		.where(inArray(proposal.id, relationIds));

	const endpointIds = new Set<string>();
	for (const row of rows) {
		if (!row.targetEntityId && row.targetEntityProposalId)
			endpointIds.add(row.targetEntityProposalId);
		if (!row.relatedEntityId && row.relatedEntityProposalId)
			endpointIds.add(row.relatedEntityProposalId);
	}
	if (endpointIds.size === 0) return;

	const endpoints = await tx
		.select({
			id: proposal.id,
			outcome: proposal.outcome,
			entityId: revision.entityId
		})
		.from(proposal)
		.leftJoin(revision, eq(revision.id, proposal.appliedRevisionId))
		.where(inArray(proposal.id, [...endpointIds]));
	const stateById = new Map(endpoints.map((row) => [row.id, row]));

	for (const row of rows) {
		const target = row.targetEntityId
			? null
			: row.targetEntityProposalId
				? stateById.get(row.targetEntityProposalId)
				: null;
		const related = row.relatedEntityId
			? null
			: row.relatedEntityProposalId
				? stateById.get(row.relatedEntityProposalId)
				: null;
		const gone = [target, related].some(
			(state) => state && state.outcome !== 'pending' && !state.entityId
		);
		if (gone) {
			await tx
				.update(proposal)
				.set({
					outcome: 'superseded',
					decidedAt: new Date(),
					rejectReason: RELATION_ENDPOINT_REJECTED
				})
				.where(eq(proposal.id, row.id));
			continue;
		}
		const patch: { targetEntityId?: string; relatedEntityId?: string } = {};
		if (target?.entityId) patch.targetEntityId = target.entityId;
		if (related?.entityId) patch.relatedEntityId = related.entityId;
		if (Object.keys(patch).length === 0) continue;
		await tx.update(proposal).set(patch).where(eq(proposal.id, row.id));
	}
}

/** The inverse, for `undoAcceptedProposal`: the entity this accept created is about to be
 * deleted, so any relation proposal that resolved onto it goes back to waiting on this
 * proposal. Scoped by the proposal id rather than by the entity id, because an ordinary
 * relation whose end was already canon has no endpoint proposal and must not be touched. */
async function unresolveRelationEndpoints(
	tx: Queryable,
	endpointProposalId: string
): Promise<void> {
	await tx
		.update(proposal)
		.set({ targetEntityId: null })
		.where(
			and(eq(proposal.targetEntityProposalId, endpointProposalId), eq(proposal.outcome, 'pending'))
		);
	await tx
		.update(proposal)
		.set({ relatedEntityId: null })
		.where(
			and(eq(proposal.relatedEntityProposalId, endpointProposalId), eq(proposal.outcome, 'pending'))
		);
}

/** Settles every still-pending relation proposal waiting on a proposal that has just been
 * rejected: without this they would sit `pending` forever, pointing at an entry that is
 * never going to exist, and the GM would have no way to see why they cannot be accepted.
 *
 * `superseded`, not `rejected`, and the distinction is load-bearing rather than tidy: the
 * GM decided the *entry*, not the relation, and `proposal_outcome`'s own comment says that
 * counting an undecided proposal as a rejection poisons the accept rate SPEC.md §14 makes
 * the deciding metric. `reject_reason` still carries a machine-readable word, because a
 * settled row with no reason is exactly the silent no-op this issue is about.
 *
 * Returns the ids it settled. */
async function supersedeRelationsWaitingOn(
	tx: Queryable,
	endpointProposalId: string
): Promise<string[]> {
	const settled = await tx
		.update(proposal)
		.set({
			outcome: 'superseded',
			decidedAt: new Date(),
			rejectReason: RELATION_ENDPOINT_REJECTED
		})
		.where(
			and(
				eq(proposal.outcome, 'pending'),
				or(
					eq(proposal.targetEntityProposalId, endpointProposalId),
					eq(proposal.relatedEntityProposalId, endpointProposalId)
				)
			)
		)
		.returning({ id: proposal.id });
	return settled.map((row) => row.id);
}

const TYPE_QUESTIONS = [
	'relation_type_reuse',
	'relation_type_widen',
	'relation_type_new'
] as const satisfies readonly ProposalKind[];

/** The type questions in `outcome` that have a link naming `endpointProposalId`, and of each,
 * whether any of its links can still be made. */
async function typeQuestionsNaming(
	tx: Queryable,
	endpointProposalId: string,
	outcome: SQL | undefined
): Promise<{ id: string; dead: boolean }[]> {
	const questions = await tx
		.select({ id: proposal.id, patch: proposal.patch })
		.from(proposal)
		.where(
			and(
				outcome,
				inArray(proposal.kind, TYPE_QUESTIONS),
				sql`${proposal.patch} -> 'relations' @> any (array[
					jsonb_build_array(jsonb_build_object('fromProposalId', ${endpointProposalId}::text)),
					jsonb_build_array(jsonb_build_object('toProposalId', ${endpointProposalId}::text))])`
			)
		);
	if (questions.length === 0) return [];
	const linksOf = (patch: unknown) => (patch as RelationTypeVocabPatch).relations;
	const gone = await goneEndpoints(
		tx,
		questions.flatMap(({ patch }) =>
			linksOf(patch).flatMap((link) => [link.fromProposalId, link.toProposalId])
		)
	);
	return questions.map(({ id, patch }) => ({
		id,
		dead: linksOf(patch).every(
			(link) => gone.has(link.fromProposalId ?? '') || gone.has(link.toProposalId ?? '')
		)
	}));
}

/** Which of these proposed entries will never be made. */
export async function goneEndpoints(
	db: Pick<Db, 'select'>,
	ids: readonly (string | null | undefined)[]
): Promise<Set<string>> {
	const asked = [...new Set(ids.filter((id): id is string => typeof id === 'string'))];
	if (asked.length === 0) return new Set();
	const rows = await db
		.select({ id: proposal.id })
		.from(proposal)
		.where(
			and(
				inArray(proposal.id, asked),
				inArray(proposal.outcome, ['rejected', 'superseded']),
				isNull(proposal.appliedRevisionId),
				sql`${proposal.rejectReason} is distinct from 'same_as'`
			)
		);
	return new Set(rows.map((row) => row.id));
}

/** The `reject_reason` of a name a reading asked about that an entry goes by. */
const NAME_ANSWERED = 'name_answered';

/** A name a reading asked about is answered once an entry goes by it, and asked again when the
 * accept that made the entry is taken back. */
async function settleAnsweredNames(tx: Queryable, universeId: string): Promise<void> {
	const asked = await tx
		.select({
			id: proposal.id,
			outcome: proposal.outcome,
			name: sql<string>`${proposal.patch} ->> 'name'`
		})
		.from(proposal)
		.where(
			and(
				eq(proposal.universeId, universeId),
				eq(proposal.kind, 'draft_entity'),
				eq(proposal.trigger, 'save'),
				isNull(proposal.planId),
				or(
					eq(proposal.outcome, 'pending'),
					and(eq(proposal.outcome, 'superseded'), eq(proposal.rejectReason, NAME_ANSWERED))
				)
			)
		);
	if (asked.length === 0) return;
	const entries = await entriesGoingBy(
		tx,
		universeId,
		asked.map((row) => row.name)
	);
	const answered = (name: string) => entriesNamed(entries, name).length > 0;
	const settle = asked.filter((row) => row.outcome === 'pending' && answered(row.name));
	const revive = asked.filter((row) => row.outcome !== 'pending' && !answered(row.name));
	if (settle.length > 0) {
		await tx
			.update(proposal)
			.set({ outcome: 'superseded', rejectReason: NAME_ANSWERED, decidedAt: new Date() })
			.where(
				inArray(
					proposal.id,
					settle.map((row) => row.id)
				)
			);
	}
	if (revive.length > 0) {
		await tx
			.update(proposal)
			.set({ outcome: 'pending', rejectReason: null, decidedAt: null })
			.where(
				inArray(
					proposal.id,
					revive.map((row) => row.id)
				)
			);
	}
}

/** The `reject_reason` a relation carries when its endpoint entry was rejected. A stable
 * word rather than a sentence, because it is read by the review screen (which localises it)
 * and by the accept-rate query (which excludes it), not by a person. */
export const RELATION_ENDPOINT_REJECTED = 'endpoint_rejected';

export interface CreateProposalPlanCandidate {
	kind: ProposalKind;
	targetEntityId: string | null;
	relationTypeId?: string | null;
	relatedEntityId?: string | null;
	/** Issue #613: this relation candidate's "from" end is not an entity yet, it is the
	 * candidate at this index in this same `candidates` array (an import's own `create`
	 * for the entry, which has no row and therefore no id until this insert runs). Resolved
	 * to `proposal.target_entity_proposal_id` inside the same transaction, so a relation row
	 * never exists with both an unset entity and an unset proposal at one end - a state no
	 * reader could interpret and no accept could refuse legibly.
	 *
	 * An index rather than an id because that is all a caller can honestly know before the
	 * insert, and it cannot name a row outside this plan by accident. Ignored for any kind
	 * other than `relation`. */
	targetEntityProposalIndex?: number | null;
	/** The same for the "to" end. */
	relatedEntityProposalIndex?: number | null;
	/** Issue #613, the other half: an endpoint that is a `create` proposal an *earlier*
	 * document in this same job already wrote (issue #160's fold), so its id is known and
	 * no index is needed. Exactly one of this and the index above is ever set for one end.
	 */
	targetEntityProposalId?: string | null;
	relatedEntityProposalId?: string | null;
	rationale: string;
	/** Shape is the writer's (packages/copilot's `CandidateEvidence[]` for propagation) -
	 * this module never interprets it, only stores and returns it. */
	evidence: unknown;
	/** LOR-1313: the diff, for a writer that has it when it writes the candidate (a propose
	 * tool's call carries its whole text). Omitted, a candidate lands with `{}`, "no diff yet", as
	 * before. A candidate that arrives with its patch needs no second `recordProposalDiff`, and is
	 * never visible as one still waiting for a diff. */
	patch?: unknown;
	rank: number;
	/** Issue #508: what this candidate has already cost, when its trigger pays for it the
	 * moment it is written. An audit flag is the case that needs it: the flag is fully
	 * drafted and charged (`audit.flag`) by the time the plan row exists, so its row
	 * figure is a real number rather than the 0 it used to carry, and the plan screen's
	 * per-row credits mean something for that trigger too. Omitted (0) for a candidate
	 * whose work has not happened yet: a propagation candidate is priced later, by
	 * `recordProposalDiff`, when the `propagate.diff` charge actually lands. */
	credits?: number;
}

export interface CreateProposalPlanInput {
	universeId: string;
	trigger: ProposalTrigger;
	triggerEntityId?: string | null;
	triggerRevisionId?: string | null;
	/** The import run this plan came from, for trigger = 'import'. Omit or pass null for
	 * any other trigger. */
	importJobId?: string | null;
	summary: string;
	/** LOR-1313: who produced these proposals, which every card shows (`proposal.origin`).
	 * Omitted, it is what the trigger implies (`defaultProposalOrigin`): an import's, a GM's own
	 * predicate, otherwise the Loremaster. A tool call always says its own. */
	origin?: ProposalOrigin;
	/** LOR-1313: `spent` for a plan whose candidates are all written with their diffs already
	 * (the plan screen's checklist is for diffs still to be paid for), `ready` otherwise, which is
	 * what every plan was before. */
	status?: 'ready' | 'spent';
	candidateCap: number | null;
	/** Issue #508: what the candidates in this plan are worth at today's prices, which is
	 * what `proposal_plan.estimated_credits` means (that column's own comment in
	 * schema/proposal.ts is the definition). A caller writing a plan whose trigger prices
	 * per candidate passes `candidates.length` times that trigger's per-candidate price,
	 * and nothing else: a plan-level charge that has already been spent (propagation's
	 * `propagate.plan` ranking pass) does not belong in it, because from here on every
	 * accept, reject and drop moves this figure by exactly one candidate's price. */
	estimatedCredits: number;
	/** SPEC.md §17: the interface language the plan's own speech was written in, applied to every
	 * proposal in it, because one plan has one caller and therefore one reader. This is not the
	 * language of the canon these proposals edit: that lives per entry on `entity.language`, and
	 * a proposal legitimately carries both at once. Recorded so accept rate can be read per
	 * locale, which is the only way to notice that Italian proposals are being accepted at half
	 * the English rate while the aggregate stays healthy. */
	locale?: string | null;
	candidates: CreateProposalPlanCandidate[];
}

export interface CreateProposalPlanResult {
	plan: ProposalPlanRow;
	proposals: ProposalRow[];
}

/** issue #50: writes the readable, editable plan and its per-candidate placeholder rows in
 * one transaction. Every candidate lands with `patch: {}` - "no diff yet" - which is what
 * `dropCandidateFromPlan` and `recordProposalDiff` use to tell an undiffed candidate apart
 * from one whose diff (and its `propagate.diff` charge) has already been written. */
export async function createProposalPlan(
	db: Db,
	input: CreateProposalPlanInput
): Promise<CreateProposalPlanResult> {
	return db.transaction(async (tx) => {
		const [plan] = await tx
			.insert(proposalPlan)
			.values({
				universeId: input.universeId,
				trigger: input.trigger,
				triggerEntityId: input.triggerEntityId ?? null,
				triggerRevisionId: input.triggerRevisionId ?? null,
				importJobId: input.importJobId ?? null,
				summary: input.summary,
				status: input.status ?? 'ready',
				estimatedCredits: input.estimatedCredits,
				candidateCap: input.candidateCap
			})
			.returning();
		if (!plan) throw new Error('createProposalPlan: insert returned no plan row');
		if (input.candidates.length === 0) return { plan, proposals: [] };

		const origin = input.origin ?? defaultProposalOrigin(input.trigger);
		// LOR-1979: what arrives drafted is checked here, the way a later diff is.
		const patches: unknown[] = [];
		for (const candidate of input.candidates) {
			patches.push(
				candidate.patch === undefined
					? {}
					: await keepPatch(tx, {
							universeId: input.universeId,
							origin,
							entryId: candidate.targetEntityId ?? null,
							patch: candidate.patch,
							strictness: 'stated'
						})
			);
		}
		const proposals = await tx
			.insert(proposal)
			.values(
				input.candidates.map((candidate, index) => ({
					universeId: input.universeId,
					planId: plan.id,
					trigger: input.trigger,
					kind: candidate.kind,
					targetEntityId: candidate.targetEntityId,
					relationTypeId: candidate.relationTypeId ?? null,
					relatedEntityId: candidate.relatedEntityId ?? null,
					targetEntityProposalId: candidate.targetEntityProposalId ?? null,
					relatedEntityProposalId: candidate.relatedEntityProposalId ?? null,
					patch: patches[index],
					rationale: candidate.rationale,
					evidence: candidate.evidence,
					origin,
					rank: candidate.rank,
					credits: candidate.credits ?? 0,
					locale: input.locale ?? null,
					outcome: 'pending' as const
				}))
			)
			.returning();

		// Issue #613: the second half of the insert, and it has to be a second statement
		// because a candidate naming a sibling by index is naming a row whose id the
		// database only just chose. Same transaction, so nothing outside it ever sees a
		// relation candidate with an unset endpoint at both ends.
		const endpointUpdates = input.candidates.flatMap((candidate, index) => {
			const targetIndex = candidate.targetEntityProposalIndex;
			const relatedIndex = candidate.relatedEntityProposalIndex;
			if (targetIndex == null && relatedIndex == null) return [];
			const row = proposals[index];
			if (!row) return [];
			const patch: { targetEntityProposalId?: string; relatedEntityProposalId?: string } = {};
			if (targetIndex != null) {
				const referenced = proposals[targetIndex];
				if (!referenced) {
					throw new Error(
						`createProposalPlan: candidate ${index} names targetEntityProposalIndex ${targetIndex}, which is not a candidate in this plan`
					);
				}
				patch.targetEntityProposalId = referenced.id;
			}
			if (relatedIndex != null) {
				const referenced = proposals[relatedIndex];
				if (!referenced) {
					throw new Error(
						`createProposalPlan: candidate ${index} names relatedEntityProposalIndex ${relatedIndex}, which is not a candidate in this plan`
					);
				}
				patch.relatedEntityProposalId = referenced.id;
			}
			return [{ id: row.id, patch }];
		});
		// Every relation candidate that arrived with an endpoint proposal id of its own,
		// index-resolved or passed in: both need reconciling against that proposal's current
		// state, because a GM watching the onboarding live feed can decide an entry while the
		// import that proposed it is still running.
		const endpointRelationIds = [
			...endpointUpdates.map((update) => update.id),
			...input.candidates.flatMap((candidate, index) =>
				(candidate.targetEntityProposalId ?? candidate.relatedEntityProposalId) && proposals[index]
					? [proposals[index]!.id]
					: []
			)
		];
		if (endpointRelationIds.length === 0) return { plan, proposals };

		for (const update of endpointUpdates) {
			await tx.update(proposal).set(update.patch).where(eq(proposal.id, update.id));
		}
		await reconcileRelationEndpoints(tx, [...new Set(endpointRelationIds)]);
		const resolved = await tx
			.select()
			.from(proposal)
			.where(
				inArray(
					proposal.id,
					proposals.map((row) => row.id)
				)
			);
		const byId = new Map(resolved.map((row) => [row.id, row]));
		return { plan, proposals: proposals.map((row) => byId.get(row.id) ?? row) };
	});
}

export interface DropCandidateResult {
	plan: ProposalPlanRow;
	dropped: ProposalRow;
}

/** `reject_reason` of a candidate the GM took off a plan before it was drafted. */
const DROPPED_FROM_PLAN = 'dropped_from_plan';

/** decision C3: the GM can drop an entry from the plan before any diff is generated.
 * Settled `superseded` and not `rejected`, since nothing was proposed for the GM to turn down,
 * and kept so the drop can be undone (`reopenProposal`).
 * Issue #508: takes the dropped candidate's own worth off `proposal_plan.estimated_credits`
 * at the price its plan's trigger implies, which for an audit plan is `audit.flag` and not
 * `propagate.diff`. That distinction was invisible while both rows read 1 credit, and an
 * admin repricing either one unmasked it. */
export async function dropCandidateFromPlan(
	db: Db,
	input: {
		universeId: string;
		proposalId: string;
		/** Nobody decided: the writer had nothing to say, or a newer draft covers it. Not kept. */
		discard?: boolean;
	}
): Promise<DropCandidateResult> {
	const { universeId, proposalId, discard = false } = input;
	return db.transaction(async (tx) => {
		const [existing] = await tx
			.select()
			.from(proposal)
			.where(and(eq(proposal.id, proposalId), eq(proposal.universeId, universeId)))
			.for('update')
			.limit(1);
		if (!existing) throw new ProposalNotFoundError(proposalId);
		if (existing.outcome !== 'pending') {
			throw new ProposalAlreadyDecidedError(proposalId, existing.outcome);
		}
		if (!existing.planId) throw new Error(`proposal "${proposalId}" has no plan to drop from`);
		if (!isEmptyPatch(existing.patch)) throw new ProposalHasDiffError(proposalId);

		const updatedPlan = await shiftPlanEstimate(tx, existing.planId, -1);

		if (discard) await tx.delete(proposal).where(eq(proposal.id, proposalId));
		else {
			await tx
				.update(proposal)
				.set({ outcome: 'superseded', rejectReason: DROPPED_FROM_PLAN, decidedAt: new Date() })
				.where(eq(proposal.id, proposalId));
		}

		return { plan: updatedPlan, dropped: existing };
	});
}

/**
 * Takes a "no" back: a proposal the GM rejected, or a candidate they dropped from a plan, waits
 * again, with the links that were waiting on it, except one whose other end was rejected too.
 * An import's card takes back the names its rejection gave to others. A corrected reading is
 * undone by `unmarkReadingWrong`.
 */
export async function reopenProposal(
	db: Db,
	input: { universeId: string; proposalId: string }
): Promise<ProposalRow> {
	return db.transaction(async (tx) => {
		await lockImportCards(tx, input.universeId);
		const [existing] = await tx
			.select()
			.from(proposal)
			.where(and(eq(proposal.id, input.proposalId), eq(proposal.universeId, input.universeId)))
			.for('update')
			.limit(1);
		if (!existing) throw new ProposalNotFoundError(input.proposalId);
		if (existing.outcome === 'pending') return existing;
		const undoable =
			existing.outcome === 'rejected'
				? existing.rejectReason !== READING_WRONG_REASON
				: existing.outcome === 'superseded' && existing.rejectReason === DROPPED_FROM_PLAN;
		/** Which of these proposed ends are turned down, so that nothing will ever make them. */
		const refusedEnds = async (ids: (string | null)[]): Promise<Set<string>> => {
			const asked = ids.filter((id) => id !== null);
			if (asked.length === 0) return new Set();
			const rows = await tx
				.select({ id: proposal.id })
				.from(proposal)
				.where(
					and(inArray(proposal.id, asked), inArray(proposal.outcome, ['rejected', 'superseded']))
				);
			return new Set(rows.map((row) => row.id));
		};
		const ownEnds = await refusedEnds([
			existing.targetEntityProposalId,
			existing.relatedEntityProposalId
		]);
		// A link whose end is still turned down would wait for good.
		if (!undoable || ownEnds.size > 0) throw new UndoNotPossibleError(existing.id, 'cannotUndo');

		const [updated] = await tx
			.update(proposal)
			.set({ outcome: 'pending', rejectReason: null, decidedAt: null, decidedBy: null })
			.where(eq(proposal.id, existing.id))
			.returning();
		if (!updated) throw new Error('reopenProposal: update returned no row');
		const waiting = await tx
			.select({
				id: proposal.id,
				target: proposal.targetEntityProposalId,
				related: proposal.relatedEntityProposalId
			})
			.from(proposal)
			.where(
				and(
					eq(proposal.outcome, 'superseded'),
					eq(proposal.rejectReason, RELATION_ENDPOINT_REJECTED),
					or(
						eq(proposal.targetEntityProposalId, existing.id),
						eq(proposal.relatedEntityProposalId, existing.id)
					)
				)
			);
		const refused = await refusedEnds(waiting.flatMap((row) => [row.target, row.related]));
		const asked = await typeQuestionsNaming(
			tx,
			existing.id,
			and(eq(proposal.outcome, 'superseded'), eq(proposal.rejectReason, RELATION_ENDPOINT_REJECTED))
		);
		const back = [
			...waiting.filter((row) => !refused.has(row.target ?? '') && !refused.has(row.related ?? '')),
			...asked.filter((question) => !question.dead)
		];
		if (back.length > 0) {
			await tx
				.update(proposal)
				.set({ outcome: 'pending', rejectReason: null, decidedAt: null })
				.where(
					inArray(
						proposal.id,
						back.map((row) => row.id)
					)
				);
		}
		if (existing.planId) await shiftPlanEstimate(tx, existing.planId, 1);
		if (existing.trigger === 'import') await leaveOffTakenNames(tx, input.universeId);
		return updated;
	});
}

export interface RecordProposalDiffInput {
	proposalId: string;
	/** Shape is the writer's (packages/copilot's `EntityUpdatePatch`) - see that module's
	 * doc comment for the fields `acceptProposal` below reads back out of this column. */
	patch: unknown;
	provider: string;
	modelId: string;
	credits: number;
}

/** issue #51: records the premium model's diff onto a candidate that survived the plan.
 * Only valid while the proposal is still pending - a diff never overwrites a decision
 * that already happened. */
export async function recordProposalDiff(
	db: Db,
	input: RecordProposalDiffInput
): Promise<ProposalRow> {
	return db.transaction(async (tx) => {
		const [existing] = await tx
			.select()
			.from(proposal)
			.where(eq(proposal.id, input.proposalId))
			.for('update')
			.limit(1);
		if (!existing) throw new ProposalNotFoundError(input.proposalId);
		if (existing.outcome !== 'pending') {
			throw new ProposalAlreadyDecidedError(input.proposalId, existing.outcome);
		}

		const patch = await keepPatch(tx, {
			universeId: existing.universeId,
			origin: existing.origin,
			entryId: existing.targetEntityId,
			patch: input.patch,
			strictness: 'stated'
		});
		const [updated] = await tx
			.update(proposal)
			.set({
				patch,
				provider: input.provider,
				modelId: input.modelId,
				credits: input.credits
			})
			.where(eq(proposal.id, input.proposalId))
			.returning();
		if (!updated) throw new Error('recordProposalDiff: update returned no row');
		return updated;
	});
}

export async function setProposalPlanStatus(
	db: Db,
	planId: string,
	status: ProposalPlanStatus
): Promise<ProposalPlanRow> {
	const [updated] = await db
		.update(proposalPlan)
		.set({ status })
		.where(eq(proposalPlan.id, planId))
		.returning();
	if (!updated) throw new ProposalPlanNotFoundError(planId);
	return updated;
}

export async function listProposalsForPlan(
	db: Db,
	universeId: string,
	planId: string
): Promise<ProposalRow[]> {
	return db
		.select()
		.from(proposal)
		.where(and(eq(proposal.planId, planId), eq(proposal.universeId, universeId)))
		.orderBy(proposal.rank);
}

export async function getProposalPlan(
	db: Db,
	universeId: string,
	planId: string
): Promise<ProposalPlanRow | null> {
	const rows = await db
		.select()
		.from(proposalPlan)
		.where(and(eq(proposalPlan.id, planId), eq(proposalPlan.universeId, universeId)))
		.limit(1);
	return rows[0] ?? null;
}

export async function getProposal(
	db: Db,
	universeId: string,
	proposalId: string
): Promise<ProposalRow | null> {
	const rows = await db
		.select()
		.from(proposal)
		.where(and(eq(proposal.id, proposalId), eq(proposal.universeId, universeId)))
		.limit(1);
	return rows[0] ?? null;
}

export interface RejectedProposalRecord {
	targetEntityId: string | null;
	/** The raw evidence blob a rejected proposal carried - packages/copilot's
	 * reject-signal.ts is the reader that knows the shape. */
	evidence: unknown;
	reason: string | null;
}

/** issue #56: raw rejected-proposal rows for a universe, newest first, for
 * packages/copilot's reject-signal.ts to turn into ranking weights. Deliberately returns
 * the raw evidence blob rather than parsing it - this module does not interpret
 * `proposal.evidence`'s shape, only the writer does. */
export async function rejectedProposalsFor(
	db: Db,
	universeId: string,
	limit = 200
): Promise<RejectedProposalRecord[]> {
	return db
		.select({
			targetEntityId: proposal.targetEntityId,
			evidence: proposal.evidence,
			reason: proposal.rejectReason
		})
		.from(proposal)
		.where(and(eq(proposal.universeId, universeId), eq(proposal.outcome, 'rejected')))
		.orderBy(desc(proposal.decidedAt))
		.limit(limit);
}

/** What an `update` patch writes. A patch names aliases as plain texts (what a model writes) or as
 * `{ text, language }` (what a file that carries tags writes); either way it says which names, and
 * an accepted update keeps the language of any alias the entry already had (`mergeAliasTexts`).
 * `language` is the import's per-document signal (issue #125), preferred over re-detecting from a
 * merged summary - see `languageFromAcceptedPatch`. */
export function readEntityUpdatePatch(patch: unknown): EntityUpdatePatchShape {
	if (typeof patch !== 'object' || patch === null) return {};
	const record = patch as Record<string, unknown>;
	const result: EntityUpdatePatchShape = {};
	if (typeof record.after === 'string') result.after = record.after;
	if (typeof record.name === 'string') result.name = record.name;
	if (Array.isArray(record.aliases)) result.aliases = readAliases(record.aliases);
	if (typeof record.language === 'string') result.language = record.language;
	return result;
}

export interface EntityCreatePatchShape {
	type: EntityKindKey;
	name: string;
	slug: string;
	aliases: EntityAlias[];
	body: string;
	language?: string;
	/** An import of an entry its source hides from players. */
	visibility?: 'gm_only';
}

export function readEntityCreatePatch(patch: unknown): EntityCreatePatchShape {
	if (typeof patch !== 'object' || patch === null) {
		throw new Error(
			"acceptProposal: kind 'create'/'draft_entity' requires a patch with type, name and slug"
		);
	}
	const record = patch as Record<string, unknown>;
	const type = record.type;
	const name = record.name;
	const slug = record.slug;
	if (typeof type !== 'string' || typeof name !== 'string' || typeof slug !== 'string') {
		throw new Error(
			"acceptProposal: kind 'create'/'draft_entity' requires a patch with type, name and slug"
		);
	}
	const aliases = readAliases(record.aliases);
	const body = typeof record.body === 'string' ? record.body : '';
	return {
		type: type as EntityKindKey,
		name,
		slug,
		aliases,
		body,
		...(typeof record.language === 'string' ? { language: record.language } : {}),
		...(record.visibility === 'gm_only' ? { visibility: 'gm_only' as const } : {})
	};
}

/** Local alias for the subset of `Db` a transaction handle actually is - drizzle's
 * transaction callback param is not literally `Db`, and importing its real type across
 * every query file that needs it is more coupling than a three-method Pick is worth
 * (billing.ts and subscriptions.ts already each keep their own copy of this same alias). */
export type Queryable = Pick<
	Db,
	'select' | 'insert' | 'update' | 'delete' | 'transaction' | 'execute'
>;

/** How a revision says who wrote it. */
interface RevisionAuthor {
	authorKind: AuthorKind;
	authorUserId: string | null;
}

/** Who wrote the text an accept applies: the GM's own when a parser read it from their notes,
 * with no model (B199), or when the proposal is theirs (LOR-1319), and accepted AI text
 * otherwise. */
function acceptedAuthor(
	proposed: { modelId: string | null; authorKind: AuthorKind },
	decidedBy: string | null | undefined
): RevisionAuthor {
	return proposed.modelId === PARSED_IMPORT_MODEL_ID || proposed.authorKind === 'human'
		? { authorKind: 'human', authorUserId: decidedBy ?? null }
		: { authorKind: 'ai_accepted', authorUserId: null };
}

/** What a proposal about the mentions of a deleted entry holds (LOR-1319). `after` is the text
 * with the name kept plain; the sentences are the ones shown, and the only ones that can go. */
export interface MentionPatch {
	summary: string;
	before: string;
	after: string;
	mention: {
		deletedName: string;
		/** The written names, lower case, that resolved to the deleted entry, each with the other
		 * entry it named once that one was gone, when another shares the name. */
		written: { name: string; elsewhere: string | null }[];
		/** `sentenceKey`s of the sentences that mentioned it. */
		sentences: string[];
	};
}

/** The mention part of an `update` patch, or null for any other proposal. */
export function readMentionPatch(patch: unknown): MentionPatch['mention'] | null {
	const mention = (patch as Partial<MentionPatch> | null)?.mention;
	return mention && Array.isArray(mention.written) && Array.isArray(mention.sentences)
		? mention
		: null;
}

/** Whether a written name still reads as it did when the entry was deleted: one that has since
 * come to name another entry is a mention of that entry, and nothing touches it. */
export async function deletedMentionMatch(
	db: Pick<Db, 'select'>,
	universeId: string,
	mention: MentionPatch['mention'],
	/** The language of the entry the mention is in: it decides between two entries that share a
	 * name, here as when the deletion read it. */
	language: string | null
): Promise<MentionMatch> {
	const targets = await db
		.select({ id: entity.id, name: entity.name, slug: entity.slug, aliases: entity.aliases })
		.from(entity)
		.where(eq(entity.universeId, universeId));
	const written = new Map(mention.written.map((item) => [item.name, item.elsewhere]));
	return (name) => {
		const elsewhere = written.get(name.toLowerCase());
		return (
			elsewhere !== undefined &&
			(resolveMentionName(name, targets, language)?.id ?? null) === elsewhere
		);
	};
}

/** Shared by a real `update`-kind accept and the slug-collision fallback below: locks
 * `entityId`, asks `resolve` to turn its current fields into the next ones, writes the
 * revision and applies it to the entity, all inside the caller's own transaction. */
async function writeEntityUpdateRevision(
	tx: Queryable,
	input: {
		universeId: string;
		entityId: string;
		proposalId: string;
		author: RevisionAuthor;
		resolve: (current: {
			name: string;
			aliases: EntityAlias[];
			body: string;
			language: string | null;
			updatedAt: Date;
		}) => Promise<DraftText & { language: string | undefined }>;
	}
): Promise<string> {
	const [entityRow] = await tx
		.select()
		.from(entity)
		.where(eq(entity.id, input.entityId))
		.for('update')
		.limit(1);
	if (!entityRow) {
		throw new Error(`proposal "${input.proposalId}" targets missing entity "${input.entityId}"`);
	}
	const next = await input.resolve(entityRow);
	const nextLanguage = languageFromAcceptedPatch(
		{ language: entityRow.language, languageSource: entityRow.languageSource },
		next.language,
		next.body
	);

	const [rev] = await tx
		.insert(revision)
		.values({
			universeId: input.universeId,
			entityId: input.entityId,
			...input.author,
			proposalId: input.proposalId,
			name: next.name,
			aliases: next.aliases,
			body: next.body
		})
		.returning();
	if (!rev) throw new Error('acceptProposal: revision insert returned no row');

	await tx
		.update(entity)
		.set({
			name: next.name,
			aliases: next.aliases,
			body: next.body,
			language: nextLanguage.language,
			languageSource: nextLanguage.languageSource,
			updatedAt: new Date()
		})
		.where(eq(entity.id, input.entityId));
	await withdrawHiddenText(tx, input.entityId, next.body);
	return rev.id;
}

export interface AcceptProposalInput {
	/** `cardVersion` of the card as the GM was shown it: a card changed since is refused. The
	 * review route always sends it; a caller that shows nothing sends none. */
	seenVersion?: number;
	proposalId: string;
	decidedBy?: string | null;
	/** For a proposal about the mentions of a deleted entry: remove the sentences shown, rather
	 * than keep the name as plain text. */
	removeSentences?: boolean;
	/** LOR-1895: for a proposal that writes a link or a fact, keep it to the GM. */
	onlyYou?: boolean;
	/** LOR-2002: for a new entry, the entry the GM says it is: its names and text land there. */
	onto?: string;
	/** LOR-2259: the asset ids of the card's pictures the GM unticked, which are not attached. */
	leftPictures?: readonly string[];
	/** Issue #628: for a link whose ends its type does not admit, the GM's consent to widen the
	 * universe's own type as part of this accept. */
	widen?: boolean;
}

/** What a proposed claim says about when, as its patch carries it (LOR-1313; `{}` for every
 * proposal written before a tool could ask for one: no interval, the claim holds "as far as the
 * canon says"). Read loosely and judged by `validateClaimInterval` below, because a patch is
 * jsonb that outlives the code that wrote it. */
export function readClaimTiming(patch: unknown): {
	validFrom: number | null;
	validTo: number | null;
	validLabel: string | null;
} {
	const fields =
		typeof patch === 'object' && patch !== null ? (patch as Record<string, unknown>) : {};
	const end = (value: unknown): number | null => (typeof value === 'number' ? value : null);
	const label = typeof fields.validLabel === 'string' ? fields.validLabel.trim() : '';
	return {
		validFrom: end(fields.validFrom),
		validTo: end(fields.validTo),
		validLabel: label === '' ? null : label
	};
}

/** What a `relation` proposal that ends a tie carries (LOR-2172), or null for one that adds a
 * tie: the claims of the file that dropped it, and, once accepted, the ones it ended. */
export function tieEndOf(patch: unknown): { claims: string[]; ended: string[] } | null {
	const { ends, claims, ended } = (patch ?? {}) as {
		ends?: unknown;
		claims?: unknown;
		ended?: unknown;
	};
	return typeof ends === 'string'
		? {
				claims: Array.isArray(claims) ? (claims as string[]) : [ends],
				ended: Array.isArray(ended) ? (ended as string[]) : []
			}
		: null;
}

/** Ends a tie on the GM's accept: the claims the card is about stop being current, kept as
 * superseded, and the proposal remembers which, for the undo. What the GM or another source says
 * of the same two stays. */
async function endTie(tx: Queryable, existing: ProposalRow, claims: string[]): Promise<void> {
	// A claim gone with an entry or a correction meanwhile has nothing left to end.
	const ended = await tx
		.update(claim)
		.set({ status: 'superseded', updatedAt: new Date() })
		.where(
			and(
				eq(claim.universeId, existing.universeId),
				inArray(claim.id, claims),
				eq(claim.status, 'active')
			)
		)
		.returning({ id: claim.id, subject: claim.subjectEntityId, object: claim.objectEntityId });
	await tx
		.update(proposal)
		.set({
			patch: { ...(existing.patch as object), ended: ended.map((row) => row.id) }
		})
		.where(eq(proposal.id, existing.id));
	await releaseKeptCopies(tx, existing.universeId);
	await refreshDerivedClaims(tx, existing.universeId, {
		entityIds: ended.flatMap((row) => [row.subject, ...(row.object ? [row.object] : [])])
	});
}

/** The undo of `endTie`. A claim written again since, by the same source, stays as it is written
 * now. */
async function reviveTie(tx: Queryable, existing: ProposalRow, ended: string[]): Promise<void> {
	if (ended.length === 0) return;
	const revived = await tx
		.update(claim)
		.set({ status: 'active', updatedAt: new Date() })
		.where(
			and(
				inArray(claim.id, ended),
				eq(claim.universeId, existing.universeId),
				eq(claim.status, 'superseded'),
				// What `claim_entity_active_key` would refuse.
				sql`not exists (select 1 from claim again where again.status = 'active'
					and again.subject_entity_id = ${claim.subjectEntityId}
					and again.predicate_id = ${claim.predicateId}
					and again.object_entity_id = ${claim.objectEntityId}
					and again.source_kind = ${claim.sourceKind}
					and (${claim.sourceKind} <> 'reading' or (again.source_revision_id is not distinct from ${claim.sourceRevisionId}
						and again.span_start is not distinct from ${claim.spanStart}))
					and again.valid_from is not distinct from ${claim.validFrom}
					and again.valid_to is not distinct from ${claim.validTo})`
			)
		)
		.returning({ subject: claim.subjectEntityId, object: claim.objectEntityId });
	await refreshDerivedClaims(tx, existing.universeId, {
		entityIds: revived.flatMap((row) => [row.subject, ...(row.object ? [row.object] : [])])
	});
}

/** The value a `value_claim` proposal asserts, off its patch, or null when the patch carries none. */
function readClaimLiteral(patch: unknown): ClaimLiteral | null {
	if (typeof patch !== 'object' || patch === null) return null;
	const { value, lang } = patch as Record<string, unknown>;
	if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
		return null;
	}
	return typeof lang === 'string' && lang !== '' ? { value, lang } : { value };
}

/** The one place an accepted proposal becomes a claim, for a `relation` (an entry object) and a
 * `value_claim` (a value) alike: a claim that names the proposal the GM just accepted, where
 * guardrail 3 reads its evidence, is `import` when an import job wrote the proposal and
 * `proposal` otherwise, and is `ai_accepted`, except what a parser read in the GM's notes,
 * which is the GM's own (`gm`, `human`, B199). Its interval, when the proposal carries one,
 * is checked as `setClaimInterval` checks the GM's own (ordinals that hold, in order, naming
 * sessions the universe has), so a tool cannot date a claim to a session that is not there. */
async function writeProposedClaim(
	tx: Queryable,
	existing: ProposalRow,
	input: {
		predicateId: string;
		objectEntityId: string | null;
		objectLiteral: ClaimLiteral | null;
		onlyYou: boolean;
	}
): Promise<void> {
	if (!existing.targetEntityId) {
		throw new Error(`proposal "${existing.id}" proposes a claim with no subject entity`);
	}
	const timing = readClaimTiming(existing.patch);
	const intervalViolations = validateClaimInterval(timing);
	if (intervalViolations.length > 0) {
		throw new ProposalClaimRefusedError(existing.id, intervalViolations);
	}
	const ends = [timing.validFrom, timing.validTo].filter((end): end is number => end !== null);
	if (ends.length > 0) {
		const have = await existingSessionOrdinals(tx, existing.universeId, ends);
		if (ends.some((end) => !have.has(end))) {
			throw new ProposalClaimRefusedError(existing.id, ['sessionMissing']);
		}
	}
	const parsed = existing.modelId === PARSED_IMPORT_MODEL_ID;
	try {
		const [written] = await tx
			.insert(claim)
			.values({
				universeId: existing.universeId,
				subjectEntityId: existing.targetEntityId,
				predicateId: input.predicateId,
				objectEntityId: input.objectEntityId,
				objectLiteral: input.objectLiteral,
				sourceKind: parsed ? 'gm' : existing.trigger === 'import' ? 'import' : 'proposal',
				proposalId: existing.id,
				authorKind: parsed ? 'human' : 'ai_accepted',
				validFrom: timing.validFrom,
				validTo: timing.validTo,
				validLabel: timing.validLabel,
				// LOR-1895: the GM's answer on the card they accepted; not marked unless they said so.
				gmOnly: input.onlyYou
			})
			.returning({ id: claim.id });
		// An earlier claim may have told the players the same link.
		if (input.onlyYou) await syncKeptCopies(tx, [written!.id]);
	} catch (err) {
		// One active claim per subject, predicate, object, interval and source kind: a second
		// proposal for what an accepted one already wrote is a refusal the GM can read, not a 500.
		// (The transaction is rolled back by the throw; nothing was written.)
		const cause = err instanceof Error ? err.cause : undefined;
		if (
			typeof cause === 'object' &&
			cause !== null &&
			'code' in cause &&
			cause.code === '23505' &&
			'constraint_name' in cause &&
			(cause.constraint_name === 'claim_entity_active_key' ||
				cause.constraint_name === 'claim_literal_active_key')
		) {
			throw new ProposalClaimRefusedError(existing.id, ['alreadyStated']);
		}
		throw err;
	}
	// LOR-1236: a claim between two entries is a premise: what it now allows is derived in the
	// same transaction, so an accept never leaves the graph half derived.
	if (input.objectEntityId !== null) {
		await refreshDerivedClaims(tx, existing.universeId, {
			entityIds: [existing.targetEntityId, input.objectEntityId]
		});
	} else {
		// LOR-1306: a value derives nothing, and it is still something the rules judge (a second value
		// of a one-valued predicate, a status that ends the entry), so its flags are brought up to date.
		await refreshConstraintFlags(tx, existing.universeId, { entityIds: [existing.targetEntityId] });
	}
}

/** Guardrail 1's boundary: the only place a proposal's content reaches canon. One
 * transaction, always: flip `outcome` to accepted, write the `revision` (author_kind
 * `ai_accepted`, `proposal_id` set), apply the change to `entity` (or write the relation),
 * and set `applied_revision_id`. Accepting an already-accepted proposal is a no-op - the
 * row lock taken here serializes a concurrent double-accept, so the second caller always
 * sees `outcome: 'accepted'` and returns without writing a second revision.
 *
 * issue #160: a `create`/`draft_entity` accept can still lose a race onto
 * `entity_universe_slug_key` even with the merge engine now matching a job's own pending
 * proposals (job-runner.ts's `materializeDocumentProposals`) - two different import jobs,
 * or an import racing a manually authored "new entity", can independently slugify to the
 * same name. That unique violation used to reach the caller as a raw `DrizzleQueryError`
 * with the whole INSERT statement in its message - a GM would see a 500. It is caught
 * here instead: `foldCreateProposalOntoExistingSlug` treats the entity that won the race
 * as this proposal's real target and applies its patch to that entity as an update.
 *
 * LOR-1299: that fold is only for an entry that holds nothing but accepted text. A create never
 * writes over an entry a person made or wrote in: it gets a slug of its own beside it, and a
 * reading's draft, which asked for no more than the name, stands for the entry that goes by it. */
export async function acceptProposal(db: Db, input: AcceptProposalInput): Promise<ProposalRow> {
	try {
		return await acceptProposalTx(db, input);
	} catch (err) {
		// Postgres reports a unique violation as a `DrizzleQueryError` whose own `.message`
		// is just "Failed query: ...params" - the real Postgres error, with the constraint
		// that fired, is on `.cause`. Checking that, rather than the message text, is what
		// proves *which* constraint tripped (same check as supersede.ts's own copy of it).
		const cause = err && typeof err === 'object' && 'cause' in err ? err.cause : undefined;
		const isSlugCollision =
			cause &&
			typeof cause === 'object' &&
			'constraint_name' in cause &&
			cause.constraint_name === 'entity_universe_slug_key';
		if (!isSlugCollision) throw err;
		// No fold when the entry that took the slug is not one to write over: the insert is tried
		// again, and now sees it.
		return (await foldCreateProposalOntoExistingSlug(db, input)) ?? acceptProposalTx(db, input);
	}
}

/** Whether a create may land on an entry already there without writing over anything: nothing in
 * the entry was typed by a person (every revision is an accepted proposal's, and there is one),
 * and it holds no text or the draft's own (LOR-1689). */
async function takesCreate(
	tx: Pick<Db, 'selectDistinct'>,
	holder: { id: string; body: string },
	draftBody: string
): Promise<boolean> {
	if (holder.body.trim() !== '' && holder.body !== draftBody) return false;
	const rows = await tx
		.selectDistinct({ authorKind: revision.authorKind })
		.from(revision)
		.where(eq(revision.entityId, holder.id));
	return rows.length === 1 && rows[0]!.authorKind === 'ai_accepted';
}

async function acceptProposalTx(db: Db, input: AcceptProposalInput): Promise<ProposalRow> {
	return db.transaction(async (tx) => {
		const [found] = await tx
			.select()
			.from(proposal)
			.where(eq(proposal.id, input.proposalId))
			.for('update')
			.limit(1);
		if (!found) throw new ProposalNotFoundError(input.proposalId);
		if (found.outcome === 'accepted') return found;
		if (found.outcome !== 'pending') {
			throw new ProposalAlreadyDecidedError(input.proposalId, found.outcome);
		}
		if (input.seenVersion !== undefined && shownVersion(found) !== input.seenVersion) {
			throw new ProposalChangedError(found.id);
		}
		// Guardrail 6: what the card shows as kept from players is written under the entry's
		// secrets, and stays marked, so that a reveal asks again if it is ever in the open. A
		// change to a deleted entry's mentions computes its own text.
		const marked =
			['create', 'draft_entity', 'update'].includes(found.kind) && !readMentionPatch(found.patch)
				? cardPlot(found.patch)
				: [];
		let existing = found;
		if (marked.length > 0) {
			const kept = keptFromPlayers(found, marked, found.id);
			existing = (
				await tx
					.update(proposal)
					.set({ evidence: kept.evidence, patch: { ...(kept.patch as object), plot: marked } })
					.where(eq(proposal.id, found.id))
					.returning()
			)[0]!;
		}
		// LOR-1236: a claim is a premise, so the derivation lock comes before the first write.
		if (existing.kind === 'relation' || existing.kind === 'value_claim') {
			await lockDerivation(tx, existing.universeId);
		}

		let appliedRevisionId: string | null = null;
		const author = acceptedAuthor(existing, input.decidedBy);
		/** LOR-2078: the aliases this accept did not write, being another entry's name by now. */
		const leftOff: LeftOffAlias[] = [];
		const ownNamesOnly = async (entry: Parameters<typeof withoutTakenAliases>[2]) => {
			if (existing.trigger !== 'import') return entry.aliases;
			const checked = await withoutTakenAliases(tx, existing.universeId, entry);
			leftOff.push(...checked.leftOff);
			return checked.aliases;
		};
		/** The entry a reading's draft turned out to be about, which the accept writes nothing into. */
		let standsFor: string | undefined;
		if (isReadingDraft(existing)) {
			const { name } = readEntityCreatePatch(existing.patch);
			standsFor = entriesNamed(await entriesGoingBy(tx, existing.universeId, [name]), name)[0]?.id;
		}

		if (standsFor) {
			await resolveRelationEndpoints(tx, existing.id, standsFor);
		} else if (existing.kind === 'update') {
			if (!existing.targetEntityId) {
				throw new Error(`proposal "${existing.id}" is kind 'update' with no target entity`);
			}
			const mention = readMentionPatch(existing.patch);
			appliedRevisionId = await writeEntityUpdateRevision(tx, {
				universeId: existing.universeId,
				entityId: existing.targetEntityId,
				proposalId: existing.id,
				author,
				resolve: async (current) => {
					if (mention) {
						// Computed from what the entry says now, so nothing written since is lost.
						const match = await deletedMentionMatch(
							tx,
							existing.universeId,
							mention,
							current.language
						);
						const body = input.removeSentences
							? removeMentionSentences(current.body, match, new Set(mention.sentences))
							: unlinkMentions(current.body, match);
						if (body === current.body) throw new ProposalStaleError(existing.id, current.body);
						const { name, aliases, language } = current;
						return { name, aliases, body, language: language ?? undefined };
					}
					const patch = readEntityUpdatePatch(existing.patch);
					const base = await draftBase(tx, existing, current);
					const next = base && applyDraft(base, patch, current);
					if (!next) throw new ProposalStaleError(existing.id, current.body);
					const aliases = await ownNamesOnly({
						id: existing.targetEntityId,
						name: next.name,
						aliases: next.aliases,
						has: current.aliases
					});
					return { ...next, aliases, language: patch.language };
				}
			});
		} else if (input.onto && (existing.kind === 'create' || existing.kind === 'draft_entity')) {
			const patch = readEntityCreatePatch(existing.patch);
			appliedRevisionId = await writeEntityUpdateRevision(tx, {
				universeId: existing.universeId,
				entityId: input.onto,
				proposalId: existing.id,
				author,
				resolve: async (current) => ({
					name: current.name,
					aliases: await ownNamesOnly({
						id: input.onto!,
						name: current.name,
						aliases: mergeAliasTexts(
							current.aliases,
							[...current.aliases, { text: patch.name, language: null }, ...patch.aliases],
							current.name
						),
						has: current.aliases
					}),
					// What the card said of it is added after what the entry says, never over it.
					body: current.body.includes(patch.body)
						? current.body
						: [current.body, patch.body].filter(Boolean).join('\n\n'),
					language: patch.language
				})
			});
			standsFor = input.onto;
			await resolveRelationEndpoints(tx, existing.id, input.onto);
		} else if (existing.kind === 'create' || existing.kind === 'draft_entity') {
			const patch = readEntityCreatePatch(existing.patch);
			const createdLanguage = languageFromAcceptedPatch(
				{ language: null, languageSource: 'detected' },
				patch.language,
				patch.body
			);
			const kindId = await resolveEntityKindId(tx, existing.universeId, patch.type).catch(
				(err: unknown) => {
					if (err instanceof UnknownEntityKindError) {
						throw new ProposalEntityKindMissingError(existing.id, patch.type);
					}
					throw err;
				}
			);
			const [holder] = await tx
				.select({ id: entity.id, body: entity.body })
				.from(entity)
				.where(and(eq(entity.universeId, existing.universeId), eq(entity.slug, patch.slug)))
				.limit(1);
			// A hidden entry never lands on one players may be told of.
			const beside =
				holder &&
				(isReadingDraft(existing) ||
					patch.visibility === 'gm_only' ||
					!(await takesCreate(tx, holder, patch.body)));
			const aliases = await ownNamesOnly({
				id: null,
				name: patch.name,
				aliases: normalizeAliases(patch.aliases, patch.name)
			});
			const [createdEntity] = await tx
				.insert(entity)
				.values({
					universeId: existing.universeId,
					kindId,
					name: patch.name,
					slug: beside ? await uniqueEntitySlug(tx, existing.universeId, patch.name) : patch.slug,
					aliases,
					body: patch.body,
					...(patch.visibility ? { visibility: patch.visibility } : {}),
					language: createdLanguage.language,
					languageSource: createdLanguage.languageSource
				})
				.returning();
			if (!createdEntity) throw new Error('acceptProposal: entity insert returned no row');

			const [rev] = await tx
				.insert(revision)
				.values({
					universeId: existing.universeId,
					entityId: createdEntity.id,
					...author,
					proposalId: existing.id,
					name: createdEntity.name,
					aliases: createdEntity.aliases,
					body: createdEntity.body
				})
				.returning();
			if (!rev) throw new Error('acceptProposal: revision insert returned no row');
			appliedRevisionId = rev.id;
			// Issue #613: an import that proposed a page tree also proposed the relations
			// between its pages, and those name this proposal rather than an entity, because
			// this entity did not exist when the plan was written. This is the moment it
			// does. Bookkeeping on rows that stay `pending`: it writes no relation and
			// nothing reaches canon, it only makes the waiting relations acceptable, each
			// still on its own accept with its own allowed_from/allowed_to check.
			await resolveRelationEndpoints(tx, existing.id, createdEntity.id);
		} else if (existing.kind === 'relation' && tieEndOf(existing.patch)) {
			await endTie(tx, existing, tieEndOf(existing.patch)!.claims);
		} else if (existing.kind === 'relation') {
			// Issue #613: an endpoint still waiting on its own proposal is refused by name
			// rather than by a null-check message, so a caller can turn it into "accept the
			// two entries first" instead of a 500.
			const waitingOn = [
				...(existing.targetEntityId ? [] : [existing.targetEntityProposalId]),
				...(existing.relatedEntityId ? [] : [existing.relatedEntityProposalId])
			].filter((id): id is string => typeof id === 'string');
			if (waitingOn.length > 0) {
				throw new RelationEndpointNotAcceptedError(existing.id, waitingOn);
			}
			if (!existing.relationTypeId || !existing.targetEntityId || !existing.relatedEntityId) {
				throw new Error(
					`proposal "${existing.id}" is kind 'relation' but is missing relationTypeId, targetEntityId or relatedEntityId`
				);
			}
			const [type] = await tx
				.select({
					key: relationType.key,
					label: relationType.label,
					universeId: relationType.universeId,
					allowedFrom: relationType.allowedFrom,
					allowedTo: relationType.allowedTo
				})
				.from(relationType)
				.where(eq(relationType.id, existing.relationTypeId))
				.limit(1);
			if (!type) {
				throw new Error(
					`proposal "${existing.id}" targets missing relation_type "${existing.relationTypeId}"`
				);
			}
			const [fromEntity] = await tx
				.select({ type: entityKind.key })
				.from(entity)
				.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
				.where(eq(entity.id, existing.targetEntityId))
				.limit(1);
			const [toEntity] = await tx
				.select({ type: entityKind.key })
				.from(entity)
				.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
				.where(eq(entity.id, existing.relatedEntityId))
				.limit(1);
			if (!fromEntity || !toEntity) {
				throw new Error(`proposal "${existing.id}" targets a missing entity`);
			}
			// #191: allowed_from/allowed_to is a constraint on both the shipped catalogue and
			// a universe's own types, enforced here where the row is actually written rather
			// than only checked earlier and trusted - a pair the type does not admit never
			// reaches the table, whatever proposed it.
			//
			// Issue #628: which end is short, and whether the type can be widened at all,
			// travel with the refusal. This is the only place both the type's arrays and the
			// endpoints' real types are in hand, so computing it anywhere else would mean
			// reading all four again.
			//
			// A listed kind admits everything below it (a type that admits `place` admits a
			// tavern), so both ends are read against the universe's kind hierarchy rather
			// than by array membership.
			const kinds = await entityKindIndexForUniverse(tx, existing.universeId);
			const shippedAdmits =
				entityKindAdmitted(type.allowedFrom, fromEntity.type, kinds) &&
				entityKindAdmitted(type.allowedTo, toEntity.type, kinds);
			let writeTypeId = existing.relationTypeId;
			let effective = { id: existing.relationTypeId, ...type };
			if (!shippedAdmits && type.universeId === null) {
				// Issue #648: a shipped row cannot be widened - `widenRelationType` refuses a
				// `universe_id`-null row on purpose, because a shipped key is API surface
				// (decision L1, #195). What a GM can have instead is their own version of that
				// type, wider than the shipped one, and `resolveRelationType` already prefers
				// it: `preferUniverseOwned` puts a universe's own row ahead of the shipped one
				// at rung 1, so a label resolved *after* the fork exists lands on the fork. The
				// gap this closes is that a proposal written *before* it still names the shipped
				// row, so the same preference has to hold one rung later, here, or forking is a
				// write with no effect on the queue that asked for it.
				//
				// Only ever consulted on the refusal path, so a pair the shipped type already
				// admits is written against the shipped type exactly as before, whatever else
				// this universe owns. Matched on `key` rather than on `label`: `key` is the
				// stable identity a rename does not move (#195), and `forkShippedRelationType`
				// lands the fork on the shipped type's own key under this universe's id.
				const [own] = await tx
					.select({
						id: relationType.id,
						key: relationType.key,
						label: relationType.label,
						universeId: relationType.universeId,
						allowedFrom: relationType.allowedFrom,
						allowedTo: relationType.allowedTo
					})
					.from(relationType)
					.where(
						and(eq(relationType.universeId, existing.universeId), eq(relationType.key, type.key))
					)
					.limit(1);
				// A fork that does not admit the pair either still replaces the shipped row in
				// the refusal below: it is the row the GM can act on, so naming it turns a dead
				// end into the widen the queue already offers for a universe's own type.
				if (own) {
					effective = own;
					writeTypeId = own.id;
				}
			}
			const fromAdmitted = entityKindAdmitted(effective.allowedFrom, fromEntity.type, kinds);
			const toAdmitted = entityKindAdmitted(effective.allowedTo, toEntity.type, kinds);
			if ((!fromAdmitted || !toAdmitted) && input.widen && effective.universeId !== null) {
				const [current] = await tx
					.select()
					.from(relationType)
					.where(eq(relationType.id, writeTypeId))
					.for('update')
					.limit(1);
				const before = await snapshotTypes(tx, [current!.id, current!.inverseOf]);
				await widenWithPartner(
					tx,
					current!,
					fromAdmitted ? [] : [fromEntity.type],
					toAdmitted ? [] : [toEntity.type]
				);
				// The undo of this accept takes the widening back with the link.
				await tx
					.update(proposal)
					.set({
						patch: {
							...(existing.patch as object),
							applied: { types: await typeChanges(tx, before) }
						}
					})
					.where(eq(proposal.id, existing.id));
			} else if (!fromAdmitted || !toAdmitted) {
				throw new RelationTypeNotAdmittedError(
					existing.id,
					effective.id,
					effective.label,
					fromEntity.type,
					toEntity.type,
					fromAdmitted ? null : fromEntity.type,
					toAdmitted ? null : toEntity.type,
					effective.universeId === null,
					effective.key
				);
			}
			// LOR-1233: the accept writes a claim, and says where it came from: the proposal the
			// GM just accepted (guardrail 3 reads its evidence there), `import` when an import
			// job wrote it and `proposal` otherwise. The claim's own trigger checks the type's
			// domain and range once more, for any writer.
			await writeProposedClaim(tx, existing, {
				predicateId: writeTypeId,
				objectEntityId: existing.relatedEntityId,
				objectLiteral: null,
				// A link only a passage players do not see states is the GM's until they unmark it
				// on the entry (LOR-1988).
				onlyYou:
					input.onlyYou === true || (existing.evidence as { hidden?: boolean }).hidden === true
			});
			if (writeTypeId !== existing.relationTypeId) {
				// The proposal records which type the claim was written with, because
				// `undoAcceptedProposal` falls back to (type, from, to) read back off this row
				// for a claim that migrated in without its proposal: without this, an undo of a
				// fork-resolved accept could match nothing and leave the claim behind. It is the
				// same relationship in the same words - the fork carries the shipped type's own
				// label - and `author_kind` on the claim is untouched, so nothing about what a
				// reader sees or what guardrail 2 tracks changes with it.
				await tx
					.update(proposal)
					.set({ relationTypeId: writeTypeId })
					.where(eq(proposal.id, existing.id));
			}
			// A relation carries its own author_kind and has no entity body to snapshot into a
			// revision, so appliedRevisionId stays null for this kind.
		} else if (existing.kind === 'value_claim') {
			// LOR-1313: the same act as a `relation` for a claim with no second entry. What the
			// world admits was checked when the proposal was written and is checked again here,
			// because the subject, its kind or the predicate may have moved since, and a refusal
			// that names the rule reads better than the database trigger's.
			if (!existing.relationTypeId || !existing.targetEntityId) {
				throw new Error(
					`proposal "${existing.id}" is kind 'value_claim' but is missing relationTypeId or targetEntityId`
				);
			}
			const literal = readClaimLiteral(existing.patch);
			if (!literal) {
				throw new Error(
					`proposal "${existing.id}" is kind 'value_claim' with no value in its patch`
				);
			}
			const [type] = await tx
				.select({
					objectKind: relationType.objectKind,
					valueType: relationType.valueType,
					allowedFrom: relationType.allowedFrom,
					allowedTo: relationType.allowedTo
				})
				.from(relationType)
				.where(eq(relationType.id, existing.relationTypeId))
				.limit(1);
			const [subject] = await tx
				.select({ kind: entityKind.key })
				.from(entity)
				.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
				.where(eq(entity.id, existing.targetEntityId))
				.limit(1);
			if (!type || !subject) {
				throw new Error(`proposal "${existing.id}" targets a missing predicate or entity`);
			}
			const violations = validateClaim(
				{ subjectKind: subject.kind, objectEntityKind: null, objectLiteral: literal },
				type,
				await entityKindIndexForUniverse(tx, existing.universeId)
			);
			if (violations.length > 0) throw new ProposalClaimRefusedError(existing.id, violations);
			await writeProposedClaim(tx, existing, {
				predicateId: existing.relationTypeId,
				objectEntityId: null,
				objectLiteral: literal,
				onlyYou: input.onlyYou ?? false
			});
			// Like a relation, a claim has no entity body to snapshot, so no revision either.
		} else if (existing.kind === 'flag') {
			throw new ProposalCannotBeAcceptedError(existing.id, existing.kind);
		} else {
			throw new Error(`acceptProposal: unhandled proposal kind "${existing.kind}"`);
		}

		const pictures = takenPictures(existing.patch, input.leftPictures);
		if (appliedRevisionId && pictures.length > 0) {
			const [written] = await tx
				.select({ entityId: revision.entityId })
				.from(revision)
				.where(eq(revision.id, appliedRevisionId))
				.limit(1);
			await attachCardPictures(
				tx as unknown as Db,
				existing.universeId,
				written!.entityId,
				pictures
			);
		}

		const [updated] = await tx
			.update(proposal)
			.set({
				outcome: 'accepted',
				decidedAt: new Date(),
				decidedBy: input.decidedBy ?? null,
				appliedRevisionId,
				...(standsFor ? { targetEntityId: standsFor } : {}),
				...(leftOff.length > 0
					? {
							evidence: {
								...(existing.evidence as Record<string, unknown>),
								leftOffAliases: withLeftOff(existing.evidence, leftOff)
							}
						}
					: {})
			})
			.where(eq(proposal.id, existing.id))
			.returning();
		if (!updated) throw new Error('acceptProposal: update returned no row');

		// Issue #508: this candidate is no longer one of the plan's open ones, so its worth
		// comes off the plan's estimate in the same transaction as the decision. Without
		// this, the column only ever moved on a drop, and a plan whose candidates were all
		// accepted kept advertising them as still outstanding forever.
		if (existing.planId) await shiftPlanEstimate(tx, existing.planId, -1);
		if (appliedRevisionId) await settleAnsweredNames(tx, existing.universeId);
		return updated;
	});
}

/** issue #160: re-locks the proposal that lost the `entity_universe_slug_key` race (the
 * transaction that hit it has already rolled back in full, so there is nothing partial
 * to undo here) and, if it is still a pending create, folds its patch onto whichever
 * entity now holds that slug instead of retrying the insert. Anything other than a
 * fresh, still-pending create hitting this constraint is not a shape this fallback
 * recognises, so it re-throws rather than guessing what happened. */
async function foldCreateProposalOntoExistingSlug(
	db: Db,
	input: AcceptProposalInput
): Promise<ProposalRow | null> {
	return db.transaction(async (tx) => {
		const [existing] = await tx
			.select()
			.from(proposal)
			.where(eq(proposal.id, input.proposalId))
			.for('update')
			.limit(1);
		if (!existing) throw new ProposalNotFoundError(input.proposalId);
		if (existing.outcome === 'accepted') return existing;
		if (existing.outcome !== 'pending') {
			throw new ProposalAlreadyDecidedError(input.proposalId, existing.outcome);
		}
		if (existing.kind !== 'create' && existing.kind !== 'draft_entity') {
			throw new Error(
				`proposal "${existing.id}" hit entity_universe_slug_key but is kind '${existing.kind}', not a create`
			);
		}

		const patch = readEntityCreatePatch(existing.patch);
		const [target] = await tx
			.select()
			.from(entity)
			.where(and(eq(entity.universeId, existing.universeId), eq(entity.slug, patch.slug)))
			.limit(1);
		if (!target) throw new EntitySlugCollisionUnresolvedError(existing.id, patch.slug);
		if (
			isReadingDraft(existing) ||
			patch.visibility === 'gm_only' ||
			!(await takesCreate(tx, target, patch.body))
		) {
			return null;
		}

		let leftOff: LeftOffAlias[] = [];
		const appliedRevisionId = await writeEntityUpdateRevision(tx, {
			universeId: existing.universeId,
			entityId: target.id,
			proposalId: existing.id,
			author: acceptedAuthor(existing, input.decidedBy),
			resolve: async (current) => {
				let aliases = mergeAliasTexts(
					current.aliases,
					[...current.aliases, ...patch.aliases],
					current.name
				);
				if (existing.trigger === 'import') {
					({ aliases, leftOff } = await withoutTakenAliases(tx, existing.universeId, {
						id: target.id,
						name: current.name,
						aliases,
						has: current.aliases
					}));
				}
				return {
					name: current.name,
					aliases,
					body: current.body || patch.body,
					language: patch.language
				};
			}
		});

		// Issue #613: this accept still produced the entry the waiting relations named, it
		// just landed on a row that already existed rather than a new one. The relations
		// have to resolve onto that row, or a create that lost a slug race would silently
		// leave its whole subtree unacceptable.
		await resolveRelationEndpoints(tx, existing.id, target.id);
		await attachCardPictures(
			tx as unknown as Db,
			existing.universeId,
			target.id,
			takenPictures(existing.patch, input.leftPictures)
		);

		const [updated] = await tx
			.update(proposal)
			.set({
				outcome: 'accepted',
				decidedAt: new Date(),
				decidedBy: input.decidedBy ?? null,
				appliedRevisionId,
				// Kind stays 'create' - it is honest history that this was proposed as a new
				// entity - but the target is now recorded, since it did land as an update onto
				// an entity that turned out to already exist by the time this was accepted.
				targetEntityId: target.id,
				...(leftOff.length > 0
					? {
							evidence: {
								...(existing.evidence as Record<string, unknown>),
								leftOffAliases: withLeftOff(existing.evidence, leftOff)
							}
						}
					: {})
			})
			.where(eq(proposal.id, existing.id))
			.returning();
		if (!updated) throw new Error('acceptProposal: update returned no row');

		// Issue #508, same as the ordinary accept above: this candidate is decided, so the
		// plan stops counting it among the ones it is still expected to spend on.
		if (existing.planId) await shiftPlanEstimate(tx, existing.planId, -1);
		await settleAnsweredNames(tx, existing.universeId);
		return updated;
	});
}

export interface RejectProposalInput {
	/** LOR-1684: the world the caller is acting in. A proposal of another one is not found. */
	universeId: string;
	proposalId: string;
	/** decision C7: "skipping is a valid outcome" - reason is optional, never required. */
	reason?: string | null;
	decidedBy?: string | null;
}

/** SPEC.md §5.1 step 5 and decision C7: rejection stores the one-word reason, or none at
 * all. Rejecting an already-rejected proposal is a no-op - "never re-ask about a proposal
 * already rejected" is explicit in the decision, and the row lock here makes a concurrent
 * double-reject safe the same way `acceptProposal`'s does. */
/** One import of a world writes its cards at a time (LOR-2006), and what moves names between
 * waiting cards takes its turn with it (LOR-2078). Taken before any card's row. */
export async function lockImportCards(db: Pick<Db, 'execute'>, universeId: string): Promise<void> {
	await db.execute(
		sql`select pg_advisory_xact_lock(hashtext('import_cards'), hashtext(${universeId}))`
	);
}

/** Whether an update withdrawn for a name would still add one to its entry, and was drafted from
 * its page as the page is now: no import since has read that file with other content. */
async function stillToAdd(
	tx: Queryable,
	card: ProposalRow,
	aliases: readonly unknown[]
): Promise<boolean> {
	const [entry] = await tx
		.select({ universeId: entity.universeId, aliases: entity.aliases })
		.from(entity)
		.where(eq(entity.id, card.targetEntityId!))
		.limit(1);
	const has = new Set(entry?.aliases.map((one) => aliasKey(one.text)));
	if (aliases.every((one) => has.has(aliasKey(textOfAlias(one))))) return false;
	const { sourceRef, contentHash } = card.evidence as {
		sourceRef?: { path?: string; externalId?: string };
		contentHash?: string;
	};
	const [changed] = await tx.execute(sql`
		select 1 from ${importJob}, jsonb_each(${importJob.checkpoint} -> 'documents') as seen(id, document)
		where ${importJob.universeId} = ${card.universeId}
			and ${importJob.createdAt} > (
				select ${proposal.createdAt} from ${proposal} where ${proposal.id} = ${card.id}
			)
			and seen.document ->> 'key' = ${sourceRef?.externalId ?? sourceRef?.path ?? null}
			and seen.document ->> 'hash' <> ${contentHash ?? null}
		limit 1
	`);
	return changed === undefined;
}

/**
 * LOR-2078: gives the waiting cards back the names they left off for one the GM has now turned
 * down, unless another entry or card still has it: on the card, never at accept, so the GM reads
 * what would be written. An update withdrawn for that name waits again. Under `lockImportCards`
 * and before any plan estimate moves, the cards locked in one order. Answers the plans an update
 * is back in.
 */
async function restoreLeftOffNames(
	tx: Queryable,
	rejected: { id: string; universeId: string; name: string }
): Promise<string[]> {
	const key = bareNameKey(rejected.name);
	const cards = await tx
		.select()
		.from(proposal)
		.where(
			and(
				eq(proposal.universeId, rejected.universeId),
				eq(proposal.trigger, 'import'),
				inArray(proposal.kind, ['create', 'draft_entity', 'update']),
				or(
					eq(proposal.outcome, 'pending'),
					and(eq(proposal.outcome, 'superseded'), eq(proposal.rejectReason, NAME_TAKEN))
				),
				ne(proposal.id, rejected.id),
				sql`exists (
					select 1 from jsonb_array_elements(${proposal.evidence} -> 'leftOffAliases') as off(one)
					where ${bareKeyOf(sql`off.one ->> 'alias'`)} = ${key}
				)`
			)
		)
		.orderBy(proposal.id)
		.for('update');
	if (cards.length === 0) return [];
	const holders = await tx.execute<{ holder: string }>(sql`
		select ${entity.id} as holder from ${entity}
		where ${entity.universeId} = ${rejected.universeId} and ${bareKeyOf(entity.name)} = ${key}
		union
		select coalesce(${proposal.targetEntityId}, ${proposal.id}) from ${proposal}
		where ${proposal.universeId} = ${rejected.universeId} and ${proposal.trigger} = 'import'
			and ${proposal.outcome} = 'pending' and ${proposal.id} <> ${rejected.id}
			and ${proposal.kind} in ('create', 'draft_entity', 'update')
			and ${proposal.patch} ->> 'name' is distinct from ${proposal.patch} ->> 'beforeName'
			and ${bareKeyOf(sql`${proposal.patch} ->> 'name'`)} = ${key}
	`);
	const plans: string[] = [];
	for (const card of cards) {
		if ([...holders].some(({ holder }) => holder !== (card.targetEntityId ?? card.id))) continue;
		const evidence = card.evidence as Record<string, unknown>;
		const leftOff = withLeftOff(evidence, []);
		// Never onto a card players may read a name only a hidden passage says.
		const hidden = new Set(
			(card.patch as { visibility?: string }).visibility === 'gm_only'
				? []
				: ((evidence.hiddenAliases as string[] | undefined) ?? []).map(bareNameKey)
		);
		const given = leftOff.filter(
			(one) => bareNameKey(one.alias) === key && !one.unstated && !hidden.has(key)
		);
		if (given.length === 0) continue;
		const aliases = rawAliasesOf(card.patch);
		const has = new Set(aliases.map((one) => bareNameKey(textOfAlias(one))));
		const back = given
			.filter(() => !has.has(key))
			.map(({ alias, language }) => (language ? { text: alias, language } : alias));
		const withdrawn = card.outcome === 'superseded';
		if (withdrawn) {
			// Its entry was deleted meanwhile.
			if (!card.targetEntityId) continue;
			if (!(await stillToAdd(tx, card, [...aliases, ...back]))) continue;
			// A later import may have filed the entry another update meanwhile: one waits, not two.
			const [other] = await tx
				.select({ id: proposal.id })
				.from(proposal)
				.where(
					and(
						eq(proposal.trigger, 'import'),
						eq(proposal.kind, 'update'),
						eq(proposal.outcome, 'pending'),
						eq(proposal.targetEntityId, card.targetEntityId)
					)
				)
				.limit(1);
			if (other) continue;
		}
		await tx
			.update(proposal)
			.set({
				patch: { ...(card.patch as Record<string, unknown>), aliases: [...aliases, ...back] },
				evidence: {
					...evidence,
					leftOffAliases: leftOff.filter((one) => bareNameKey(one.alias) !== key),
					version: cardVersion(evidence) + 1
				},
				...(withdrawn ? { outcome: 'pending', rejectReason: null, decidedAt: null } : {})
			})
			.where(eq(proposal.id, card.id));
		if (withdrawn && card.planId) plans.push(card.planId);
	}
	return plans;
}

export async function rejectProposal(db: Db, input: RejectProposalInput): Promise<ProposalRow> {
	return db.transaction(async (tx) => {
		await lockImportCards(tx, input.universeId);
		const [existing] = await tx
			.select()
			.from(proposal)
			.where(and(eq(proposal.id, input.proposalId), eq(proposal.universeId, input.universeId)))
			.for('update')
			.limit(1);
		if (!existing) throw new ProposalNotFoundError(input.proposalId);
		if (existing.outcome === 'rejected') return existing;
		if (existing.outcome !== 'pending') {
			throw new ProposalAlreadyDecidedError(input.proposalId, existing.outcome);
		}

		const [updated] = await tx
			.update(proposal)
			.set({
				outcome: 'rejected',
				rejectReason: input.reason ?? null,
				decidedAt: new Date(),
				decidedBy: input.decidedBy ?? null
			})
			.where(eq(proposal.id, existing.id))
			.returning();
		if (!updated) throw new Error('rejectProposal: update returned no row');

		// LOR-2078: a name this card took from others goes back to them.
		const { name, beforeName } = (existing.patch ?? {}) as { name?: string; beforeName?: string };
		const restored =
			existing.trigger === 'import' && name && name !== beforeName
				? await restoreLeftOffNames(tx, { id: existing.id, universeId: input.universeId, name })
				: [];

		// Issue #613: nothing is ever going to create the entry this proposal named, so a
		// relation waiting on it can never resolve. Left alone it would sit `pending`
		// forever, refusing every accept with no way for the GM to see why, which is the
		// dangling-row failure this issue exists to avoid rather than trade for. Settled
		// here, in the same transaction as the decision that caused it.
		await supersedeRelationsWaitingOn(tx, existing.id);
		// A question about a link type none of whose links can be made any more goes with them.
		const dead = (
			await typeQuestionsNaming(tx, existing.id, eq(proposal.outcome, 'pending'))
		).filter((question) => question.dead);
		if (dead.length > 0) {
			await tx
				.update(proposal)
				.set({
					outcome: 'superseded',
					decidedAt: new Date(),
					rejectReason: RELATION_ENDPOINT_REJECTED
				})
				.where(
					inArray(
						proposal.id,
						dead.map((question) => question.id)
					)
				);
		}

		// Issue #508: a rejected candidate is no longer one of the plan's open ones. The
		// early return above for an already-rejected row is what keeps a double reject from
		// taking its price off twice.
		if (existing.planId) await shiftPlanEstimate(tx, existing.planId, -1);
		for (const planId of restored) await shiftPlanEstimate(tx, planId, 1);
		return updated;
	});
}

/** C7's "right after the reject" chip picker: the reject itself already happened (via
 * `rejectProposal`, reason `null`) the instant the GM pressed reject, so the queue never
 * waits on a reason. Picking a chip a moment later attaches it here - a metadata-only
 * update (`reject_reason` is training signal for the ranker, not canon), guarded to apply
 * only to a proposal that is already rejected so this can never be used to sneak a reason
 * onto a pending or accepted row. A no-op (returns null) if the proposal is not rejected,
 * matching `rejectProposal`'s own "never re-ask" idempotency rather than throwing over a
 * stale toast the GM is slow to click. */
export async function setRejectReason(
	db: Db,
	input: { universeId: string; proposalId: string; reason: string }
): Promise<ProposalRow | null> {
	const [updated] = await db
		.update(proposal)
		.set({ rejectReason: input.reason })
		.where(
			and(
				eq(proposal.id, input.proposalId),
				eq(proposal.universeId, input.universeId),
				eq(proposal.outcome, 'rejected')
			)
		)
		.returning();
	return updated ?? null;
}

export class ProposalNotAcceptedError extends Error {
	constructor(proposalId: string, outcome: ProposalOutcome) {
		super(`proposal "${proposalId}" is not accepted (outcome: ${outcome}), nothing to undo`);
		this.name = 'ProposalNotAcceptedError';
	}
}

/** Thrown only for an 'update' accept whose target entity had no revision history before
 * this one - the seed fixture's shortcut (entities inserted without a founding revision),
 * never a real production entity, which always has at least the revision its own creation
 * wrote. There is nothing recorded to restore the entity to, so undo refuses rather than
 * guessing or leaving the proposal 'pending' over already-changed content. */
export class UndoNotPossibleError extends Error {
	constructor(
		proposalId: string,
		/** `changedSince`: the entry has been edited after the accept, and undoing would take those
		 * edits with it (LOR-1689). `typeInUse`: a link type the accept changed has been changed or
		 * used since. `cannotUndo`: there is nothing recorded to take back. `busy`: a row the undo
		 * needs is being written, so it can be asked again. */
		readonly reason:
			| 'noEarlierRevision'
			| 'changedSince'
			| 'typeInUse'
			| 'cannotUndo'
			| 'busy' = 'noEarlierRevision'
	) {
		super(
			{
				noEarlierRevision: `proposal "${proposalId}" has no revision recorded before its accept, so undo has nothing to restore to`,
				changedSince: `the entry proposal "${proposalId}" wrote has changed since, so undo would take that change with it`,
				typeInUse: `a link type proposal "${proposalId}" changed has been changed or used since`,
				cannotUndo: `the accept of proposal "${proposalId}" cannot be undone`,
				busy: `a row the undo of proposal "${proposalId}" needs is being written`
			}[reason]
		);
		this.name = 'UndoNotPossibleError';
	}
}

/** Refuses an undo of an accept whose entry no longer reads as the accept left it. */
async function requireUnchangedSince(
	tx: Pick<Db, 'select'>,
	entityId: string,
	applied: { name: string; aliases: EntityAlias[]; body: string },
	proposalId: string
): Promise<void> {
	const [now] = await tx
		.select({ name: entity.name, aliases: entity.aliases, body: entity.body })
		.from(entity)
		.where(eq(entity.id, entityId))
		.for('update')
		.limit(1);
	if (
		now &&
		(now.name !== applied.name ||
			now.body !== applied.body ||
			JSON.stringify(now.aliases) !== JSON.stringify(applied.aliases))
	) {
		throw new UndoNotPossibleError(proposalId, 'changedSince');
	}
}

export interface UndoAcceptedProposalInput {
	universeId: string;
	proposalId: string;
}

/** C6's few-seconds "fat-finger" undo toast, distinct from the general revision-history
 * revert the decision's own "days later" case still needs - that capability is not built
 * anywhere in this codebase yet and is out of scope here. Valid only while the proposal is
 * still 'accepted': for `update`, restores the entity to the revision immediately before
 * the `ai_accepted` one (found via `historyFor`'s ordering - the accepted revision itself
 * carries no `parentRevisionId` to read that from directly) and deletes that revision; for
 * `create`/`draft_entity`, deletes the entity the accept created outright, cascading its
 * one revision, and one that landed on an entry already there (a fold, restored like an
 * `update`; a reading's draft that wrote nothing) never deletes it; for `relation`, deletes the
 * claim it wrote and takes back the widening it came with; for a link type question, puts the
 * type back and withdraws the links the accept put in the queue, unless something accepted since
 * stands on it. Every kind has its branch, or this does not build. Always flips the proposal back to `pending` with its decision cleared, so it
 * re-enters the queue exactly where it left it. */
export async function undoAcceptedProposal(
	db: Db,
	input: UndoAcceptedProposalInput
): Promise<ProposalRow> {
	return db.transaction(async (tx) => {
		const [existing] = await tx
			.select()
			.from(proposal)
			.where(and(eq(proposal.id, input.proposalId), eq(proposal.universeId, input.universeId)))
			.for('update')
			.limit(1);
		if (!existing) throw new ProposalNotFoundError(input.proposalId);
		if (existing.outcome !== 'accepted') {
			throw new ProposalNotAcceptedError(input.proposalId, existing.outcome);
		}
		// Absent on a proposal whose accept changed no type, or that predates the record.
		const { applied } = existing.patch as { applied?: AcceptedWrite };
		// LOR-1236: an undo moves or deletes claims (the claim it wrote, an entry with its claims,
		// the readings of the text it puts back), so it takes the derivation lock before the first
		// write.
		await lockDerivation(tx, existing.universeId);
		// The links a type question put in the queue. Other writers reach these rows both before
		// and after they take the derivation lock, so no order of waiting is safe: a row in use
		// refuses the undo.
		const queued = applied?.unblocked ?? [];
		let unblocked: ProposalRow[] = [];
		if (queued.length > 0) {
			try {
				unblocked = await tx
					.select()
					.from(proposal)
					.where(
						inArray(
							proposal.id,
							queued.map((row) => row.id)
						)
					)
					.for('update', { noWait: true });
			} catch (err) {
				if ((err as { cause?: { code?: string } }).cause?.code !== '55P03') throw err;
				throw new UndoNotPossibleError(existing.id, 'busy');
			}
		}
		/** The patch as it was before the accept recorded on it what it did. */
		let patchBefore: Record<string, unknown> | undefined;
		if (applied) {
			const { applied: _, ...rest } = existing.patch as Record<string, unknown>;
			patchBefore = rest;
		}

		const isCreate = existing.kind === 'create' || existing.kind === 'draft_entity';
		// An entry that was there before this accept: it is never deleted by undoing it.
		const landedOn = isCreate ? existing.targetEntityId : null;
		if (landedOn) await unresolveRelationEndpoints(tx, existing.id);

		if (landedOn && !existing.appliedRevisionId) {
			// The accept wrote nothing into canon.
		} else if (existing.kind === 'update' || landedOn) {
			if (!existing.targetEntityId || !existing.appliedRevisionId) {
				throw new Error(
					`accepted '${existing.kind}' proposal "${existing.id}" is missing its target entity or applied revision`
				);
			}
			const history = await tx
				.select()
				.from(revision)
				.where(eq(revision.entityId, existing.targetEntityId))
				.orderBy(desc(revision.createdAt));
			const acceptedIndex = history.findIndex((row) => row.id === existing.appliedRevisionId);
			const restoreTo = acceptedIndex >= 0 ? history[acceptedIndex + 1] : undefined;
			if (!restoreTo) throw new UndoNotPossibleError(existing.id);
			await requireUnchangedSince(
				tx,
				existing.targetEntityId,
				history[acceptedIndex]!,
				existing.id
			);
			await detachCardPictures(
				tx as unknown as Db,
				existing.universeId,
				existing.targetEntityId,
				readCardPictures(existing.patch)
			);

			await tx
				.update(entity)
				.set({
					name: restoreTo.name,
					aliases: restoreTo.aliases,
					body: restoreTo.body,
					updatedAt: new Date()
				})
				.where(eq(entity.id, existing.targetEntityId));
			await withdrawHiddenText(tx, existing.targetEntityId, restoreTo.body);
			// Before the delete, which would take the claims read from the accepted revision.
			const revived = await restoreReadings(tx, {
				universeId: existing.universeId,
				entityId: existing.targetEntityId,
				revisionId: restoreTo.id,
				body: restoreTo.body,
				since: existing.decidedAt!
			});
			await tx.delete(revision).where(eq(revision.id, existing.appliedRevisionId));
			await refreshDerivedClaims(tx, existing.universeId, { entityIds: revived });
		} else if (existing.kind === 'create' || existing.kind === 'draft_entity') {
			if (!existing.appliedRevisionId) {
				throw new Error(
					`accepted '${existing.kind}' proposal "${existing.id}" has no applied revision`
				);
			}
			// Issue #613: the entity this accept created is about to go, and a relation
			// proposal that resolved onto it would go with it, silently, through the
			// endpoint FK's cascade. Put the endpoint back to waiting instead, which is
			// exactly what it was a moment before this proposal was accepted, so C6's
			// few-seconds undo leaves the queue where it found it. Before the delete, so
			// the row is no longer pointing at the entity when the cascade runs.
			await unresolveRelationEndpoints(tx, existing.id);
			const [createdRevision] = await tx
				.select({
					entityId: revision.entityId,
					name: revision.name,
					aliases: revision.aliases,
					body: revision.body
				})
				.from(revision)
				.where(eq(revision.id, existing.appliedRevisionId))
				.limit(1);
			if (createdRevision) {
				await requireUnchangedSince(tx, createdRevision.entityId, createdRevision, existing.id);
				// LOR-1236: the claims that name the entry go with it, and so does every derived claim
				// that stood on one of them; what the entries it joined can still derive is derived
				// again once it is gone.
				const neighbours = await entityNeighbourIds(tx, createdRevision.entityId);
				// What other entries said about it is read again if it comes back (LOR-1299).
				await forgetSentencesNaming(
					tx,
					createdRevision.entityId,
					isReadingDraft(existing) ? readingDraftSource(existing) : null
				);
				// Before the delete, which would take the entry's pictures with it.
				await detachCardPictures(
					tx as unknown as Db,
					existing.universeId,
					createdRevision.entityId,
					readCardPictures(existing.patch)
				);
				await tx.delete(entity).where(eq(entity.id, createdRevision.entityId));
				await refreshDerivedClaims(tx, existing.universeId, { entityIds: neighbours });
			}
		} else if (existing.kind === 'relation' && tieEndOf(existing.patch)) {
			await reviveTie(tx, existing, tieEndOf(existing.patch)!.ended);
		} else if (existing.kind === 'relation') {
			if (!existing.relationTypeId || !existing.targetEntityId || !existing.relatedEntityId) {
				throw new Error(
					`accepted 'relation' proposal "${existing.id}" is missing relationTypeId, targetEntityId or relatedEntityId`
				);
			}
			// The claim this accept wrote is the one that names this proposal. A claim that
			// migrated from a `relation` (LOR-1233) names the newest accepted proposal that
			// matched it, so an older duplicate's undo finds nothing by id and falls back to the
			// triple, which only ever removes an AI-accepted claim that no proposal owns.
			const removed = await tx
				.delete(claim)
				.where(eq(claim.proposalId, existing.id))
				.returning({ id: claim.id });
			if (removed.length === 0) {
				await tx
					.delete(claim)
					.where(
						and(
							eq(claim.predicateId, existing.relationTypeId),
							eq(claim.subjectEntityId, existing.targetEntityId),
							eq(claim.objectEntityId, existing.relatedEntityId),
							eq(claim.authorKind, 'ai_accepted'),
							isNull(claim.proposalId)
						)
					);
			}
			if (applied && !(await revertTypeChanges(tx, existing.universeId, applied.types, []))) {
				throw new UndoNotPossibleError(existing.id, 'typeInUse');
			}
			// LOR-1895: a mark that came with the accept goes with it.
			await releaseKeptCopies(tx, existing.universeId);
			// LOR-1236: what stood on the claim went with it (a trigger); what is still derivable
			// another way is derived again.
			await refreshDerivedClaims(tx, existing.universeId, {
				entityIds: [existing.targetEntityId, existing.relatedEntityId]
			});
		} else if (existing.kind === 'value_claim') {
			// A value claim is only ever written by its own accept, so the claim that names this
			// proposal is the whole undo: no migrated row to fall back to.
			await tx.delete(claim).where(eq(claim.proposalId, existing.id));
			await releaseKeptCopies(tx, existing.universeId);
			// LOR-1306: and the flags that stood on it go with it.
			if (existing.targetEntityId) {
				await refreshConstraintFlags(tx, existing.universeId, {
					entityIds: [existing.targetEntityId]
				});
			}
		} else if (
			existing.kind === 'relation_type_reuse' ||
			existing.kind === 'relation_type_widen' ||
			existing.kind === 'relation_type_new'
		) {
			if (!applied) throw new UndoNotPossibleError(existing.id, 'cannotUndo');
			const own = [existing.id, ...unblocked.map((row) => row.id)];
			if (
				unblocked.some(
					(row) =>
						row.outcome === 'accepted' ||
						// Said again since: a second question or a later import leans on this row.
						(row.outcome === 'pending' &&
							sightingsOf(row.evidence) > queued.find((one) => one.id === row.id)!.seen)
				) ||
				!(await revertTypeChanges(tx, existing.universeId, applied.types, own))
			) {
				throw new UndoNotPossibleError(existing.id, 'typeInUse');
			}
			// A link the GM turned down stays turned down, and the question no longer holds it.
			const rejected = unblocked.filter((row) => row.outcome === 'rejected');
			const { relations } = patchBefore as { relations: RelationTypeWaitingRelation[] };
			patchBefore = {
				...patchBefore,
				relations: relations.filter(
					(relation) =>
						!rejected.some(
							(row) =>
								(relation.fromProposalId
									? row.targetEntityProposalId === relation.fromProposalId
									: row.targetEntityId === relation.fromEntityId) &&
								(relation.toProposalId
									? row.relatedEntityProposalId === relation.toProposalId
									: row.relatedEntityId === relation.toEntityId)
						)
				)
			};
			const withdrawn = own.slice(1).filter((id) => !rejected.some((row) => row.id === id));
			if (withdrawn.length > 0) {
				await tx.delete(proposal).where(inArray(proposal.id, withdrawn));
			}
		} else if (existing.kind === 'flag') {
			// Never accepted, so never offered.
			throw new UndoNotPossibleError(existing.id, 'cannotUndo');
		} else {
			// A new kind fails the build here until it says what its undo does.
			throw new Error(
				`undoAcceptedProposal: unhandled proposal kind "${existing.kind satisfies never}"`
			);
		}

		const [updated] = await tx
			.update(proposal)
			.set({
				outcome: 'pending',
				decidedAt: null,
				decidedBy: null,
				appliedRevisionId: null,
				...(patchBefore ? { patch: patchBefore } : {}),
				...(isCreate ? { targetEntityId: null } : {})
			})
			.where(eq(proposal.id, existing.id))
			.returning();
		if (!updated) throw new Error('undoAcceptedProposal: update returned no row');

		// Issue #508: the undo puts the candidate back in the queue, so the plan owes its
		// price again. This is the only path that raises the estimate, and it exists because
		// the accept above lowered it: a column that only ever falls would leave a plan that
		// was accepted and undone claiming less than it is going to spend.
		if (existing.planId) await shiftPlanEstimate(tx, existing.planId, 1);
		if (existing.appliedRevisionId) await settleAnsweredNames(tx, existing.universeId);
		return updated;
	});
}
