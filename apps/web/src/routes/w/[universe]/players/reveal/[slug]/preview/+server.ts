/** What players would read of the entry if the posted choice were revealed. Writes nothing. */
import { error, json } from '@sveltejs/kit';
import { EntryHiddenError } from '@canonry/db';
import { previewReveal } from '#lib/server/reveal.ts';
import { choiceFrom, revealContext } from '../context.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, params, locals }) => {
	const context = await revealContext(params, locals);
	const body: unknown = await request.json().catch(() => null);
	const posted = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
	const choice = choiceFrom(context, {
		sessionId: posted.sessionId,
		sentences: posted.sentences,
		headings: posted.headings,
		claimIds: posted.claimIds,
		imageIds: posted.imageIds,
		names: posted.names,
		title: posted.title
	});
	if (!choice) error(400, 'Malformed choice');
	try {
		const { outcome, preview } = await previewReveal(
			context.conn,
			choice!,
			context.place,
			locals.locale
		);
		return json(preview, { status: outcome === 'changed' ? 409 : 200 });
	} catch (cause) {
		if (cause instanceof EntryHiddenError) error(409, 'The entry is kept to the GM');
		throw cause;
	}
};
