/**
 * C9 = B (`docs/design/DECISIONS.md`; the drawn artifact is in git history at c84c8f8): "a badge on the entry,
 * reading the same flag list an aside section shows." `packages/copilot`'s `runAudit`
 * (issue #55) is the exclusive writer of a `proposal(trigger: 'audit', kind: 'flag')` row;
 * this module is the read side for the entry page - "application-shaped read composition
 * over already-exported tables and operators", the same territory
 * `#lib/server/proposals.ts`'s own header comment describes for its entity-scoped reads.
 * Kept as a separate file because that one belongs to ReviewSurfaces (#106), not because
 * the pattern differs.
 *
 * LOR-1306: the rules raise flags over claims into the same list (`proposal(trigger: 'rules',
 * kind: 'flag')`, written by `refreshConstraintFlags` in `@canonry/db`), so this reads both
 * producers and tells them apart by what the evidence is: an array of two sentences for the
 * audit's, an object of claims for a rule's (`isRuleFlagEvidence`).
 *
 * A flag touches two entities (`proposal.targetEntityId`, `proposal.relatedEntityId`), and
 * either one's entry page has to be able to find it - so this reads "pending flags where
 * `entityId` is on either side", not "flags this entity triggered".
 */
import { and, desc, eq, inArray, or, type Db, type ProposalRow } from '@canonry/db';
import { entity, proposal } from '@canonry/db/schema';
import { hiddenSentences, wordPredicates } from '@canonry/lang';
import {
	isRuleFlagEvidence,
	renderClaimLine,
	renderFlagReason,
	renderSource,
	withLiveNames,
	type RuleFlagEvidence
} from '@canonry/canon';
import type { AuditFlagStatement } from '@canonry/copilot';
import type { FlagView } from '#lib/components/audit/flag-view.js';
import type { Locale } from '#lib/i18n/index.ts';
import { stripMentionSyntax } from '#lib/markdown.ts';

export interface AuditFlagEntityRef {
	id: string;
	slug: string;
	name: string;
}

/** A flag the model audit raised: two sentences in two entries. */
export interface OpenAuditFlag {
	kind: 'audit';
	proposal: ProposalRow;
	/** The pair `runAudit` wrote, in storage order: `statements[0]` is
	 * `proposal.targetEntityId`'s side, `statements[1]` is `relatedEntityId`'s (see
	 * `audit.ts`'s own header comment on that 1:1 mapping). Guardrail 3's evidence,
	 * verbatim - never re-derived from the entity's current body, which may have moved on
	 * since the flag was written. */
	statements: [AuditFlagStatement, AuditFlagStatement];
	/** Current name/slug for both sides, resolved fresh so a link never points at a stale
	 * slug even if a side was renamed after the flag was written. */
	entities: [AuditFlagEntityRef, AuditFlagEntityRef];
	/** The quoted sentences players are not shown (LOR-1979). */
	secret: ReadonlySet<string>;
}

/** LOR-1306: a flag the rules raised over claims. `evidence` is what `refreshConstraintFlags`
 * stored: the claims in conflict, each with the sentence it was read from when it has one, and
 * `entities` is the current name and slug of every entry that evidence names. */
export interface OpenRuleFlag {
	kind: 'rules';
	proposal: ProposalRow;
	evidence: RuleFlagEvidence;
	/** The quoted sentences players are not shown (LOR-1979). */
	secret: ReadonlySet<string>;
	entities: Map<string, AuditFlagEntityRef>;
}

export type OpenFlag = OpenAuditFlag | OpenRuleFlag;

/** Open (pending) flags touching `entityId`, newest first - the badge's count and the aside's
 * list read the same query, exactly what C9 = B locks in. Both producers are here: the audit's
 * and the rules'. */
export async function openAuditFlagsForEntity(
	db: Db,
	universeId: string,
	entityId: string
): Promise<OpenFlag[]> {
	const rows = await db
		.select()
		.from(proposal)
		.where(
			and(
				eq(proposal.universeId, universeId),
				eq(proposal.kind, 'flag'),
				eq(proposal.outcome, 'pending'),
				or(eq(proposal.targetEntityId, entityId), eq(proposal.relatedEntityId, entityId))
			)
		)
		.orderBy(desc(proposal.createdAt));

	return resolveFlags(db, rows);
}

/** The flag with this id in this universe, decided or not, or null. */
export async function flagById(
	db: Db,
	universeId: string,
	proposalId: string
): Promise<OpenFlag | null> {
	const rows = await db
		.select()
		.from(proposal)
		.where(
			and(
				eq(proposal.universeId, universeId),
				eq(proposal.id, proposalId),
				eq(proposal.kind, 'flag')
			)
		);
	const [flag] = await resolveFlags(db, rows);
	return flag ?? null;
}

async function resolveFlags(db: Db, rows: ProposalRow[]): Promise<OpenFlag[]> {
	if (rows.length === 0) return [];

	const otherIds = new Set<string>();
	for (const row of rows) {
		if (row.targetEntityId) otherIds.add(row.targetEntityId);
		if (row.relatedEntityId) otherIds.add(row.relatedEntityId);
		if (isRuleFlagEvidence(row.evidence)) {
			for (const claim of row.evidence.claims) {
				otherIds.add(claim.subject.id);
				if ('entity' in claim.object) otherIds.add(claim.object.entity.id);
				if (claim.quote) otherIds.add(claim.quote.entityId);
			}
		}
	}
	const entityRows = await db
		.select({
			id: entity.id,
			slug: entity.slug,
			name: entity.name,
			body: entity.body,
			visibility: entity.visibility
		})
		.from(entity)
		.where(inArray(entity.id, [...otherIds]));
	const byId = new Map(entityRows.map((e) => [e.id, { id: e.id, slug: e.slug, name: e.name }]));
	const hidden = new Set(
		entityRows.flatMap((e) => hiddenSentences(e.body, e.visibility === 'gm_only'))
	);

	return rows.map((row): OpenFlag => {
		if (isRuleFlagEvidence(row.evidence)) {
			// Named as the entries are named now: the stored names are the ones the claims had when the
			// flag was raised, and a rename does not touch a flag.
			const live = withLiveNames(row.evidence, new Map(entityRows.map((e) => [e.id, e.name])));
			const secret = new Set(
				live.claims.flatMap((claim) =>
					claim.quote && hidden.has(claim.quote.text) ? [claim.quote.text] : []
				)
			);
			return { kind: 'rules', proposal: row, evidence: live, secret, entities: byId };
		}
		// The schema cascades the delete of both `targetEntityId` and `relatedEntityId` onto
		// this row (proposal.ts's own FK definitions), so a row read here always has both
		// entities still live - this is a programming error, not a data condition, if it
		// ever fails.
		const a = byId.get(row.targetEntityId ?? '');
		const b = byId.get(row.relatedEntityId ?? '');
		if (!a || !b) {
			throw new Error(`audit flag "${row.id}" references an entity that no longer exists`);
		}
		const statements = row.evidence as [AuditFlagStatement, AuditFlagStatement];
		return {
			kind: 'audit',
			proposal: row,
			statements,
			secret: new Set(statements.map((s) => s.statement).filter((s) => hidden.has(s))),
			entities: [a, b]
		};
	});
}

/** A flag as every surface shows it, with its words written in the reader's language. A quote is
 * read as prose, so mention syntax comes off; the stored span is what anchors the evidence. */
export function flagView(flag: OpenFlag, locale: Locale): FlagView {
	if (flag.kind === 'audit') {
		return {
			id: flag.proposal.id,
			source: 'audit',
			reason: stripMentionSyntax(flag.proposal.rationale),
			sides: flag.statements.map((statement, index) => ({
				key: `${index}`,
				entityName: flag.entities[index]!.name,
				entitySlug: flag.entities[index]!.slug,
				quote: stripMentionSyntax(statement.statement),
				quoteAt: statement.spanStart,
				secret: flag.secret.has(statement.statement),
				line: null,
				saidBy: null,
				readingClaimId: null
			})),
			entries: flag.entities.map((entry) => ({ id: entry.id, name: entry.name, slug: entry.slug }))
		};
	}
	// LOR-1306: the words are written from what the flag stored (guardrail 7's vocabulary check
	// holds every template).
	const evidence = wordPredicates(flag.evidence, locale);
	const entries = new Map<string, AuditFlagEntityRef>();
	const note = (id: string) => {
		const found = flag.entities.get(id);
		if (found) entries.set(id, found);
	};
	note(evidence.subject.id);
	for (const claim of evidence.claims) {
		if (claim.quote) note(claim.quote.entityId);
		if ('entity' in claim.object) note(claim.object.entity.id);
	}
	return {
		id: flag.proposal.id,
		source: 'rules',
		reason: stripMentionSyntax(renderFlagReason(evidence, locale)),
		sides: evidence.claims.map((claim) => {
			const entityId = claim.quote?.entityId ?? claim.subject.id;
			const entry = flag.entities.get(entityId);
			return {
				key: claim.claimId,
				entityName: entry?.name ?? claim.quote?.entityName ?? claim.subject.name,
				entitySlug: entry?.slug ?? null,
				quote: claim.quote ? stripMentionSyntax(claim.quote.text) : null,
				quoteAt: claim.quote?.spanStart ?? null,
				secret: claim.quote ? flag.secret.has(claim.quote.text) : false,
				line: renderClaimLine(claim, locale),
				saidBy: renderSource(claim.sourceKind, locale),
				readingClaimId: claim.sourceKind === 'reading' ? claim.claimId : null
			};
		}),
		entries: [...entries.values()]
	};
}
