// Issue #290, decision O3. The whole write and read path for a kept Ask answer, and
// deliberately nothing else: keep, list, read one, delete. `keepAnswer` is the only writer
// and it writes to two tables neither of which touches canon, so guardrail 1 holds by
// construction rather than by review. There is no accept here, no revision, no proposal,
// and no function in this module that turns a kept answer into any of those. Promoting a
// kept answer to canon means asking the Loremaster to propose the change and accepting the
// proposal, exactly as any other AI text does.
//
// Retention, which question 2 of the issue asks: a kept answer is the GM's own note about
// their own world, so nothing expires it and nothing sweeps it. `deleteKeptAnswer` issues a
// real `delete`, with no soft-delete column anywhere in the schema to make "gone" mean
// "hidden", and `kept_answer_source` follows on the foreign key's cascade.
import { RULES_PAGE_URL_PREFIX } from '@canonry/lang';
import { and, asc, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import type { Db } from '../client.js';
import { entity } from '../schema/entity.js';
import { entityKind } from '../schema/entity-kind.js';
import type { AskDetailLevel, KeptAnswerSourceKind } from '../schema/enums.js';
import type { EntityKindKey } from '../schema/entity-kind.js';
import { conversationTitle, keptAnswer, keptAnswerSource } from '../schema/ask.js';
import { rulesPage } from '../schema/rules-page.js';
import { dataSource } from '../schema/source.js';

export type KeptAnswerRow = typeof keptAnswer.$inferSelect;

/** Thrown when `keepAnswer` is handed a source it cannot store: a kind whose required
 * reference is missing. The database's own check constraints would refuse these too, and
 * this exists so the caller gets a sentence naming the offending source instead of a
 * constraint name from Postgres. */
export class KeptAnswerSourceInvalidError extends Error {
	constructor(
		readonly rank: number,
		reason: string
	) {
		super(`source ${rank} cannot be kept: ${reason}`);
		this.name = 'KeptAnswerSourceInvalidError';
	}
}

const keptInConversation = (universeId: string, keptBy: string, conversationId: string) =>
	and(
		eq(keptAnswer.universeId, universeId),
		eq(keptAnswer.keptBy, keptBy),
		eq(keptAnswer.conversationId, conversationId)
	);

/** Whether this account has a kept turn under `conversationId` in this universe. */
export async function hasKeptConversation(
	db: Db,
	input: { universeId: string; keptBy: string; conversationId: string }
): Promise<boolean> {
	const rows = await db
		.select({ id: keptAnswer.id })
		.from(keptAnswer)
		.where(keptInConversation(input.universeId, input.keptBy, input.conversationId))
		.limit(1);
	return rows.length > 0;
}

/** A follow-up of a conversation the GM deleted while it was being answered. */
export class KeptConversationGoneError extends Error {
	constructor(readonly conversationId: string) {
		super(`conversation ${conversationId} was deleted`);
		this.name = 'KeptConversationGoneError';
	}
}

/** One citation as it was shown beside the answer. Mirrors `runAsk`'s `AskSource` union,
 * reduced to what a record needs: the reference (`entityId`, or `dataSourceId` with the
 * page's title and URL) plus the sentence it was grounded on. Names, attribution and
 * licences are deliberately absent, because those are read live at list time from the entry
 * and the corpus rather than frozen here. */
export type KeepAnswerSourceInput =
	| {
			kind: 'own_canon';
			entityId: string;
			statement: string;
	  }
	| {
			kind: 'indexed';
			dataSourceId: string | null;
			pageTitle: string;
			url: string;
			statement: string;
	  };

export interface KeepAnswerInput {
	universeId: string;
	/** The account keeping it, which is also the only account that will ever read or delete
	 * it. Membership in the universe is the caller's check, not this function's. */
	keptBy: string;
	question: string;
	answer: string;
	detailLevel: AskDetailLevel;
	/** The interface locale the answer was written in (SPEC.md §17), not the language of the
	 * canon it cites. */
	locale: string;
	/** The path the question was asked from, for example `/w/valdoria-reach/e/aldric-vane`.
	 * A path, never an absolute URL. */
	askedFromPath: string;
	/** Guardrail 5: which provider generated this text. Both null when generation was off
	 * for the universe and `runAsk` returned its reading-only answer, which is a different
	 * disclosure and has to stay distinguishable in the record. */
	provider?: string | null;
	modelId?: string | null;
	/** Issue #437, decision T10: which conversation this turn belongs to, so a multi-turn
	 * session groups back into one history entry instead of `listKeptConversations`
	 * seeing loose rows with nothing tying them together. Omit it and the column's own
	 * `defaultRandom()` gives the row a conversation of one - every caller in this
	 * codebase always sends one today (issue #455), but a future one-off caller with
	 * nothing to group against is still free to omit it. */
	conversationId?: string;
	/** LOR-1985: the conversation had kept turns when this one was asked. Deleted since, it
	 * stays deleted: `KeptConversationGoneError` and nothing written. */
	followUp?: boolean;
	/** Issue #699: what the turn could not finish, exactly as `AskResult.loss` reported it.
	 * Omit it and both columns stay null, which is the honest record for a caller that has no
	 * way to know - a turn kept through a path that never observed the stream. Pass
	 * `{ truncated: false, lostProposals: 0 }` for a turn that finished, because "nothing was
	 * lost" is a claim the record should be able to make and not the same thing as silence.
	 *
	 * Resolved server-side by its caller, never taken from a request body: a client that can
	 * say an answer was not truncated is a client that can launder a bad answer. See
	 * `apps/web/src/lib/server/ask/keep-turn.ts`, the web app's one writer. */
	loss?: { truncated: boolean; lostProposals: number } | null;
	/** In the order they were shown, which is retrieval order. */
	sources: KeepAnswerSourceInput[];
}

/** The one writer of a kept answer. One transaction: the answer and every citation
 * land together or not at all, because a kept answer with half its evidence would be a
 * worse record than no row. */
export async function keepAnswer(db: Db, input: KeepAnswerInput): Promise<KeptAnswerRow> {
	input.sources.forEach((source, i) => {
		if (source.statement.trim().length === 0) {
			throw new KeptAnswerSourceInvalidError(i, 'no statement to cite');
		}
		if (source.kind === 'own_canon' && source.entityId.length === 0) {
			throw new KeptAnswerSourceInvalidError(i, 'own canon needs an entity id');
		}
		if (source.kind === 'indexed' && (source.pageTitle.length === 0 || source.url.length === 0)) {
			throw new KeptAnswerSourceInvalidError(i, 'an indexed page needs a title and a URL');
		}
	});

	return db.transaction(async (tx) => {
		if (input.followUp && input.conversationId) {
			// Locked, so a delete running now is waited for and then seen.
			const earlier = await tx
				.select({ id: keptAnswer.id })
				.from(keptAnswer)
				.where(keptInConversation(input.universeId, input.keptBy, input.conversationId))
				.limit(1)
				.for('update');
			if (earlier.length === 0) throw new KeptConversationGoneError(input.conversationId);
		}

		const [row] = await tx
			.insert(keptAnswer)
			.values({
				universeId: input.universeId,
				keptBy: input.keptBy,
				question: input.question.trim(),
				answer: input.answer.trim(),
				detailLevel: input.detailLevel,
				locale: input.locale,
				askedFromPath: input.askedFromPath,
				provider: input.provider ?? null,
				modelId: input.modelId ?? null,
				// Omitted (`undefined`) rather than a generated fallback here: the column's own
				// `defaultRandom()` is what a caller with nothing to group against actually wants.
				conversationId: input.conversationId,
				// Both or neither (`kept_answer_loss_shape`), so they are written from the one
				// object rather than from two independently-optional inputs.
				truncated: input.loss?.truncated ?? null,
				lostProposals: input.loss?.lostProposals ?? null
			})
			.returning();
		if (!row) throw new Error('keeping an answer did not return a row');

		if (input.sources.length > 0) {
			await tx.insert(keptAnswerSource).values(
				input.sources.map((source, rank) => ({
					keptAnswerId: row.id,
					rank,
					kind: source.kind,
					entityId: source.kind === 'own_canon' ? source.entityId : null,
					dataSourceId: source.kind === 'indexed' ? source.dataSourceId : null,
					pageTitle: source.kind === 'indexed' ? source.pageTitle : null,
					url: source.kind === 'indexed' ? source.url : null,
					statement: source.statement
				}))
			);
		}

		return row;
	});
}

export interface KeptAnswerSourceRecord {
	id: string;
	rank: number;
	kind: KeptAnswerSourceKind;
	/** Resolved now, not when the answer was kept, which is the point of storing a reference:
	 * a renamed entry shows its current name and the click still opens G5's side panel. Null
	 * when the entry has since been deleted, which the surface says out loud rather than
	 * dropping the citation. */
	entity: { id: string; name: string; slug: string; type: EntityKindKey } | null;
	/** Also resolved now, for the same reason and one more: SPEC.md §7 requires attribution
	 * and the licence on every answer this source appears in, and a licence review that
	 * changed since must not be quoted stale. Null when the corpus was removed. */
	dataSource: {
		id: string;
		name: string;
		attribution: string;
		licence: string | null;
		licenceUrl: string | null;
	} | null;
	pageTitle: string | null;
	url: string | null;
	/** LOR-2092: the rules page `url` names, while the world still has it. */
	rulesPageId: string | null;
	/** The sentence as the answer was grounded on it. A snapshot on purpose. */
	statement: string;
}

export interface KeptAnswerRecord {
	id: string;
	question: string;
	answer: string;
	detailLevel: AskDetailLevel;
	locale: string;
	askedFromPath: string;
	provider: string | null;
	modelId: string | null;
	/** Issue #437: which conversation this turn groups with. Always present - the column
	 * itself is never null, even for a row nobody explicitly grouped. */
	conversationId: string;
	/** Issue #699: what the turn that produced this answer could not finish, or `null` on a
	 * row written before the concept existed, where "we do not know" is the only honest
	 * answer. `{ truncated: false, lostProposals: 0 }` on a turn that finished, which is a
	 * claim rather than an absence: guardrail 7 cuts both ways and the record has to be able
	 * to say "nothing was lost" as well as "something was". The two columns behind this are
	 * both set or both null, enforced by `kept_answer_loss_shape`, so this reads as one
	 * object rather than two independently-missing fields. */
	loss: { truncated: boolean; lostProposals: number } | null;
	keptAt: Date;
	sources: KeptAnswerSourceRecord[];
}

/** The one row-to-record mapping, shared by all four reads below. It was written out four
 * times before issue #699 needed to add a field to it, which is three chances for a read to
 * quietly stop reporting something the others report. */
function toKeptAnswerRecord(
	row: KeptAnswerRow,
	sources: KeptAnswerSourceRecord[]
): KeptAnswerRecord {
	return {
		id: row.id,
		question: row.question,
		answer: row.answer,
		detailLevel: row.detailLevel,
		locale: row.locale,
		askedFromPath: row.askedFromPath,
		provider: row.provider,
		modelId: row.modelId,
		conversationId: row.conversationId,
		// Both or neither, per the check constraint, so one of them decides for the pair.
		loss:
			row.truncated === null
				? null
				: { truncated: row.truncated, lostProposals: row.lostProposals ?? 0 },
		keptAt: row.keptAt,
		sources
	};
}

export interface ListKeptAnswersInput {
	universeId: string;
	keptBy: string;
	limit?: number;
}

const DEFAULT_LIST_LIMIT = 50;

/** The history, newest first, scoped to one account in one universe. Two queries rather
 * than a join with rows fanned out per source, because the answer text is the largest
 * column here and repeating it once per citation is the one thing this read should not do. */
export async function listKeptAnswers(
	db: Db,
	input: ListKeptAnswersInput
): Promise<KeptAnswerRecord[]> {
	const rows = await db
		.select()
		.from(keptAnswer)
		.where(and(eq(keptAnswer.universeId, input.universeId), eq(keptAnswer.keptBy, input.keptBy)))
		.orderBy(desc(keptAnswer.keptAt))
		.limit(input.limit ?? DEFAULT_LIST_LIMIT);
	if (rows.length === 0) return [];

	const sources = await sourcesFor(
		db,
		rows.map((row) => row.id)
	);
	return rows.map((row) => toKeptAnswerRecord(row, sources.get(row.id) ?? []));
}

/** One conversation as the list shows it (LOR-2286): not its words, only what names it. */
export interface ConversationHead {
	conversationId: string;
	/** The latest turn's `keptAt`: the list is sorted by it. */
	keptAt: Date;
	/** When it was started: of two that would be called the same, the older keeps the name. */
	startedAt: Date;
	/** The name the GM gave it, or `null`: then it is read from the two below. */
	title: string | null;
	firstQuestion: string;
	/** The entries the first answer drew on, as they are called now, in the order cited. */
	cited: string[];
}

const DEFAULT_CONVERSATION_LIMIT = 50;

/** This account's conversations in a world, latest first. `query` keeps those where a question,
 * an answer or the given name holds it, whatever the case. */
export async function listConversationHeads(
	db: Db,
	input: { universeId: string; keptBy: string; query?: string; limit?: number }
): Promise<ConversationHead[]> {
	const words = input.query?.trim();
	const like = words ? `%${words.replace(/[\\%_]/g, '\\$&')}%` : null;
	const named = and(
		eq(conversationTitle.universeId, keptAnswer.universeId),
		eq(conversationTitle.keptBy, keptAnswer.keptBy),
		eq(conversationTitle.conversationId, keptAnswer.conversationId)
	);
	const rows = await db
		.select({
			conversationId: keptAnswer.conversationId,
			keptAt: sql<string>`max(${keptAnswer.keptAt})`,
			startedAt: sql<string>`min(${keptAnswer.keptAt})`,
			firstId: sql<string>`(array_agg(${keptAnswer.id} order by ${keptAnswer.keptAt}))[1]`,
			firstQuestion: sql<string>`(array_agg(${keptAnswer.question} order by ${keptAnswer.keptAt}))[1]`,
			title: conversationTitle.title
		})
		.from(keptAnswer)
		.leftJoin(conversationTitle, named)
		.where(and(eq(keptAnswer.universeId, input.universeId), eq(keptAnswer.keptBy, input.keptBy)))
		.groupBy(keptAnswer.conversationId, conversationTitle.title)
		.having(
			like
				? sql`bool_or(${keptAnswer.question} ilike ${like} or ${keptAnswer.answer} ilike ${like}) or ${conversationTitle.title} ilike ${like}`
				: undefined
		)
		.orderBy(desc(sql`max(${keptAnswer.keptAt})`))
		.limit(input.limit ?? DEFAULT_CONVERSATION_LIMIT);
	if (rows.length === 0) return [];

	const sources = await sourcesFor(
		db,
		rows.map((row) => row.firstId)
	);
	return rows.map((row) => ({
		conversationId: row.conversationId,
		keptAt: new Date(row.keptAt),
		startedAt: new Date(row.startedAt),
		title: row.title,
		firstQuestion: row.firstQuestion,
		cited: (sources.get(row.firstId) ?? []).flatMap((source) => source.entity?.name ?? [])
	}));
}

/** Names one of this account's conversations, or with `null` gives it back its own. `false`
 * when there is no such conversation of theirs. */
export async function renameConversation(
	db: Db,
	input: { universeId: string; keptBy: string; conversationId: string; title: string | null }
): Promise<boolean> {
	const { universeId, keptBy, conversationId, title } = input;
	if (!(await hasKeptConversation(db, { universeId, keptBy, conversationId }))) return false;
	if (title === null) {
		await db.delete(conversationTitle).where(titled(universeId, keptBy, conversationId));
		return true;
	}
	await db
		.insert(conversationTitle)
		.values({ universeId, keptBy, conversationId, title: title.trim() })
		.onConflictDoUpdate({
			target: [
				conversationTitle.universeId,
				conversationTitle.keptBy,
				conversationTitle.conversationId
			],
			set: { title: title.trim() }
		});
	return true;
}

const titled = (universeId: string, keptBy: string, conversationId: string) =>
	and(
		eq(conversationTitle.universeId, universeId),
		eq(conversationTitle.keptBy, keptBy),
		eq(conversationTitle.conversationId, conversationId)
	);

/** One conversation: its turns oldest first, and the name the GM gave it if any. */
export interface KeptConversation {
	conversationId: string;
	keptAt: Date;
	title: string | null;
	turns: KeptAnswerRecord[];
}

export interface GetKeptConversationInput {
	conversationId: string;
	universeId: string;
	keptBy: string;
}

/** One conversation's turns, oldest first, scoped by universe and owner - the read
 * `/w/[universe]/ask/[conversationId]` needs (issue #455, decision U11): opening a
 * specific conversation, whether from `ask/kept`'s index or from the dock's "open in
 * Ask", rather than the page only ever being able to show the newest one. Null for a
 * wrong id and for somebody else's conversation, the same way `keptAnswerById` already
 * answers those two cases identically, so a probe cannot tell them apart. */
export async function getKeptConversation(
	db: Db,
	input: GetKeptConversationInput
): Promise<KeptConversation | null> {
	const rows = await db
		.select()
		.from(keptAnswer)
		.where(
			and(
				eq(keptAnswer.conversationId, input.conversationId),
				eq(keptAnswer.universeId, input.universeId),
				eq(keptAnswer.keptBy, input.keptBy)
			)
		)
		.orderBy(asc(keptAnswer.keptAt));
	if (rows.length === 0) return null;

	const sources = await sourcesFor(
		db,
		rows.map((row) => row.id)
	);
	const turns: KeptAnswerRecord[] = rows.map((row) =>
		toKeptAnswerRecord(row, sources.get(row.id) ?? [])
	);
	const [name] = await db
		.select({ title: conversationTitle.title })
		.from(conversationTitle)
		.where(titled(input.universeId, input.keptBy, input.conversationId));
	return {
		conversationId: input.conversationId,
		keptAt: turns[turns.length - 1]!.keptAt,
		title: name?.title ?? null,
		turns
	};
}

export interface DeleteKeptConversationInput {
	conversationId: string;
	universeId: string;
	keptBy: string;
}

/** Issue #437's own new capability: "the product now stores everything rather than what
 * somebody chose", so the unit a GM can actually discard has to be the conversation, not
 * one turn cherry-picked out of an automatic transcript. Every row sharing the id goes,
 * with `kept_answer_source` following each on its own cascade - the same real, unflagged
 * delete `deleteKeptAnswer` always did, just scoped to the whole group. Returns false when
 * there was nothing this account could delete, the same answer for a wrong id and for
 * somebody else's. */
export async function deleteKeptConversation(
	db: Db,
	input: DeleteKeptConversationInput
): Promise<boolean> {
	return db.transaction(async (tx) => {
		await tx
			.delete(conversationTitle)
			.where(titled(input.universeId, input.keptBy, input.conversationId));
		const deleted = await tx
			.delete(keptAnswer)
			.where(keptInConversation(input.universeId, input.keptBy, input.conversationId))
			.returning({ id: keptAnswer.id });
		return deleted.length > 0;
	});
}

export interface KeptAnswerRefInput {
	id: string;
	universeId: string;
	keptBy: string;
}

/** One kept answer, with the same live resolution `listKeptAnswers` does. Scoped by
 * universe and owner in the query itself, so a wrong id and somebody else's id are the same
 * null and a probe cannot tell them apart. */
export async function keptAnswerById(
	db: Db,
	input: KeptAnswerRefInput
): Promise<KeptAnswerRecord | null> {
	const [row] = await db
		.select()
		.from(keptAnswer)
		.where(
			and(
				eq(keptAnswer.id, input.id),
				eq(keptAnswer.universeId, input.universeId),
				eq(keptAnswer.keptBy, input.keptBy)
			)
		)
		.limit(1);
	if (!row) return null;
	const sources = await sourcesFor(db, [row.id]);
	return toKeptAnswerRecord(row, sources.get(row.id) ?? []);
}

/** Question 2 of the issue, in one statement: the row is gone. Not flagged, not archived,
 * not hidden behind a `deleted_at` the history filters on. `kept_answer_source` goes with it
 * on the cascade. Returns false when there was nothing this account could delete, which is
 * the same answer for a wrong id and for somebody else's. */
export async function deleteKeptAnswer(db: Db, input: KeptAnswerRefInput): Promise<boolean> {
	const deleted = await db
		.delete(keptAnswer)
		.where(
			and(
				eq(keptAnswer.id, input.id),
				eq(keptAnswer.universeId, input.universeId),
				eq(keptAnswer.keptBy, input.keptBy)
			)
		)
		.returning({ id: keptAnswer.id });
	return deleted.length > 0;
}

async function sourcesFor(
	db: Db,
	keptAnswerIds: string[]
): Promise<Map<string, KeptAnswerSourceRecord[]>> {
	const rows = await db
		.select({
			id: keptAnswerSource.id,
			keptAnswerId: keptAnswerSource.keptAnswerId,
			rank: keptAnswerSource.rank,
			kind: keptAnswerSource.kind,
			pageTitle: keptAnswerSource.pageTitle,
			url: keptAnswerSource.url,
			statement: keptAnswerSource.statement,
			entityId: entity.id,
			entityName: entity.name,
			entitySlug: entity.slug,
			entityType: entityKind.key,
			dataSourceId: dataSource.id,
			dataSourceName: dataSource.name,
			attribution: dataSource.attribution,
			licence: dataSource.licence,
			licenceUrl: dataSource.licenceUrl,
			rulesPageId: rulesPage.id
		})
		.from(keptAnswerSource)
		.leftJoin(entity, eq(entity.id, keptAnswerSource.entityId))
		.leftJoin(entityKind, eq(entityKind.id, entity.kindId))
		.leftJoin(dataSource, eq(dataSource.id, keptAnswerSource.dataSourceId))
		// By the page's primary key: the url of a rules page ends in its id.
		.leftJoin(
			rulesPage,
			eq(
				rulesPage.id,
				sql`case when starts_with(${keptAnswerSource.url}, ${RULES_PAGE_URL_PREFIX}) then substr(${keptAnswerSource.url}, ${sql.raw(String(RULES_PAGE_URL_PREFIX.length + 1))})::uuid end`
			)
		)
		.where(inArray(keptAnswerSource.keptAnswerId, keptAnswerIds))
		.orderBy(asc(keptAnswerSource.keptAnswerId), asc(keptAnswerSource.rank));

	const byAnswer = new Map<string, KeptAnswerSourceRecord[]>();
	for (const row of rows) {
		const list = byAnswer.get(row.keptAnswerId) ?? [];
		list.push({
			id: row.id,
			rank: row.rank,
			kind: row.kind,
			entity:
				row.entityId && row.entityName && row.entitySlug && row.entityType
					? { id: row.entityId, name: row.entityName, slug: row.entitySlug, type: row.entityType }
					: null,
			dataSource:
				row.dataSourceId && row.dataSourceName !== null && row.attribution !== null
					? {
							id: row.dataSourceId,
							name: row.dataSourceName,
							attribution: row.attribution,
							licence: row.licence,
							licenceUrl: row.licenceUrl
						}
					: null,
			pageTitle: row.pageTitle,
			url: row.url,
			rulesPageId: row.rulesPageId,
			statement: row.statement
		});
		byAnswer.set(row.keptAnswerId, list);
	}
	return byAnswer;
}
