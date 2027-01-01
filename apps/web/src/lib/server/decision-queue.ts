/**
 * RD8 (LOR-1595): the one list of what waits. Light rows only: a card is read when the GM opens
 * it, so a long import costs one query to list, whatever its length.
 */
import { RELATION_TYPE_CATALOGUE, shippedRelationKey, type Locale } from '@canonry/lang';
import {
	eq,
	and,
	entityKindIndexForUniverse,
	inArray,
	isRelationTypeProposalKind,
	missingEntitySourceRefsForJob,
	waitingRows,
	type Db,
	type ProposalRow,
	type RelationTypeVocabPatch,
	type WaitingRow
} from '@canonry/db';
import {
	entity,
	importJob,
	isShippedEntityKind,
	proposal,
	type ProposalKind
} from '@canonry/db/schema';
import { importJobDocumentsSettled, importJobMatches } from '@canonry/import';
import {
	SOURCE_ORDER,
	type QueueCategory,
	type QueueData,
	type QueueGroup,
	type QueueItem,
	type QueueJob,
	type QueueSource
} from '#lib/components/proposals/queue.js';

function mcpClient(origin: string): string | null {
	return origin.startsWith('mcp:') ? origin.slice(4) : null;
}

function cardOf(row: WaitingRow): QueueItem['card'] {
	if (row.kind === 'flag') return 'flag';
	if (row.deletedName !== null) return 'mention';
	// Only a save's candidates are drafted on request: anything else is decided as it is.
	const undrafted =
		row.trigger === 'save' &&
		!row.drafted &&
		['update', 'create', 'draft_entity'].includes(row.kind);
	if (!undrafted) return 'change';
	return row.kind === 'draft_entity' && !row.planId ? 'name' : 'undrafted';
}

/** Issue #638: the vocabulary questions of one import, ordered by how many relations each
 * one unblocks, and nothing else moved.
 *
 * A first import of the OneNote notebook asks 130 of these, and they are not
 * interchangeable: three of them carry 36 of the 193 relations waiting on an answer, and
 * 102 carry one each. Nothing ordered them, so the queue read them by `created_at`, which
 * is the order the model happened to emit them in, and the question worth 19 relations sat
 * wherever in the hundred that fell.
 *
 * This permutes the vocabulary rows among the positions they already occupy rather than
 * sorting the whole queue: every `create`, `update` and `relation` candidate stays exactly
 * where `created_at` put it, and the nth vocabulary question in the list becomes the nth
 * most valuable one. Sorting the queue outright would have moved 318 entity proposals to
 * make a point about 130 vocabulary ones, and D4's "one queue with type filters" is what a
 * GM navigates by; the filter chip for `relation_type` is what gathers these when the GM
 * wants only them.
 *
 * Presentation only, per guardrails 1 and 3: same rows, same count, nothing hidden and no
 * question answered on the GM's behalf. `rank` carries the count
 * (`foldRelationIntoPendingRelationTypeProposal`), and `created_at` breaks a tie so two
 * questions of equal weight keep the order the run produced them in. */
export function orderVocabularyQuestions<
	T extends Pick<ProposalRow, 'id' | 'kind' | 'rank' | 'createdAt'>
>(rows: T[]): T[] {
	const slots: number[] = [];
	const questions: T[] = [];
	for (let i = 0; i < rows.length; i++) {
		const row = rows[i]!;
		if (!isRelationTypeProposalKind(row.kind)) continue;
		slots.push(i);
		questions.push(row);
	}
	if (questions.length < 2) return rows;
	questions.sort(
		(a, b) =>
			b.rank - a.rank || a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1)
	);
	const ordered = [...rows];
	for (let i = 0; i < slots.length; i++) ordered[slots[i]!] = questions[i]!;
	return ordered;
}

/** An import reads as its documents were read (oldest first), with its vocabulary questions in
 * order of what they unblock; every other row stays as the query put it. */
function importsInOrder(rows: WaitingRow[]): WaitingRow[] {
	const byImport = new Map<string, WaitingRow[]>();
	for (const row of rows) {
		if (!row.importJobId) continue;
		const list = byImport.get(row.importJobId);
		if (list) list.push(row);
		else byImport.set(row.importJobId, [row]);
	}
	for (const [id, list] of byImport) {
		list.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1));
		byImport.set(id, orderVocabularyQuestions(list));
	}
	const next = new Map<string, number>();
	return rows.map((row) => {
		if (!row.importJobId) return row;
		const at = next.get(row.importJobId) ?? 0;
		next.set(row.importJobId, at + 1);
		return byImport.get(row.importJobId)![at]!;
	});
}

/** Where a row comes from: the list groups by it, so the GM reads why before what. */
function sourceOf(row: WaitingRow): { key: string; category: QueueCategory; source: QueueSource } {
	const client = mcpClient(row.origin);
	if (client !== null) {
		return {
			key: `mcp:${client}`,
			category: 'assistant',
			source: { type: 'assistant', client }
		};
	}
	if (row.kind === 'flag') return { key: 'flags', category: 'flag', source: { type: 'flags' } };
	if (row.deletedName !== null) {
		return {
			key: `deleted:${row.deletedName}`,
			category: 'edit',
			source: { type: 'deletion', name: row.deletedName }
		};
	}
	if (row.importJobId) {
		return {
			key: `import:${row.importJobId}`,
			category: 'import',
			source: {
				type: 'import',
				playbook: row.playbook ?? '',
				createdAt: row.jobCreatedAt ?? row.createdAt
			}
		};
	}
	const edited =
		row.planTrigger === 'save'
			? { id: row.triggerEntityId, name: row.triggerEntityName }
			: row.sourceEntityId
				? { id: row.sourceEntityId, name: row.sourceEntityName }
				: null;
	if (edited) {
		return {
			key: `edit:${edited.id}`,
			category: 'edit',
			source: { type: 'edit', entryName: edited.name }
		};
	}
	if (row.planId && row.planTrigger) {
		return {
			key: `plan:${row.planId}`,
			category: 'edit',
			source: { type: 'plan', trigger: row.planTrigger, entryName: row.triggerEntityName }
		};
	}
	if (row.trigger === 'table') {
		return { key: 'table', category: 'edit', source: { type: 'table' } };
	}
	return { key: 'other', category: 'edit', source: { type: 'other' } };
}

function titleOf(row: WaitingRow, locale: Locale): string | null {
	if (isRelationTypeProposalKind(row.kind)) {
		const label = row.patchLabel ?? row.relationLabel;
		// A wider copy of a shipped type is worded as that type is, as its card is.
		const key = label === null ? null : shippedRelationKey(label);
		return key === null ? label : RELATION_TYPE_CATALOGUE[locale][key]!.label;
	}
	if (row.kind === 'relation') return `${row.targetName ?? '?'} \u2192 ${row.relatedName ?? '?'}`;
	if (row.kind === 'flag') {
		return [row.targetName, row.relatedName].filter(Boolean).join(' \u00b7 ') || null;
	}
	return row.targetName ?? row.patchName;
}

/** D4's type of a row: the shipped kind it sits under, or a relation or a predicate. */
function filterTypeOf(
	kind: ProposalKind,
	entryKind: string | null,
	rootKey: (k: string) => string
) {
	if (isRelationTypeProposalKind(kind)) return 'relation_type';
	if (kind === 'relation' || kind === 'value_claim') return 'relation';
	return rootKey(entryKind ?? 'character');
}

/**
 * Puts each link, and each link type, on the cards of the new entries it names that still wait
 * (LOR-2258): it is decided there, and has no line of its own until they are.
 */
async function holdLinks(db: Db, items: QueueItem[]): Promise<void> {
	const entries = new Map(
		items
			.filter(
				(item) => item.card === 'change' && (item.kind === 'create' || item.kind === 'draft_entity')
			)
			.map((item) => [item.id, item])
	);
	const links = items.filter(
		(item) => item.kind === 'relation' || isRelationTypeProposalKind(item.kind)
	);
	if (entries.size === 0 || links.length === 0) return;
	const rows = await db
		.select({
			id: proposal.id,
			kind: proposal.kind,
			patch: proposal.patch,
			from: proposal.targetEntityId,
			to: proposal.relatedEntityId,
			fromProposal: proposal.targetEntityProposalId,
			toProposal: proposal.relatedEntityProposalId
		})
		.from(proposal)
		.where(
			inArray(
				proposal.id,
				links.map((item) => item.id)
			)
		);
	const byId = new Map(rows.map((row) => [row.id, row]));
	for (const item of links) {
		const row = byId.get(item.id);
		if (!row) continue;
		const waiting =
			row.kind === 'relation'
				? [[row.from ? null : row.fromProposal, row.to ? null : row.toProposal]]
				: (row.patch as RelationTypeVocabPatch).relations.map((r) => [
						r.fromProposalId,
						r.toProposalId
					]);
		const held = waiting.map((ends) => ends.filter((id): id is string => !!id && entries.has(id)));
		// A type with a link between two entries already written keeps a line of its own.
		if (held.length === 0 || held.some((ends) => ends.length === 0)) continue;
		item.within = [...new Set(held.flat())];
		for (const ends of held) {
			for (const id of ends) {
				const entry = entries.get(id)!;
				entry.links = (entry.links ?? 0) + 1;
			}
		}
	}
}

/**
 * Several drafted changes to one entry are decided on one card: the first of them listed holds
 * the others, which have a line of their own only once it no longer waits.
 */
function holdChanges(items: QueueItem[], entryOf: ReadonlyMap<string, string | null>): void {
	const byEntry = new Map<string, QueueItem[]>();
	for (const item of items) {
		if (item.kind !== 'update' || item.card !== 'change') continue;
		const entry = entryOf.get(item.id);
		if (!entry) continue;
		const changes = byEntry.get(entry);
		if (changes) changes.push(item);
		else byEntry.set(entry, [item]);
	}
	for (const [first, ...rest] of byEntry.values()) {
		// Stated on every one, so that a card read before never keeps what is no longer so.
		first!.within = undefined;
		first!.changes = rest.length > 0 ? rest.length + 1 : undefined;
		for (const item of rest) {
			item.within = [first!.id];
			item.changes = undefined;
		}
	}
}

/** LOR-1678: a skipped note, or one with nothing to add, raises no proposal, so without this the
 * GM cannot tell it was read. */
async function matchedNotes(
	db: Db,
	universeId: string,
	checkpoint: unknown
): Promise<QueueJob['matched']> {
	const matches = importJobMatches(checkpoint);
	if (matches.length === 0) return [];
	const rows = await db
		.select({ id: entity.id, name: entity.name, slug: entity.slug })
		.from(entity)
		.where(
			and(
				eq(entity.universeId, universeId),
				inArray(
					entity.id,
					matches.map((match) => match.entityId)
				)
			)
		);
	const byId = new Map(rows.map((row) => [row.id, row]));
	return matches.flatMap(({ path, outcome, entityId }) => {
		const entry = byId.get(entityId);
		return entry ? [{ path, outcome, name: entry.name, slug: entry.slug }] : [];
	});
}

async function jobsFor(db: Db, universeId: string, ids: string[]): Promise<QueueJob[]> {
	if (ids.length === 0) return [];
	const jobs = await db.select().from(importJob).where(inArray(importJob.id, ids));
	return Promise.all(
		jobs
			.filter((job) => job.universeId === universeId)
			.map(async (job) => ({
				id: job.id,
				playbook: job.playbook,
				status: job.status,
				outcomeNote: job.outcomeNote,
				proposalsEmitted: job.proposalsEmitted,
				documentCount: job.documentCount,
				documentsSettled: importJobDocumentsSettled(job.checkpoint),
				// Issue #163, SPEC.md §6.4: what the source no longer holds, never deleted.
				missing: (await missingEntitySourceRefsForJob(db, job.id)).map((ref) => ({
					id: ref.entityId,
					name: ref.name,
					slug: ref.slug,
					type: ref.type
				})),
				matched: await matchedNotes(db, universeId, job.checkpoint)
			}))
	);
}

/**
 * Everything that waits, grouped by where it comes from, newest group first. `wanted` names the
 * import a link points at, which shows its progress even before it has proposed anything.
 */
export async function decisionQueue(
	db: Db,
	universeId: string,
	wanted: { importJobId?: string | null; locale?: Locale } = {}
): Promise<QueueData> {
	const [rows, kinds] = await Promise.all([
		waitingRows(db, universeId),
		entityKindIndexForUniverse(db, universeId)
	]);
	const rootKey = (key: string): string =>
		kinds.rootKey(key) ?? (isShippedEntityKind(key) ? key : 'character');

	const groups = new Map<string, QueueGroup>();
	const items = importsInOrder(rows).map((row): QueueItem => {
		const { key, category, source } = sourceOf(row);
		if (!groups.has(key)) groups.set(key, { key, category, source });
		const entryKind = row.targetKind ?? row.patchType;
		return {
			id: row.id,
			group: key,
			category,
			card: cardOf(row),
			kind: row.kind,
			title: titleOf(row, wanted.locale ?? 'en'),
			endsTie: row.endsTie,
			manySides: row.manySides,
			entryKind,
			planId: row.planId,
			importJobId: row.importJobId,
			filterType: filterTypeOf(row.kind, entryKind, rootKey),
			outcome: 'pending'
		};
	});

	const jobIds = new Set(items.flatMap((item) => item.importJobId ?? []));
	if (wanted.importJobId) jobIds.add(wanted.importJobId);
	// Sources in their order, newest first within each (the query's own order).
	const sorted = [...groups.values()].sort(
		(a, b) => SOURCE_ORDER.indexOf(a.category) - SOURCE_ORDER.indexOf(b.category)
	);
	const place = new Map(sorted.map((group, index) => [group.key, index]));
	items.sort((a, b) => place.get(a.group)! - place.get(b.group)!);
	await holdLinks(db, items);
	holdChanges(items, new Map(rows.map((row) => [row.id, row.targetEntityId])));
	return {
		groups: sorted,
		items,
		jobs: await jobsFor(db, universeId, [...jobIds])
	};
}
