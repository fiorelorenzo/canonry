/** LOR-1601: the GM chooses, from one entry, what players will read of it. */
import { error, fail } from '@sveltejs/kit';
import {
	EntryHiddenError,
	EntryNamesChangedError,
	plotMarks,
	revealEntityLive,
	revealOffer,
	sessionsForUniverse
} from '@canonry/db';
import { commitReveal, previewReveal } from '#lib/server/reveal.ts';
import { choiceFrom, revealContext } from './context.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, locals }) => {
	const context = await revealContext(params, locals);
	const { conn, universe, entry, place } = context;
	const offer = (await revealOffer(conn, universe.id, entry.id, locals.locale))!;
	const nothing = choiceFrom(context, {
		sessionId: offer.sessionId ?? '',
		sentences: [],
		headings: [],
		claimIds: []
	})!;
	// A kept entry has no page for players, so there is nothing to preview.
	const preview = offer.kept
		? null
		: (await previewReveal(conn, nothing, place, locals.locale)).preview;
	// LOR-2085: what the import pointed at, marked again before the reveal.
	const plot = (await plotMarks(conn, universe.id, [entry.id])).get(entry.id) ?? [];
	return { universe: { slug: universe.slug, name: universe.name }, offer, preview, plot };
};

export const actions: Actions = {
	/** Reveals what is ticked, if players would read what the preview showed. */
	reveal: async ({ request, params, locals }) => {
		const context = await revealContext(params, locals);
		const data = await request.formData();
		const choice = choiceFrom(context, {
			sessionId: data.get('sessionId'),
			sentences: data.getAll('sentence'),
			headings: data.getAll('heading'),
			claimIds: data.getAll('claim')
		});
		const fingerprint = data.get('fingerprint');
		if (!choice || typeof fingerprint !== 'string') return fail(400, { outcome: 'changed' });
		try {
			const outcome = await commitReveal(
				context.conn,
				choice,
				context.place,
				locals.locale,
				fingerprint
			);
			if (outcome !== 'revealed') return fail(409, { outcome });
			return { outcome };
		} catch (cause) {
			if (cause instanceof EntryHiddenError) return fail(409, { outcome: 'changed' });
			throw cause;
		}
	},

	/** The whole entry in one press, as a tap at the table does. */
	revealWhole: async ({ request, params, locals }) => {
		const { conn, universe, entry, userId } = await revealContext(params, locals);
		const data = await request.formData();
		const sessionId = String(data.get('sessionId') ?? '');
		const sessions = await sessionsForUniverse(conn, universe.id);
		if (sessionId && !sessions.some((session) => session.id === sessionId)) {
			error(400, 'No such session');
		}
		// The names the page listed beside the button.
		let names: unknown;
		try {
			names = JSON.parse(String(data.get('names') ?? ''));
		} catch {
			return fail(409, { outcome: 'changed' });
		}
		if (!Array.isArray(names)) return fail(409, { outcome: 'changed' });
		try {
			await revealEntityLive(conn, {
				universeId: universe.id,
				entityId: entry.id,
				sessionEntityId: sessionId || null,
				confirmedBy: userId,
				namesShown: names
			});
		} catch (cause) {
			if (cause instanceof EntryHiddenError || cause instanceof EntryNamesChangedError) {
				return fail(409, { outcome: 'changed' });
			}
			throw cause;
		}
		return { outcome: 'revealed' };
	}
};
