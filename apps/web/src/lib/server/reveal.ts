/**
 * LOR-1601: what players will read of an entry if the GM reveals what they ticked, the reveal
 * itself, and taking it back. Preview and reveal both make the real reveal in a transaction and
 * read the entry back with the loader of `/p/<universe>/<entry>`: the preview rolls it back, so it
 * cannot differ from the page, and the reveal keeps it only when the page is the one the GM was
 * shown.
 */
import { playerAddress } from '@canonry/lang';
import { createHash, randomUUID } from 'node:crypto';
import {
	eq,
	restoreReveal,
	revealSecret,
	type RevealSnapshot,
	revealChosen,
	revealOffer,
	undoable,
	type Db,
	type PlayersSnapshot,
	type RevealChosenInput,
	type RevealChosenOutcome,
	type RevealOfferClaim
} from '@canonry/db';
import { revealedEntry } from '@canonry/db/schema';
import type { Locale } from '@canonry/lang';
import { scheduleEntityIndexJob } from '#lib/server/jobs/index.ts';
import { loadPublicEntryPage, type PublicEntryPage } from '#lib/server/players.ts';

export interface RevealPlace {
	universeSlug: string;
	entitySlug: string;
}

export interface RevealPreview {
	/** `/p/<universe>/<entry>` as it would be, null while there is nothing there. */
	view: PublicEntryPage | null;
	/** The links and facts ticked, which that page does not show when the entry has none. */
	claims: RevealOfferClaim[];
	/** The other names players would have. */
	names: string[];
	/** Whether the reveal would change anything players have. */
	changes: boolean;
	/** Names all of the above, so a reveal publishes what the GM was shown. */
	fingerprint: string;
}

/** When something was revealed differs between a preview and the reveal, and is not content. */
const fingerprintOf = (shown: Omit<RevealPreview, 'fingerprint'>): string =>
	createHash('sha256')
		.update(JSON.stringify(shown, (key, value) => (key === 'revealedAt' ? undefined : value)))
		.digest('hex');

/** Thrown to roll the reveal back. */
class Undone extends Error {}

interface Made {
	outcome: RevealChosenOutcome;
	preview: RevealPreview;
	/** What the reveal replaced, kept only for one that may stay. */
	snapshot?: PlayersSnapshot;
}

/** LOR-2289: gives one secret sentence, on its own press. `undo` takes it back with the text. */
export async function commitSecret(
	conn: Db,
	input: Parameters<typeof revealSecret>[1],
	locale: Locale
): Promise<{ outcome: 'changed' | 'closed' } | { outcome: 'revealed'; undo: string }> {
	const made = await revealSecret(conn, input);
	if (made.outcome !== 'revealed') return { outcome: made.outcome };
	await reindex(conn, made.snapshot, input.confirmedBy, locale);
	return { outcome: 'revealed', undo: keepUndo(input.confirmedBy, made.snapshot) };
}

/** The entry's text moved without a word of it changing, so it is indexed again and not read. */
async function reindex(conn: Db, snapshot: RevealSnapshot, userId: string, locale: Locale) {
	if (!snapshot.text) return;
	const { universeId } = snapshot;
	const { entityId } = snapshot.text;
	const row = await conn.query.entity.findFirst({
		where: (entity, { eq }) => eq(entity.id, entityId),
		columns: { name: true }
	});
	if (row) {
		scheduleEntityIndexJob({ universeId, entityId, entityName: row.name, userId, locale });
	}
}

async function reveal(
	conn: Db,
	input: RevealChosenInput,
	place: RevealPlace,
	locale: Locale,
	/** Whether to keep the reveal, and then what it replaced; none for a preview. */
	keep?: (made: Made) => boolean
): Promise<Made> {
	let done: Made | undefined;
	try {
		await conn.transaction(async (transaction) => {
			const tx = transaction as unknown as Db;
			const { result: outcome, snapshot } = keep
				? await undoable(tx, input, (inner) => revealChosen(inner, input))
				: { result: await revealChosen(tx, input), snapshot: undefined };
			const view = await loadPublicEntryPage(
				tx,
				input.universeId,
				place.universeSlug,
				// Found by its id, whatever is written beside it.
				playerAddress(place.entitySlug, input.entityId),
				locale
			);
			const offer = await revealOffer(tx, input.universeId, input.entityId, locale);
			const [copy] = await tx
				.select({ aliases: revealedEntry.aliases })
				.from(revealedEntry)
				.where(eq(revealedEntry.entityId, input.entityId));
			const ticked = new Set(input.claimIds);
			const shown = {
				view: view ?? null,
				claims: offer!.claims.filter((claim) => ticked.has(claim.claimId)),
				names: copy?.aliases.map((alias) => alias.text) ?? [],
				changes: outcome === 'revealed'
			};
			done = { outcome, snapshot, preview: { ...shown, fingerprint: fingerprintOf(shown) } };
			if (!keep?.(done)) throw new Undone();
		});
	} catch (error) {
		if (!(error instanceof Undone)) throw error;
	}
	return done!;
}

/** What revealing this choice would give players. `outcome` is `'changed'` when something ticked
 * is no longer on offer. */
export function previewReveal(
	conn: Db,
	input: RevealChosenInput,
	place: RevealPlace,
	locale: Locale
) {
	return reveal(conn, input, place, locale);
}

/** Reveals the choice, if players would read what `fingerprint` named. `undo` takes it back. */
export async function commitReveal(
	conn: Db,
	input: RevealChosenInput,
	place: RevealPlace,
	locale: Locale,
	fingerprint: string
): Promise<{ outcome: RevealChosenOutcome; undo?: string }> {
	const { outcome, preview, snapshot } = await reveal(
		conn,
		input,
		place,
		locale,
		(made) => made.outcome === 'revealed' && made.preview.fingerprint === fingerprint
	);
	if (outcome !== 'revealed') return { outcome };
	if (preview.fingerprint !== fingerprint) return { outcome: 'changed' };
	return { outcome, undo: keepUndo(input.confirmedBy!, snapshot!) };
}

/** How long a reveal can be undone. After it, each thing is hidden on its own. */
const UNDO_FOR_MS = 10 * 60_000;
const UNDO_HELD = 200;
/** In this process only: a restart forgets them, and hiding is still there. */
const held = new Map<string, { userId: string; snapshot: RevealSnapshot; until: number }>();

export function keepUndo(userId: string, snapshot: RevealSnapshot): string {
	const now = Date.now();
	for (const [token, { until }] of held) {
		if (until < now || held.size >= UNDO_HELD) held.delete(token);
	}
	const token = randomUUID();
	held.set(token, { userId, snapshot, until: now + UNDO_FOR_MS });
	return token;
}

/** Undoes the reveal `token` names, made by this person in this world. False when it is too late,
 * or what players have was changed since. */
export async function undoReveal(
	conn: Db,
	input: { userId: string; universeId: string; token: string },
	locale: Locale
): Promise<boolean> {
	const kept = held.get(input.token);
	if (
		!kept ||
		kept.userId !== input.userId ||
		kept.snapshot.universeId !== input.universeId ||
		kept.until < Date.now()
	) {
		return false;
	}
	held.delete(input.token);
	const taken = await restoreReveal(conn, kept.snapshot);
	if (taken) await reindex(conn, kept.snapshot, input.userId, locale);
	return taken;
}
