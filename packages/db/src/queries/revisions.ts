import { desc, eq } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Db } from '../client.js';
import { proposal } from '../schema/proposal.js';
import { revision } from '../schema/revision.js';
import { user } from '../schema/auth.js';

const acceptor = alias(user, 'accepted_by');

/** #18 acceptance and guardrail 2's persistence half: newest first, author_kind intact.
 *
 * Issue #453 (U7): left-joined against `user` for the human author's display name -
 * "by whom" for a human-authored revision means the actual GM who wrote it, not only the
 * `human` kind `RevisionBadge` already carries, since a universe can have more than one
 * writer (`universe_member`'s `editor` role). `authorName` is null for an accepted proposal's
 * revision (no human author; `acceptedByName` is who accepted it) and for a seed-fixture or
 * otherwise orphaned `author_user_id` - the left join simply returns null rather than dropping
 * the row. An `ai_accepted` revision with an author is that text brought back by them (LOR-1605).
 * `proposalId` rides along unchanged (guardrail 2's other half): the history view links a
 * revision that carries one to `/w/<universe>/review/<proposalId>`. */
export async function historyFor(db: Db, entityId: string) {
	return db
		.select({
			id: revision.id,
			universeId: revision.universeId,
			entityId: revision.entityId,
			parentRevisionId: revision.parentRevisionId,
			authorKind: revision.authorKind,
			authorUserId: revision.authorUserId,
			authorName: user.name,
			acceptedByName: acceptor.name,
			proposalId: revision.proposalId,
			name: revision.name,
			aliases: revision.aliases,
			body: revision.body,
			createdAt: revision.createdAt
		})
		.from(revision)
		.leftJoin(user, eq(user.id, revision.authorUserId))
		.leftJoin(proposal, eq(proposal.id, revision.proposalId))
		.leftJoin(acceptor, eq(acceptor.id, proposal.decidedBy))
		.where(eq(revision.entityId, entityId))
		.orderBy(desc(revision.createdAt));
}
