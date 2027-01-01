/** LOR-1263: the transcript, which only the GM ever reads and may delete. */
import { error } from '@sveltejs/kit';
import { deleteTranscript, readTranscript } from '@canonry/import';
import { db } from '#lib/server/db.ts';
import { answering, requireRecordingAccess, sessionStore } from '#lib/server/recordings.ts';
import { recordingId } from '../../_server/request.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	const access = await requireRecordingAccess(event);
	const where = { universeId: access.universe.id, recordingId: recordingId(event.params) };
	return answering(async () => {
		const transcript = await readTranscript(db(), where);
		if (!transcript) error(404, 'There is no transcript.');
		return transcript;
	});
};

export const DELETE: RequestHandler = async (event) => {
	const access = await requireRecordingAccess(event);
	const where = { universeId: access.universe.id, recordingId: recordingId(event.params) };
	return answering(() => deleteTranscript(sessionStore(), where));
};
