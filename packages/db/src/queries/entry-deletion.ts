/**
 * Deleting one entry (LOR-1319). The entry goes with everything that was about it or read from
 * it: its history, its claims, its pictures, what players were shown of it. Every other entry
 * that mentions it keeps its words and gets one proposal, computed with no model: keep the name
 * as plain text, or remove the sentences that mention it (`acceptProposal`).
 *
 * The proposals are the GM's own act: `manual`, origin `gm`, `author_kind` human, so they are
 * not drawn as the Loremaster's and are not in the accept rate.
 */
import { and, eq, inArray, ne, or, sql } from 'drizzle-orm';
import { mentionNames, mentionSentences, resolveMentionName, unlinkMentions } from '@canonry/lang';
import type { Db } from '../client.js';
import { claim } from '../schema/claim.js';
import { entity } from '../schema/entity.js';
import { mediaAsset } from '../schema/media.js';
import { proposal, proposalPlan } from '../schema/proposal.js';
import { revelation } from '../schema/players.js';
import { revision } from '../schema/revision.js';
import { importJob } from '../schema/source.js';
import { universe } from '../schema/universe.js';
import { workNodeEntity } from '../schema/work.js';
import { latestRevealedSession } from './sessions.js';
import { entityNeighbourIds, lockDerivation, refreshDerivedClaims } from './derived-claims.js';
import { isRelationTypeProposalKind, type RelationTypeVocabPatch } from './import.js';
import { shiftPlanEstimate, type MentionPatch } from './proposals.js';
import { forgetSentencesNaming } from './readings.js';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

export class EntryDeletionBlockedError extends Error {
	constructor() {
		super('an import is running in this world: wait for it or stop it, then delete the entry');
		this.name = 'EntryDeletionBlockedError';
	}
}

/** `proposal.reject_reason` of a proposal that had nothing left to decide once the entry went. */
export const ENTRY_DELETED = 'entry_deleted';

interface MentioningEntry {
	slug: string;
	id: string;
	name: string;
	body: string;
	/** Each written name that resolves to the entry, lower case, with what it will resolve to
	 * once the entry is gone: another entry that shares the name, or nothing. */
	written: MentionPatch['mention']['written'];
}

/** Every entry whose text mentions `entityId`, read the way the entry page reads a mention
 * (`resolveMentionName`, in the mentioning entry's language). */
async function mentioningEntries(
	db: Pick<Db, 'select'>,
	universeId: string,
	entityId: string
): Promise<MentioningEntry[]> {
	const rows = await db
		.select({
			id: entity.id,
			name: entity.name,
			slug: entity.slug,
			aliases: entity.aliases,
			body: entity.body,
			language: entity.language
		})
		.from(entity)
		.where(eq(entity.universeId, universeId));
	const targets = rows.map(({ id, name, slug, aliases }) => ({ id, name, slug, aliases }));
	const others = targets.filter((target) => target.id !== entityId);
	return rows.flatMap((row) => {
		if (row.id === entityId) return [];
		const written = new Map(
			mentionNames(row.body)
				.filter((name) => resolveMentionName(name, targets, row.language)?.id === entityId)
				.map((name) => [
					name.toLowerCase(),
					resolveMentionName(name, others, row.language)?.id ?? null
				])
		);
		if (written.size === 0) return [];
		return [
			{
				id: row.id,
				name: row.name,
				slug: row.slug,
				body: row.body,
				written: [...written].map(([name, elsewhere]) => ({ name, elsewhere }))
			}
		];
	});
}

export interface EntryDeletionImpact {
	/** The entries that mention it, by name: deleting it files one proposal for each. */
	mentioning: { name: string; slug: string }[];
	/** Stated claims about it or read from its text. */
	claims: number;
	pictures: number;
	/** Campaign scenes it is part of. */
	scenes: number;
	/** Players have seen it, or something read from it. */
	revealed: boolean;
	/** A session's number at the table, null for any other entry. */
	sessionOrdinal: number | null;
	/** It is the latest session players have heard of: their clock will stay there. */
	latestForPlayers: boolean;
	importRunning: boolean;
}

/** The entry's pictures, kept and not: both go with it. */
const picturesOf = (entityId: string) =>
	or(eq(mediaAsset.entityId, entityId), eq(mediaAsset.draftOf, entityId));

/** What deleting an entry would take with it, for the GM to read before deciding. */
export async function entryDeletionImpact(
	db: Db,
	universeId: string,
	entityId: string
): Promise<EntryDeletionImpact> {
	const [mentioning, claims, pictures, scenes, revealed, current, reached, importRunning] =
		await Promise.all([
			mentioningEntries(db, universeId, entityId),
			db
				.select({ id: claim.id })
				.from(claim)
				.where(and(ne(claim.sourceKind, 'derived'), claimsOf(entityId))),
			db.select({ id: mediaAsset.id }).from(mediaAsset).where(picturesOf(entityId)),
			db
				.select({ id: workNodeEntity.nodeId })
				.from(workNodeEntity)
				.where(eq(workNodeEntity.entityId, entityId)),
			db
				.select({ id: revelation.id })
				.from(revelation)
				.where(eq(revelation.entityId, entityId))
				.limit(1),
			db.select({ ordinal: entity.sessionOrdinal }).from(entity).where(eq(entity.id, entityId)),
			latestRevealedSession(db, universeId),
			runningImport(db, universeId)
		]);
	const sessionOrdinal = current[0]?.ordinal ?? null;
	return {
		mentioning: mentioning
			.map(({ name, slug }) => ({ name, slug }))
			.sort((a, b) => a.name.localeCompare(b.name)),
		claims: claims.length,
		pictures: pictures.length,
		scenes: scenes.length,
		revealed: revealed.length > 0,
		sessionOrdinal,
		latestForPlayers: sessionOrdinal !== null && sessionOrdinal === reached,
		importRunning
	};
}

/** Claims about the entry, or read from a sentence of its text. */
function claimsOf(entityId: string) {
	return or(
		eq(claim.subjectEntityId, entityId),
		eq(claim.objectEntityId, entityId),
		sql`${claim.sourceRevisionId} in (select ${revision.id} from ${revision} where ${revision.entityId} = ${entityId})`
	)!;
}

async function runningImport(db: Pick<Db, 'select'>, universeId: string): Promise<boolean> {
	const [job] = await db
		.select({ id: importJob.id })
		.from(importJob)
		.where(
			and(eq(importJob.universeId, universeId), inArray(importJob.status, ['queued', 'running']))
		)
		.limit(1);
	return job !== undefined;
}

export interface DeletedEntry {
	name: string;
	/** One per mentioning entry, waiting in the queue. */
	proposalIds: string[];
	/** Media files no row points at any more, relative to the media root. */
	orphanedMediaPaths: string[];
}

/**
 * Deletes one entry and files a proposal for every entry that mentions it. All or nothing. Null
 * when the universe has no such entry. Refused while an import runs, which would go on
 * proposing against the entry it just matched.
 */
export async function deleteEntry(
	db: Db,
	input: { universeId: string; entityId: string }
): Promise<DeletedEntry | null> {
	const { universeId, entityId } = input;
	return db.transaction(async (tx) => {
		// LOR-1236: claims are about to go, so the derivation lock comes before the first write.
		await lockDerivation(tx, universeId);
		const [current] = await tx
			.select({ name: entity.name, sessionOrdinal: entity.sessionOrdinal })
			.from(entity)
			.where(and(eq(entity.id, entityId), eq(entity.universeId, universeId)))
			.for('update')
			.limit(1);
		if (!current) return null;
		if (await runningImport(tx, universeId)) throw new EntryDeletionBlockedError();

		const mentioning = await mentioningEntries(tx, universeId, entityId);
		await settleProposalsAbout(tx, universeId, entityId);
		if (current.sessionOrdinal !== null) await keepSessionClock(tx, universeId, entityId);

		const neighbours = new Set(await entityNeighbourIds(tx, entityId));
		for (const row of await tx
			.select({ subjectId: claim.subjectEntityId, objectId: claim.objectEntityId })
			.from(claim)
			.where(claimsOf(entityId))) {
			neighbours.add(row.subjectId);
			if (row.objectId) neighbours.add(row.objectId);
		}
		neighbours.delete(entityId);
		await forgetSentencesNaming(tx, entityId, null);

		const media = await tx
			.select({ path: mediaAsset.path })
			.from(mediaAsset)
			.where(picturesOf(entityId));
		// Everything else keyed on the entry goes by cascade.
		await tx.delete(entity).where(eq(entity.id, entityId));
		const kept =
			media.length === 0
				? []
				: await tx
						.select({ path: mediaAsset.path })
						.from(mediaAsset)
						.where(
							inArray(
								mediaAsset.path,
								media.map((m) => m.path)
							)
						);
		await refreshDerivedClaims(tx, universeId, { entityIds: [...neighbours] });

		const proposals =
			mentioning.length === 0
				? []
				: await tx
						.insert(proposal)
						.values(
							mentioning.map((entry) => {
								const names = new Set(entry.written.map((item) => item.name));
								const match = (name: string) => names.has(name.toLowerCase());
								const sentences = mentionSentences(entry.body, match);
								const patch: MentionPatch = {
									summary: '',
									before: entry.body,
									after: unlinkMentions(entry.body, match),
									mention: {
										deletedName: current.name,
										written: entry.written,
										sentences
									}
								};
								return {
									universeId,
									trigger: 'manual' as const,
									kind: 'update' as const,
									origin: 'gm',
									authorKind: 'human' as const,
									targetEntityId: entry.id,
									patch,
									evidence: sentences.map((quote) => ({
										kind: 'entry_quote',
										entityId: entry.id,
										entityName: entry.name,
										quote
									}))
								};
							})
						)
						.returning({ id: proposal.id });

		const keptPaths = new Set(kept.map((row) => row.path));
		return {
			name: current.name,
			proposalIds: proposals.map((row) => row.id),
			orphanedMediaPaths: [...new Set(media.map((m) => m.path))].filter((p) => !keptPaths.has(p))
		};
	});
}

/** A session goes without a trace players can read: its name leaves what was revealed in it
 * (LOR-1679 keeps a GM's session unnamed), and the players' clock keeps the time it has reached,
 * so nothing a later session ended comes back. */
async function keepSessionClock(tx: Tx, universeId: string, sessionId: string): Promise<void> {
	const reached = await latestRevealedSession(tx, universeId);
	if (reached !== null) {
		await tx
			.update(universe)
			.set({ playersSessionFloor: reached })
			.where(eq(universe.id, universeId));
	}
	await tx
		.update(revelation)
		.set({ sessionName: null })
		.where(eq(revelation.sessionEntityId, sessionId));
}

/**
 * What waited on the entry is superseded, not rejected: the GM decided nothing about it. That is
 * every proposal to change or link it, what its own saves listed and a name read in its text.
 * Every proposal that ever pointed at it lets go, so the record of what was decided stays.
 */
async function settleProposalsAbout(tx: Tx, universeId: string, entityId: string): Promise<void> {
	const settled = await tx
		.update(proposal)
		.set({ outcome: 'superseded', decidedAt: new Date(), rejectReason: ENTRY_DELETED })
		.where(
			and(
				eq(proposal.universeId, universeId),
				eq(proposal.outcome, 'pending'),
				or(
					eq(proposal.targetEntityId, entityId),
					eq(proposal.relatedEntityId, entityId),
					sql`${proposal.planId} in (select ${proposalPlan.id} from ${proposalPlan} where ${proposalPlan.triggerEntityId} = ${entityId})`,
					and(
						eq(proposal.trigger, 'save'),
						eq(proposal.kind, 'draft_entity'),
						sql`${proposal.evidence} -> 0 ->> 'entityId' = ${entityId}`
					)
				)
			)
		)
		.returning({ planId: proposal.planId });
	for (const { planId } of settled) if (planId) await shiftPlanEstimate(tx, planId, -1);
	// A plan its save started lets go of it too: deleting the entry would otherwise take the
	// plan, and every decision recorded on it.
	await tx
		.update(proposalPlan)
		.set({ triggerEntityId: null })
		.where(eq(proposalPlan.triggerEntityId, entityId));

	await tx
		.update(proposal)
		.set({ targetEntityId: null })
		.where(eq(proposal.targetEntityId, entityId));
	await tx
		.update(proposal)
		.set({ relatedEntityId: null })
		.where(eq(proposal.relatedEntityId, entityId));

	// A vocabulary question keeps being asked, without the links that had it as an end.
	const questions = await tx
		.select({ id: proposal.id, kind: proposal.kind, patch: proposal.patch })
		.from(proposal)
		.where(and(eq(proposal.universeId, universeId), eq(proposal.outcome, 'pending')));
	for (const question of questions) {
		if (!isRelationTypeProposalKind(question.kind)) continue;
		const patch = question.patch as RelationTypeVocabPatch;
		const relations = patch.relations.filter(
			(r) => r.fromEntityId !== entityId && r.toEntityId !== entityId
		);
		if (relations.length === patch.relations.length) continue;
		await tx
			.update(proposal)
			.set({ patch: { ...patch, relations } })
			.where(eq(proposal.id, question.id));
	}
}
