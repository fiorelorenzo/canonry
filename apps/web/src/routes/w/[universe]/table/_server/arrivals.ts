/**
 * "Arrived now" as the page loads it (LOR-2253): of this evening only, and only what still waits
 * or stands. A decided draft is not listed, a reveal taken back is not either, and a draft made
 * for the place the party has left goes with it. The stream adds what happens after. The closing
 * count is of all of tonight's that wait, the places left behind included.
 */
import {
	and,
	desc,
	entityRevealedExists,
	eq,
	eveningStartedAt,
	sql,
	waitingProposalIds,
	type Db
} from '@canonry/db';
import { entity, proposal, revelation, SCAFFOLD_MODEL_ID } from '@canonry/db/schema';
import { stripMentionSyntax } from '#lib/markdown.ts';
import type { Arrival } from '#lib/components/table/types.ts';

/** What the table filed since `since` that still waits: the GM's notes and what a button asked
 * for, never what was prepared in the background. */
function waitingSince(db: Db, universeId: string, since: string) {
	return db
		.select({
			id: proposal.id,
			evidence: proposal.evidence,
			patch: proposal.patch,
			modelId: proposal.modelId,
			targetName: entity.name,
			targetVisibility: entity.visibility,
			at: proposal.createdAt
		})
		.from(proposal)
		.leftJoin(entity, eq(entity.id, proposal.targetEntityId))
		.where(
			and(
				sql`${proposal.id} in (${waitingProposalIds(universeId)})`,
				eq(proposal.trigger, 'table'),
				sql`${proposal.evidence} ->> 'source' in ('table-quick-note', 'table-quick-action')`,
				sql`${proposal.createdAt} >= ${since}::timestamptz`
			)
		);
}

/** How many of tonight's wait, for the words that close the evening. */
export async function eveningWaiting(
	db: Db,
	universeId: string,
	context: { id: string }
): Promise<number> {
	const since = await eveningStartedAt(db, context.id);
	return (await waitingSince(db, universeId, since)).length;
}

export async function eveningArrivals(
	db: Db,
	universeId: string,
	context: { id: string; placeEntityId: string | null }
): Promise<Arrival[]> {
	const since = await eveningStartedAt(db, context.id);
	const [waiting, revealed] = await Promise.all([
		waitingSince(db, universeId, since),
		db
			.select({ entityId: entity.id, name: entity.name, at: revelation.confirmedAt })
			.from(revelation)
			.innerJoin(entity, eq(entity.id, revelation.entityId))
			.where(
				and(
					eq(revelation.universeId, universeId),
					eq(entity.visibility, 'revealable'),
					entityRevealedExists(entity.id),
					sql`${revelation.confirmedAt} >= ${since}::timestamptz`
				)
			)
			.orderBy(desc(revelation.confirmedAt))
	]);

	// An entry revealed outside a session and again in one, or in two, has two rows: the newest
	// says it.
	const found: { at: Date; arrival: Arrival }[] = revealed
		.filter((row, index) => revealed.findIndex((one) => one.entityId === row.entityId) === index)
		.map((row) => ({
			at: row.at!,
			arrival: { key: `reveal:${row.entityId}`, type: 'reveal', name: row.name, older: false }
		}));

	for (const row of waiting) {
		const key = `proposal:${row.id}`;
		const from = row.evidence as {
			source?: string;
			action?: string;
			placeEntityId?: string;
			placeName?: string;
		};
		if (from.source === 'table-quick-note') {
			found.push({
				at: row.at,
				arrival: {
					key,
					type: 'note',
					name: row.targetName ?? '',
					onlyYou: row.targetVisibility === 'gm_only'
				}
			});
			continue;
		}
		if (from.placeEntityId !== context.placeEntityId) continue;
		if (from.action !== '+ NPC here') {
			found.push({ at: row.at, arrival: { key, type: 'location' } });
			continue;
		}
		const patch = row.patch as { name: string; body: string };
		found.push({
			at: row.at,
			arrival: {
				key,
				type: 'draft',
				draft: {
					name: patch.name,
					body: stripMentionSyntax(patch.body),
					place: from.placeName ?? ''
				},
				scaffold: row.modelId === SCAFFOLD_MODEL_ID
			}
		});
	}

	return found.sort((a, b) => b.at.getTime() - a.at.getTime()).map((one) => one.arrival);
}
