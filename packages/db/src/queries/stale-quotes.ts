/**
 * LOR-2277: every sentence the product quotes is in the text as it is now. A save or a restore
 * that takes a sentence out also takes what rested on it: a name asked about is read from another
 * sentence that says it or falls, a listed entry falls once the change that listed it is gone, and
 * a flag falls with either of its sentences. Runs inside the save's own transaction, with no model.
 */
import {
	entriesNamed,
	hiddenSentences,
	jaccard,
	nameKey,
	openSentences,
	sentenceKey,
	sentenceSpans,
	tokenize
} from '@canonry/lang';
import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { Db } from '../client.js';
import { entity } from '../schema/entity.js';
import { proposal, proposalPlan } from '../schema/proposal.js';
import { revision } from '../schema/revision.js';
import { shiftPlanEstimate } from './proposals.js';

/** `proposal.reject_reason` of what fell because its sentence left the text. */
export const QUOTE_GONE = 'quote_gone';

type Tx = Pick<Db, 'select' | 'insert' | 'update' | 'delete' | 'execute' | 'transaction'>;

const sentencesOf = (body: string): string[] => [...openSentences(body), ...hiddenSentences(body)];

/** Whether `quote` still stands in `body`, word for word. */
export function quoted(body: string): (quote: string) => boolean {
	const held = new Set(
		[...sentencesOf(body), ...sentenceSpans(body).map((span) => span.text)].map(sentenceKey)
	);
	return (quote) => held.has(sentenceKey(quote)) || body.includes(quote);
}

/** The sentence of `body` that says most of what `quote` said, if one says half of it. */
function rewrittenAs(body: string, quote: string): string | null {
	const was = tokenize(quote);
	let best: { text: string; score: number } | null = null;
	for (const text of sentencesOf(body)) {
		const score = jaccard(was, tokenize(text));
		if (score >= 0.5 && (!best || score > best.score)) best = { text, score };
	}
	return best?.text ?? null;
}

const wordsIn = (text: string) => text.match(/[\p{L}\p{N}]+/gu) ?? [];

/** Two words one slip of the keys apart: a letter more, less, other, or two swapped. Never a
 * short word, a name or a number, where one letter is another word. */
function isTypo(was: string, now: string): boolean {
	if (was === now || was.toLowerCase() === now.toLowerCase()) return true;
	if (Math.min(was.length, now.length) < 4 || /\p{Lu}|\p{N}/u.test(was + now)) return false;
	let start = 0;
	while (was[start] === now[start]) start++;
	let end = 0;
	while (end < Math.min(was.length, now.length) - start && was.at(-1 - end) === now.at(-1 - end)) {
		end++;
	}
	const left = was.slice(start, was.length - end);
	const right = now.slice(start, now.length - end);
	// The last letter of a word is its gender or number, and "son" for "sons" is another fact.
	if (end === 0) return false;
	return (
		(left.length <= 1 && right.length <= 1) || (left.length === 2 && right === left[1]! + left[0]!)
	);
}

/** Whether `now` says what `was` said with nothing but typing slips put right. */
function sameButTypos(was: string, now: string): boolean {
	const before = wordsIn(was);
	const after = wordsIn(now);
	return before.length === after.length && before.every((word, i) => isTypo(word, after[i]!));
}

interface Mention {
	kind: 'mention';
	direction: 'forward' | 'reverse';
	sourceSentence: string;
	/** The entry no longer says `sourceSentence`: the draft written from it is to be checked
	 * against `now`, what it says instead. */
	reworded?: boolean;
	now?: string;
}

const isMention = (item: { kind?: string }): item is Mention => item.kind === 'mention';

export async function dropStaleQuotes(
	tx: Tx,
	input: { universeId: string; entityId: string; body: string }
): Promise<void> {
	await rereadNames(tx, input);
	await dropListed(tx, input);
	await dropFlags(tx, input);
}

/** The names a reading asked about from this entry's sentences (`draft_entity`, no plan). */
async function rereadNames(
	tx: Tx,
	{ universeId, entityId, body }: { universeId: string; entityId: string; body: string }
): Promise<void> {
	const rows = await tx
		.select({ id: proposal.id, patch: proposal.patch, evidence: proposal.evidence })
		.from(proposal)
		.where(
			and(
				eq(proposal.universeId, universeId),
				eq(proposal.kind, 'draft_entity'),
				eq(proposal.trigger, 'save'),
				isNull(proposal.planId),
				eq(proposal.outcome, 'pending'),
				sql`${proposal.evidence} -> 0 ->> 'entityId' = ${entityId}`
			)
		);
	if (rows.length === 0) return;
	const stands = quoted(body);
	for (const row of rows) {
		const evidence = row.evidence as { quote: string }[];
		const first = evidence[0]!;
		if (stands(first.quote)) continue;
		const name = (row.patch as { name: string }).name;
		const key = nameKey(name);
		const other = sentenceSpans(body).find(
			(span) =>
				!span.text.startsWith('#') &&
				(nameKey(span.text).includes(key) ||
					entriesNamed([{ name, aliases: [] }], span.text).length > 0)
		);
		if (other) {
			await tx
				.update(proposal)
				.set({ evidence: [{ ...first, quote: other.text }] })
				.where(eq(proposal.id, row.id));
		} else await tx.delete(proposal).where(eq(proposal.id, row.id));
	}
}

/** The entries a save listed as touched, drafted or not. */
async function dropListed(
	tx: Tx,
	{ universeId, entityId, body }: { universeId: string; entityId: string; body: string }
): Promise<void> {
	const rows = await tx
		.select({
			id: proposal.id,
			planId: proposal.planId,
			patch: proposal.patch,
			evidence: proposal.evidence,
			targetEntityId: proposal.targetEntityId,
			triggerEntityId: proposalPlan.triggerEntityId,
			triggerRevisionId: proposalPlan.triggerRevisionId
		})
		.from(proposal)
		.innerJoin(proposalPlan, eq(proposal.planId, proposalPlan.id))
		.where(
			and(
				eq(proposal.universeId, universeId),
				eq(proposal.outcome, 'pending'),
				eq(proposalPlan.trigger, 'save'),
				or(eq(proposalPlan.triggerEntityId, entityId), eq(proposal.targetEntityId, entityId))
			)
		);
	if (rows.length === 0) return;

	const bodyIds = [
		...new Set(
			rows.flatMap((row) => [row.triggerEntityId, row.targetEntityId].filter((id) => id !== null))
		)
	];
	const bodies = await tx
		.select({ id: entity.id, body: entity.body })
		.from(entity)
		.where(inArray(entity.id, bodyIds));
	const textOf = new Map(bodies.map((row) => [row.id, row.id === entityId ? body : row.body]));
	const standsIn = new Map([...textOf].map(([id, text]) => [id, quoted(text)]));

	const revisionIds = [...new Set(rows.flatMap((row) => row.triggerRevisionId ?? []))];
	const triggers = revisionIds.length
		? await tx
				.select({ id: revision.id, body: revision.body, parentId: revision.parentRevisionId })
				.from(revision)
				.where(inArray(revision.id, revisionIds))
		: [];
	const parentIds = triggers.flatMap((row) => row.parentId ?? []);
	const parents = parentIds.length
		? await tx
				.select({ id: revision.id, body: revision.body })
				.from(revision)
				.where(inArray(revision.id, parentIds))
		: [];
	const parentBody = new Map(parents.map((row) => [row.id, row.body]));
	/** What each trigger revision wrote that the one before it did not hold. */
	const written = new Map(
		triggers.map((row) => {
			const before = new Set(sentencesOf(parentBody.get(row.parentId ?? '') ?? ''));
			return [row.id, sentencesOf(row.body).filter((sentence) => !before.has(sentence))];
		})
	);

	for (const row of rows) {
		const evidence = Array.isArray(row.evidence) ? (row.evidence as { kind?: string }[]) : [];
		const changed = written.get(row.triggerRevisionId ?? '') ?? [];
		const drafted = Object.keys(row.patch as object).length > 0;
		const inTrigger = standsIn.get(row.triggerEntityId ?? '');
		/** The sentence as the entry writes it now: itself, or with a typo put right. */
		const now = (id: string | null, sentence: string): string | null => {
			if (standsIn.get(id ?? '')?.(sentence)) return sentence;
			const other = rewrittenAs(textOf.get(id ?? '') ?? '', sentence);
			return other !== null && sameButTypos(sentence, other) ? other : null;
		};
		/** What the entry says instead, for a paid draft whose sentence it rewrote. */
		const instead = (id: string | null, sentence: string): string | null =>
			drafted ? rewrittenAs(textOf.get(id ?? '') ?? '', sentence) : null;
		let touched = false;
		const kept = evidence.flatMap((item) => {
			if (!isMention(item)) return [item];
			const source = item.direction === 'reverse' ? row.targetEntityId : row.triggerEntityId;
			const { reworded, now: was, ...mention } = item;
			const sentence = now(source, item.sourceSentence);
			if (sentence !== null) {
				touched ||= reworded === true || sentence !== item.sourceSentence;
				return [{ ...mention, sourceSentence: sentence }];
			}
			const other = instead(source, item.sourceSentence);
			if (other === null) return [];
			touched ||= other !== was;
			return [{ ...mention, reworded: true, now: other }];
		});
		const standing = changed.some((sentence) => now(row.triggerEntityId, sentence) !== null);
		// A listed entry quotes the changed sentence where it has no mention.
		let rewritten = false;
		if (changed.length > 0 && !standing && !kept.some(isMention)) {
			for (const sentence of changed) {
				const other = instead(row.triggerEntityId, sentence);
				if (other === null) continue;
				kept.push({
					kind: 'mention',
					direction: 'forward',
					matchedText: '',
					sourceSentence: sentence,
					reworded: true,
					now: other
				} as Mention);
				touched = rewritten = true;
				break;
			}
		}
		const takenBack =
			changed.length > 0 &&
			inTrigger !== undefined &&
			!standing &&
			!rewritten &&
			!kept.some((item) => isMention(item) && item.reworded);
		if (!takenBack && (kept.length > 0 || evidence.length === 0)) {
			if (touched || kept.length !== evidence.length) {
				await tx.update(proposal).set({ evidence: kept }).where(eq(proposal.id, row.id));
			}
			continue;
		}
		if (!drafted) {
			// Nobody paid for it and nobody decided: it was never asked.
			await shiftPlanEstimate(tx, row.planId!, -1);
			await tx.delete(proposal).where(eq(proposal.id, row.id));
		} else {
			await tx
				.update(proposal)
				.set({ outcome: 'superseded', rejectReason: QUOTE_GONE, decidedAt: new Date() })
				.where(eq(proposal.id, row.id));
		}
	}
}

/** Pending flags, the audit's and the rules', that quote a sentence this entry no longer holds. */
async function dropFlags(
	tx: Tx,
	{ universeId, entityId, body }: { universeId: string; entityId: string; body: string }
): Promise<void> {
	const rows = await tx
		.select({
			id: proposal.id,
			evidence: proposal.evidence,
			targetEntityId: proposal.targetEntityId,
			relatedEntityId: proposal.relatedEntityId
		})
		.from(proposal)
		.where(
			and(
				eq(proposal.universeId, universeId),
				eq(proposal.kind, 'flag'),
				eq(proposal.outcome, 'pending'),
				or(
					eq(proposal.targetEntityId, entityId),
					eq(proposal.relatedEntityId, entityId),
					sql`${proposal.evidence} -> 'claims' @> ${JSON.stringify([{ quote: { entityId } }])}::jsonb`
				)
			)
		);
	if (rows.length === 0) return;
	const stands = quoted(body);
	const gone = rows.filter((row) => {
		// The audit's evidence is its two sentences, in the order of the flag's two entries.
		if (Array.isArray(row.evidence)) {
			const sides = row.evidence as { statement: string }[];
			return [row.targetEntityId, row.relatedEntityId].some(
				(id, side) => id === entityId && sides[side] && !stands(sides[side].statement)
			);
		}
		const { claims } = row.evidence as {
			claims: { quote: { entityId: string; text: string } | null }[];
		};
		return claims.some((claim) => claim.quote?.entityId === entityId && !stands(claim.quote.text));
	});
	if (gone.length === 0) return;
	await tx.delete(proposal).where(
		inArray(
			proposal.id,
			gone.map((row) => row.id)
		)
	);
}
