/** LOR-1263: a world's recordings, and starting a new one. GM only. */
import { createRecording, listRecordings } from '@canonry/import';
import { priceOf } from '@canonry/db';
import { z } from 'zod';
import { db } from '#lib/server/db.ts';
import { answering, requireRecordingAccess, sessionStore } from '#lib/server/recordings.ts';
import { body } from './_server/request.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	const access = await requireRecordingAccess(event);
	return answering(async () => {
		const conn = db();
		const [recordings, transcribe, recap] = await Promise.all([
			listRecordings(conn, access.universe.id),
			priceOf(conn, 'session.transcribe'),
			priceOf(conn, 'session.recap')
		]);
		return {
			recordings,
			// Per started hour, said before the evening starts.
			prices: { transcribe: transcribe.credits, recap: recap.credits },
			// With the AI off nothing is recorded, so nothing of it is offered (guardrail 4).
			aiOn: access.universe.aiEnabled
		};
	});
};

const Create = z.object({
	source: z.enum(['live', 'audio', 'tracks', 'transcript']),
	language: z.enum(['it', 'en']),
	sessionEntityId: z.uuid().nullish(),
	newSessionName: z.string().max(200).nullish()
});

export const POST: RequestHandler = async (event) => {
	const access = await requireRecordingAccess(event);
	const input = await body(event.request, Create);
	return answering(async () => {
		const row = await createRecording(sessionStore(), {
			...input,
			universeId: access.universe.id,
			userId: access.userId
		});
		return {
			id: row.id,
			state: row.state,
			sessionEntityId: row.sessionEntityId,
			consentPath: `/c/${row.consentCode}`
		};
	});
};
