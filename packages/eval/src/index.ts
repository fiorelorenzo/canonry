export type {
	CandidateSelector,
	CandidateSelectorContext,
	EntitySlug,
	PropagationCase,
	PropagationCaseScore,
	PropagationEntity,
	PropagationEntityType,
	PropagationEvalOptions,
	PropagationRelation,
	PropagationReport,
	PropagationWorld
} from './propagation/types.js';
export { runPropagationEval } from './propagation/runner.js';
export type {
	AcceptRateResult,
	ProposalOutcome,
	ProposalOutcomeRecord
} from './propagation/accept-rate.js';
export { acceptRate, acceptRateByGroup } from './propagation/accept-rate.js';
export {
	propagationWorlds,
	valdoriaReach,
	brackwaterMire,
	thornwickCollege
} from './propagation/corpus/index.js';
export { propagationTwins } from './propagation/corpus/twins/index.js';

export type {
	GoldChunk,
	GoldQuestion,
	RetrievalCorpus,
	RetrievalEvalOptions,
	RetrievalHit,
	RetrievalQuestionScore,
	RetrievalReport,
	Retriever,
	ThresholdEffect
} from './retrieval/types.js';
export { runRetrievalEval } from './retrieval/runner.js';
export {
	retrievalCorpora,
	valdoriaReachRetrieval,
	valdoriaReachRetrievalItalian
} from './retrieval/corpus/index.js';

export type {
	ContradictionScore,
	DetectedReading,
	EvalReading,
	ReadingCase,
	ReadingCaseScore,
	ReadingContradiction,
	ReadingDetector,
	ReadingEntity,
	ReadingEntityKind,
	ReadingLocale,
	ReadingReport,
	ReadingTotals,
	ReadingWorld
} from './reading/types.js';
export { formatReadingReport, runReadingEval } from './reading/runner.js';
export { readingWorlds } from './reading/corpus/index.js';

export type {
	ClaimFormVerdict,
	ConstraintCase,
	ConstraintCaseKind,
	ConstraintCaseScore,
	ConstraintClaimSpec,
	ConstraintDetector,
	ConstraintDetectorInput,
	ConstraintEntity,
	ConstraintEntityKind,
	ConstraintReport,
	ConstraintWorld,
	DetectedFlag,
	ExpectedFlag,
	LabelledPairClaimForm
} from './constraints/types.js';
export { runConstraintEval } from './constraints/runner.js';
export { canonDetector } from './constraints/detector.js';
export { claimLabel, labelOf, labelsMatch } from './constraints/labels.js';
export { SHIPPED_CONSTRAINT_PREDICATES } from './constraints/predicates.js';
export {
	AUDIT_GOLD_CLAIM_FORMS,
	constraintWorlds,
	valdoriaReachConstraints
} from './constraints/corpus/index.js';
