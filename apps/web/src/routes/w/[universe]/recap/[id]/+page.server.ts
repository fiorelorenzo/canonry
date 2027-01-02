/**
 * LOR-2284: one evening in order. What was said (a recap the GM corrects in place, the moments with
 * what they propose and the words they come from), what stays with the GM, and the version the
 * players will read, published only by a press (guardrails 1, 3 and 6). GM only, and gone where
 * recording is off.
 */
import { error, fail } from '@sveltejs/kit';
import { z } from 'zod';
import {
	and,
	eq,
	inArray,
	listProposalsForPlan,
	plotMarks,
	readEntityCreatePatch,
	revealOffer,
	sameAsOptions,
	shownVersion,
	type Db,
	type ProposalRow
} from '@canonry/db';
import { entity } from '@canonry/db/schema';
import { readTranscript, recordingStatus, SessionError, type ReadingView } from '@canonry/import';
import { rootKindsBySlug, kindCatalogueFor } from '#lib/server/kinds.ts';
import { commitReveal, previewReveal, undoReveal } from '#lib/server/reveal.ts';
import { requireRecordingAccess, sessionStore } from '#lib/server/recordings.ts';
import { stripMentionSyntax } from '#lib/markdown.ts';
import {
	addedBy,
	plain,
	publishable,
	recapSentences,
	splitGm,
	type Quote
} from '#lib/components/recording/recap.ts';
import { messages, type Locale } from '#lib/i18n/index.ts';
import type { KindCatalogue } from '#lib/kinds.ts';
import { recordingId } from '../../recordings/_server/request.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

interface SessionRow {
	id: string;
	name: string;
	slug: string;
	body: string;
}

const Items = z.array(z.object({ source: z.string().optional(), quote: z.string().optional() }));
/** A session proposal's evidence: its quotes, beside the entries a near name may be. */
const Evidence = z.union([Items, z.object({ items: Items }).transform((found) => found.items)]);
const Patch = z.object({
	before: z.string().default(''),
	after: z.string().default(''),
	visibility: z.string().optional()
});

/** The quoted words of a card, with when they were said, from its evidence's source line. */
function quotesOf(evidence: unknown): Quote[] {
	return (Evidence.safeParse(evidence).data ?? []).map((item) => {
		const said = /, (?:(\d+):)?(\d{1,2}):(\d{2}), (.*)$/.exec(item.source ?? '');
		const atMs = said
			? ((Number(said[1] ?? 0) * 60 + Number(said[2])) * 60 + Number(said[3])) * 1000
			: 0;
		return { atMs, who: said?.[4] ?? '', text: item.quote ?? '' };
	});
}

async function cardOf(conn: Db, row: ProposalRow, sessionId: string | null, kinds: KindCatalogue) {
	const quotes = quotesOf(row.evidence);
	const patch = Patch.parse(row.patch);
	const draft = row.kind === 'draft_entity' || row.kind === 'create';
	const entry = draft ? readEntityCreatePatch(row.patch) : null;
	const { head, added } = draft
		? { head: '', added: entry!.body }
		: addedBy(patch.before, patch.after);
	const { open, gm } = splitGm(added);
	const near =
		draft && row.outcome === 'pending'
			? (await sameAsOptions(conn, row)).map((one) => ({
					id: one.id,
					name: one.name,
					excerpt: stripMentionSyntax(one.text).slice(0, 200)
				}))
			: [];
	return {
		id: row.id,
		type: draft
			? ('new' as const)
			: row.targetEntityId === sessionId
				? ('recap' as const)
				: ('change' as const),
		outcome: row.outcome,
		version: shownVersion(row),
		targetEntityId: row.targetEntityId,
		name: entry?.name ?? '',
		kind: entry ? kinds.root(entry.type) : ('item' as const),
		kindLabel: entry
			? kinds.label(entry.type, messages(kinds.locale as Locale).proposals.diffCard.entityTypeLabel)
			: '',
		gmOnly: patch.visibility === 'gm_only',
		head,
		open,
		gm,
		near,
		quotes,
		atMs: quotes.length ? Math.min(...quotes.map((one) => one.atMs)) : 0
	};
}

/** What players will read once the recap's sentences are published, as they will read it. */
async function playersVersion(
	conn: Db,
	universe: { id: string; slug: string },
	session: SessionRow,
	userId: string,
	locale: Locale,
	heading: string
) {
	const offer = await revealOffer(conn, universe.id, session.id, locale);
	if (!offer) return null;
	if (offer.kept) return { hidden: true as const };
	const plot = (await plotMarks(conn, universe.id, [session.id])).get(session.id) ?? [];
	const chosen = publishable(offer.parts, heading, plot);
	if (!chosen) return null;
	const { sentences, headings, left } = chosen;
	if (sentences.length === 0) return { read: true as const, left };
	const choice = {
		universeId: universe.id,
		entityId: session.id,
		sessionEntityId: session.id,
		sentences,
		headings,
		claimIds: [],
		confirmedBy: userId
	};
	const place = { universeSlug: universe.slug, entitySlug: session.slug };
	const { preview } = await previewReveal(conn, choice, place, locale);
	if (!preview.changes || !preview.view) return { read: true as const, left };
	return {
		read: false as const,
		view: preview.view,
		fingerprint: preview.fingerprint,
		choice,
		left
	};
}

async function recording(event: Pick<RequestEvent, 'params' | 'locals'>) {
	const access = await requireRecordingAccess(event);
	const id = recordingId(event.params);
	const s = sessionStore();
	const where = { universeId: access.universe.id, recordingId: id };
	let status;
	try {
		status = await recordingStatus(s, where);
	} catch (refusal) {
		if (refusal instanceof SessionError && refusal.code === 'notFound') error(404, 'Not found');
		throw refusal;
	}
	const conn = s.db;
	const [session] = status.sessionEntityId
		? await conn
				.select({ id: entity.id, name: entity.name, slug: entity.slug, body: entity.body })
				.from(entity)
				.where(
					and(eq(entity.id, status.sessionEntityId), eq(entity.universeId, access.universe.id))
				)
		: [];
	return { access, conn, where, status, session: session ?? null };
}

export const load: PageServerLoad = async (event) => {
	const { access, conn, where, status, session } = await recording(event);
	const { universe } = access;
	const locale = event.locals.locale;
	const read = status.state === 'in_review' || status.state === 'done';
	const [transcript, rows, kinds] = await Promise.all([
		readTranscript(conn, where),
		read && status.planId ? listProposalsForPlan(conn, universe.id, status.planId) : [],
		kindCatalogueFor(conn, universe.id, locale)
	]);
	const cards = await Promise.all(
		rows.map((row) => cardOf(conn, row, status.sessionEntityId, kinds))
	);
	const view = (status.reading ?? null) as ReadingView | null;

	// Every entry a sentence or a card is about, for its name and its kind's sign.
	const ids = new Set([
		...(view
			? [...view.recap, ...view.gmOnly, ...view.reveals].flatMap((one) => one.entryIds)
			: []),
		...cards.flatMap((card) => (card.targetEntityId ? [card.targetEntityId] : []))
	]);
	const found = ids.size
		? await conn
				.select({ id: entity.id, name: entity.name, slug: entity.slug })
				.from(entity)
				.where(and(eq(entity.universeId, universe.id), inArray(entity.id, [...ids])))
		: [];
	const roots = await rootKindsBySlug(
		conn,
		universe.id,
		found.map((one) => one.slug)
	);
	const entries = Object.fromEntries(
		found.map((one) => [one.id, { ...one, kind: roots.get(one.slug) ?? ('item' as const) }])
	);

	const recapCard = cards.find((card) => card.type === 'recap') ?? null;
	// The recap's sentences as the entry will read them, or does, with a correction of the GM's.
	const written = recapCard ? recapSentences(recapCard.open).lines : [];
	const recap = (view?.recap ?? []).map((item, at, all) => ({
		atMs: item.atMs,
		sentence: written.length === all.length ? plain(written[at]!) : item.text,
		entryIds: item.entryIds,
		quotes: item.quotes
	}));
	const extra =
		written.length && written.length !== recap.length
			? written.map((line, at) => ({
					atMs: recap[at]?.atMs ?? recap.at(-1)?.atMs ?? 0,
					sentence: plain(line),
					entryIds: recap[at]?.entryIds ?? [],
					quotes: recap[at]?.quotes ?? []
				}))
			: null;

	const voices =
		status.state === 'naming_speakers' || status.asks.length
			? [...new Set(transcript?.lines.map((line) => line.voice) ?? [])].map((voice) => ({
					key: voice,
					name: status.voices[voice] ?? '',
					lines: transcript!.lines
						.filter((line) => line.voice === voice)
						.sort((a, b) => b.text.length - a.text.length)
						.slice(0, 3)
						.sort((a, b) => a.startMs - b.startMs)
						.map((line) => ({ atMs: line.startMs, text: line.text }))
				}))
			: [];

	const heading = recapCard && recapSentences(recapCard.open).heading;
	const players =
		read && session && heading && recapCard.outcome === 'accepted'
			? await playersVersion(conn, universe, session, access.userId, locale, heading)
			: null;

	return {
		universe: { slug: universe.slug, name: universe.name },
		recording: {
			id: status.id,
			state: status.state,
			seconds:
				status.seconds ??
				(status.startedAt && status.stoppedAt
					? Math.round((status.stoppedAt.getTime() - status.startedAt.getTime()) / 1000)
					: null),
			language: status.language,
			consentCode: status.consentCode,
			held: status.held,
			asks: status.asks,
			failure: status.failure?.reason ?? null,
			hasTranscript: transcript !== null,
			answers: status.consent.answers.map((one) => ({
				id: one.id,
				name: one.name,
				agreed: one.agreed,
				withdrawn: one.withdrawnAt !== null,
				deleteAll: one.withdrawRequest === 'delete_all',
				askAgain: one.askAgain
			}))
		},
		session: session ? { id: session.id, name: session.name, slug: session.slug } : null,
		moments: extra ?? recap,
		events: status.events
			// A break under a minute is no news: a take over leaves one of a second.
			.filter(
				(event) =>
					(event.kind !== 'pause' && event.kind !== 'gap') ||
					(event.endMs ?? 0) - event.atMs >= 60_000
			)
			.map(({ kind, atMs, endMs, text }) => ({
				kind,
				atMs,
				endMs,
				text: kind === 'note' ? text : null
			})),
		cards,
		gmOnly: view?.gmOnly ?? [],
		learned: view?.reveals ?? [],
		entries,
		voices,
		// The players' part is offered for a recap the evening wrote, once the GM keeps it.
		recapHeading: heading,
		players: players && {
			hidden: 'hidden' in players,
			read: 'read' in players && players.read,
			left: 'left' in players ? players.left : 0,
			...('view' in players ? { view: players.view, fingerprint: players.fingerprint } : {})
		}
	};
};

export const actions: Actions = {
	/** Publishes the recap's sentences, if players would still read what the page showed. */
	publish: async (event) => {
		const { access, conn, session } = await recording(event);
		const form = await event.request.formData();
		const fingerprint = form.get('fingerprint');
		const heading = form.get('heading');
		if (!session || typeof fingerprint !== 'string' || typeof heading !== 'string') {
			return fail(400, { outcome: 'changed' });
		}
		const version = await playersVersion(
			conn,
			access.universe,
			session,
			access.userId,
			event.locals.locale,
			heading
		);
		if (!version?.choice) return fail(409, { outcome: 'changed' });
		const made = await commitReveal(
			conn,
			version.choice,
			{ universeSlug: access.universe.slug, entitySlug: session.slug },
			event.locals.locale,
			fingerprint
		);
		return made.outcome === 'revealed' ? made : fail(409, { outcome: made.outcome });
	},

	/** Takes the publishing back, while it can. */
	unpublish: async (event) => {
		const { access, conn } = await recording(event);
		const token = String((await event.request.formData()).get('token') ?? '');
		const undone = await undoReveal(
			conn,
			{
				userId: access.userId,
				universeId: access.universe.id,
				token
			},
			event.locals.locale
		);
		return undone ? { undone } : fail(409, { undone });
	}
};
