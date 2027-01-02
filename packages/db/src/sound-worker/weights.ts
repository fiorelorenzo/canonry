/**
 * The weights of Stable Audio 3 Small SFX, pinned to one revision of Stability's own
 * repository and checked by hash. Fetched once onto the worker's volume by the one container
 * of the stack that has a network for it; the worker only checks them.
 */
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const REPOSITORY = 'https://huggingface.co/stabilityai/stable-audio-3-optimized/resolve';
const REVISION = '30cb2644da54bfa63275d1bc7f1fa67fc718680f';

export interface WeightFile {
	/** Under the repository's `tflite/`, and under the volume. */
	path: string;
	sha256: string;
}

export const WEIGHTS: readonly WeightFile[] = [
	{
		path: 't5gemma/encoder_fp16.tflite',
		sha256: '8530d0b3e6b9b9dcf1239145c2a853fb749708eaddbb472ff8f0802b50059372'
	},
	{
		path: 'sa3-sm-sfx/dit_w8a8.tflite',
		sha256: 'd3f99409f446eff9a625768ba2ee09a2347ea90c4897c1662fbcd8837fae3045'
	},
	{
		path: 'same-s/dec_w8a8.tflite',
		sha256: '2fc31cdc42a54342233fb8c6da636565b1191d97002665e21812e981490434a6'
	}
];

async function sha256(file: string): Promise<string | null> {
	const hash = createHash('sha256');
	try {
		await pipeline(createReadStream(file), hash);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
		throw error;
	}
	return hash.digest('hex');
}

/** The files that are missing or are not what was pinned. */
export async function wrongWeights(
	dir: string,
	files: readonly WeightFile[] = WEIGHTS
): Promise<WeightFile[]> {
	const wrong: WeightFile[] = [];
	for (const file of files) {
		if ((await sha256(path.join(dir, file.path))) !== file.sha256) wrong.push(file);
	}
	return wrong;
}

/** Downloads what is wrong. A file takes its name only once its hash is right. */
export async function fetchWeights(
	dir: string,
	files: readonly WeightFile[] = WEIGHTS,
	download: typeof fetch = fetch
): Promise<void> {
	for (const file of await wrongWeights(dir, files)) {
		const target = path.join(dir, file.path);
		const partial = `${target}.part`;
		await mkdir(path.dirname(target), { recursive: true });
		const response = await download(`${REPOSITORY}/${REVISION}/tflite/${file.path}`);
		if (!response.ok || !response.body) {
			throw new Error(`download of ${file.path} failed with status ${response.status}`);
		}
		await pipeline(Readable.fromWeb(response.body), createWriteStream(partial));
		if ((await sha256(partial)) !== file.sha256) {
			await rm(partial);
			throw new Error(`${file.path} does not match its pinned hash`);
		}
		// The runner's compiled cache of the old file would be read for the new one.
		await rm(`${target}.xnnwc`, { force: true });
		await rename(partial, target);
	}
}
