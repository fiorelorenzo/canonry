/**
 * LOR-2278: the app's own lists of where a world stands, so a question about its state is
 * answered from them and never from what a search happened to retrieve. With `open_flags`
 * these are every list the Loremaster answers such a question from, and what a connected
 * assistant reads too. All are the GM's side only.
 */
import {
	entriesGoingBy,
	entityKindIsUnder,
	eq,
	and,
	listPublicEntities,
	recentActivity,
	revealedDrift,
	sql,
	waitingRows,
	type WaitingRow
} from '@canonry/db';
import { entity } from '@canonry/db/schema';
import { RELATION_TYPE_CATALOGUE, bareNameKey, stripMentionSyntax } from '@canonry/lang';
import { z } from 'zod';
import { requireGm } from '../context.js';
import { defineTool } from '../tool.js';

const readOnly = {
	readOnlyHint: true,
	destructiveHint: false,
	idempotentHint: true,
	openWorldHint: false
} as const;

const ITEM_LIMIT = 50;

const listInput = z.object({
	/** The counts cover the whole list, whatever the limit. */
	limit: z.number().int().min(1).max(ITEM_LIMIT).default(ITEM_LIMIT)
});

/** A name a saved text uses that no entry goes by, still unanswered. */
const isUnwrittenName = (row: WaitingRow): boolean =>
	row.kind === 'draft_entity' && row.trigger === 'save' && !row.planId && !row.drafted;

const WAITING_GROUPS = ['flag', 'name', 'draft', 'change'] as const;

function groupOf(row: WaitingRow): (typeof WAITING_GROUPS)[number] {
	if (row.kind === 'flag') return 'flag';
	if (isUnwrittenName(row)) return 'name';
	// An entry a save touches whose new text has not been drafted yet.
	if (row.trigger === 'save' && !row.drafted && ['update', 'create'].includes(row.kind)) {
		return 'draft';
	}
	return 'change';
}

export const waitingDecisions = defineTool({
	name: 'waiting_decisions',
	title: 'Waiting decisions',
	description:
		'Everything that waits for the GM to decide, the same list as the app’s "to decide" page: ' +
		'how many of each group (flag: two sentences to check; name: a name no entry goes by; ' +
		'draft: an entry a save touches, whose text is not drafted yet; change: a drafted change) ' +
		'and what each is about. GM only: anyone else gets forbidden.',
	inputSchema: listInput,
	outputSchema: z.object({
		total: z.number().int(),
		counts: z.object({
			flag: z.number().int(),
			name: z.number().int(),
			draft: z.number().int(),
			change: z.number().int()
		}),
		items: z.array(
			z.object({
				id: z.uuid(),
				group: z.enum(WAITING_GROUPS),
				/** The entry or name it is about, when it has one. */
				about: z.string().nullable(),
				/** The other end of a link. */
				other: z.string().nullable(),
				/** The entry whose save or reading raised it. */
				from: z.string().nullable()
			})
		)
	}),
	annotations: readOnly,
	scope: 'canon:read',
	async run(ctx, input) {
		requireGm(ctx, 'The list of what waits');
		const rows = await waitingRows(ctx.db, ctx.universe.id);
		const counts = { flag: 0, name: 0, draft: 0, change: 0 };
		const items = rows.map((row) => {
			const group = groupOf(row);
			counts[group] += 1;
			return {
				id: row.id,
				group,
				about: row.targetName ?? row.patchName ?? row.patchLabel,
				other: row.relatedName,
				from: row.triggerEntityName ?? row.sourceEntityName
			};
		});
		return { total: rows.length, counts, items: items.slice(0, input.limit) };
	}
});

export const unwrittenNames = defineTool({
	name: 'unwritten_names',
	title: 'Names without an entry',
	description:
		'The names saved texts use that no entry goes by and the GM has not answered yet, with the ' +
		'entry each was read in. Only names the reading of a saved entry found: it is not a scan of ' +
		'all the text, so an empty list never means every name has an entry. GM only.',
	inputSchema: listInput,
	outputSchema: z.object({
		/** Every name waiting, whatever the limit. */
		total: z.number().int(),
		names: z.array(
			z.object({
				id: z.uuid(),
				name: z.string(),
				readIn: z.string().nullable(),
				/** An entry has come to go by it since: the question still waits for an answer. */
				hasEntry: z.boolean()
			})
		)
	}),
	annotations: readOnly,
	scope: 'canon:read',
	async run(ctx, input) {
		requireGm(ctx, 'The list of names without an entry');
		const rows = await waitingRows(ctx.db, ctx.universe.id);
		const all = rows
			.filter(isUnwrittenName)
			.flatMap((row) =>
				row.patchName ? [{ id: row.id, name: row.patchName, readIn: row.sourceEntityName }] : []
			);
		const waiting = all.slice(0, input.limit);
		const written = await entriesGoingBy(
			ctx.db,
			ctx.universe.id,
			waiting.map((item) => item.name)
		);
		const taken = new Set(
			written.flatMap((entry) =>
				[entry.name, ...entry.aliases.map((alias) => alias.text)].map(bareNameKey)
			)
		);
		return {
			total: all.length,
			names: waiting.map((item) => ({ ...item, hasEntry: taken.has(bareNameKey(item.name)) }))
		};
	}
});

const CHANGES_LIMIT = 10;

export const recentChanges = defineTool({
	name: 'recent_changes',
	title: 'Recent changes',
	description:
		`The last ${CHANGES_LIMIT} things that happened in the world, newest first: an entry written ` +
		'or rewritten, a link between two entries, a chapter of a work edited. GM only.',
	inputSchema: listInput,
	outputSchema: z.object({
		changes: z.array(
			z.object({
				what: z.enum(['written', 'rewritten', 'link', 'work']),
				at: z.iso.datetime(),
				/** An accepted proposal of the Loremaster, not the GM's own typing. */
				byAi: z.boolean(),
				name: z.string(),
				/** The entry's slug, null for a chapter of a work. */
				slug: z.string().nullable(),
				/** A link's other end, or a chapter's title. */
				other: z.string().nullable(),
				/** A link's predicate. */
				label: z.string().nullable()
			})
		)
	}),
	annotations: readOnly,
	scope: 'canon:read',
	async run(ctx, input) {
		requireGm(ctx, 'The list of recent changes');
		const items = await recentActivity(ctx.db, ctx.universe.id, {
			limit: CHANGES_LIMIT * 3,
			locale: ctx.locale
		});
		const changes = items.map((item) => {
			const at = item.at.toISOString();
			if (item.kind === 'work') {
				return {
					what: 'work' as const,
					at,
					byAi: false,
					name: item.workName,
					slug: null,
					other: item.nodeTitle,
					label: null
				};
			}
			const byAi = item.authorKind === 'ai_accepted';
			return item.kind === 'relation'
				? {
						what: 'link' as const,
						at,
						byAi,
						name: item.fromName,
						slug: item.fromSlug,
						other: item.toName,
						// A shipped predicate is said in the reader's words.
						label:
							RELATION_TYPE_CATALOGUE.en[item.relationKey]?.label === item.label
								? RELATION_TYPE_CATALOGUE[ctx.locale][item.relationKey]!.label
								: item.label
					}
				: {
						what: item.first ? ('written' as const) : ('rewritten' as const),
						at,
						byAi,
						name: item.entityName,
						slug: item.entitySlug,
						other: null,
						label: null
					};
		});
		// An entry saved several times is one line, its latest.
		const seen = new Set<string>();
		return {
			changes: changes
				.filter((change) => {
					const key = [change.what === 'link' ? 'link' : 'entry', change.name, change.other].join(
						'\n'
					);
					if (seen.has(key)) return false;
					seen.add(key);
					return true;
				})
				.slice(0, Math.min(CHANGES_LIMIT, input.limit))
		};
	}
});

const EntryName = z.object({ name: z.string(), slug: z.string() });

export const playersKnow = defineTool({
	name: 'players_know',
	title: 'What the players know',
	description:
		'What has been revealed to the players: the entries they have discovered, how many they ' +
		'have not, and which discovered entries have changed since they last saw them. GM only.',
	inputSchema: listInput,
	outputSchema: z.object({
		knownCount: z.number().int(),
		known: z.array(EntryName),
		unknownCount: z.number().int(),
		changedSince: z.array(EntryName)
	}),
	annotations: readOnly,
	scope: 'canon:read',
	async run(ctx, input) {
		requireGm(ctx, 'What the players know');
		const [entries, drift] = await Promise.all([
			listPublicEntities(ctx.db, ctx.universe.id),
			revealedDrift(ctx.db, ctx.universe.id)
		]);
		const known = entries.filter((entry) => entry.status === 'full');
		const changed = new Set(drift.map((item) => item.entityId));
		const ref = ({ name, slug }: { name: string; slug: string }) => ({ name, slug });
		return {
			knownCount: known.length,
			known: known.slice(0, input.limit).map(ref),
			unknownCount: entries.length - known.length,
			changedSince: known
				.filter((entry) => changed.has(entry.id))
				.slice(0, input.limit)
				.map(ref)
		};
	}
});

/** An entry with fewer words than this is short enough to name as thin. */
export const THIN_WORDS = 40;

const wordsOf = (body: string): number =>
	stripMentionSyntax(body)
		.replace(/!\[[^\]\n]*\]\([^)\n]*\)/g, ' ')
		.replace(/^:::.*$/gm, ' ')
		.match(/[\p{L}\p{N}]+/gu)?.length ?? 0;

export const thinEntries = defineTool({
	name: 'thin_entries',
	title: 'Thin entries',
	description:
		`The entries whose text is under ${THIN_WORDS} words, shortest first, session notes left ` +
		'out, with how many entries were counted. Length only: it says nothing of what is missing. ' +
		'GM only.',
	inputSchema: listInput,
	outputSchema: z.object({
		checked: z.number().int(),
		threshold: z.number().int(),
		total: z.number().int(),
		entries: z.array(EntryName.extend({ words: z.number().int() }))
	}),
	annotations: readOnly,
	scope: 'canon:read',
	async run(ctx, input) {
		requireGm(ctx, 'The list of thin entries');
		const rows = await ctx.db
			.select({ name: entity.name, slug: entity.slug, body: entity.body })
			.from(entity)
			.where(
				and(
					eq(entity.universeId, ctx.universe.id),
					sql`not ${entityKindIsUnder(entity.kindId, 'session')}`
				)
			);
		const thin = rows
			.map(({ name, slug, body }) => ({ name, slug, words: wordsOf(body) }))
			.filter((entry) => entry.words < THIN_WORDS)
			.sort((a, b) => a.words - b.words || a.name.localeCompare(b.name));
		return {
			checked: rows.length,
			threshold: THIN_WORDS,
			total: thin.length,
			entries: thin.slice(0, input.limit)
		};
	}
});
