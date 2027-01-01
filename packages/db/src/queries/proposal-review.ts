/**
 * What a waiting card holds besides what an accept writes (LOR-2258): the GM's own rewrite of
 * it, and the links a new entry brings. Nothing here writes canon.
 */
import { and, eq, inArray, ne, or, sql } from 'drizzle-orm';
import type { Db } from '../client.js';
import type { EntityKindKey } from '../schema/entity-kind.js';
import { proposal } from '../schema/proposal.js';
import { slugifyEntityName } from './entities.js';
import { entitiesByIdentity } from './import.js';
import {
	gmEdits,
	lockImportCards,
	ProposalAlreadyDecidedError,
	ProposalChangedError,
	shownVersion,
	ProposalNotFoundError,
	readEntityCreatePatch,
	readEntityUpdatePatch,
	readMentionPatch,
	type ProposalRow
} from './proposals.js';

/** The card writes no text a GM could rewrite. */
export class ProposalNotEditableError extends Error {
	constructor(readonly proposalId: string) {
		super(`proposal "${proposalId}" has no text to edit`);
		this.name = 'ProposalNotEditableError';
	}
}

/** The name given to a new entry is already an entry's. */
export class ProposalNameTakenError extends Error {
	constructor(readonly takenBy: string) {
		super(`another entry is called "${takenBy}"`);
		this.name = 'ProposalNameTakenError';
	}
}

export interface ProposalEdit {
	/** A new entry's name and kind; an update keeps its entry's. */
	name?: string;
	type?: EntityKindKey;
	body?: string;
}

/**
 * Writes the GM's words into a pending card. A card the GM changed is theirs: accepting it
 * writes a `human` revision (guardrail 2), and no later import rewrites it. An edit that
 * changes nothing leaves the card the Loremaster's.
 */
export async function editPendingProposal(
	db: Db,
	input: {
		universeId: string;
		proposalId: string;
		edit: ProposalEdit;
		/** The version of the card the GM's words started from. */
		seenVersion?: number;
	}
): Promise<ProposalRow> {
	const { universeId, proposalId, edit } = input;
	return db.transaction(async (tx) => {
		await lockImportCards(tx, universeId);
		const [existing] = await tx
			.select()
			.from(proposal)
			.where(and(eq(proposal.id, proposalId), eq(proposal.universeId, universeId)))
			.for('update')
			.limit(1);
		if (!existing) throw new ProposalNotFoundError(proposalId);
		if (existing.outcome !== 'pending') {
			throw new ProposalAlreadyDecidedError(proposalId, existing.outcome);
		}
		if (input.seenVersion !== undefined && shownVersion(existing) !== input.seenVersion) {
			throw new ProposalChangedError(existing.id);
		}
		const patch = { ...(existing.patch as Record<string, unknown>) };
		let changed = false;
		// Only a rewritten text is the GM's writing: a new name or kind leaves it whose it was.
		let wrote = false;
		if (existing.kind === 'create' || existing.kind === 'draft_entity') {
			const drafted = readEntityCreatePatch(existing.patch);
			const name = edit.name?.trim() || drafted.name;
			if (name !== drafted.name) {
				const slug = slugifyEntityName(name);
				const [taken] = await entitiesByIdentity(tx, universeId, [slug], [name]);
				if (taken) throw new ProposalNameTakenError(taken.name);
				Object.assign(patch, { name, slug });
				changed = true;
			}
			if (edit.type !== undefined && edit.type !== drafted.type) {
				patch.type = edit.type;
				changed = true;
			}
			if (edit.body !== undefined && edit.body !== drafted.body) {
				patch.body = edit.body;
				changed = wrote = true;
			}
		} else if (existing.kind === 'update' && !readMentionPatch(existing.patch)) {
			const { after } = readEntityUpdatePatch(existing.patch);
			if (after === undefined) throw new ProposalNotEditableError(proposalId);
			if (edit.body !== undefined && edit.body !== after) {
				patch.after = edit.body;
				changed = wrote = true;
			}
		} else {
			throw new ProposalNotEditableError(proposalId);
		}
		if (!changed) return existing;
		const [updated] = await tx
			.update(proposal)
			.set({
				patch: { ...patch, edits: gmEdits(existing) + 1 },
				...(wrote ? { authorKind: 'human' as const } : {})
			})
			.where(eq(proposal.id, existing.id))
			.returning();
		return updated!;
	});
}

/** The pending links that name a waiting new entry at one of their ends, and the pending link
 * types one of whose waiting links does. */
export async function pendingLinkRows(
	db: Db,
	universeId: string,
	entryProposalId: string
): Promise<ProposalRow[]> {
	return db
		.select()
		.from(proposal)
		.where(
			and(
				eq(proposal.universeId, universeId),
				eq(proposal.outcome, 'pending'),
				ne(proposal.id, entryProposalId),
				or(
					and(
						eq(proposal.kind, 'relation'),
						or(
							eq(proposal.targetEntityProposalId, entryProposalId),
							eq(proposal.relatedEntityProposalId, entryProposalId)
						)
					),
					and(
						inArray(proposal.kind, [
							'relation_type_new',
							'relation_type_reuse',
							'relation_type_widen'
						]),
						sql`${proposal.patch} -> 'relations' @> any (array[
							jsonb_build_array(jsonb_build_object('fromProposalId', ${entryProposalId}::text)),
							jsonb_build_array(jsonb_build_object('toProposalId', ${entryProposalId}::text))])`
					)
				)
			)
		)
		.orderBy(proposal.createdAt, proposal.rank, proposal.id);
}
