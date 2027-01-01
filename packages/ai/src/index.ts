// Public surface of @canonry/ai (issue #97). Everything a caller needs to
// route a model call through Cloudflare AI Gateway with DB-driven model
// selection and full cost accounting - nothing else is exported.

export {
	createGateway,
	readGatewayCredentials,
	MissingGatewayEnvError,
	type GatewayCredentials
} from './gateway.js';

export {
	REASONING_LEVELS,
	isReasoningLevel,
	type ReasoningLevel,
	resolveModel,
	clearModelCache,
	ModelNotConfiguredError,
	type ModelPurpose,
	type ModelParams,
	type ResolvedModel
} from './models.js';

export { toEur, FX_RATE_DATE, CURRENCIES, isCurrency, type Currency } from './currency.js';

export { chargeFor, clearPriceCache, type PriceRow } from './prices.js';

export {
	recordCall,
	withUsage,
	computeCost,
	normalizeUsage,
	type ModelCallInput,
	type ModelCallAgent,
	type UsageCounts,
	type WithUsageMeta,
	type WithUsageOptions
} from './usage.js';

export {
	generateImage,
	readReplicateApiToken,
	MissingReplicateEnvError,
	ReplicateRequestError,
	ReplicatePredictionFailedError,
	ReplicatePredictionTimeoutError,
	type GenerateImageInput,
	type ReplicatePrediction
} from './replicate.js';
export {
	withQuota,
	warmTierOf,
	warmSpendAllowed,
	WARM_TIER_RESERVE_FRACTION,
	getBalance,
	InsufficientCreditsError,
	WarmBudgetExhaustedError,
	type Balance,
	type WarmTier,
	type WarmSpendCheck,
	type WithQuotaMeta
} from './quota.js';
export {
	createLanguageModel,
	createEmbeddingModel,
	createRerankingModel,
	withReasoning,
	NO_TRAINING,
	UnknownProviderError,
	providersFor,
	KNOWN_PROVIDERS,
	type KnownProvider
} from './composition.js';
export {
	OwnKeyError,
	runForAccount,
	takeOwnKey,
	hasOwnKey,
	priceForUser,
	priceOfRun,
	ownKeyModel,
	type OwnKey,
	type OwnKeyReason
} from './own-key.js';
export { textKeysPaused, REFUSAL_BUDGET } from './own-key-state.js';
export { checkOwnKey, type OwnKeyCheck } from './own-key-check.js';
export { isTextKeyProvider, ownTextKeysEnabled } from './text-keys.js';
export {
	encryptApiKey,
	decryptApiKey,
	storeByoKey,
	lastFourOf,
	InvalidByoKeyEncryptionKeyError,
	InvalidByoKeyCiphertextError,
	type ByoKeyRow,
	type EncryptedApiKey
} from './byo-key.js';
export {
	gatewayTranscriber,
	TranscriptionFailedError,
	type TranscribedWord,
	type Transcription,
	type TranscriptionProvider,
	type TranscriptionRequest
} from './transcription.js';
