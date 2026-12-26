/**
 * LOR-2014: the character drafted ahead for the declared place. The table screen may be seen by
 * the players and nobody has read the draft yet, so the page only learns that one is ready; its
 * words leave the server when the GM asks, like "Show secrets" (guardrail 6).
 */
import { offScreenClaimIds, offScreenEntries, waitingPreparedDraft, type Db } from '@canonry/db';
import { stripMentionSyntax } from '#lib/markdown.ts';
import type { PreparedDraft } from '#lib/components/table/types.ts';

/** Null when none waits, or when the place now holds something for the GM alone (LOR-1795):
 * the draft stands on its text. */
export async function preparedCharacter(
	db: Db,
	universeId: string,
	placeId: string
): Promise<PreparedDraft | null> {
	const draft = await waitingPreparedDraft(db, universeId, placeId);
	if (!draft) return null;
	const { held } = await offScreenEntries(db, [placeId], await offScreenClaimIds(db, universeId));
	if (held.has(placeId)) return null;
	const patch = draft.patch as { name: string; body: string };
	const [standsOn] = draft.evidence as { quote: string }[];
	return {
		proposalId: draft.id,
		name: patch.name,
		body: stripMentionSyntax(patch.body),
		quote: standsOn?.quote ?? ''
	};
}
