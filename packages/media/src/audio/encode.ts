import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { interleave16, SAMPLE_RATE, type Pcm } from './chain.js';

const run = promisify(execFile);

/** MP3 at 128 kbps through ffmpeg. Written to a file, not a pipe, so the header carries the
 * encoder's delay and padding and a decoded loop has no gap at its turn. */
export async function encodeMp3(pcm: Pcm): Promise<Uint8Array> {
	const dir = await mkdtemp(path.join(tmpdir(), 'canonry-sound-'));
	try {
		const source = path.join(dir, 'in.pcm');
		const target = path.join(dir, 'out.mp3');
		await writeFile(source, interleave16(pcm));
		await run(
			'ffmpeg',
			[
				...['-nostdin', '-v', 'error', '-f', 's16le', '-ar', String(SAMPLE_RATE)],
				...['-ac', String(pcm.length), '-i', source, '-b:a', '128k', target]
			],
			{ timeout: 60_000 }
		);
		return await readFile(target);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}
