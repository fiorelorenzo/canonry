/**
 * #477: the one place that turns `pinnedNeighbors`'s `PinnedNeighbor[]` (nested `entity`,
 * no warm status - that query has no idea what a "brief" artifact is) into the
 * `PinCard[]` shape `WhoIsHere.svelte` reads (flat
 * `entityId`/`name`/`type`/`slug`, plus `warm`, `knows`, `revealed` and `pending`). `+layout.server.ts`
 * had this right for the initial page load; `context/+server.ts`'s declare route built its
 * own `pinned` mapping by hand and never added the `warm` field, so a pin declared over that
 * route - and the identical object it broadcasts over SSE as the `context` event's `pinned` -
 * reached the client with `pin.warm` simply absent. One shared builder is what stops the two
 * call sites drifting apart again.
 *
 * #529: `warm` used to collapse "never generated" and "stale" into one `cold` status and
 * discard the text either way - a brief a GM already paid for, sitting one edit behind, went
 * dark on a card the moment its fingerprint drifted. `briefStatusFrom` is the fix: an artifact
 * that exists, fresh or stale, always keeps its text; `missing` is reserved for the one case
 * that has never generated anything to show. `+layout.server.ts` reuses it for the declared
 * place's own brief, so the place panel and every pin row agree on one vocabulary.
 */
import {
	and,
	entityRevealedExists,
	eq,
	inArray,
	latestArtifact,
	type Db,
	type PinnedNeighbor,
	type WarmArtifactRow,
	entriesRevealedInPart
} from '@canonry/db';
import { authoredOrigin, entity } from '@canonry/db/schema';
import { knowledgeFor, type KnowledgeOptions } from './pin-knowledge.ts';
import type { BriefStatus, PinCard } from '#lib/components/table/types.ts';

/** `warm_artifact.payload` is opaque jsonb (@canonry/db never interprets it) - `'text' in
 * payload` is a real runtime check, not an inline cast, so a payload shaped some other way
 * just renders no preview text rather than throwing. */
function briefTextOf(payload: unknown): string | null {
	if (
		payload &&
		typeof payload === 'object' &&
		'text' in payload &&
		typeof payload.text === 'string'
	) {
		return payload.text;
	}
	return null;
}

/** Shared between a pin's own brief and the declared place's own brief: `null` (no artifact
 * has ever been generated for this subject) is `missing`; any artifact, stale or not, is
 * `ready` and always carries whatever text it has. */
export function briefStatusFrom(artifact: WarmArtifactRow | null): BriefStatus {
	if (!artifact) return { status: 'missing' };
	return { status: 'ready', text: briefTextOf(artifact.payload), stale: artifact.stale };
}

/** Which of `entityIds` the players already know. An entry turned GM-only since is out of
 * their wiki, whatever was revealed before. */
export async function revealedAmong(db: Db, entityIds: readonly string[]): Promise<Set<string>> {
	if (entityIds.length === 0) return new Set();
	const rows = await db
		.select({ id: entity.id })
		.from(entity)
		.where(
			and(
				inArray(entity.id, [...entityIds]),
				eq(entity.visibility, 'revealable'),
				entityRevealedExists(entity.id)
			)
		);
	return new Set(rows.map((row) => row.id));
}

/** Who a pin's undecided proposals are waiting from. A rule's flag is not a proposal to
 * decide here, so it does not count. */
async function pendingByEntity(
	db: Db,
	universeId: string,
	entityIds: string[]
): Promise<Map<string, 'loremaster' | 'gm'>> {
	const waiting = new Map<string, 'loremaster' | 'gm'>();
	if (entityIds.length === 0) return waiting;
	const rows = await db.query.proposal.findMany({
		where: (proposal, { and, eq, inArray, ne }) =>
			and(
				eq(proposal.universeId, universeId),
				eq(proposal.outcome, 'pending'),
				ne(proposal.trigger, 'rules'),
				inArray(proposal.targetEntityId, entityIds)
			),
		columns: { targetEntityId: true, origin: true, modelId: true }
	});
	for (const row of rows) {
		if (row.targetEntityId === null) continue;
		const gm = authoredOrigin(row.origin, row.modelId) === 'gm';
		if (!gm) waiting.set(row.targetEntityId, 'loremaster');
		else if (!waiting.has(row.targetEntityId)) waiting.set(row.targetEntityId, 'gm');
	}
	return waiting;
}

/** One warm-status lookup per pin, all indexed on (universe_id, kind, subject_entity_id) -
 * still well inside the instant lane even at a dozen pins, and each is a read of whatever
 * #77's triggers have already computed, never a generation of its own. What is known, what
 * is revealed and what is waiting are one query each over every pin at once. */
export async function pinCardsFor(
	db: Db,
	universeId: string,
	pins: PinnedNeighbor[],
	options: KnowledgeOptions = {}
): Promise<PinCard[]> {
	const ids = pins.map((pin) => pin.entity.id);
	const [waiting, known, revealed, partial] = await Promise.all([
		pendingByEntity(db, universeId, ids),
		knowledgeFor(db, universeId, ids, options),
		revealedAmong(db, ids),
		entriesRevealedInPart(db, ids)
	]);

	return Promise.all(
		pins.map(async (pin) => {
			const artifact = await latestArtifact(db, {
				universeId,
				kind: 'brief',
				subjectEntityId: pin.entity.id
			});
			return {
				entityId: pin.entity.id,
				name: pin.entity.name,
				type: pin.entity.type,
				slug: pin.entity.slug,
				hopDistance: pin.hopDistance,
				via: pin.via
					? {
							key: pin.via.key,
							direction: pin.via.direction,
							label: pin.via.label,
							entityName: pin.via.entityName,
							read: pin.via.read
						}
					: null,
				warm: briefStatusFrom(artifact),
				knows: known.get(pin.entity.id) ?? [],
				revealed: revealed.has(pin.entity.id),
				partial: partial.has(pin.entity.id),
				pending: waiting.get(pin.entity.id) ?? null
			};
		})
	);
}
