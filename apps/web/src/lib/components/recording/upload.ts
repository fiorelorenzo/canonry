/**
 * LOR-2284: a file recorded earlier goes up in slices, then the server is told it is whole. The
 * file stays on the device, so a lost network is only a slice to send again.
 */
import { ApiError, type Api, type Source } from './api.ts';

const SLICE = 4 * 1024 * 1024;
const TRIES = 5;

/** What kind of upload a file is, by its name; null when it is none of them. */
export function sourceOf(name: string): Exclude<Source, 'live'> | null {
	if (/\.(txt|vtt|srt|docx)$/i.test(name)) return 'transcript';
	if (/\.zip$/i.test(name)) return 'tracks';
	if (/\.(mp3|m4a|mp4|aac|ogg|oga|opus|wav|flac|webm)$/i.test(name)) return 'audio';
	return null;
}

export async function upload(
	api: Api,
	world: string,
	account: string,
	recordingId: string,
	file: File,
	onProgress: (percent: number) => void
): Promise<void> {
	const slices = Math.ceil(file.size / SLICE);
	for (let seq = 0; seq < slices; seq++) {
		const bytes = await file.slice(seq * SLICE, (seq + 1) * SLICE).arrayBuffer();
		for (let tries = 1; ; tries++) {
			const reply = await api
				.send(
					{
						key: seq,
						recordingId,
						world,
						item: { kind: 'chunk', track: 0, segment: 0, seq, startMs: 0, bytes, name: file.name }
					},
					account
				)
				.catch(() => null);
			if (reply && reply.status < 300) break;
			// A refusal stays one; anything else is the network or the server, tried again.
			const refused = reply && reply.status < 500 && reply.status !== 400;
			if (refused || tries >= TRIES) throw new ApiError(reply?.status ?? 0, reply?.code, '');
			const wait = Promise.withResolvers<void>();
			setTimeout(wait.resolve, 1000 * tries);
			await wait.promise;
		}
		onProgress(Math.round(((seq + 1) / slices) * 100));
	}
	await api.act(world, recordingId, 'finish', {
		segments: [{ track: 0, segment: 0, chunks: slices }]
	});
}
