import { z } from 'zod';
import {
	and,
	desc,
	entitiesWithKindByIds,
	eq,
	inArray,
	ne,
	or,
	sql,
	type Db,
	type SQL
} from '@canonry/db';
import { proposal, relationType } from '@canonry/db/schema';
import type { ProposalKind } from '@canonry/db/schema';
import { entryRef } from './entries.js';
import type { EntryRef } from '../schemas.js';

export interface ProposalRow {
	id: string;
	kind: ProposalKind;
	trigger: string;
	origin: string;
	targetEntityId: string | null;
	relatedEntityId: string | null;
	predicateKey: string | null;
	rationale: string;
	evidence: unknown;
	createdAt: Date;
}

/** Pending proposals of a universe, newest first, optionally those that touch one entry on
 * either side. `flag` is the audit's question about two sentences and has its own tool, so the
 * caller says whether it wants flags or everything else. */
export async function pendingProposalRows(
	db: Db,
	query: {
		universeId: string;
		flags: boolean;
		entryId?: string | undefined;
		kinds?: readonly ProposalKind[] | undefined;
		/** Proposals of this origin are left out. */
		withoutOrigin?: string | undefined;
		offset: number;
		limit: number;
	}
): Promise<ProposalRow[]> {
	const conditions: SQL[] = [
		eq(proposal.universeId, query.universeId),
		eq(proposal.outcome, 'pending'),
		query.flags ? eq(proposal.kind, 'flag') : sql`${proposal.kind} <> 'flag'`
	];
	if (query.entryId) {
		conditions.push(
			or(eq(proposal.targetEntityId, query.entryId), eq(proposal.relatedEntityId, query.entryId))!
		);
	}
	if (query.withoutOrigin) conditions.push(ne(proposal.origin, query.withoutOrigin));
	if (query.kinds && query.kinds.length > 0) {
		conditions.push(inArray(proposal.kind, [...query.kinds]));
	}
	return db
		.select({
			id: proposal.id,
			kind: proposal.kind,
			trigger: proposal.trigger,
			origin: proposal.origin,
			targetEntityId: proposal.targetEntityId,
			relatedEntityId: proposal.relatedEntityId,
			predicateKey: relationType.key,
			rationale: proposal.rationale,
			evidence: proposal.evidence,
			createdAt: proposal.createdAt
		})
		.from(proposal)
		.leftJoin(relationType, eq(relationType.id, proposal.relationTypeId))
		.where(and(...conditions))
		.orderBy(desc(proposal.createdAt), desc(proposal.id))
		.limit(query.limit)
		.offset(query.offset);
}

/** Current name and slug of the entries a page of proposals names, read fresh so a link never
 * points at a stale slug. Only entries of this universe: the proposals are this universe's. */
export async function entryRefsById(
	db: Db,
	universeId: string,
	ids: readonly string[]
): Promise<Map<string, EntryRef>> {
	const unique = [...new Set(ids)];
	const rows = await entitiesWithKindByIds(db, unique);
	const refs = new Map<string, EntryRef>();
	for (const row of rows) {
		if (row.universeId !== universeId) continue;
		refs.set(row.id, entryRef({ id: row.id, slug: row.slug, name: row.name, kind: row.type }));
	}
	return refs;
}

/** What a proposal's evidence quotes, in the shapes the producers write (see
 * `apps/web/src/lib/components/proposals/evidence.ts`, the one reader the GM's own review
 * surface uses): a propagation or Ask candidate's `CandidateEvidence[]`, or an import's match
 * object. Anything else reads as no evidence, which a reader sees as `[]`, never as invented text. */
export const ProposalEvidenceSchema = z.object({
	kind: z.enum([
		'relation',
		'mention',
		'embedding',
		'instruction',
		'import_source',
		'entry_quote',
		'source_quote'
	]),
	/** The sentence, or the GM's own words, quoted verbatim. Null when the producer captured none. */
	quote: z.string().nullable(),
	/** The path through the graph for a relation, the source path for an import. */
	detail: z.string().nullable()
});
export type ProposalEvidence = z.infer<typeof ProposalEvidenceSchema>;

function asText(value: unknown): string | null {
	return typeof value === 'string' && value.length > 0 ? value : null;
}

export function proposalEvidence(trigger: string, evidence: unknown): ProposalEvidence[] {
	if (trigger === 'import') {
		if (typeof evidence !== 'object' || evidence === null || !('sourceRef' in evidence)) return [];
		const ref = (evidence as { sourceRef?: { path?: unknown } }).sourceRef;
		return [{ kind: 'import_source', quote: null, detail: asText(ref?.path) }];
	}
	// A played session's near name holds its quotes under `items`, beside the question (LOR-1321).
	const items = (evidence as { items?: unknown } | null)?.items ?? evidence;
	if (!Array.isArray(items)) return [];
	const out: ProposalEvidence[] = [];
	for (const item of items) {
		if (typeof item !== 'object' || item === null || !('kind' in item)) continue;
		const e = item as Record<string, unknown>;
		switch (e.kind) {
			case 'relation':
				out.push({
					kind: 'relation',
					quote: null,
					detail: Array.isArray(e.path)
						? e.path.filter((p) => typeof p === 'string').join(' > ')
						: null
				});
				break;
			case 'mention':
				out.push({
					kind: 'mention',
					quote: asText(e.sourceSentence),
					detail: asText(e.matchedText)
				});
				break;
			case 'embedding':
				out.push({ kind: 'embedding', quote: asText(e.sourceSentence), detail: null });
				break;
			case 'instruction':
				out.push({ kind: 'instruction', quote: asText(e.instruction), detail: null });
				break;
			// A propose tool's evidence (LOR-1313): the entry and the sentence, or a quoted source
			// and whether Canonry could check it.
			case 'entry_quote':
				out.push({ kind: 'entry_quote', quote: asText(e.quote), detail: asText(e.entityName) });
				break;
			case 'source_quote':
				out.push({
					kind: 'source_quote',
					quote: asText(e.quote),
					detail:
						e.verified === true
							? asText(e.source)
							: `${asText(e.source) ?? ''} (not checked)`.trim()
				});
				break;
		}
	}
	return out;
}

/** The sentences of an audit flag, as `runAudit` wrote them (`AuditFlagStatement`). */
export const FlagStatementSchema = z.object({
	entityId: z.string(),
	entityName: z.string(),
	statement: z.string(),
	spanStart: z.number().int(),
	spanEnd: z.number().int()
});
