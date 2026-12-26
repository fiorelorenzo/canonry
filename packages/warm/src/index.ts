// Public surface of @canonry/warm (SPEC.md §4.5, §8, §8.1). The fingerprint/store/budget
// policy layer around @canonry/db's warm_artifact and session_context queries - nothing
// else is exported.

export { computeFingerprint, type FingerprintInput } from './fingerprint.js';

export { assertWarmable, NotWarmableError } from './kinds.js';
export { contentLanguageForSubject } from './language.js';

export {
	warmTierOf,
	sortByDegradationOrder,
	createInMemoryWarmBudgetPort,
	type WarmTier,
	type WarmBudgetPort,
	type WarmBudgetHold
} from './budget.js';

export { createDbWarmBudgetPort } from './budget-live.js';

export {
	checkFreshness,
	regenerate,
	createDraftEntityProposal,
	type WarmCandidate,
	type DraftEntityPayload,
	type WarmGenerationResult,
	type WarmGenerator,
	type FreshnessResult,
	type RegenerateStatus,
	type RegenerateResult,
	type ProposalRow
} from './store.js';

export { declareContextAndPin, type DeclareContextResult } from './context.js';

export {
	prepare,
	PREPARE_NEAR_LIMIT,
	PREPARE_FAR_LIMIT,
	type PrepareInput,
	type PrepareResult
} from './prepare.js';

export {
	warmRadiusFor,
	currentWarmRadius,
	WARM_RADIUS_HIT_RATE_THRESHOLD,
	type WarmRadius,
	type WarmRadiusDecision
} from './radius.js';
