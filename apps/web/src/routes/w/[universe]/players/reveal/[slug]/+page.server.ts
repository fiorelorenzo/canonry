/** LOR-1601: the one page on which the GM chooses what players read of an entry, whatever led
 * there: its sentences, pictures, names, links and facts, what changed since, and what to take
 * back (LOR-2272). */
import { fail } from '@sveltejs/kit';
import {
	EntryHiddenError,
	takeBack,
	newText,
	plotMarks,
	revealedDrift,
	revealOffer,
	type PlayersThing
} from '@canonry/db';
import { commitReveal, commitSecret, previewReveal, undoReveal } from '#lib/server/reveal.ts';
import { choiceFrom, revealContext, UUID } from './context.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, locals, url }) => {
	const context = await revealContext(params, locals);
	const { conn, universe, entry, place } = context;
	const offer = (await revealOffer(conn, universe.id, entry.id, locals.locale))!;
	const nothing = choiceFrom(context, {
		sessionId: offer.sessionId ?? '',
		sentences: [],
		headings: [],
		claimIds: [],
		imageIds: [],
		names: [],
		title: false
	})!;
	// A kept entry has no page for players, so there is nothing to preview.
	const preview = offer.kept
		? null
		: (await previewReveal(conn, nothing, place, locals.locale)).preview;
	// LOR-2085: what the import pointed at, marked again before the reveal.
	const plot = (await plotMarks(conn, universe.id, [entry.id])).get(entry.id) ?? [];
	const [drift] = await revealedDrift(conn, universe.id, entry.id);
	// What the link that led here asks to have ticked: the new text of an older version, a picture,
	// a link. Nothing of it goes before the GM presses.
	const text = url.searchParams.has('update')
		? newText(offer, plot)
		: { sentences: [], headings: [] };
	const unknown = (id: string | null, things: readonly { id: string; known: boolean }[]) =>
		things.flatMap((thing) => (thing.id === id && !thing.known ? [thing.id] : []));
	return {
		universe: { slug: universe.slug, name: universe.name },
		offer,
		preview,
		plot,
		drift: drift ?? null,
		asked: {
			...text,
			pictures: unknown(url.searchParams.get('picture'), offer.pictures),
			claims: unknown(
				url.searchParams.get('claim'),
				offer.claims.map((claim) => ({ id: claim.claimId, known: claim.known }))
			)
		}
	};
};

/** The thing a press on "Hide" names, or null. */
function thingFrom(data: FormData): PlayersThing | null {
	const kind = String(data.get('kind'));
	const value = String(data.get('value') ?? '');
	const uuid = UUID.test(value);
	if (kind === 'page') return { kind };
	if (kind === 'sentence' || kind === 'heading') return { kind, key: value };
	if (kind === 'name') return { kind, text: value };
	if (kind === 'picture' && uuid) return { kind, id: value };
	if (kind === 'claim' && uuid) return { kind, claimId: value };
	return null;
}

export const actions: Actions = {
	/** Reveals what is ticked, if players would read what the preview showed. */
	reveal: async ({ request, params, locals }) => {
		const context = await revealContext(params, locals);
		const data = await request.formData();
		const choice = choiceFrom(context, {
			sessionId: data.get('sessionId'),
			sentences: data.getAll('sentence'),
			headings: data.getAll('heading'),
			claimIds: data.getAll('claim'),
			imageIds: data.getAll('picture'),
			names: data.getAll('name'),
			title: data.get('title') === 'on'
		});
		const fingerprint = data.get('fingerprint');
		if (!choice || typeof fingerprint !== 'string') return fail(400, { outcome: 'changed' });
		try {
			const made = await commitReveal(
				context.conn,
				choice,
				context.place,
				locals.locale,
				fingerprint
			);
			if (made.outcome !== 'revealed') return fail(409, { outcome: made.outcome });
			return made;
		} catch (cause) {
			if (cause instanceof EntryHiddenError) return fail(409, { outcome: 'changed' });
			throw cause;
		}
	},

	/** LOR-2289: gives one secret sentence, on its own hold. */
	secret: async ({ request, params, locals }) => {
		const context = await revealContext(params, locals);
		const data = await request.formData();
		const sessionId = String(data.get('sessionId') ?? '');
		const asked = String(data.get('asked') ?? '');
		if (sessionId !== '' && !UUID.test(sessionId)) return fail(400, { outcome: 'changed' });
		try {
			const made = await commitSecret(
				context.conn,
				{
					universeId: context.universe.id,
					entityId: context.entry.id,
					sessionEntityId: sessionId || null,
					asked,
					confirmedBy: context.userId
				},
				locals.locale
			);
			if (made.outcome !== 'revealed') return fail(409, { outcome: made.outcome });
			return made;
		} catch (cause) {
			if (cause instanceof EntryHiddenError) return fail(409, { outcome: 'changed' });
			throw cause;
		}
	},

	/** Takes a reveal back, whole, while it can. */
	undo: async ({ request, params, locals }) => {
		const { conn, universe, userId } = await revealContext(params, locals);
		const token = String((await request.formData()).get('token') ?? '');
		if (!(await undoReveal(conn, { userId, universeId: universe.id, token }, locals.locale))) {
			return fail(409, { undone: false });
		}
		return { undone: true };
	},

	/** Takes one thing back from players. */
	hide: async ({ request, params, locals }) => {
		const { conn, universe, entry, userId } = await revealContext(params, locals);
		const thing = thingFrom(await request.formData());
		if (!thing) return fail(400, { hidden: false });
		await takeBack(conn, { universeId: universe.id, entityId: entry.id, thing, userId });
		return { hidden: true };
	}
};
