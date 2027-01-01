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
	latestArtifacts,
	namesHeldBack,
	offScreenEntries,
	or,
	sql,
	waitingProposalIds,
	type Db,
	type PinnedNeighbor,
	type WarmArtifactRow,
	entriesRevealedInPart,
	plotMarks
} from '@canonry/db';
import { authoredOrigin, entity, proposal } from '@canonry/db/schema';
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

/** What waits on each pin, from the queue's own set (`waitingProposalIds`), so a pin and the
 * list never disagree. Something of the Loremaster's shows over a note of the GM's, and either
 * over two sentences a rule found that do not add up, which no one proposed. */
async function pendingByEntity(
	db: Db,
	universeId: string,
	entityIds: string[]
): Promise<Map<string, NonNullable<PinCard['pending']>>> {
	const waiting = new Map<string, NonNullable<PinCard['pending']>>();
	if (entityIds.length === 0) return waiting;
	const rows = await db
		.select({
			targetEntityId: proposal.targetEntityId,
			relatedEntityId: proposal.relatedEntityId,
			trigger: proposal.trigger,
			origin: proposal.origin,
			modelId: proposal.modelId
		})
		.from(proposal)
		.where(
			and(
				sql`${proposal.id} in (${waitingProposalIds(universeId)})`,
				or(
					inArray(proposal.targetEntityId, entityIds),
					inArray(proposal.relatedEntityId, entityIds)
				)
			)
		);
	const rank = { rules: 0, gm: 1, loremaster: 2 };
	for (const row of rows) {
		const from =
			row.trigger === 'rules'
				? 'rules'
				: authoredOrigin(row.origin, row.modelId) === 'gm'
					? 'gm'
					: 'loremaster';
		for (const id of [row.targetEntityId, row.relatedEntityId]) {
			if (id === null) continue;
			const held = waiting.get(id);
			if (held === undefined || rank[from] > rank[held]) waiting.set(id, from);
		}
	}
	return waiting;
}

/** The one `brief` or `context_pack` of a subject, or nothing at all when it may repeat what
 * stays off the screen (LOR-1795): it is written from the entry's whole text. */
export async function screenBrief(
	db: Db,
	universeId: string,
	kind: 'brief' | 'context_pack',
	subjectEntityId: string,
	held: boolean
): Promise<BriefStatus> {
	if (held) return { status: 'withheld' };
	return briefStatusFrom(await latestArtifact(db, { universeId, kind, subjectEntityId }));
}

/** The warm brief of every pin, what is known, what is revealed and what is waiting are one
 * query each over every pin at once: a place with many neighbours is still a handful of
 * reads, and each brief is whatever #77's triggers have already computed, never a
 * generation of its own. */
export async function pinCardsFor(
	db: Db,
	universeId: string,
	pins: PinnedNeighbor[],
	options: KnowledgeOptions & { without: ReadonlySet<string> }
): Promise<PinCard[]> {
	const ids = pins.map((pin) => pin.entity.id);
	const viaIds = pins.flatMap((pin) => (pin.via ? [pin.via.entityId] : []));
	const [waiting, known, revealed, partial, off, briefs, marks, held] = await Promise.all([
		pendingByEntity(db, universeId, ids),
		knowledgeFor(db, universeId, ids, options),
		revealedAmong(db, ids),
		entriesRevealedInPart(db, ids),
		offScreenEntries(db, [...new Set([...ids, ...viaIds])], options.without),
		latestArtifacts(db, { universeId, kind: 'brief', subjectEntityIds: ids }),
		plotMarks(db, universeId, ids, { atTable: true }),
		namesHeldBack(db, ids)
	]);

	return pins.map((pin) => {
		const onlyYou = off.onlyYou.has(pin.entity.id);
		const via = onlyYou || (pin.via && off.onlyYou.has(pin.via.entityId)) ? null : pin.via;
		return {
			entityId: pin.entity.id,
			name: pin.entity.name,
			type: pin.entity.type,
			slug: pin.entity.slug,
			hopDistance: pin.hopDistance,
			via: via
				? {
						key: via.key,
						direction: via.direction,
						label: via.label,
						entityName: via.entityName,
						read: via.read
					}
				: null,
			warm: off.held.has(pin.entity.id)
				? { status: 'withheld' }
				: briefStatusFrom(briefs.get(pin.entity.id) ?? null),
			knows: onlyYou ? [] : (known.get(pin.entity.id) ?? []),
			revealed: revealed.has(pin.entity.id),
			partial: partial.has(pin.entity.id),
			namesHeld: held.get(pin.entity.id) ?? 0,
			plot: marks.get(pin.entity.id) ?? [],
			onlyYou,
			pending: waiting.get(pin.entity.id) ?? null
		};
	});
}
