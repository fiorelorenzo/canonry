/**
 * LOR-1601: what players will read of an entry if the GM reveals what they ticked, and the reveal
 * itself. Both make the real reveal in a transaction and read the entry back with the loader of
 * `/p/<universe>/<entry>`: the preview rolls it back, so it cannot differ from the page, and the
 * reveal keeps it only when the page is the one the GM was shown.
 */
import { playerAddress } from '@canonry/lang';
import { createHash } from 'node:crypto';
import {
	revealChosen,
	revealOffer,
	type Db,
	type RevealChosenInput,
	type RevealChosenOutcome,
	type RevealOfferClaim
} from '@canonry/db';
import type { Locale } from '@canonry/lang';
import { loadPublicEntryPage, type PublicEntryPage } from '#lib/server/players.ts';

export interface RevealPlace {
	universeSlug: string;
	entitySlug: string;
}

export interface RevealPreview {
	/** `/p/<universe>/<entry>` as it would be. */
	view: PublicEntryPage;
	/** The links and facts ticked, which that page does not show when the entry has none. */
	claims: RevealOfferClaim[];
	/** Names `view` and `claims`, so a reveal publishes what the GM was shown. */
	fingerprint: string;
}

/** When something was revealed differs between a preview and the reveal, and is not content. */
const fingerprintOf = (shown: Omit<RevealPreview, 'fingerprint'> & { names: string[] }): string =>
	createHash('sha256')
		.update(JSON.stringify(shown, (key, value) => (key === 'revealedAt' ? undefined : value)))
		.digest('hex');

/** Thrown to roll the reveal back. */
class Undone extends Error {}

async function reveal(
	conn: Db,
	input: RevealChosenInput,
	place: RevealPlace,
	locale: Locale,
	keep: (outcome: RevealChosenOutcome, fingerprint: string) => boolean
): Promise<{ outcome: RevealChosenOutcome; preview: RevealPreview }> {
	let done: { outcome: RevealChosenOutcome; preview: RevealPreview } | undefined;
	try {
		await conn.transaction(async (transaction) => {
			const tx = transaction as unknown as Db;
			const outcome = await revealChosen(tx, input);
			const view = await loadPublicEntryPage(
				tx,
				input.universeId,
				place.universeSlug,
				// Found by its id, whatever is written beside it.
				playerAddress(place.entitySlug, input.entityId),
				locale
			);
			const offer = await revealOffer(tx, input.universeId, input.entityId, locale);
			const ticked = new Set(input.claimIds);
			const shown = {
				view: view!,
				claims: offer!.claims.filter((claim) => ticked.has(claim.claimId))
			};
			// The other names go with the text and stand on no page: a name changed since the GM
			// read the list makes this another reveal.
			const names = offer!.otherNames.map((alias) => alias.text);
			done = { outcome, preview: { ...shown, fingerprint: fingerprintOf({ ...shown, names }) } };
			if (!keep(outcome, done.preview.fingerprint)) throw new Undone();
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
	return reveal(conn, input, place, locale, () => false);
}

/** Reveals the choice, if players would read what `fingerprint` named. */
export async function commitReveal(
	conn: Db,
	input: RevealChosenInput,
	place: RevealPlace,
	locale: Locale,
	fingerprint: string
): Promise<RevealChosenOutcome> {
	const { outcome, preview } = await reveal(
		conn,
		input,
		place,
		locale,
		(made, print) => made === 'revealed' && print === fingerprint
	);
	return outcome === 'revealed' && preview.fingerprint !== fingerprint ? 'changed' : outcome;
}
