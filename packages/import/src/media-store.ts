/**
 * The real `ImageStore` (issue #40, SPEC.md §6.3, §6.6): "store an image found in the
 * export, returns an asset id to attach. Images are stored, not referenced: a source
 * that disappears must not take the pictures with it." `store` writes the bytes onto
 * the app's own media root and inserts one `media_asset` row pointing at that copy -
 * after this returns, the job's unpacked export (and the archive it came from) can be
 * discarded without taking the image with it.
 *
 * Two guardrails from SPEC.md §9 apply here even though this is an import path, not a
 * generation path:
 * - `gm_only` stays false (guardrail 6, issue #382) unless the page shows the picture only
 *   where players do not read. An imported image only ever reaches players once its card is
 *   accepted and that entry is revealed.
 * - `generated` is explicitly `false` - an imported image is not a generation, and
 *   nothing else about the row (`prompt`, `provider`, `modelId`) applies to it.
 *
 * Scoped to exactly one job's universe by construction, the same way `ArchiveSourceReader`
 * is scoped to exactly one job's export (sources.ts): there is no universe id on
 * `ImageStore.store`'s own call signature, so a `MediaAssetImageStore` is built once per
 * job with the universe id already fixed in.
 */
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { and, eq, inArray, readCardPictures, setMediaAssetGmOnly, type Db } from '@canonry/db';
import { mediaAsset, proposal } from '@canonry/db/schema';
import {
	describeRefusedFormat,
	ImageDecodeError,
	sniffSupportedMimeType,
	UnsupportedImageFormatError,
	DEFAULT_MEDIA_STORE_LIMITS,
	ImageDimensionsTooLargeError,
	ImageTooLargeError,
	type MediaStoreLimits,
	type ImageStore,
	type PictureHolder,
	type SupportedImportImageMimeType
} from './images.js';

interface SniffedImage {
	format: 'png' | 'jpeg';
	width: number;
	height: number;
}

/** PNG: an 8-byte signature, then the `IHDR` chunk is always first and always 25 bytes
 * (4 length + 4 type + 4 width + 4 height + 5 more), so width/height sit at fixed
 * offsets - no need to walk chunks. */
function sniffPng(bytes: Uint8Array): SniffedImage | undefined {
	const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
	if (bytes.length < 24 || !signature.every((byte, index) => bytes[index] === byte))
		return undefined;
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	return { format: 'png', width: view.getUint32(16, false), height: view.getUint32(20, false) };
}

/** JPEG: a sequence of `0xFF <marker>` segments. Width/height live in the first
 * Start-Of-Frame marker (`0xC0`-`0xCF`, excluding the DHT/JPG/DAC reserved markers),
 * two bytes each, five bytes into that segment's payload. Markers with no length
 * (`0xD0`-`0xD9`, `0x01`) are skipped without reading a length field for them. */
function sniffJpeg(bytes: Uint8Array): SniffedImage | undefined {
	if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return undefined;
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	let offset = 2;
	while (offset + 4 <= bytes.length) {
		if (bytes[offset] !== 0xff) return undefined;
		const marker = bytes[offset + 1];
		if (marker === undefined || marker === 0xd8 || marker === 0xd9) break;
		const isStandaloneMarker = marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7);
		if (isStandaloneMarker) {
			offset += 2;
			continue;
		}
		const segmentLength = view.getUint16(offset + 2, false);
		const isStartOfFrame =
			marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
		if (isStartOfFrame) {
			if (offset + 9 > bytes.length) return undefined;
			return {
				format: 'jpeg',
				height: view.getUint16(offset + 5, false),
				width: view.getUint16(offset + 7, false)
			};
		}
		offset += 2 + segmentLength;
	}
	return undefined;
}

/** The format contract lives on the seam in `images.ts`, not here, so that the job can
 * recognise a refusal and the in-memory double can refuse exactly what this store does
 * without either of them importing a Postgres-backed implementation (#623). The
 * magic-byte table this module used to keep for the same purpose went with it: once
 * `sniffSupportedMimeType` has named the format, a PNG or JPEG whose own header sniffer
 * still fails is corrupt by definition, so `store` reads that off the sniffed type
 * instead of matching the signature a second time. */

const EXTENSION_BY_MIME_TYPE: Record<SupportedImportImageMimeType, string> = {
	'image/png': 'png',
	'image/jpeg': 'jpg',
	'image/webp': 'webp'
};

export interface MediaAssetImageStoreOptions {
	db: Db;
	/** The one universe this job's images belong to (SPEC.md §6.1: "never the whole
	 * world"), fixed once at construction rather than passed per call. */
	universeId: string;
	/** The app's media root - files are written under
	 * `<mediaRoot>/<universeId>/imported/<random-id>.<ext>`. */
	mediaRoot: string;
	limits?: MediaStoreLimits;
}

export class MediaAssetImageStore implements ImageStore {
	private readonly db: Db;
	private readonly universeId: string;
	private readonly mediaRoot: string;
	private readonly limits: MediaStoreLimits;

	constructor(options: MediaAssetImageStoreOptions) {
		this.db = options.db;
		this.universeId = options.universeId;
		this.mediaRoot = options.mediaRoot;
		this.limits = options.limits ?? DEFAULT_MEDIA_STORE_LIMITS;
	}

	async holds(owner: PictureHolder, base64: string): Promise<string | null> {
		const bytes = Buffer.from(base64, 'base64');
		let among;
		if ('entityId' in owner) among = eq(mediaAsset.entityId, owner.entityId);
		else {
			const [card] = await this.db
				.select({ patch: proposal.patch })
				.from(proposal)
				.where(and(eq(proposal.universeId, this.universeId), eq(proposal.id, owner.proposalId)));
			const ids = readCardPictures(card?.patch).map((one) => one.assetId);
			if (ids.length === 0) return null;
			among = inArray(mediaAsset.id, ids);
		}
		const held = await this.db
			.select({ id: mediaAsset.id, path: mediaAsset.path })
			.from(mediaAsset)
			.where(
				and(
					eq(mediaAsset.universeId, this.universeId),
					among,
					eq(mediaAsset.bytes, bytes.byteLength)
				)
			);
		for (const { id, path: relativePath } of held) {
			const stored = await readFile(path.join(this.mediaRoot, relativePath)).catch(() => null);
			if (stored?.equals(bytes)) return id;
		}
		return null;
	}

	async hide(assetId: string): Promise<void> {
		await setMediaAssetGmOnly(this.db, this.universeId, assetId, true);
	}

	async store(input: {
		sourcePath: string;
		mimeType: string;
		base64: string;
		gmOnly?: boolean;
	}): Promise<{ assetId: string }> {
		const bytes = Buffer.from(input.base64, 'base64');
		if (bytes.byteLength > this.limits.maxBytes) {
			throw new ImageTooLargeError(input.sourcePath, bytes.byteLength, this.limits.maxBytes);
		}

		// The format decision comes before every other guard, and it reads the bytes rather
		// than `input.mimeType`, which is only `ArchiveSourceReader.readBinary`'s guess from
		// a file extension. A refused file is refused before anything is written, so nothing
		// lands on disk and no row is inserted.
		const mimeType = sniffSupportedMimeType(bytes);
		if (!mimeType) {
			throw new UnsupportedImageFormatError(
				input.sourcePath,
				describeRefusedFormat(bytes) ?? input.mimeType
			);
		}

		const sniffed = sniffPng(bytes) ?? sniffJpeg(bytes);
		if (sniffed) {
			const pixels = sniffed.width * sniffed.height;
			if (pixels > this.limits.maxDecodedPixels) {
				throw new ImageDimensionsTooLargeError(
					input.sourcePath,
					sniffed.width,
					sniffed.height,
					this.limits.maxDecodedPixels
				);
			}
		} else if (mimeType !== 'image/webp') {
			// WEBP legitimately has no dimensions here (this module does not parse its
			// bitstream), so it is the one supported format whose missing header is not a
			// defect. A PNG or JPEG that got this far matched its own signature, so a
			// sniffer that still could not read it means the file is truncated or corrupt.
			throw new ImageDecodeError(input.sourcePath, mimeType === 'image/png' ? 'png' : 'jpeg');
		}

		const extension = EXTENSION_BY_MIME_TYPE[mimeType];
		// A random filename, never anything derived from `sourcePath` (the path inside the
		// job's own export) - two documents in the same job can carry an image at the same
		// relative path without colliding on disk.
		const relativePath = path.join(this.universeId, 'imported', `${randomUUID()}.${extension}`);
		const absolutePath = path.join(this.mediaRoot, relativePath);
		await mkdir(path.dirname(absolutePath), { recursive: true });
		await writeFile(absolutePath, bytes);

		const [inserted] = await this.db
			.insert(mediaAsset)
			.values({
				universeId: this.universeId,
				entityId: null,
				kind: 'image',
				path: relativePath,
				// The sniffed type, not the export's guess: a PNG named `.jpg` used to be stored
				// under a mime_type its own bytes contradict, which is the same mismatch the
				// upload route refuses outright (#623).
				mimeType,
				bytes: bytes.byteLength,
				generated: false,
				// Guardrail 6: a picture only hidden passages show is held back from players
				// from the start. Prompt, provider, modelId, similarityKey and credits stay at
				// their defaults: an imported image is not a generation, and it starts
				// unattached (entityId: null above) until its card is accepted.
				gmOnly: input.gmOnly === true
			})
			.returning();
		if (!inserted) throw new Error('MediaAssetImageStore: insert returned no row');
		return { assetId: inserted.id };
	}
}

/** Mirrors `@canonry/media`'s `readMediaRoot` (packages/media/src/storage.ts) exactly -
 * same env var, same repo-relative default - not imported from that package because
 * packages/import does not depend on it and adding that dependency needs `pnpm install`. */
export function readMediaRoot(env: NodeJS.ProcessEnv = process.env): string {
	return env.MEDIA_ROOT ?? path.join(process.cwd(), '.data', 'media');
}
