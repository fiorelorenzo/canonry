/**
 * LOR-1267: a zip with one sound file per voice, as Craig writes it for a Discord call. Only the
 * sound files are taken out, each under a name of ours, within bounds on how many and how large.
 */
import { createWriteStream } from 'node:fs';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import yauzl from 'yauzl';
import { MAX_TRACKS, SessionError } from './context.js';

const SOUND = /\.(flac|ogg|oga|opus|aac|m4a|mp3|wav|mp4|webm)$/i;
const MAX_ENTRY_BYTES = 2 * 1024 * 1024 * 1024;
const MAX_ALL_BYTES = 6 * 1024 * 1024 * 1024;

/** "2-marco_1234.flac" is the voice "marco". */
export function voiceOfFile(fileName: string): string {
	const base = path.posix.basename(fileName).replace(/\.[^.]+$/, '');
	return (base.replace(/^\d+-/, '').replace(/_\d{3,}$/, '') || base).slice(0, 80);
}

export interface VoiceFile {
	voice: string;
	file: string;
}

export async function extractVoices(zip: string, into: string): Promise<VoiceFile[]> {
	const archive = await yauzl.openPromise(zip, { lazyEntries: true });
	const voices: VoiceFile[] = [];
	let all = 0;
	try {
		for await (const entry of archive.eachEntry()) {
			if (entry.fileName.endsWith('/') || !SOUND.test(entry.fileName)) continue;
			if (voices.length >= MAX_TRACKS) {
				throw new SessionError('tooLarge', `More than ${MAX_TRACKS} voices in the zip.`);
			}
			const extension = SOUND.exec(entry.fileName)![0].toLowerCase();
			const file = path.join(into, `voice-${voices.length}${extension}`);
			let size = 0;
			const counted = new Transform({
				transform(chunk: Buffer, _encoding, done) {
					size += chunk.length;
					all += chunk.length;
					done(
						size > MAX_ENTRY_BYTES || all > MAX_ALL_BYTES
							? new SessionError('tooLarge', 'The zip unpacks to more than a session holds.')
							: null,
						chunk
					);
				}
			});
			await pipeline(
				await archive.openReadStreamPromise(entry),
				counted,
				createWriteStream(file, { mode: 0o600 })
			);
			voices.push({ voice: voiceOfFile(entry.fileName), file });
		}
	} finally {
		archive.close();
	}
	if (voices.length === 0) throw new SessionError('invalid', 'The zip holds no sound files.');
	return voices;
}
