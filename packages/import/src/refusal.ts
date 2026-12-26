/**
 * Why an upload was refused, as one of a few things a GM can act on (LOR-1971). The errors
 * the readers throw say it in terms of zips and parts.
 */
import {
	ArchiveEntryExtractionError,
	ArchiveParseError,
	ArchiveTooLargeError,
	KankaTooLargeError,
	PathTraversalError,
	TooManyEntriesError,
	UnsupportedCompressionError,
	ZipBombError
} from './archive.js';
import { DocxTooLargeError } from './docx.js';
import {
	MhtmlLocationError,
	MhtmlParseError,
	MhtmlPartTooLargeError,
	MhtmlTooManyPartsError
} from './mhtml.js';
import { OneStoreParseError, OneStoreTooLargeError } from './onestore.js';
import {
	UploadReaderCrashedError,
	UploadReaderStartError,
	UploadTooHeavyError
} from './reader-process.js';

export type UploadRefusalReason =
	'too_large_unpacked' | 'kanka_too_large' | 'too_many' | 'unsafe_path' | 'damaged' | 'unavailable';

const REASONS: ReadonlyArray<[new (...args: never[]) => Error, UploadRefusalReason]> = [
	[ArchiveTooLargeError, 'too_large_unpacked'],
	[ZipBombError, 'too_large_unpacked'],
	[DocxTooLargeError, 'too_large_unpacked'],
	[KankaTooLargeError, 'kanka_too_large'],
	[MhtmlPartTooLargeError, 'too_large_unpacked'],
	[OneStoreTooLargeError, 'too_large_unpacked'],
	[UploadTooHeavyError, 'too_large_unpacked'],
	[UploadReaderCrashedError, 'damaged'],
	[UploadReaderStartError, 'unavailable'],
	[TooManyEntriesError, 'too_many'],
	[MhtmlTooManyPartsError, 'too_many'],
	[PathTraversalError, 'unsafe_path'],
	[MhtmlLocationError, 'unsafe_path'],
	[ArchiveParseError, 'damaged'],
	[ArchiveEntryExtractionError, 'damaged'],
	[UnsupportedCompressionError, 'damaged'],
	[MhtmlParseError, 'damaged'],
	[OneStoreParseError, 'damaged']
];

/** The reason behind a reader's refusal, or null for an error that is not one. */
export function uploadRefusalReason(error: unknown): UploadRefusalReason | null {
	return REASONS.find(([refusal]) => error instanceof refusal)?.[1] ?? null;
}
