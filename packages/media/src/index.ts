// Public surface of @canonry/media (#64-#67, #70, #71, LOR-2265). Everything a caller (the /media
// routes, /admin/models) needs to resolve the active model, build a prompt, check the
// similarity cache, draw and retouch through a concurrency-limited provider - nothing
// else is exported.

export {
	Semaphore,
	ProviderLimiter,
	DEFAULT_PROVIDER_CONCURRENCY,
	readProviderConcurrencyConfig,
	type ProviderConcurrencyConfig,
	type ProviderName
} from './concurrency.js';

export {
	resolveImageModel,
	resolveImageModelRow,
	imageModelFromRow,
	readImageModelParams,
	clearImageModelCache,
	ImageModelNotConfiguredError,
	type ImageModelRow,
	type ImageModelParams
} from './models.js';

export {
	IMAGE_MODEL_ASPECT_RATIOS,
	assertAspectRatioSupported,
	ImageAspectRatioUnsupportedError
} from './aspect-ratio.js';

export {
	composePrompt,
	pictureDescription,
	retouchPrompt,
	type ComposePromptInput
} from './prompt.js';

export {
	GatewayImageProvider,
	FakeImageProvider,
	PictureRefusedError,
	PictureTimeoutError,
	PictureFailedError,
	tinyPngBytes,
	type ImageProvider,
	type ImageGenerateInput,
	type GeneratedImage,
	type GeneratedPicture,
	type KeepPicture,
	type GatewayImageProviderDeps
} from './provider.js';

export {
	FakeEmbeddingProvider,
	GatewayEmbeddingProvider,
	trigramEmbedding,
	type EmbeddingProvider,
	type GatewayEmbeddingProviderDeps
} from './embedding.js';

export {
	findSimilarMedia,
	recordMediaVector,
	SIMILARITY_THRESHOLD,
	type SimilarityCacheDeps,
	type SimilarityHit,
	type FindSimilarInput,
	type RecordVectorInput
} from './similarity.js';

export {
	FilesystemMediaStorage,
	readMediaRoot,
	PathEscapeError,
	type MediaStorage,
	type StoredFile,
	type SaveMediaInput
} from './storage.js';

export {
	generatePicture,
	AiDisabledError,
	PICTURE_OPERATION,
	type PictureFeature,
	type GeneratePictureInput,
	type GeneratePictureResult
} from './generate.js';

export {
	retouchPicture,
	MediaAssetNotOwnedError,
	RetouchInputError,
	type RetouchPictureInput,
	type RetouchPictureResult
} from './retouch.js';

export { isRegion, PictureTooLargeError, type Region } from './region.js';

export {
	generateAmbientPack,
	AMBIENT_LAYER_OPERATION,
	AMBIENT_SAME_SCENE_THRESHOLD,
	parseAmbientLayers,
	AMBIENT_LAYERS_OPERATION,
	AMBIENT_MAX_LAYERS,
	ElevenLabsAudioProvider,
	FakeAudioProvider,
	ELEVENLABS_PROVIDER,
	ELEVENLABS_MODEL_ID,
	MissingElevenLabsEnvError,
	ElevenLabsRequestError,
	ElevenLabsQuotaExceededError,
	ElevenLabsThrottledError,
	ElevenLabsMissingCostHeaderError,
	readElevenLabsApiToken,
	tinyWavBytes,
	findSimilarAudioLayer,
	recordAudioLayerVector,
	AUDIO_SIMILARITY_THRESHOLD,
	contentJaccard,
	parseWordLayers,
	LocalAudioProvider,
	LocalSoundUnavailableError,
	SoundRefusedError,
	LOCAL_SOUND_PROVIDER,
	LOCAL_SOUND_MODEL_ID,
	hearsWords,
	AUDIO_LISTEN_OPERATION,
	isComposedPrompt,
	maskNames,
	composeSoundPrompt,
	SOUND_WORDS,
	type LocalAudioProviderDeps,
	type ActiveAmbientPack,
	type AmbientLayerResult,
	type GenerateAmbientPackInput,
	type GenerateAmbientPackResult,
	type LanguageModelFactory,
	type ParsedAmbientLayer,
	type ParseAmbientLayersInput,
	type AudioProvider,
	type AudioGenerateInput,
	type GeneratedAudio,
	type ElevenLabsAudioProviderDeps,
	type AudioSimilarityCacheDeps,
	type AudioSimilarityHit,
	type FindSimilarAudioLayerInput,
	type RecordAudioLayerVectorInput
} from './audio/index.js';
