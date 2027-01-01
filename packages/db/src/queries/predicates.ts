/**
 * LOR-1231: a GM writing a predicate (a relation type with characteristics, a domain and a
 * range, or a literal object) in the world's settings.
 *
 * LOR-2267: it applies at once. Guardrail 1 is about what a model produces, and this is what the
 * GM typed. It is still written as a `relation_type_new` proposal and accepted in the same
 * transaction (`createGmRelationType`), so the record says who wrote it (`human`, trigger
 * `manual`, patch `origin: 'gm'`, so it stays out of the accept rate) and the accept's own
 * checks are the ones that run. A predicate a model suggests still waits in the queue.
 *
 * The same validation runs here (so the form gets a refusal, not a 500), again at accept and in
 * the database (so no other writer gets past it): `validatePredicate` is the one definition of
 * the first two.
 */
import { and, eq } from 'drizzle-orm';
import { tieKey } from '@canonry/lang';
import type { Db } from '../client.js';
import type {
	PredicateObjectKind,
	PredicateValueType,
	RelationCardinality
} from '../schema/enums.js';
import type { EntityKindKey } from '../schema/entity-kind.js';
import {
	validatePredicate,
	type PredicateShape,
	type PredicateViolation
} from '../schema/predicate.js';
import { proposal, proposalPlan } from '../schema/proposal.js';
import { relationType } from '../schema/relation.js';
import { entityKindIndexForUniverse } from './entity-kinds.js';
import { acceptRelationTypeProposal } from './import.js';
import { RelationTypeLabelConflictError } from './relation-types.js';

/** A predicate the database or the validator refuses, with every reason at once so a form can
 * show them together. */
export class RelationTypeInvalidError extends Error {
	readonly violations: PredicateViolation[];
	constructor(violations: PredicateViolation[]) {
		super(`predicate refused: ${violations.join(', ')}`);
		this.name = 'RelationTypeInvalidError';
		this.violations = violations;
	}
}

/** The predicate a new one was to be the inverse of is gone, is not this universe's own, is a
 * literal one, or already has an inverse. Reached at propose, and again at accept, where the
 * world may have changed since. */
export class RelationTypeInverseUnavailableError extends Error {
	constructor(typeId: string) {
		super(`relation_type "${typeId}" cannot be the inverse of a new predicate`);
		this.name = 'RelationTypeInverseUnavailableError';
	}
}

/** A vocabulary question with the same label is already waiting in this universe. */
export class RelationTypeProposalPendingError extends Error {
	constructor(label: string) {
		super(`a proposal for the predicate "${label}" is already waiting`);
		this.name = 'RelationTypeProposalPendingError';
	}
}

export interface GmPredicateInput {
	universeId: string;
	userId: string;
	locale: string | null;
	label: string;
	inverseLabel: string;
	cardinality: RelationCardinality;
	objectKind: PredicateObjectKind;
	valueType: PredicateValueType | null;
	allowedFrom: EntityKindKey[];
	allowedTo: EntityKindKey[];
	symmetric: boolean;
	transitive: boolean;
	functional: boolean;
	temporal: boolean;
	/** An existing predicate of this universe's own that the new one is the inverse of. Null
	 * for none; a symmetric predicate is its own inverse and sets none. */
	inverseOfTypeId: string | null;
	/** The GM's own reason, shown on the card as the proposal's evidence. */
	/** The GM's own reason, when they gave one. */
	why?: string;
}

export interface GmPredicateProposal {
	proposalId: string;
	planId: string;
}

/** The shape the rules read, from what a patch or a form carries. */
export function predicateShapeOf(fields: {
	cardinality: RelationCardinality;
	objectKind: PredicateObjectKind;
	valueType: PredicateValueType | null;
	allowedFrom: readonly EntityKindKey[];
	allowedTo: readonly EntityKindKey[];
	symmetric: boolean;
	transitive: boolean;
	functional: boolean;
	temporal: boolean;
	inverseOfTypeId: string | null;
	/** The row `inverseOfTypeId` names, when the caller has read it. */
	inversePartner?: {
		cardinality: RelationCardinality;
		allowedFrom: readonly EntityKindKey[];
		allowedTo: readonly EntityKindKey[];
	} | null;
}): PredicateShape {
	return {
		cardinality: fields.cardinality,
		objectKind: fields.objectKind,
		valueType: fields.valueType,
		allowedFrom: fields.allowedFrom,
		allowedTo: fields.allowedTo,
		symmetric: fields.symmetric,
		transitive: fields.transitive,
		functional: fields.functional,
		temporal: fields.temporal,
		inverse: fields.inverseOfTypeId ? 'other' : fields.symmetric ? 'self' : 'none',
		inversePartner: fields.inversePartner ?? null
	};
}

/** The row a pair is made with. Must be this universe's own (a shipped row is read-only, so it
 * can never be pointed back at a new one), carry an entity object, and have no inverse yet.
 * `lock` is set at accept, inside the transaction that then writes the other half. */
export async function inverseTargetFor(
	db: Pick<Db, 'select'>,
	universeId: string,
	typeId: string,
	lock: boolean
): Promise<typeof relationType.$inferSelect> {
	const query = db
		.select()
		.from(relationType)
		.where(and(eq(relationType.id, typeId), eq(relationType.universeId, universeId)))
		.limit(1);
	const [target] = await (lock ? query.for('update') : query);
	if (!target || target.inverseOf !== null || target.objectKind !== 'entity') {
		throw new RelationTypeInverseUnavailableError(typeId);
	}
	return target;
}

/** A GM's own predicate, applied at once: written and accepted together, or not at all. */
export async function createGmRelationType(db: Db, input: GmPredicateInput): Promise<void> {
	await db.transaction(async (tx) => {
		const { proposalId } = await proposeGmRelationType(tx as unknown as Db, input);
		await acceptRelationTypeProposal(tx as unknown as Db, { proposalId, decidedBy: input.userId });
	});
}

/** Writes a GM's predicate as a pending `relation_type_new` proposal in a plan of its own, and
 * returns it. Nothing reaches `relation_type` until it is accepted. */
export async function proposeGmRelationType(
	db: Db,
	input: GmPredicateInput
): Promise<GmPredicateProposal> {
	const label = input.label.trim();
	const inverseLabel = input.inverseLabel.trim();
	const kinds = await entityKindIndexForUniverse(db, input.universeId);
	const inverseOf = input.inverseOfTypeId
		? await inverseTargetFor(db, input.universeId, input.inverseOfTypeId, false)
		: null;
	// A symmetric predicate reads the same both ways, so its inverse wording is its own.
	const fields = { ...input, inverseLabel: input.symmetric ? label : inverseLabel };
	const violations = validatePredicate(
		predicateShapeOf({ ...fields, inversePartner: inverseOf }),
		kinds
	);
	if (violations.length > 0) throw new RelationTypeInvalidError(violations);

	const dedupKey = tieKey(label);
	return db.transaction(async (tx) => {
		const [taken] = await tx
			.select({ id: relationType.id })
			.from(relationType)
			.where(and(eq(relationType.universeId, input.universeId), eq(relationType.label, label)))
			.limit(1);
		if (taken) throw new RelationTypeLabelConflictError(input.universeId, label);
		const waiting = await tx
			.select({ patch: proposal.patch })
			.from(proposal)
			.where(
				and(
					eq(proposal.universeId, input.universeId),
					eq(proposal.kind, 'relation_type_new'),
					eq(proposal.outcome, 'pending')
				)
			);
		// By the words, as an import asks it, so one stored under an older key is found.
		if (waiting.some((row) => tieKey((row.patch as { label: string }).label) === dedupKey)) {
			throw new RelationTypeProposalPendingError(label);
		}

		const [plan] = await tx
			.insert(proposalPlan)
			.values({
				universeId: input.universeId,
				trigger: 'manual',
				summary: `Predicate: new "${label}".`,
				status: 'ready',
				estimatedCredits: 0,
				candidateCap: 1
			})
			.returning({ id: proposalPlan.id });
		if (!plan) throw new Error('proposeGmRelationType: no plan row returned');

		const [created] = await tx
			.insert(proposal)
			.values({
				universeId: input.universeId,
				planId: plan.id,
				trigger: 'manual',
				// No model anywhere: the GM wrote this predicate (LOR-1313, `proposal.origin`).
				origin: 'gm',
				kind: 'relation_type_new',
				patch: {
					kind: 'relation_type_new',
					origin: 'gm',
					dedupKey,
					label,
					inverseLabel: fields.inverseLabel,
					cardinality: input.cardinality,
					allowedFrom: input.allowedFrom,
					allowedTo: input.allowedTo,
					objectKind: input.objectKind,
					valueType: input.valueType,
					symmetric: input.symmetric,
					transitive: input.transitive,
					functional: input.functional,
					temporal: input.temporal,
					inverseOfTypeId: inverseOf?.id ?? null,
					inverseOfLabel: inverseOf?.label ?? null,
					relations: []
				},
				rationale: input.why?.trim() ?? '',
				evidence: {},
				rank: 1,
				locale: input.locale,
				// A person wrote it. The accept rate measures what a model proposed.
				authorKind: 'human',
				outcome: 'pending'
			})
			.returning({ id: proposal.id });
		if (!created) throw new Error('proposeGmRelationType: no proposal row returned');
		return { proposalId: created.id, planId: plan.id };
	});
}
