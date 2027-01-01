/**
 * The drafts the Loremaster was asked for tonight, for the place the party is at, that still wait
 * to be decided (LOR-2253). A draft decided is not listed, and one made for a place the party has
 * left goes with it.
 */
import { and, desc, eq, eveningStartedAt, sql, waitingProposalIds, type Db } from '@canonry/db';
import { proposal, SCAFFOLD_MODEL_ID } from '@canonry/db/schema';
import { stripMentionSyntax } from '#lib/markdown.ts';
import type { TableDraft } from '#lib/components/table/types.ts';

export async function eveningDrafts(
	db: Db,
	universeId: string,
	context: { id: string; placeEntityId: string | null }
): Promise<TableDraft[]> {
	const since = await eveningStartedAt(db, context.id);
	const rows = await db
		.select({
			id: proposal.id,
			evidence: proposal.evidence,
			patch: proposal.patch,
			modelId: proposal.modelId
		})
		.from(proposal)
		.where(
			and(
				sql`${proposal.id} in (${waitingProposalIds(universeId)})`,
				eq(proposal.trigger, 'table'),
				sql`${proposal.evidence} ->> 'action' = '+ NPC here'`,
				sql`${proposal.evidence} ->> 'placeEntityId' = ${context.placeEntityId ?? ''}`,
				sql`${proposal.createdAt} >= ${since}::timestamptz`
			)
		)
		.orderBy(desc(proposal.createdAt));
	return rows.map((row) => {
		const patch = row.patch as { name: string; body: string };
		const from = row.evidence as { placeName?: string };
		return {
			key: `proposal:${row.id}`,
			draft: {
				name: patch.name,
				body: stripMentionSyntax(patch.body),
				place: from.placeName ?? ''
			},
			scaffold: row.modelId === SCAFFOLD_MODEL_ID
		};
	});
}
