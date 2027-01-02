// LOR-2085, guardrail 6: the sentences of a card's text that may give a plot away, and every line
// that calls itself a secret, are marked. A marked sentence is kept from players when the card is
// accepted, unless the GM opens it first. A card carries them in its patch: `plot` to be marked,
// `plotKept` once they are under the entry's secrets, `plotDismissed` once the GM says they are
// fine to show. Nothing but the GM's own screens reads these.
import {
	aliasTexts,
	hiddenSentences,
	keepPlot,
	openKept,
	pointsAt,
	secretLines,
	sentenceKey,
	splitFences,
	stillOpen,
	stripSecretsForPlayers
} from '@canonry/lang';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../client.js';
import { entity } from '../schema/entity.js';
import { proposal } from '../schema/proposal.js';
import { revision } from '../schema/revision.js';
import { givenSecret, revealedEntry } from '../schema/players.js';
import { ProposalChangedError, shownVersion } from './proposals.js';

export interface PlotPatch {
	plot?: string[];
	plotKept?: string[];
	plotDismissed?: string[];
}

export const plotKeptOf = (patch: unknown): string[] => (patch as PlotPatch | null)?.plotKept ?? [];

const union = (...lists: (readonly string[] | undefined)[]) => [
	...new Set(lists.flatMap((list) => list ?? []))
];

/** The GM's choices about a card's sentences, with those of a card or a reading joined into it.
 * Spread over the patch. */
export function plotChoices(before: unknown, next?: unknown): Omit<PlotPatch, 'plot'> {
	const [one, other] = [before as PlotPatch | null, next as PlotPatch | null];
	const plotKept = union(one?.plotKept, other?.plotKept);
	const plotDismissed = union(one?.plotDismissed, other?.plotDismissed);
	return {
		...(plotKept.length > 0 ? { plotKept } : {}),
		...(plotDismissed.length > 0 ? { plotDismissed } : {})
	};
}

/** `parts` of a card's text, each with what the GM kept back under its secrets, so that the
 * page's own words still stand at its head. */
export const keptBack = (kept: readonly string[], ...parts: string[]): string =>
	parts
		.map((part) => keepPlot(part, kept))
		.filter(Boolean)
		.join('\n\n');

/** What a card says is pointed at once its text is `body`: what `before`, its patch as it was, and
 * `next` pointed at, `body` still says in the open and the GM has not left there. Spread over the
 * patch. */
export function plotPatch(body: string, before: unknown, next: unknown): { plot?: string[] } {
	const [one, other] = [before as PlotPatch | null, next as PlotPatch | null];
	const dismissed = new Set(plotChoices(one, other).plotDismissed);
	const open = stillOpen(body, union(one?.plot, other?.plot)).filter((s) => !dismissed.has(s));
	return { plot: open.length > 0 ? open : undefined } as { plot?: string[] };
}

/** Thrown where keeping a card's sentences from players would not have done so: nothing is
 * written. */
export class PlotNotKeptError extends Error {
	constructor(proposalId: string) {
		super(`proposal "${proposalId}": its sentences could not be kept from players`);
		this.name = 'PlotNotKeptError';
	}
}

/** `body` with `part` replaced by `next` where `part` stands as a block of its own, outside every
 * fence, and null where it does not: a copy inside a paragraph or a fence is not replaced, since
 * the fences of `next` would not be fences there. */
export function replaceBlock(body: string, part: string, next: string): string | null {
	if (!part) return null;
	const wrapped = `\n\n${body}\n\n`;
	const fences = splitFences(body).filter((segment) => segment.kind !== 'body');
	for (let at = wrapped.indexOf(`\n\n${part}\n\n`); at >= 0;) {
		// `at` is where the part starts in `body`, the two leading line ends standing before it.
		if (!fences.some((fence) => fence.start < at && at < fence.end)) {
			return `${wrapped.slice(0, at + 2)}${next}${wrapped.slice(at + 2 + part.length)}`.slice(
				2,
				-2
			);
		}
		at = wrapped.indexOf(`\n\n${part}\n\n`, at + 1);
	}
	return null;
}

/** Whether `after`, a text whose `sentences` were just kept back from `before`, still lets players
 * read one of them or shows them a fence that was not there. */
function leaks(before: string, after: string, sentences: readonly string[]): boolean {
	const read = stripSecretsForPlayers(after);
	const said = sentenceKey(read);
	const fences = (text: string) => text.split(':::').length;
	return (
		sentences.some((one) => said.includes(sentenceKey(one))) ||
		fences(read) > fences(stripSecretsForPlayers(before))
	);
}

interface DraftPatch extends PlotPatch {
	body?: string;
	after?: string;
	before?: string;
	visibility?: string;
}

const draftOf = (patch: DraftPatch) => patch.after ?? patch.body ?? '';

/** The sentences an accept of a pending card keeps from players: still open in what it drafts,
 * not dismissed, and, for an edit, not said openly by the entry already (B162: keeping those back
 * would take them from players). An entry for the GM alone has nothing to keep. */
export function cardPlot(patch: unknown): string[] {
	const card = (patch ?? {}) as DraftPatch;
	if (card.visibility === 'gm_only') return [];
	const draft = draftOf(card);
	const dismissed = new Set(card.plotDismissed);
	// A sentence written as a secret is one whatever was dismissed (LOR-2288).
	const open = union(
		stillOpen(draft, card.plot ?? []).filter((one) => !dismissed.has(one)),
		secretLines(draft)
	);
	if (card.after === undefined || open.length === 0) return open;
	const already = new Set([
		...stillOpen(card.before ?? '', open),
		...secretLines(card.before ?? '')
	]);
	return open.filter((one) => !already.has(one));
}

/** The marked sentences of a card that already stand under its secrets. */
function fencedPlot(patch: DraftPatch): string[] {
	if (!patch.plotKept?.length) return [];
	const hidden = hiddenSentences(draftOf(patch));
	return patch.plotKept.filter((one) => hidden.some((said) => pointsAt(said, [one])));
}

/** What a card says of its marked sentences: those players will not read once it is accepted, and
 * those the GM has opened to them. `fixed` where every hidden one is written as a secret, which
 * the card cannot open. */
export function cardMarks(patch: unknown): { hidden: string[]; shown: string[]; fixed?: true } {
	const card = (patch ?? {}) as DraftPatch;
	const hidden = union(cardPlot(card), fencedPlot(card));
	const written = secretLines(draftOf(card));
	return {
		hidden,
		shown: stillOpen(draftOf(card), card.plotDismissed ?? []),
		...(hidden.length > 0 && hidden.every((one) => written.includes(one))
			? { fixed: true as const }
			: {})
	};
}

interface MarkedCard {
	patch: unknown;
	evidence: unknown;
}

/** A card's patch and evidence with `change` made to its text. Each part another reading may take
 * off again is changed where it stands and recorded as it now reads, so that it can be found. */
function reworded(card: MarkedCard, change: (text: string) => string) {
	const patch = card.patch as DraftPatch;
	const evidence = card.evidence as {
		ownText?: string;
		additions?: { text: string }[];
		notes?: Record<string, string>;
	};
	const field = patch.after === undefined ? 'body' : 'after';
	let written = patch[field] ?? '';
	const part = (text: string) => {
		const now = change(text);
		const replaced = replaceBlock(written, text, now);
		if (replaced === null) return text;
		written = replaced;
		return now;
	};
	// The evidence of a card the Loremaster drafted is a list, and holds no part of its text.
	const told = Array.isArray(evidence)
		? evidence
		: {
				...evidence,
				...(evidence.ownText === undefined ? {} : { ownText: part(evidence.ownText) }),
				...(evidence.additions
					? { additions: evidence.additions.map((one) => ({ ...one, text: part(one.text) })) }
					: {}),
				...(evidence.notes
					? {
							notes: Object.fromEntries(
								Object.entries(evidence.notes).map(([file, note]) => [file, part(note)])
							)
						}
					: {})
			};
	return { field, before: patch[field] ?? '', text: change(written), evidence: told } as const;
}

const added = (list: readonly string[] | undefined, more: readonly string[]) => [
	...new Set([...(list ?? []), ...more])
];
const without = (list: readonly string[] | undefined, less: readonly string[]) =>
	(list ?? []).filter((one) => !less.includes(one));

/** The card with `sentences` under its entry's secrets. Throws where that would not keep them
 * from players. */
export function keptFromPlayers(
	card: MarkedCard,
	sentences: readonly string[],
	proposalId: string
): MarkedCard {
	const { plot: _, ...patch } = card.patch as DraftPatch;
	const next = reworded(card, (text) => keepPlot(text, sentences));
	if (leaks(next.before, next.text, sentences)) throw new PlotNotKeptError(proposalId);
	return {
		patch: {
			...patch,
			[next.field]: next.text,
			plotKept: added(patch.plotKept, sentences),
			...(patch.plotDismissed ? { plotDismissed: without(patch.plotDismissed, sentences) } : {})
		},
		evidence: next.evidence
	};
}

/** The card with its marked sentences in the open, and marked no more. */
function openedToPlayers(card: MarkedCard): MarkedCard | null {
	const patch = card.patch as DraftPatch;
	const fenced = fencedPlot(patch);
	const sentences = union(cardPlot(patch), fenced);
	if (sentences.length === 0) return null;
	const { plot: _, ...rest } = patch;
	const next = reworded(card, (text) =>
		openKept(
			text,
			fenced.map((one) => ({ text: one, replaces: null }))
		)
	);
	return {
		patch: {
			...rest,
			[next.field]: next.text,
			...(rest.plotKept ? { plotKept: without(rest.plotKept, fenced) } : {}),
			plotDismissed: added(rest.plotDismissed, sentences)
		},
		evidence: next.evidence
	};
}

/** The entry a dismissal is of: by its id once it has one, and by the names it goes by, which is
 * all a card not yet accepted has. */
export interface PlotSubject {
	id?: string | undefined;
	names?: readonly string[] | undefined;
}

const keysOf = ({ id, names }: PlotSubject) => [
	...(id ? [`id:${id}`] : []),
	...(names ?? []).map((name) => `name:${name.trim().toLowerCase()}`)
];

/** What the GM has said is fine to show, for the entry it was said of. */
export async function dismissedPlot(
	db: Pick<Db, 'select'>,
	universeId: string
): Promise<(subject: PlotSubject) => Set<string>> {
	const rows = await db
		.select({
			patch: proposal.patch,
			id: entity.id,
			name: entity.name,
			aliases: entity.aliases
		})
		.from(proposal)
		.leftJoin(revision, eq(revision.id, proposal.appliedRevisionId))
		.leftJoin(
			entity,
			eq(entity.id, sql`coalesce(${proposal.targetEntityId}, ${revision.entityId})`)
		)
		.where(
			and(
				eq(proposal.universeId, universeId),
				sql`${proposal.patch} ->> 'plotDismissed' is not null`
			)
		);
	const found = new Map<string, Set<string>>();
	for (const row of rows) {
		const patch = row.patch as PlotPatch & { name?: string };
		const names = row.id
			? [row.name!, ...aliasTexts(row.aliases!)]
			: patch.name
				? [patch.name]
				: [];
		for (const key of keysOf({ id: row.id ?? undefined, names })) {
			found.set(key, new Set([...(found.get(key) ?? []), ...(patch.plotDismissed ?? [])]));
		}
	}
	return (subject) => new Set(keysOf(subject).flatMap((key) => [...(found.get(key) ?? [])]));
}

/**
 * The GM's own click on one pending card about the sentences it marks. `'show'` leaves them in the
 * open and marks them no more; `'keep'` puts them, and those shown before, under the entry's
 * secrets. Nothing reaches canon: the proposal still waits for its accept.
 */
export async function settlePlot(
	db: Db,
	input: {
		universeId: string;
		proposalId: string;
		choice: 'keep' | 'show';
		/** `shownVersion` of the card as the GM was shown it: a card changed since is refused. */
		seenVersion?: number;
	}
): Promise<void> {
	await db.transaction(async (tx) => {
		const [existing] = await tx
			.select({ patch: proposal.patch, evidence: proposal.evidence })
			.from(proposal)
			.where(
				and(
					eq(proposal.id, input.proposalId),
					eq(proposal.universeId, input.universeId),
					eq(proposal.outcome, 'pending')
				)
			)
			.for('update')
			.limit(1);
		if (!existing) return;
		if (input.seenVersion !== undefined && shownVersion(existing) !== input.seenVersion) {
			throw new ProposalChangedError(input.proposalId);
		}
		let next: MarkedCard | null;
		if (input.choice === 'show') next = openedToPlayers(existing);
		else {
			const patch = existing.patch as DraftPatch;
			const sentences = union(cardPlot(patch), cardMarks(patch).shown);
			next = sentences.length ? keptFromPlayers(existing, sentences, input.proposalId) : null;
		}
		if (!next) return;
		await tx.update(proposal).set(next).where(eq(proposal.id, input.proposalId));
	});
}

/**
 * What to mark again when the GM is about to reveal these entries: the sentences an accepted card
 * pointed at that the entry still says in the open, word for word, that players have not been
 * shown and that the GM has not dismissed. For the GM only. No model is asked.
 */
export async function plotMarks(
	db: Pick<Db, 'select'>,
	universeId: string,
	entityIds: readonly string[],
	/** A tap at the table gives an entry players know in full nothing new: its copy stays. */
	options: { atTable?: boolean } = {}
): Promise<Map<string, string[]>> {
	const found = new Map<string, string[]>();
	if (entityIds.length === 0) return found;
	const rows = await db
		.select({
			id: entity.id,
			body: entity.body,
			read: revealedEntry.body,
			told: revealedEntry.told,
			patch: proposal.patch
		})
		.from(proposal)
		.innerJoin(revision, eq(revision.id, proposal.appliedRevisionId))
		.innerJoin(entity, eq(entity.id, revision.entityId))
		.leftJoin(revealedEntry, eq(revealedEntry.entityId, entity.id))
		.where(
			and(
				eq(proposal.universeId, universeId),
				eq(proposal.outcome, 'accepted'),
				inArray(entity.id, [...entityIds]),
				sql`${proposal.patch} ->> 'plot' is not null`
			)
		);
	// LOR-2289: a secret that was given and could not be put back under a block is marked too.
	const taken = await db
		.select({ id: givenSecret.entityId, text: givenSecret.text })
		.from(givenSecret)
		.where(and(inArray(givenSecret.entityId, [...entityIds]), eq(givenSecret.taken, true)));
	for (const { id, text } of taken) found.set(id, [...(found.get(id) ?? []), text]);
	if (rows.length === 0) return found;
	const dismissed = await dismissedPlot(db, universeId);
	for (const row of rows) {
		if (options.atTable && row.read !== null && row.told === null) continue;
		const left = dismissed({ id: row.id });
		const pointed = ((row.patch as PlotPatch).plot ?? []).filter((one) => !left.has(one));
		const shown = new Set(stillOpen(row.read ?? '', pointed));
		const open = stillOpen(row.body, pointed).filter((one) => !shown.has(one));
		if (open.length === 0) continue;
		found.set(row.id, [...new Set([...(found.get(row.id) ?? []), ...open])]);
	}
	return found;
}
