/**
 * The pictures a card brings from the upload it was read from (LOR-2259). The import stores the
 * files and lists them in the card's patch; accepting the card attaches them to its entry, which is
 * the accept guardrail 6 asks for, and undoing it lets them go again rather than losing them with
 * the entry.
 */
import { and, eq, inArray, isNull, like, lt, sql } from 'drizzle-orm';
import { entity } from '../schema/entity.js';
import { mediaAsset } from '../schema/media.js';
import { revealedEntry } from '../schema/players.js';
import { proposal } from '../schema/proposal.js';
import type { Db } from '../client.js';
import { cardVersion } from './proposals.js';

export interface CardPicture {
	assetId: string;
	/** The file in the upload it came from. */
	path: string;
}

export function readCardPictures(patch: unknown): CardPicture[] {
	const raw = (patch as { pictures?: unknown } | null)?.pictures;
	if (!Array.isArray(raw)) return [];
	return raw.filter(
		(one): one is CardPicture => typeof one?.assetId === 'string' && typeof one?.path === 'string'
	);
}

/** The card's pictures an accept takes: all but those the GM unticked. */
export function takenPictures(patch: unknown, left: readonly string[] = []): CardPicture[] {
	return readCardPictures(patch).filter((one) => !left.includes(one.assetId));
}

/** Adds to a waiting card the pictures another page, or the same one read again, brings it; one
 * of a file the card holds already takes its place. A card given other pictures is another card
 * to whoever is looking at it (`cardVersion`). */
export async function addCardPictures(
	db: Db,
	proposalId: string,
	pictures: readonly CardPicture[]
): Promise<void> {
	if (pictures.length === 0) return;
	const [card] = await db
		.select({ patch: proposal.patch, evidence: proposal.evidence })
		.from(proposal)
		.where(and(eq(proposal.id, proposalId), eq(proposal.outcome, 'pending')))
		.for('update')
		.limit(1);
	if (!card) return;
	const byPath = new Map(readCardPictures(card.patch).map((one) => [one.path, one]));
	let changed = false;
	for (const picture of pictures) {
		changed ||= byPath.get(picture.path)?.assetId !== picture.assetId;
		byPath.set(picture.path, picture);
	}
	if (!changed) return;
	await db
		.update(proposal)
		.set({
			patch: { ...(card.patch as object), pictures: [...byPath.values()] },
			evidence: { ...(card.evidence as object), version: cardVersion(card.evidence) + 1 }
		})
		.where(eq(proposal.id, proposalId));
}

/** Attaches a card's pictures to the entry its accept wrote. The first open one is the entry's
 * cover where it has none. */
export async function attachCardPictures(
	db: Db,
	universeId: string,
	entityId: string,
	pictures: readonly CardPicture[]
): Promise<void> {
	if (pictures.length === 0) return;
	const attached = await db
		.update(mediaAsset)
		.set({ entityId })
		.where(
			and(
				eq(mediaAsset.universeId, universeId),
				inArray(
					mediaAsset.id,
					pictures.map((one) => one.assetId)
				),
				isNull(mediaAsset.entityId)
			)
		)
		.returning({ id: mediaAsset.id, gmOnly: mediaAsset.gmOnly });
	const open = new Set(attached.filter((one) => !one.gmOnly).map((one) => one.id));
	const cover = pictures.find((one) => open.has(one.assetId));
	if (!cover) return;
	await db
		.update(entity)
		.set({ coverAssetId: cover.assetId })
		.where(and(eq(entity.id, entityId), isNull(entity.coverAssetId)));
}

/** Lets go of the pictures an accept attached, so that the card can be accepted again. */
export async function detachCardPictures(
	db: Db,
	universeId: string,
	entityId: string,
	pictures: readonly CardPicture[]
): Promise<void> {
	if (pictures.length === 0) return;
	const ids = pictures.map((one) => one.assetId);
	await db
		.update(entity)
		.set({ coverAssetId: null })
		.where(and(eq(entity.id, entityId), inArray(entity.coverAssetId, ids)));
	await db
		.update(mediaAsset)
		.set({ entityId: null })
		.where(
			and(
				eq(mediaAsset.universeId, universeId),
				eq(mediaAsset.entityId, entityId),
				inArray(mediaAsset.id, ids)
			)
		);
}

/**
 * Takes out the rows of imported pictures nothing may still show, stored before `before`, and
 * answers their files: those of cards rejected or replaced before it, and of a run that filed no
 * card. A waiting card keeps its own, and so does an accepted one, which an undo makes wait
 * again.
 */
export async function removeAbandonedImportPictures(db: Db, before: Date): Promise<string[]> {
	const removed = await db
		.delete(mediaAsset)
		.where(
			and(
				isNull(mediaAsset.entityId),
				eq(mediaAsset.generated, false),
				like(mediaAsset.path, sql`${mediaAsset.universeId} || '/imported/%'`),
				lt(mediaAsset.createdAt, before),
				sql`not exists (select 1 from ${proposal}
					where ${proposal.universeId} = ${mediaAsset.universeId}
						and (${proposal.outcome} in ('pending', 'accepted')
							or ${proposal.decidedAt} >= ${before.toISOString()}::timestamptz)
						and ${proposal.patch} -> 'pictures' @> jsonb_build_array(
							jsonb_build_object('assetId', ${mediaAsset.id}::text)))`,
				sql`not exists (select 1 from ${entity}
					where ${entity.coverAssetId} = ${mediaAsset.id})`,
				sql`not exists (select 1 from ${revealedEntry}
					where ${revealedEntry.universeId} = ${mediaAsset.universeId}
						and (${revealedEntry.coverAssetId} = ${mediaAsset.id}
							or ${revealedEntry.imageIds} ? ${mediaAsset.id}::text))`
			)
		)
		.returning({ path: mediaAsset.path });
	return removed.map((row) => row.path);
}
