/**
 * LOR-1795: what stays off a screen the players can see (the table). Words from a `:::secret`
 * or `:::gmnote` block are not shown there at all, and a GM-only entry is named and says
 * nothing.
 */
import { and, eq, inArray, or, sql } from 'drizzle-orm';
import { isPlayerVisibleSpan, spanWithdrawn, splitSecretBlocks } from '@canonry/lang';
import type { Db } from '../client.js';
import { claim, claimPremise } from '../schema/claim.js';
import { entity } from '../schema/entity.js';
import { revision } from '../schema/revision.js';

/**
 * The active claims whose words stay off: read from a sentence inside a fence, or fenced off
 * since, read from a GM-only entry, or derived by a rule from such a claim. A claim nobody read
 * from a sentence has no evidence to judge and stays.
 */
export async function offScreenClaimIds(db: Db, universeId: string): Promise<Set<string>> {
	// Only claims read from a GM-only entry or from a text with a fence can be kept off.
	const rows = await db
		.select({
			id: claim.id,
			visibility: entity.visibility,
			body: entity.body,
			read: revision.body,
			start: claim.spanStart,
			end: claim.spanEnd
		})
		.from(claim)
		.innerJoin(revision, eq(revision.id, claim.sourceRevisionId))
		.innerJoin(entity, eq(entity.id, revision.entityId))
		.where(
			and(
				eq(claim.universeId, universeId),
				eq(claim.status, 'active'),
				or(
					eq(entity.visibility, 'gm_only'),
					sql`${entity.body} like '%:::%'`,
					sql`${revision.body} like '%:::%'`
				)
			)
		);

	const off = new Set(
		rows
			.filter(
				(row) =>
					row.visibility === 'gm_only' ||
					!isPlayerVisibleSpan(row.read, row.start!, row.end!) ||
					spanWithdrawn(row.read, row.start!, row.end!, row.body)
			)
			.map((row) => row.id)
	);

	let premises = [...off];
	while (premises.length > 0) {
		const derived = await db
			.select({ id: claimPremise.claimId })
			.from(claimPremise)
			.where(inArray(claimPremise.premiseId, premises));
		premises = derived.map((row) => row.id).filter((id) => !off.has(id));
		for (const id of premises) off.add(id);
	}
	return off;
}

export interface OffScreenEntries {
	/** GM-only: named on the screen with its mark, and nothing else. */
	onlyYou: Set<string>;
	/** Text written about these may repeat what is kept: GM-only, a fence in the body, or a
	 * claim about them that is kept off. */
	held: Set<string>;
}

export async function offScreenEntries(
	db: Db,
	entityIds: readonly string[],
	claimsOff: ReadonlySet<string>
): Promise<OffScreenEntries> {
	const onlyYou = new Set<string>();
	const held = new Set<string>();
	if (entityIds.length === 0) return { onlyYou, held };
	const ids = [...entityIds];

	const [entries, claims] = await Promise.all([
		db
			.select({ id: entity.id, visibility: entity.visibility, body: entity.body })
			.from(entity)
			.where(inArray(entity.id, ids)),
		claimsOff.size === 0
			? []
			: db
					.select({ subject: claim.subjectEntityId, object: claim.objectEntityId })
					.from(claim)
					.where(inArray(claim.id, [...claimsOff]))
	]);
	for (const row of entries) {
		if (row.visibility === 'gm_only') {
			onlyYou.add(row.id);
			held.add(row.id);
		} else if (splitSecretBlocks(row.body).some((segment) => segment.kind !== 'body')) {
			held.add(row.id);
		}
	}
	for (const { subject, object } of claims) {
		held.add(subject);
		if (object !== null) held.add(object);
	}
	return { onlyYou, held };
}
