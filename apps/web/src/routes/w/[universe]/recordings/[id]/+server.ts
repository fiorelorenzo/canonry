/** LOR-1263: one recording's state, with the consent text the GM reads, and deleting it. GM only. */
import { deleteRecording, recipientsOf, recordingStatus } from '@canonry/import';
import { z } from 'zod';
import { consentWording } from '#lib/server/consent-words.ts';
import { answering, requireRecordingAccess, sessionStore } from '#lib/server/recordings.ts';
import { body, recordingId } from '../_server/request.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	const access = await requireRecordingAccess(event);
	const id = recordingId(event.params);
	return answering(async () => {
		const s = sessionStore();
		const status = await recordingStatus(s, { universeId: access.universe.id, recordingId: id });
		// The GM's consent text, naming who gets the sound and the text today.
		const language = status.language === 'it' ? 'it' : 'en';
		return { ...status, wording: consentWording(language, await recipientsOf(s.db)) };
	});
};

const Delete = z.object({ keepQuotes: z.boolean() });

export const DELETE: RequestHandler = async (event) => {
	const access = await requireRecordingAccess(event);
	const id = recordingId(event.params);
	const { keepQuotes } = await body(event.request, Delete);
	return answering(() =>
		deleteRecording(sessionStore(), {
			universeId: access.universe.id,
			recordingId: id,
			keepQuotes
		})
	);
};
