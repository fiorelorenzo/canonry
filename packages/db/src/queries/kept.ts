// LOR-1979, guardrail 6: the save path of what a model drafts. No proposal of the Loremaster's, of
// a session's or of a connected assistant's is written with an open sentence that says a fenced
// one again: its addition goes under the entry's secrets (`keepHidden`), a name only a secret
// knows leaves the aliases, and a new entry named by one is for the GM alone.
import {
	aliasTexts,
	hiddenSentences,
	keepHidden,
	namedOnlyInSecret,
	openKept,
	openSentences,
	splitIntoSentences,
	type HiddenSentence,
	type KeepInput,
	type KeptSentence
} from '@canonry/lang';
import { and, eq, inArray, ne, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Db } from '../client.js';
import { claim } from '../schema/claim.js';
import { entity } from '../schema/entity.js';
import { proposal } from '../schema/proposal.js';
import { relationType } from '../schema/relation.js';
import { keptLinkIds } from './link-marks.js';
import { offScreenClaimIds } from './off-screen.js';

export interface KeptPatchInput {
	universeId: string;
	/** `proposal.origin`. */
	origin: string;
	/** The entry an edit is of, null for a new one. */
	entryId: string | null;
	/** A proposal's patch: `before` and `after` for an edit, `name`, `aliases` and `body` for a
	 * new entry. Anything else comes back as it is. */
	patch: unknown;
	/** What the GM typed to ask for it. */
	asked?: string;
	/** What the writer was given to read, when the host knows (`KeepInput.given`). */
	given?: readonly string[] | undefined;
	strictness: KeepInput['strictness'];
}

/** The patch as it may be written. The same object when nothing in it had to be kept. */
export async function keepPatch(
	db: Pick<Db, 'select' | 'execute'>,
	input: KeptPatchInput
): Promise<unknown> {
	const { patch, origin, entryId } = input;
	// The GM's own words are theirs to open, and an import holds back what its source marks.
	if (origin === 'gm' || origin === 'import') return patch;
	if (typeof patch !== 'object' || patch === null || Array.isArray(patch)) return patch;
	const record = patch as Record<string, unknown>;
	const edit = typeof record.after === 'string';
	const drafted = edit ? record.after : record.body;
	const name = typeof record.name === 'string' ? record.name : null;
	if (typeof drafted !== 'string' && name === null) return patch;

	const rows = await db
		.select({
			id: entity.id,
			name: entity.name,
			aliases: entity.aliases,
			body: entity.body,
			visibility: entity.visibility
		})
		.from(entity)
		.where(eq(entity.universeId, input.universeId));
	// An entry for the GM alone shows nobody anything, whatever is added to it.
	if (rows.some((row) => row.id === entryId && row.visibility === 'gm_only')) return patch;
	const hidden: HiddenSentence[] = [
		...rows.flatMap((row) =>
			hiddenSentences(row.body, row.visibility === 'gm_only').map((sentence) => ({
				entryId: row.id,
				sentence
			}))
		),
		...(await keptLinkSentences(db, input.universeId))
	];
	if (hidden.length === 0) return patch;
	// Split once, and only if the draft comes near a secret.
	let openText: string[] | undefined;
	const open = () =>
		(openText ??= rows.flatMap((row) => openSentences(row.body, row.visibility === 'gm_only')));
	const asked = input.asked ? splitIntoSentences(input.asked) : [];

	const changed: Record<string, unknown> = {};
	if (typeof drafted === 'string') {
		const kept = keepHidden({
			before: edit && typeof record.before === 'string' ? record.before : '',
			after: drafted,
			entryId,
			hidden,
			open,
			asked,
			...(input.given ? { given: input.given } : {}),
			entries: rows.map((row) => ({ id: row.id, names: [row.name, ...aliasTexts(row.aliases)] })),
			strictness: input.strictness
		});
		// A copy of a secret the entry already holds leaves the text and adds nothing to open.
		if (kept.after !== drafted) {
			changed[edit ? 'after' : 'body'] = kept.after;
			changed.kept = [...keptOf(record), ...kept.kept];
		}
	}
	// No name a secret alone knows reaches an entry's name or aliases.
	const secretName = (text: unknown) =>
		typeof text === 'string' &&
		namedOnlyInSecret(text, hidden, [
			...open(),
			...asked,
			...rows.flatMap((row) => [row.name, ...aliasTexts(row.aliases)])
		]);
	if (Array.isArray(record.aliases)) {
		const aliases = record.aliases.filter(
			(alias) =>
				!secretName(typeof alias === 'string' ? alias : (alias as { text?: unknown })?.text)
		);
		if (aliases.length < record.aliases.length) changed.aliases = aliases;
	}
	if (!edit && secretName(name)) changed.visibility = 'gm_only';
	return Object.keys(changed).length === 0 ? patch : { ...record, ...changed };
}

/** The sentences a patch keeps under the entry's secrets, as whoever wrote it recorded them. */
function keptOf(patch: Record<string, unknown>): KeptSentence[] {
	return Array.isArray(patch.kept) ? (patch.kept as KeptSentence[]) : [];
}

/** LOR-1895: a link the GM keeps to themselves is a secret wherever it is said, so it is read as
 * one more fenced sentence of the entry it is about. */
async function keptLinkSentences(
	db: Pick<Db, 'select' | 'execute'>,
	universeId: string
): Promise<HiddenSentence[]> {
	const ids = await keptLinkIds(db, universeId);
	if (ids.size === 0) return [];
	const object = alias(entity, 'object');
	const rows = await db
		.select({
			entryId: claim.subjectEntityId,
			subject: entity.name,
			label: relationType.label,
			object: object.name
		})
		.from(claim)
		.innerJoin(entity, eq(entity.id, claim.subjectEntityId))
		.innerJoin(object, eq(object.id, claim.objectEntityId))
		.innerJoin(relationType, eq(relationType.id, claim.predicateId))
		.where(inArray(claim.id, [...ids]));
	return rows.map((row) => ({
		entryId: row.entryId,
		sentence: `${row.subject} ${row.label} ${row.object}.`
	}));
}

/** The GM's own choice about one pending proposal: the sentences the draft added under the entry's
 * secrets are written in the open. Nothing reaches canon: the proposal still waits for its accept. */
export async function openKeptPassages(
	db: Db,
	input: { universeId: string; proposalId: string }
): Promise<void> {
	await db.transaction(async (tx) => {
		const [existing] = await tx
			.select({ patch: proposal.patch })
			.from(proposal)
			.where(
				and(
					eq(proposal.id, input.proposalId),
					eq(proposal.universeId, input.universeId),
					eq(proposal.outcome, 'pending')
				)
			)
			.for('update')
			.limit(1);
		const record = existing?.patch as Record<string, unknown> | undefined;
		if (!record) return;
		const edit = typeof record.after === 'string';
		const drafted = edit ? record.after : record.body;
		if (typeof drafted !== 'string') return;
		await tx
			.update(proposal)
			.set({
				patch: {
					...record,
					[edit ? 'after' : 'body']: openKept(drafted, keptOf(record)),
					kept: []
				}
			})
			.where(eq(proposal.id, input.proposalId));
	});
}

/** A link between two entries that the writer of open text may be told of. */
export interface OpenLink {
	fromId: string;
	toId: string;
	/** `relation_type.key`. */
	key: string;
	read: boolean;
}

/** LOR-1979: the links within two hops of an entry that are said in the open: one a claim states
 * between two entries that are not for the GM alone, and that nothing keeps off a screen the
 * players see (a fenced sentence, "Only you", nobody's answer). A rule's claim is left out. */
export async function openLinks(db: Db, universeId: string, entryId: string): Promise<OpenLink[]> {
	const off = await offScreenClaimIds(db, universeId);
	const object = alias(entity, 'object');
	const linking = async (ids: readonly string[]) => {
		const rows = await db
			.select({
				id: claim.id,
				fromId: claim.subjectEntityId,
				toId: object.id,
				key: relationType.key,
				sourceKind: claim.sourceKind
			})
			.from(claim)
			.innerJoin(entity, eq(entity.id, claim.subjectEntityId))
			.innerJoin(object, eq(object.id, claim.objectEntityId))
			.innerJoin(relationType, eq(relationType.id, claim.predicateId))
			.where(
				and(
					eq(claim.universeId, universeId),
					eq(claim.status, 'active'),
					ne(claim.sourceKind, 'derived'),
					ne(entity.visibility, 'gm_only'),
					ne(object.visibility, 'gm_only'),
					or(inArray(claim.subjectEntityId, [...ids]), inArray(claim.objectEntityId, [...ids]))
				)
			);
		return rows.filter((row) => !off.has(row.id));
	};
	const first = await linking([entryId]);
	const neighbours = [...new Set(first.flatMap((row) => [row.fromId, row.toId]))].filter(
		(id) => id !== entryId
	);
	const second = neighbours.length === 0 ? [] : await linking(neighbours);
	const rows = new Map([...first, ...second].map((row) => [row.id, row]));
	return [...rows.values()].map(({ fromId, toId, key, sourceKind }) => ({
		fromId,
		toId,
		key,
		read: sourceKind === 'reading'
	}));
}

/** The sentences of `sentences` that say one kept from the players, each read by itself. */
export async function secretsSaid(
	db: Pick<Db, 'select' | 'execute'>,
	universeId: string,
	sentences: readonly string[]
): Promise<Set<string>> {
	const rows = await db
		.select({
			id: entity.id,
			name: entity.name,
			aliases: entity.aliases,
			body: entity.body,
			visibility: entity.visibility
		})
		.from(entity)
		.where(eq(entity.universeId, universeId));
	const hidden: HiddenSentence[] = [
		...rows.flatMap((row) =>
			hiddenSentences(row.body, row.visibility === 'gm_only').map((sentence) => ({
				entryId: row.id,
				sentence
			}))
		),
		...(await keptLinkSentences(db, universeId))
	];
	if (hidden.length === 0) return new Set();
	const open = rows.flatMap((row) => openSentences(row.body, row.visibility === 'gm_only'));
	const entries = rows.map((row) => ({
		id: row.id,
		names: [row.name, ...aliasTexts(row.aliases)]
	}));
	return new Set(
		sentences.filter(
			(sentence) =>
				keepHidden({
					before: '',
					after: sentence,
					entryId: null,
					hidden,
					open: () => open,
					entries,
					strictness: 'stated'
				}).kept.length > 0
		)
	);
}
