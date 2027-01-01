/**
 * File storage for generated media (#66; media_asset.path's schema comment: "under the
 * media root, not a URL - the file is served by the app behind Caddy"). Filesystem-backed,
 * one directory per universe and kind, filenames are random ids so two GMs generating a
 * portrait at the same moment never collide on a name.
 */
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { MAX_SOURCE_PIXELS, PictureTooLargeError } from './region.js';
import type { MediaKind } from '@canonry/db/schema';

export interface StoredFile {
	/** Relative to the storage root - exactly what media_asset.path stores in the
	 * database, never an absolute filesystem path. */
	path: string;
	bytes: number;
}

export interface SaveMediaInput {
	universeId: string;
	kind: MediaKind;
	mimeType: string;
	bytes: Uint8Array;
}

export interface MediaStorage {
	save(input: SaveMediaInput): Promise<StoredFile>;
	read(relativePath: string): Promise<Uint8Array>;
	/** A small square webp of a stored picture, cut round its subject. Made the first time it is
	 * asked for and kept beside the file. */
	thumbnail(relativePath: string): Promise<Uint8Array>;
	/** Issue #385: the file half of a real delete. Idempotent on a file that is
	 * already gone (ENOENT) - the desired end state (this path has no stored bytes)
	 * already holds, and a caller that already checked the row exists should not have
	 * to also handle a storage/database mismatch it did not cause. */
	delete(relativePath: string): Promise<void>;
}

const EXTENSION_BY_MIME: Record<string, string> = {
	'image/png': 'png',
	'image/jpeg': 'jpg',
	'image/webp': 'webp',
	// #68: ElevenLabs' sound-generation endpoint returns mp3 by default; FakeAudioProvider
	// returns a real wav tone (../audio/provider.ts's tinyWavBytes) so tests never touch
	// the network.
	'audio/mpeg': 'mp3',
	'audio/wav': 'wav'
};

function extensionFor(mimeType: string): string {
	return EXTENSION_BY_MIME[mimeType] ?? 'bin';
}

/** Twice the widest token of the map, for a screen with two pixels to one. */
export const THUMBNAIL_SIDE = 160;

const thumbnailPath = (relativePath: string) => `${relativePath}.thumb.webp`;

export class PathEscapeError extends Error {
	constructor(relativePath: string) {
		super(`media path "${relativePath}" resolves outside the storage root`);
		this.name = 'PathEscapeError';
	}
}

export class FilesystemMediaStorage implements MediaStorage {
	/** Thumbnails being made, so that a hundred askers cost one. */
	private readonly making = new Map<string, Promise<Uint8Array>>();

	constructor(private readonly root: string) {}

	async save(input: SaveMediaInput): Promise<StoredFile> {
		const relative = path.join(
			input.universeId,
			input.kind,
			`${randomUUID()}.${extensionFor(input.mimeType)}`
		);
		const absolute = this.resolve(relative);
		await mkdir(path.dirname(absolute), { recursive: true });
		await writeFile(absolute, input.bytes);
		return { path: relative, bytes: input.bytes.byteLength };
	}

	async read(relativePath: string): Promise<Uint8Array> {
		return readFile(this.resolve(relativePath));
	}

	async thumbnail(relativePath: string): Promise<Uint8Array> {
		const kept = this.resolve(thumbnailPath(relativePath));
		try {
			return await readFile(kept);
		} catch (cause) {
			if ((cause as NodeJS.ErrnoException)?.code !== 'ENOENT') throw cause;
		}
		let job = this.making.get(relativePath);
		if (!job) {
			job = this.shrink(relativePath, kept).finally(() => this.making.delete(relativePath));
			this.making.set(relativePath, job);
		}
		return job;
	}

	private async shrink(relativePath: string, kept: string): Promise<Uint8Array> {
		const source = await this.read(relativePath);
		// The header is read without opening the picture, which is what costs.
		const { width, height } = await sharp(source, { limitInputPixels: false }).metadata();
		if (width * height > MAX_SOURCE_PIXELS) throw new PictureTooLargeError();
		const bytes = await sharp(source, { limitInputPixels: MAX_SOURCE_PIXELS })
			.rotate()
			.resize(THUMBNAIL_SIDE, THUMBNAIL_SIDE, {
				fit: 'cover',
				position: sharp.strategy.attention
			})
			.webp({ quality: 80 })
			.toBuffer();
		// Written aside and moved into place, so nobody reads half of it. Keeping it only saves
		// work, so a full or read-only disk still serves the picture.
		const draft = `${kept}.${randomUUID()}`;
		try {
			await writeFile(draft, bytes);
			await rename(draft, kept);
		} catch (cause) {
			await rm(draft, { force: true }).catch(() => {});
			console.warn(`the thumbnail of ${relativePath} was not kept`, cause);
		}
		return bytes;
	}

	async delete(relativePath: string): Promise<void> {
		await rm(this.resolve(relativePath), { force: true });
		await rm(this.resolve(thumbnailPath(relativePath)), { force: true });
	}

	/** Rejects a stored path that would resolve outside the root - media_asset.path is
	 * database-supplied, and a row that ever ends up with `../../etc/passwd` in it must
	 * never turn into a filesystem read outside the media root. */
	private resolve(relativePath: string): string {
		const rootAbsolute = path.resolve(this.root);
		const absolute = path.resolve(rootAbsolute, relativePath);
		if (absolute !== rootAbsolute && !absolute.startsWith(rootAbsolute + path.sep)) {
			throw new PathEscapeError(relativePath);
		}
		return absolute;
	}
}

/** No .env in this repo sets MEDIA_ROOT yet (see .env.example) - defaults to a
 * repo-relative .data/media directory for local dev, the same shape as every other
 * server helper here that falls back to a loopback/local default when unconfigured. */
export function readMediaRoot(env: NodeJS.ProcessEnv = process.env): string {
	return env.MEDIA_ROOT ?? path.join(process.cwd(), '.data', 'media');
}
