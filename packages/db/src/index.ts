export { closeDb, createDb, ping, type Db } from './client.js';
export { runMigrations } from './migrate.js';
export {
	factsForEntity,
	claimHoldsAtSql,
	claimsHoldingAt,
	setClaimInterval,
	normalizeValidLabel,
	ClaimIntervalInvalidError,
	ClaimIntervalSessionError,
	ClaimIntervalDuplicateError,
	ClaimNotFoundError,
	ClaimDerivedError,
	type WorldClaim,
	type ClaimIntervalInput,
	type EntityFact
} from './queries/claims.js';
export {
	claimsBetween,
	predicateWords,
	proposedLinks,
	storedLinks,
	strongestEntries,
	type StrongEntry,
	type LinkClaim,
	type PredicateWords,
	type ProposedLink,
	type StoredLink
} from './queries/world-map.js';
export {
	sessionsForUniverse,
	sessionOrdinalOf,
	runningTableSession,
	latestRevealedSession,
	nextSessionAfter,
	nextSessionAfterPlayed,
	playedSessionIds,
	firstActiveEvenings,
	lastPlayedEvening,
	markSessionUnplayed,
	unmarkSessionUnplayed,
	unplayedSessionIds,
	setSessionOrdinal,
	existingSessionOrdinals,
	SessionNotFoundError,
	SessionOrdinalInvalidError,
	SessionOrdinalTakenError,
	SessionOrdinalClaimBoundsError,
	BLOCKING_CLAIMS_LISTED,
	type BlockingClaim,
	type SessionOrdinalRow
} from './queries/sessions.js';
export { recentEntries, recordVisit, RECENTS_KEPT, type RecentEntry } from './queries/recents.js';
export {
	readSentences,
	relationsFor,
	type ReadSentence,
	type RelationView
} from './queries/relations.js';
export {
	refreshDerivedClaims,
	lockDerivation,
	claimEndpoints,
	entityNeighbourIds,
	derivationChains,
	type DerivedClaimsDb,
	type RefreshDerivedResult,
	type DerivationChain,
	type DerivationStep,
	type DerivationEntry
} from './queries/derived-claims.js';
export {
	entriesRuledAgainst,
	refreshConstraintFlags,
	type ConstraintFlagsDb,
	type RefreshConstraintFlagsResult
} from './queries/constraint-flags.js';
export {
	readingCorrections,
	sentenceHash,
	markReadingWrong,
	unmarkReadingWrong,
	ReadingCorrectionError,
	READING_WRONG_REASON,
	type MarkReadingWrongInput,
	type ReadingCorrectionRefusal,
	type ReadingCorrection,
	type ReadingTriple
} from './queries/reading-corrections.js';
export {
	applyReading,
	entriesNotReadYet,
	readingsWaiting,
	isReadingDraft,
	readingDraftSource,
	readingSubject,
	type ReadingSubject,
	draftNamedEntry,
	readingTarget,
	readableSentences,
	type ApplyReadingInput,
	type ApplyReadingOutcome,
	type ReadingClaim,
	type ReadingDraft,
	type ReadingResult,
	type ReadingTarget,
	pendingReadingDraftNamed,
	entryOrigin
} from './queries/readings.js';
export {
	answerEnding,
	answeredEndings,
	endedEntries,
	endingKey,
	rejectedNames,
	type EndedEntry
} from './queries/pause.js';
export {
	entriesGoingBy,
	entryLinks,
	entriesNamedIn,
	entriesNamedPartly,
	entriesWriting,
	type ReadableName
} from './queries/entry-names.js';
export { NAME_TAKEN } from './queries/taken-names.js';
export {
	relationTypesForUniverse,
	listRelationTypesForUniverse,
	renameRelationType,
	widenRelationType,
	forkShippedRelationType,
	deleteRelationType,
	RelationTypeInUseError,
	mergeRelationTypes,
	setRelationTypeLabel,
	clearRelationTypeLabel,
	RelationTypeNotOwnedError,
	RelationTypeNotShippedError,
	RelationTypeLabelConflictError,
	RelationTypeNotMergeableError,
	RelationTypeMergeNotAdmittedError,
	RelationTypeLiteralRangeError,
	type RelationTypeRow,
	type RelationTypeCatalogueRow,
	type RelationTypeLabelRow,
	type RenameRelationTypeInput,
	type WidenRelationTypeInput,
	type ForkShippedRelationTypeInput,
	type MergeRelationTypesInput,
	type MergeRelationTypesResult,
	type SetRelationTypeLabelInput
} from './queries/relation-types.js';
export {
	createGmRelationType,
	proposeGmRelationType,
	predicateShapeOf,
	RelationTypeInvalidError,
	RelationTypeInverseUnavailableError,
	RelationTypeProposalPendingError,
	type GmPredicateInput,
	type GmPredicateProposal
} from './queries/predicates.js';
export {
	entityKindsForUniverse,
	entityKindIndexForUniverse,
	listEntityKindsForUniverse,
	resolveEntityKindId,
	entityKindIsUnder,
	entityKindRootKey,
	createEntityKind,
	renameEntityKind,
	setEntityKindLabel,
	clearEntityKindLabel,
	deleteEntityKind,
	deriveEntityKindKey,
	pendingProposalCountsByKind,
	UnknownEntityKindError,
	EntityKindNotOwnedError,
	EntityKindLabelConflictError,
	EntityKindShippedKeyError,
	EntityKindInUseError,
	type EntityKindRow,
	type EntityKindLabelRow,
	type EntityKindCatalogueRow,
	type CreateEntityKindInput,
	type SetEntityKindLabelInput
} from './queries/entity-kinds.js';
export { historyFor } from './queries/revisions.js';
export {
	recentActivity,
	weeklyChangeCounts,
	type ActivityItem,
	type RevisionActivity,
	type RelationActivity,
	type WorkActivity,
	type WeeklyChangeCount
} from './queries/activity.js';
export {
	nextEntityLanguage,
	saveEntityBody,
	setEntityVisibility,
	EntityBodyChangedError,
	setEntityLanguage,
	setEntityAliases,
	resetEntityLanguageToDetected,
	languageFromAcceptedPatch,
	createEntity,
	uniqueEntitySlug,
	entityWithKindBySlug,
	entitiesWithKindByIds,
	entityIndexTargetById,
	entityIndexTargetByRevisionId,
	listEntitiesForUniverse,
	entityCountsByType,
	entityBrowserPage,
	entityBrowserCounts,
	entityNeighbours,
	entityByNameOrAlias,
	createEntityUnlessNamed,
	setEntityCover,
	type EntityLanguageState,
	type StoredEntityLanguage,
	type SaveEntityBodyInput,
	type SaveEntityBodyResult,
	type SetEntityAliasesInput,
	type EntityRow,
	type EntityWithKind,
	type CreateEntityInput,
	type EntityIndexTarget,
	type EntityBrowserRow,
	type ListEntitiesOptions,
	type EntityBrowserSort,
	type EntityBrowserPage,
	type EntityBrowserPageOptions,
	type EntityBrowserPageRow,
	type EntityBrowserFilters,
	type EntityBrowserCounts,
	type EntityNeighbour,
	type EntityNeighbours,
	slugifyEntityName
} from './queries/entities.js';
export {
	waitingCount,
	waitingProposalIds,
	waitingRows,
	type WaitingRow
} from './queries/decision-queue.js';
export {
	universeForExport,
	streamEntitiesForExport,
	countEntitiesForExport,
	linksForExport,
	type ExportLinkRow,
	type UniverseExportMeta,
	type ExportEntityRow
} from './queries/export.js';
export {
	priceOf,
	setPrice,
	listPrices,
	OperationNotPricedError,
	type PriceRow,
	type SetPriceInput
} from './queries/prices.js';
export {
	tieEndOf,
	createProposalPlan,
	dropCandidateFromPlan,
	reopenProposal,
	recordProposalDiff,
	setProposalPlanStatus,
	listProposalsForPlan,
	getProposalPlan,
	getProposal,
	rejectedProposalsFor,
	acceptProposal,
	rejectProposal,
	lockImportCards,
	setRejectReason,
	undoAcceptedProposal,
	readEntityCreatePatch,
	ProposalEntityKindMissingError,
	ProposalClaimRefusedError,
	goneEndpoints,
	ProposalStaleError,
	readEntityUpdatePatch,
	ProposalNotFoundError,
	ProposalPlanNotFoundError,
	ProposalAlreadyDecidedError,
	ProposalChangedError,
	cardVersion,
	gmEdits,
	shownVersion,
	ProposalHasDiffError,
	ProposalCannotBeAcceptedError,
	ProposalNotAcceptedError,
	UndoNotPossibleError,
	EntitySlugCollisionUnresolvedError,
	RelationTypeNotAdmittedError,
	RelationEndpointNotAcceptedError,
	RELATION_ENDPOINT_REJECTED,
	readMentionPatch,
	deletedMentionMatch,
	type MentionPatch,
	type ProposalRow,
	type ProposalPlanRow,
	type CreateProposalPlanCandidate,
	type CreateProposalPlanInput,
	type CreateProposalPlanResult,
	type DropCandidateResult,
	type RecordProposalDiffInput,
	type RejectedProposalRecord,
	type AcceptProposalInput,
	type RejectProposalInput,
	type UndoAcceptedProposalInput,
	type EntityCreatePatchShape
} from './queries/proposals.js';
export {
	addCardPictures,
	readCardPictures,
	removeAbandonedImportPictures,
	type CardPicture
} from './queries/card-pictures.js';
export {
	editPendingProposal,
	pendingLinkRows,
	ProposalNotEditableError,
	ProposalNameTakenError,
	type ProposalEdit
} from './queries/proposal-review.js';
export {
	cardMarks,
	cardPlot,
	dismissedPlot,
	PlotNotKeptError,
	plotMarks,
	settlePlot
} from './queries/plot.js';
export type { PlotSubject } from './queries/plot.js';
export {
	keepPatch,
	openKeptPassages,
	secretsSaid,
	openLinks,
	type KeptPatchInput,
	type OpenLink
} from './queries/kept.js';
export {
	deleteEntry,
	entryDeletionImpact,
	EntryDeletionBlockedError,
	ENTRY_DELETED,
	type DeletedEntry,
	type EntryDeletionImpact
} from './queries/entry-deletion.js';
export {
	applyDraft,
	draftBase,
	rebaseBody,
	type DraftBase,
	type DraftText,
	type EntityUpdatePatchShape
} from './queries/draft-base.js';
export {
	FREE_IMPORT_PAGES,
	FREE_PLAN_SUBSCRIPTION_CREDITS,
	FREE_PLAN_WARM_BUDGET_CREDITS,
	chargeImportDocument,
	freeImportPagesLeft,
	ensureBilling,
	getBalance,
	recentCreditMovements,
	heldWork,
	availableCredits,
	CREDIT_HOLD_TTL_MS,
	hasSpentIdempotencyKey,
	holdCredits,
	holdUnits,
	holdWarmCredits,
	releaseHold,
	renewHold,
	previewCharge,
	recordAndCharge,
	spendCredits,
	spendWarmBudget,
	toBalance,
	type CreditMovement,
	type Renewal,
	listByoKeys,
	upsertByoKey,
	activeByoKeySecret,
	claimByoKeyCheck,
	releaseByoKeyCheck,
	markByoKeyVerified,
	markByoKeyFailed,
	holdByoKey,
	addByoKeyRefusal,
	countByoKeyRefusals,
	touchByoKeyUsage,
	setByoKeyActive,
	deleteByoKey,
	InsufficientCreditsError,
	WarmBudgetExhaustedError,
	type Balance,
	type ByoKeyRow,
	type ByoKeySecret,
	type ByoKeyVersion,
	type ChargeInput,
	type CreditHold,
	type HoldInput,
	type ChargeResult,
	type SpendCreditsInput,
	type SpendCreditsResult,
	type WarmSpendInput
} from './queries/billing.js';
export {
	SUBSCRIPTION_PLANS,
	getSubscriptionPlan,
	upgradeDifference,
	type SubscriptionPlan
} from './plans.js';
export {
	getBillingAccount,
	userIdForStripeCustomer,
	setStripeCustomerId,
	setSubscriptionState,
	grantPaidInvoice,
	isLiveSubscriptionStatus,
	UnknownSubscriptionPlanError,
	type BillingAccount,
	type GrantResult,
	type PaidInvoice,
	type SubscriptionState
} from './queries/subscriptions.js';
export {
	universeAccessBySlug,
	universesForUser,
	entityCountsByUniverseIds,
	propagationCapForUniverse,
	type UniverseAccess
} from './queries/access.js';
export {
	accountDeletionImpact,
	railChoiceOf,
	saveRailChoice,
	type AccountDeletionImpact
} from './queries/account.js';
export {
	deleteUniverse,
	renameUniverse,
	othersBuildOnWorldsOf,
	universeContents,
	UniverseHasDerivedWorldsError,
	worldsDerivedFrom,
	type DeletedUniverse,
	type UniverseContents
} from './queries/universe-lifecycle.js';
export {
	HANDLE_MAX_LENGTH,
	HANDLE_MIN_LENGTH,
	HANDLE_PATTERN_SOURCE,
	RESERVED_HANDLES,
	validateHandle,
	type HandleRejection,
	type HandleValidation
} from './handles.js';
export {
	clearUserHandle,
	handleForUser,
	publicProfileByHandle,
	setUserHandle,
	type PublicProfile,
	type PublishedWorld,
	type SetHandleFailure,
	type SetHandleResult
} from './queries/profiles.js';
export {
	latestRevisionIds,
	findByFingerprint,
	latestArtifact,
	latestArtifacts,
	putArtifact,
	markStale,
	restoreArtifact,
	updateArtifact,
	declareSessionContext,
	SessionContextEntityError,
	runningSessionContext,
	eveningStartedAt,
	endSessionContext,
	setRunningScene,
	pinnedNeighbors,
	type WarmArtifactRow,
	type SessionContextRow,
	type DeclareSessionContextInput,
	type PinnedNeighbor
} from './queries/warm.js';
export {
	claimPreparation,
	enqueuePreparation,
	finishPreparation,
	lastPlayedPlace,
	markShown,
	preparationEnabled,
	preparationResting,
	preparationSpend,
	PREPARATION_PLAYED_WITHIN_DAYS,
	scheduleNightPreparation,
	setPreparationEnabled,
	usedBriefSubjects,
	waitingPreparedDraft,
	type PreparationReason,
	type WarmJobRow
} from './queries/preparation.js';
export {
	offScreenClaimIds,
	offScreenEntries,
	unansweredClaimIds,
	type OffScreenEntries
} from './queries/off-screen.js';
export { keptLinkIds, setLinkMark } from './queries/link-marks.js';
export {
	renameEntity,
	setEntityKind,
	EntryChangedError,
	EntryKindFixedError,
	EntryKindUnconfirmedError,
	EntryNameTakenError,
	type EntryRename,
	type MisfitClaim,
	type RenameEntityInput,
	type SetEntityKindInput
} from './queries/entry-identity.js';
export {
	changeLinks,
	linkTargets,
	undoLinkChange,
	LinkExistsError,
	LinkRefusedError,
	LinkUndoError,
	type ChangeLinksInput,
	type LinkChange,
	type NewLink
} from './queries/entry-links.js';
export {
	ClaimSentenceHiddenError,
	EntryHiddenError,
	hideFromPlayers,
	restorePlayers,
	revealedDrift,
	undoable,
	type PlayersFact,
	type PlayersLink,
	type PlayersReading,
	type PlayersRelation,
	type PlayersSnapshot,
	type PlayersThing,
	type RevealedDrift
} from './queries/revealed.js';
export {
	revealEntityLive,
	revealClaimLive,
	gmMentionTargets,
	type GmMentionTargetRow,
	isPubliclyVisible,
	publiclyVisible,
	entityRevealedExists,
	namesPlayersHaveSeen,
	playersGapOf,
	type SeenEntry,
	listPublicEntities,
	publicEntityBySlug,
	publicMediaAssetById,
	publicMediaAssetIds,
	publicSessionDiary,
	playersKnowledge,
	playerAddresses,
	entryAt,
	type KnownEntryRow,
	type KnownLinkRow,
	sessionDiscoveries,
	revelationLogForUniverse,
	firstEntityRevelation,
	revealedImageIds,
	type RevelationRow,
	type RevelationLogEntry,
	type RevealEntityInput,
	type RevealClaimInput,
	type PublicMentionTarget,
	type RevealedEntityListItem,
	type PublicGapEntity,
	type PublicFullEntity,
	type PublicFactRow,
	type PublicRelationRow,
	type PublicImageRow,
	type PublicEntity,
	type PublicMediaAssetRow,
	type PublicDiarySession,
	type DiaryRevelation,
	type DiaryEntryRef,
	type DiaryRelationParty,
	type EntityRevelationRow
} from './queries/players.js';
export {
	getDataSource,
	listDataSourcesForUniverse,
	createDataSource,
	recordLicenceReview,
	requireIndexableDataSource,
	markIndexingStarted,
	markIndexed,
	markIndexingFailed,
	listExclusionPatterns,
	listExclusionPatternsForUniverse,
	addExclusion,
	ownCanonDataSource,
	DataSourceNotFoundError,
	LicenceNotReviewedError,
	DataSourceExcludedError,
	type DataSourceRow,
	type CreateDataSourceInput,
	type RecordLicenceReviewInput,
	type MarkIndexedInput,
	type AddExclusionInput,
	type DataSourceExclusionRow
} from './queries/sources.js';
export {
	activeImageModelRow,
	listImageModels,
	upsertImageModel,
	worldStyleWords,
	listImageStylePresets,
	chooseImageStyle,
	ImageStylePresetNotFoundError,
	mediaAssetsForEntity,
	picturesForEntry,
	createMediaAsset,
	attachMediaAsset,
	mediaAssetById,
	mediaAssetsByIds,
	setMediaAssetGmOnly,
	deleteMediaAsset,
	mediaVersions,
	type ImageModelRow,
	type UpsertImageModelInput,
	type ImageStylePreset,
	type MediaAssetRow,
	type CreateMediaAssetInput
} from './queries/media.js';
export {
	listActiveTextModels,
	upsertTextModel,
	type ModelConfigRow,
	type UpsertTextModelInput
} from './queries/models.js';
export {
	createImportJob,
	getImportJob,
	importArtefactsInUse,
	importJobsForUniverse,
	countRunningImportJobs,
	queuePositionFor,
	admitImportJob,
	resumeImportJob,
	claimNextImportJob,
	renewImportLeases,
	requeueImportJob,
	recoverImportJobs,
	ImportLeaseLostError,
	updateImportJobCheckpoint,
	addImportJobProposals,
	settleImportJob,
	importUsageForUser,
	importQuotaForUser,
	checkImportQuota,
	findEntityBySourceRef,
	fileImportedBefore,
	candidateEntitiesForMatching,
	pendingImportCards,
	importCards,
	proposalPatches,
	type ImportCard,
	refreshImportCard,
	type RefreshImportCardInput,
	pendingImportUpdate,
	refreshImportUpdate,
	SOURCE_CHANGED,
	leaveOffTakenNames,
	additionSubject,
	additionSubjects,
	addStatements,
	rewriteAdditions,
	type Addition,
	type AdditionSubject,
	type PossibleSubject,
	type AdditionTarget,
	type AddStatementsInput,
	entitiesByIdentity,
	entitiesByAliasIdentity,
	type AliasIdentityRow,
	entityUpdateTargetsByIds,
	relationEndpointTypesByIds,
	type RelationEndpointTypes,
	foldEntitySightingIntoPendingProposal,
	recordEntitySourceRef,
	parsedTextFor,
	universeGenerationOn,
	syncMissingEntitySourceRefs,
	missingEntitySourceRefsForJob,
	acceptImportProposal,
	acceptAnyImportProposal,
	acceptSameAs,
	foldMentionCard,
	setImportLeftSaved,
	worldNames,
	type WaitingCard,
	sameAsOptions,
	SameAsNotOfferedError,
	SAME_AS,
	type SameAsOption,
	acceptRelationTypeProposal,
	isRelationTypeProposalKind,
	pendingNewRelationTypes,
	pendingRelationTypeProposal,
	foldRelationIntoPendingRelationTypeProposal,
	proposeRelationTypeVocabulary,
	ImportJobNotFoundError,
	type ImportJobRow,
	type EntitySourceRefRow,
	type CreateImportJobInput,
	type AdmitResult,
	type CheckpointUpdate,
	type SettleImportJobInput,
	type SettleResult,
	type ImportUsage,
	type ImportQuota,
	type ImportQuotaCheckInput,
	type ImportQuotaCheckResult,
	type EntitySourceRefMatch,
	type MatchCandidateRow,
	type MatchCandidatePool,
	type EntityIdentityRow,
	type EntityUpdateTargetRow,
	type FoldEntitySightingInput,
	type RecordEntitySourceRefInput,
	type AcceptImportProposalInput,
	type SyncMissingEntitySourceRefsInput,
	type SyncMissingEntitySourceRefsResult,
	type MissingEntitySourceRefRow,
	type RelationTypeWaitingRelation,
	type RelationTypeVocabResolutionInput,
	type RelationTypeVocabPatch,
	type PendingRelationTypeProposalMatch,
	type ProposeRelationTypeVocabularyInput,
	type ProposeRelationTypeVocabularyResult,
	type AcceptRelationTypeProposalInput,
	type AcceptRelationTypeProposalResult,
	addTieEvidence,
	addTieStatement,
	importedTies,
	openTieEndCards,
	recordTieStatement,
	withdrawTieEndCards,
	type ImportedTie,
	type TieEndCard,
	type TieStatement,
	filesReadInFull,
	importChargeKey,
	paidImportDocuments,
	importJobsAhead,
	setImportDocumentPages,
	laterImportReads,
	adoptSourceKeys,
	entriesByPageKey,
	type PageEntry,
	type FileRead,
	statedTies,
	tieKeys,
	type TieEnd
} from './queries/import.js';
export {
	proposalOutcomesForMetrics,
	importsToFirstAcceptedProposal,
	warmHitRate,
	sessionEntropyMetrics,
	auditFlagOutcomes,
	ruleFlagOutcomes,
	ACCEPT_RATE_DEFAULT_WINDOW_DAYS,
	DEBRIEF_WINDOW_HOURS,
	type ProposalOutcomeMetricRow,
	type ImportFirstAcceptRow,
	type WarmHitRateRow,
	type SessionEntropyRow,
	type RuleFlagOutcomeRow,
	type AuditFlagOutcomeRow
} from './queries/metrics.js';
export {
	listWorksForUniverse,
	createWork,
	workBySlug,
	workNodeTree,
	createWorkNode,
	workNodeById,
	ancestorsOf,
	updateWorkNode,
	setWorkNodeEntities,
	usesForNode,
	moveWorkNode,
	type WorkRow,
	type WorkNodeRow,
	type WorkNodeTreeItem,
	type CreateWorkInput,
	type CreateWorkNodeInput,
	type UpdateWorkNodeInput,
	type WorkNodeUse,
	type MoveWorkNodeDirection,
	type MoveWorkNodeResult
} from './queries/works.js';
export {
	listSupersedesForUniverse,
	supersededUrlsForUniverse,
	createSupersede,
	removeSupersede,
	SupersedeAlreadyExistsError,
	type SupersedeRow,
	type CreateSupersedeInput
} from './queries/supersede.js';
export {
	searchEntitiesByNameOrAlias,
	type EntitySearchHit,
	type SearchEntitiesOptions
} from './queries/table-search.js';
export {
	keepAnswer,
	hasKeptConversation,
	KeptConversationGoneError,
	listKeptAnswers,
	listConversationHeads,
	renameConversation,
	getKeptConversation,
	keptAnswerById,
	deleteKeptAnswer,
	deleteKeptConversation,
	KeptAnswerSourceInvalidError,
	type KeptAnswerRow,
	type KeepAnswerInput,
	type KeepAnswerSourceInput,
	type KeptAnswerRecord,
	type KeptAnswerSourceRecord,
	type KeptConversation,
	type ConversationHead,
	type ListKeptAnswersInput,
	type GetKeptConversationInput,
	type KeptAnswerRefInput,
	type DeleteKeptConversationInput
} from './queries/kept-answers.js';
export {
	listNarrationStylePresets,
	selectUniverseNarrationStylePreset,
	NarrationStylePresetNotFoundError,
	upsertUniverseNarrationStyle,
	loremasterVoiceClauseForUniverse,
	type NarrationStyleRow,
	type NarrationStylePreset,
	type UpsertUniverseNarrationStyleInput
} from './queries/narration.js';

/**
 * The query operators, re-exported from the one drizzle this workspace installs.
 * Consumers need `eq` and friends the moment they write anything, and the alternative
 * is every app declaring `drizzle-orm` itself, which invites two copies in the tree and
 * the confusing type errors that come with them. `db.transaction()` comes from the
 * instance, so a write that spans tables does not need anything else from here.
 */
export {
	and,
	asc,
	count,
	desc,
	eq,
	gt,
	gte,
	getTableColumns,
	inArray,
	isNotNull,
	isNull,
	lt,
	lte,
	ne,
	not,
	or,
	sql,
	type SQL,
	type SQLWrapper
} from 'drizzle-orm';
export { alias } from 'drizzle-orm/pg-core';
export { MCP_SCOPES, isMcpScope, type McpScope } from './mcp-scopes.js';
export {
	McpGrantError,
	universesGrantableToAssistants,
	replaceMcpGrants,
	liveMcpGrants,
	assistantsConnectedToUniverse,
	revokeMcpGrants,
	revokeAllMcpGrants,
	clearMcpConsent,
	mcpUserSummary,
	type GrantableUniverse,
	type ReplaceMcpGrantsInput,
	type LiveMcpGrant,
	type ConnectedAssistant
} from './queries/mcp-grants.js';
export {
	admitMcpCall,
	finishMcpCall,
	pruneMcpCalls,
	MCP_CALL_RETENTION_DAYS,
	type McpAdmission,
	type McpAdmitted,
	type McpCallLimits
} from './queries/mcp-calls.js';
export {
	entriesRevealedInPart,
	knownEntries,
	newText,
	revealChosen,
	revealTapped,
	tapChoice,
	tapOffer,
	revealOffer,
	type KnownEntry,
	type RevealChosenInput,
	type RevealChosenOutcome,
	type RevealOffer,
	type RevealOfferClaim,
	type RevealOfferPart
} from './queries/reveal-choice.js';
export {
	restoreReveal,
	revealSecret,
	secretOpens,
	takeBack,
	type RevealSnapshot
} from './queries/reveal-secret.js';
export type { ImportDocumentPages } from './schema/source.js';
export {
	createRulesPage,
	deleteRulesPage,
	findRulesPages,
	getRulesPage,
	hasRulesPages,
	countRulesPages,
	heldRulesPageIds,
	keepRulesPage,
	listRulesPages,
	rulesPageHash,
	rulesPageList,
	rulesPageState,
	rulesPagesBySource,
	type KeptRulesPage,
	rulesPagesToIndex,
	updateRulesPage,
	type CreateRulesPageInput,
	type RulesPageListRow,
	type RulesPageRow,
	type RulesPageToIndex
} from './queries/rules-pages.js';
export type { RulesPageOrigin } from './schema/rules-page.js';
/** The url a page's points are stored under, for what reads them (`@canonry/vector`). Never
 * exported from `./schema`: the image's migrator loads the schema and cannot load a workspace
 * package that is TypeScript. */
export { RULES_PAGE_URL_PREFIX } from '@canonry/lang';
export {
	declareWithdrawal,
	lastWithdrawalAt,
	markWithdrawal,
	unfinishedWithdrawals,
	withdrawalFrom,
	type Withdrawal
} from './queries/withdrawals.js';
export { keepReadings } from './queries/kept-readings.js';
export { quoted } from './queries/stale-quotes.js';
export { findInText } from './queries/text-search.js';
export {
	addDraftIdea,
	draftIdeas,
	ideaOffers,
	takeDraftIdea,
	IDEA_ASPECTS,
	type DraftIdea,
	type IdeaAspect
} from './queries/ideas.js';
export { withoutShadowed } from './queries/relation-types.js';
export { unkeepReadings } from './queries/kept-readings.js';
export {
	claimSoundJob,
	deleteSoundJob,
	enqueueSoundJob,
	finishSoundJob,
	soundJobState,
	SOUND_QUEUE_LIMIT,
	SoundQueueFullError,
	type ClaimedSoundJob,
	type SoundJobState
} from './queries/sound-jobs.js';
