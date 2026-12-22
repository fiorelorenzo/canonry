import { and, entriesNotReadYet, inArray, isNotNull, or } from '@canonry/db';
import { claim, relationType } from '@canonry/db/schema';
import { z } from 'zod';
import { collectClaims } from '../queries/claims.js';
import { entryRef, findEntry, mayRead } from '../queries/entries.js';
import { requireKnownPredicates } from '../queries/vocabulary.js';
import {
	ChainStepSchema,
	EntryRefSchema,
	EvidenceSchema,
	PredicateSchema,
	entryReference,
	type ClaimView,
	type EntryRef,
	type Predicate
} from '../schemas.js';
import { audienceOf } from '../context.js';
import { defineTool, ToolError } from '../tool.js';

const MAX_HOPS = 3;
/** Claims read per hop. A hop that has more says so in `hasMore`. */
const MAX_CLAIMS_PER_HOP = 400;

const Edge = z.object({
	/** How many hops from the starting entry this edge was first reached in. */
	distance: z.number().int().min(1),
	from: EntryRefSchema,
	to: EntryRefSchema,
	predicate: PredicateSchema,
	/** True only when every claim behind the edge was produced by a rule from other claims: nobody
	 * wrote it, and each claim's chain says which claims it stands on. */
	derived: z.boolean(),
	/** One entry per claim that says this edge: two sources for the same fact are two claims. */
	claims: z.array(
		z.object({
			id: z.uuid(),
			validFrom: z.number().int().nullable(),
			validTo: z.number().int().nullable(),
			evidence: EvidenceSchema,
			/** For a derived claim, the claims it stands on in the order to read them, itself last. */
			chain: ChainStepSchema.array().nullable()
		})
	)
});

interface EdgeAccumulator {
	distance: number;
	from: EntryRef;
	to: EntryRef;
	predicate: Predicate;
	claims: Array<{
		id: string;
		validFrom: number | null;
		validTo: number | null;
		evidence: ClaimView['evidence'];
		chain: ClaimView['chain'];
	}>;
}

export const neighbours = defineTool({
	name: 'neighbours',
	title: 'Entries connected to an entry',
	description:
		'The entries connected to one entry by claims between entries, up to 3 hops out, in both ' +
		'directions. Returns the entries reached (with how many hops away) and the edges between ' +
		'them: each edge has its predicate, which way it points and the claims behind it with their ' +
		'interval and evidence (the sentence, and its span for the GM, where there is one). Claims whose object is a value are ' +
		'not edges: read them with entity_claims. An edge marked derived was produced by a rule from ' +
		'other claims (the inverse or the other direction of one, or two that chain through a ' +
		'transitive predicate) and nobody wrote it: it holds only where the claims it stands on do, ' +
		'and its chain lists them. Results are capped, and hasMore says when the walk was cut ' +
		'short, so an absent entry is not proof that nothing else is connected. For a caller who is ' +
		'not the GM the walk follows only claims the players have discovered.',
	inputSchema: z.object({
		entry: entryReference,
		hops: z
			.number()
			.int()
			.min(1)
			.max(MAX_HOPS)
			.default(1)
			.describe('How many claims away to walk: 1 is direct connections only.'),
		predicates: z
			.array(z.string().min(1).max(100))
			.max(20)
			.optional()
			.describe('Only follow claims of these predicate keys, for example ["located_in"].'),
		limit: z
			.number()
			.int()
			.min(1)
			.max(200)
			.default(50)
			.describe('The most edges to return across all hops.')
	}),
	outputSchema: z.object({
		root: EntryRefSchema,
		nodes: z.array(
			z.object({
				entry: EntryRefSchema,
				distance: z.number().int().min(1),
				/** LOR-1303, for the GM: its own text is not all read into claims yet. */
				notReadYet: z.boolean().optional()
			})
		),
		edges: z.array(Edge),
		hasMore: z.boolean()
	}),
	annotations: {
		readOnlyHint: true,
		destructiveHint: false,
		idempotentHint: true,
		openWorldHint: false
	},
	scope: 'canon:read',
	async run(ctx, input) {
		const root = await findEntry(ctx, input.entry);
		if (!root || !mayRead(ctx, root)) {
			throw new ToolError('not_found', `No entry "${input.entry}" in this world.`);
		}

		if (input.predicates) await requireKnownPredicates(ctx, input.predicates);
		const visited = new Set<string>([root.id]);
		const nodes: Array<{ entry: EntryRef; distance: number }> = [];
		const edges = new Map<string, EdgeAccumulator>();
		const seenClaims = new Set<string>();
		let frontier = [root.id];
		let hasMore = false;

		for (let distance = 1; distance <= input.hops && frontier.length > 0; distance++) {
			const touching = or(
				inArray(claim.subjectEntityId, frontier),
				inArray(claim.objectEntityId, frontier)
			);
			const where = and(
				isNotNull(claim.objectEntityId),
				touching,
				input.predicates ? inArray(relationType.key, input.predicates) : undefined
			);
			const page = await collectClaims(ctx, { where, offset: 0, limit: MAX_CLAIMS_PER_HOP });
			const next: string[] = [];
			for (const view of page.claims) {
				if (seenClaims.has(view.id) || view.object.kind !== 'entry') continue;
				seenClaims.add(view.id);
				const key = `${view.predicate.key}|${view.subject.id}|${view.object.entry.id}`;
				let edge = edges.get(key);
				if (!edge) {
					if (edges.size >= input.limit) {
						hasMore = true;
						continue;
					}
					edge = {
						distance,
						from: view.subject,
						to: view.object.entry,
						predicate: view.predicate,
						claims: []
					};
					edges.set(key, edge);
				}
				edge.claims.push({
					id: view.id,
					validFrom: view.validFrom,
					validTo: view.validTo,
					evidence: view.evidence,
					chain: view.chain
				});
				for (const reached of [view.subject, view.object.entry]) {
					if (visited.has(reached.id)) continue;
					visited.add(reached.id);
					nodes.push({ entry: reached, distance });
					next.push(reached.id);
				}
			}
			if (page.hasMore) hasMore = true;
			frontier = next;
		}

		const waiting =
			audienceOf(ctx.caller) === 'gm'
				? await entriesNotReadYet(
						ctx.db,
						nodes.map((node) => node.entry.id)
					)
				: new Set<string>();
		return {
			root: entryRef(root),
			nodes: nodes.map((node) =>
				waiting.has(node.entry.id) ? { ...node, notReadYet: true } : node
			),
			edges: [...edges.values()].map((edge) => ({
				...edge,
				derived: edge.claims.every((c) => c.evidence.sourceKind === 'derived')
			})),
			hasMore
		};
	}
});
