/**
 * Where sound is on disk: `<root>/<recording>/`, sealed chunks and, while a worker reads them,
 * a work directory. The root is inside the media volume, is served by no route (players reach
 * media only through `media_asset` rows) and is in no backup.
 */
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const WORK_PREFIX = 'work-';

export interface ChunkAddress {
	recordingId: string;
	track: number;
	segment: number;
	seq: number;
	sha256: string;
}

export class RecordingFiles {
	constructor(readonly root: string) {}

	private dir(recordingId: string): string {
		return path.join(this.root, recordingId);
	}

	/** Named by its content too, so a different chunk sent under the same number never writes over
	 * the one already received. */
	private chunkPath(at: ChunkAddress): string {
		return path.join(this.dir(at.recordingId), `${at.track}-${at.segment}-${at.seq}-${at.sha256}`);
	}

	async writeChunk(at: ChunkAddress, sealed: Buffer): Promise<void> {
		await mkdir(this.dir(at.recordingId), { recursive: true, mode: 0o700 });
		const target = this.chunkPath(at);
		const partial = `${target}.${randomUUID()}.part`;
		await writeFile(partial, sealed, { mode: 0o600 });
		await rename(partial, target);
	}

	readChunk(at: ChunkAddress): Promise<Buffer> {
		return readFile(this.chunkPath(at));
	}

	async removeChunk(at: ChunkAddress): Promise<void> {
		await rm(this.chunkPath(at), { force: true });
	}

	/** A place for decrypted sound while one job works on it. */
	async workDir(recordingId: string): Promise<string> {
		await mkdir(this.dir(recordingId), { recursive: true, mode: 0o700 });
		return mkdtemp(path.join(this.dir(recordingId), WORK_PREFIX));
	}

	/** Decrypted sound left behind by a job that died. */
	async clearWork(recordingId: string): Promise<void> {
		for (const name of await this.names(this.dir(recordingId))) {
			if (name.startsWith(WORK_PREFIX)) {
				await rm(path.join(this.dir(recordingId), name), { recursive: true, force: true });
			}
		}
	}

	/** Every byte of a recording's sound. */
	async remove(recordingId: string): Promise<void> {
		await rm(this.dir(recordingId), { recursive: true, force: true });
	}

	/** The recordings that have anything on disk. */
	list(): Promise<string[]> {
		return this.names(this.root);
	}

	private async names(dir: string): Promise<string[]> {
		try {
			return await readdir(dir);
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
			throw error;
		}
	}
}
