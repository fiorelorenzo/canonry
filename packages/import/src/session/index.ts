// LOR-1263: recording a played session, from sound or transcript to proposals.
export {
	SessionError,
	type SessionErrorCode,
	type SessionStore,
	type SweepStore
} from './context.js';
export * as sessionLimits from './context.js';
export { readRecordingsKey } from './crypto.js';
export { RecordingFiles } from './files.js';
export {
	addMark,
	answerConsent,
	askConsent,
	consentPage,
	createRecording,
	deleteRecording,
	deleteTranscript,
	discardRecording,
	findRecording,
	finishUpload,
	interruptRecording,
	listRecordings,
	nameVoices,
	pauseRecording,
	readTranscript,
	recordConsent,
	recordingStatus,
	removeRefusal,
	resumeRecording,
	retryRecording,
	settleWithdrawal,
	startRecording,
	stopRecording,
	takeRecording,
	withdrawByReceipt,
	withdrawConsent,
	type ConsentPage,
	type CreateRecordingInput
} from './lifecycle.js';
export { putChunk, type ChunkInput } from './ingest.js';
export {
	claimRecording,
	runRecording,
	sweepRecordings,
	type SessionDeps,
	type SoundMeasure
} from './worker.js';
export { ffmpegTools, type AudioTools } from './audio.js';
export { gatewayReader, type SessionReader, type Reading, type ReadingInput } from './reading.js';
export type { ReadingView } from './propose.js';
export {
	currentRecipients,
	recipientsKey,
	recipientsOf,
	type Recipient,
	type Recipients
} from './recipients.js';
