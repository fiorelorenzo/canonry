/**
 * Renaming and deleting one world (LOR-1603). A world's rows all go with it by cascade; what
 * Postgres cannot take down (the files and the vectors) is the caller's, from what this returns.
 */
import { and, count, eq, inArray, ne } from 'drizzle-orm';
import type { Db } from '../client.js';
import { keptAnswer } from '../schema/ask.js';
import { entity } from '../schema/entity.js';
import { mediaAsset } from '../schema/media.js';
import { revelation } from '../schema/players.js';
import { proposal } from '../schema/proposal.js';
import { importJob } from '../schema/source.js';
import { universe } from '../schema/universe.js';
import { lockDerivation } from './derived-claims.js';

/** The world's name. Its address stays: players hold `/p/<slug>` links (B260). */
export async function renameUniverse(db: Db, universeId: string, name: string): Promise<void> {
	await db.update(universe).set({ name }).where(eq(universe.id, universeId));
}

/** What a deletion takes, counted so the screen can say it before it asks. */
export interface UniverseContents {
	entities: number;
	pendingProposals: number;
	media: number;
	keptAnswers: number;
	revelations: number;
}

export async function universeContents(db: Db, universeId: string): Promise<UniverseContents> {
	const [entities, pendingProposals, media, keptAnswers, revelations] = await Promise.all([
		db.select({ total: count() }).from(entity).where(eq(entity.universeId, universeId)),
		// A rule flag is not in the inbox, so it is not something still to decide.
		db
			.select({ total: count() })
			.from(proposal)
			.where(
				and(
					eq(proposal.universeId, universeId),
					eq(proposal.outcome, 'pending'),
					ne(proposal.trigger, 'rules')
				)
			),
		db.select({ total: count() }).from(mediaAsset).where(eq(mediaAsset.universeId, universeId)),
		db.select({ total: count() }).from(keptAnswer).where(eq(keptAnswer.universeId, universeId)),
		db.select({ total: count() }).from(revelation).where(eq(revelation.universeId, universeId))
	]);
	return {
		entities: entities[0]?.total ?? 0,
		pendingProposals: pendingProposals[0]?.total ?? 0,
		media: media[0]?.total ?? 0,
		keptAnswers: keptAnswers[0]?.total ?? 0,
		revelations: revelations[0]?.total ?? 0
	};
}

/** Worlds derived from this one read its canon, so it cannot go while they exist. */
export async function worldsDerivedFrom(db: Pick<Db, 'select'>, universeId: string) {
	return db
		.select({ name: universe.name })
		.from(universe)
		.where(eq(universe.baseUniverseId, universeId))
		.orderBy(universe.name);
}

/** Whether somebody else's world is built on one of this account's, which keeps the account:
 * its deletion would take the canon that world reads (LOR-2215). */
export async function othersBuildOnWorldsOf(db: Db, ownerUserId: string): Promise<boolean> {
	const theirs = db
		.select({ id: universe.id })
		.from(universe)
		.where(eq(universe.ownerUserId, ownerUserId));
	const [row] = await db
		.select({ id: universe.id })
		.from(universe)
		.where(and(inArray(universe.baseUniverseId, theirs), ne(universe.ownerUserId, ownerUserId)))
		.limit(1);
	return row !== undefined;
}

export class UniverseHasDerivedWorldsError extends Error {
	constructor(readonly universeId: string) {
		super(`universe "${universeId}" has worlds derived from it`);
		this.name = 'UniverseHasDerivedWorldsError';
	}
}

/** What is left on disk once the rows are gone. */
export interface DeletedUniverse {
	/** Uploaded import files no other world's job reads. */
	artefactPaths: string[];
}

export async function deleteUniverse(db: Db, universeId: string): Promise<DeletedUniverse> {
	return db.transaction(async (tx) => {
		// Every writer of claims takes this first, so none is half way through this world.
		await lockDerivation(tx, universeId);
		if ((await worldsDerivedFrom(tx, universeId)).length > 0) {
			throw new UniverseHasDerivedWorldsError(universeId);
		}
		const jobs = await tx
			.selectDistinct({ path: importJob.artefactPath })
			.from(importJob)
			.where(eq(importJob.universeId, universeId));
		const paths = jobs.map((job) => job.path);
		const shared = paths.length
			? await tx
					.selectDistinct({ path: importJob.artefactPath })
					.from(importJob)
					.where(and(inArray(importJob.artefactPath, paths), ne(importJob.universeId, universeId)))
			: [];
		const kept = new Set(shared.map((job) => job.path));
		await tx.delete(universe).where(eq(universe.id, universeId));
		return { artefactPaths: paths.filter((path) => !kept.has(path)) };
	});
}
