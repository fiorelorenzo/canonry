/**
 * LOR-1265: one chunk of sound, or one slice of an uploaded file. The body is the bytes; headers
 * say where the segment starts (`x-start-ms`), the voice or file name (`x-name`, URL encoded) and
 * their SHA-256 (`x-sha256`). Sending it again is safe. Nothing ever sends sound back.
 */
import { putChunk } from '@canonry/import';
import { answering, requireRecordingAccess, sessionStore } from '#lib/server/recordings.ts';
import { recordingId } from '../../../../../_server/request.ts';
import type { RequestHandler } from './$types';

const decoded = (value: string | null) => {
	if (!value) return undefined;
	try {
		return decodeURIComponent(value);
	} catch {
		return value;
	}
};

export const PUT: RequestHandler = async (event) => {
	const access = await requireRecordingAccess(event);
	const { params, request } = event;
	const id = recordingId(params);
	const bytes = new Uint8Array(await request.arrayBuffer());
	return answering(() =>
		putChunk(sessionStore(), {
			universeId: access.universe.id,
			recordingId: id,
			track: Number(params.track),
			segment: Number(params.segment),
			seq: Number(params.seq),
			startMs: Number(request.headers.get('x-start-ms') ?? 0),
			name: decoded(request.headers.get('x-name')),
			sha256: request.headers.get('x-sha256') ?? undefined,
			bytes
		})
	);
};
