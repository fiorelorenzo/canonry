/** LOR-1263: what the GM does to a recording. Times are milliseconds from its start. GM only. */
import { error } from '@sveltejs/kit';
import {
	addMark,
	askConsent,
	discardRecording,
	finishUpload,
	interruptRecording,
	nameVoices,
	pauseRecording,
	recipientsOf,
	recordConsent,
	removeRefusal,
	resumeRecording,
	retryRecording,
	settleWithdrawal,
	startRecording,
	stopRecording,
	takeRecording,
	withdrawConsent
} from '@canonry/import';
import { z } from 'zod';
import { consentWording } from '#lib/server/consent-words.ts';
import { answering, requireRecordingAccess, sessionStore } from '#lib/server/recordings.ts';
import { body, recordingId } from '../../_server/request.ts';
import type { RequestHandler } from './$types';

const atMs = z.number().int().nonnegative().optional();
const holder = z.uuid().optional();
const expected = z
	.array(z.object({ track: z.number(), segment: z.number(), chunks: z.number() }))
	.max(1000);

export const POST: RequestHandler = async (event) => {
	const access = await requireRecordingAccess(event);
	const s = sessionStore();
	const where = { universeId: access.universe.id, recordingId: recordingId(event.params) };
	const { request } = event;
	switch (event.params.action) {
		case 'ask':
			return answering(() => askConsent(s, where));
		case 'start': {
			const input = await body(request, z.object({ holder }));
			return answering(() => startRecording(s, { ...where, ...input }));
		}
		case 'take': {
			const input = await body(request, z.object({ holder: z.uuid() }));
			return answering(() => takeRecording(s, { ...where, ...input }));
		}
		case 'discard': {
			const input = await body(request, z.object({ holder }));
			return answering(() => discardRecording(s, { ...where, ...input }));
		}
		case 'retry':
			return answering(() => retryRecording(s, where));
		case 'pause':
		case 'resume':
		case 'interrupted': {
			const input = await body(request, z.object({ atMs, holder }));
			const act = {
				pause: pauseRecording,
				resume: resumeRecording,
				interrupted: interruptRecording
			}[event.params.action];
			return answering(() => act(s, { ...where, ...input }));
		}
		case 'mark':
		case 'note': {
			const input = await body(request, z.object({ atMs, text: z.string().optional() }));
			const kind = event.params.action;
			return answering(() => addMark(s, { ...where, ...input, kind }));
		}
		case 'stop': {
			const input = await body(
				request,
				z.object({ atMs, holder, segments: expected.optional() })
			);
			return answering(async () => ({
				state: await stopRecording(s, {
					...where,
					atMs: input.atMs,
					holder: input.holder,
					expected: input.segments
				})
			}));
		}
		case 'finish': {
			const input = await body(request, z.object({ segments: expected }));
			return answering(() => finishUpload(s, { ...where, expected: input.segments }));
		}
		case 'voices': {
			const input = await body(request, z.object({ voices: z.record(z.string(), z.string()) }));
			return answering(() => nameVoices(s, { ...where, voices: input.voices }));
		}
		case 'consent': {
			// Said aloud at the table, or for a file recorded elsewhere.
			const input = await body(
				request,
				z.object({
					name: z.string(),
					agreed: z.boolean(),
					how: z.enum(['said_aloud', 'gm_attests']),
					language: z.enum(['it', 'en']),
					// The answer asked again, after the models changed.
					consentId: z.uuid().optional()
				})
			);
			const { version: wordingVersion } = consentWording(input.language, await recipientsOf(s.db));
			return answering(() => recordConsent(s, { ...where, ...input, wordingVersion }));
		}
		case 'refusal-removed': {
			const input = await body(request, z.object({ consentId: z.uuid() }));
			return answering(() => removeRefusal(s, { ...where, consentId: input.consentId }));
		}
		case 'settle': {
			const input = await body(
				request,
				z.object({ consentId: z.uuid(), voices: z.array(z.string()).max(50).nullable() })
			);
			return answering(() => settleWithdrawal(s, { ...where, ...input }));
		}
		case 'withdraw': {
			const input = await body(
				request,
				z.object({ consentId: z.uuid(), request: z.enum(['remove_lines', 'delete_all']) })
			);
			return answering(() => withdrawConsent(s, { ...where, ...input }));
		}
		default:
			error(404, 'No such action.');
	}
};
