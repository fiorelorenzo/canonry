/**
 * What the Campaign page and a scene read (LOR-1599): which session the table would play
 * next and where the party last was, and each session's diary of what changed (RD14). All of
 * it is read from what the product already records: session ordinals, declared table
 * contexts, claims' intervals and confirmed revelations.
 */
import {
	alias,
	and,
	asc,
	desc,
	entityKindIsUnder,
	eq,
	isNotNull,
	ne,
	nextSessionAfter,
	or,
	playedSessionIds,
	sessionsForUniverse,
	type Db,
	type SessionOrdinalRow
} from '@canonry/db';
import {
	claim,
	entity,
	relationType,
	relationTypeLabel,
	revelation,
	sessionContext,
	work,
	workNode
} from '@canonry/db/schema';
import { stripMentionSyntax } from '#lib/markdown.ts';

export interface TableTarget {
	/** The table that is running right now, `null` between evenings. */
	running: { placeId: string | null; sessionId: string | null } | null;
	/** The session a "bring to the table" declares: the running one, else the first after
	 * the last one played (`nextSessionAfter`, shared with the world's home), else the first
	 * of all while none has been played. `null` when every one has been, or there is none. */
	next: SessionOrdinalRow | null;
	lastPlace: { id: string; name: string } | null;
	/** The scene of the last played evening that was opened from one. */
	restartNodeId: string | null;
	places: Array<{ id: string; name: string }>;
	sessions: SessionOrdinalRow[];
	/** The played sessions (`playedSessionIds`), with when the table was first declared for
	 * each; `null` for one played without the table. */
	playedOn: Map<string, Date | null>;
}

export async function tableTarget(db: Db, universeId: string): Promise<TableTarget> {
	const [sessions, contexts, played, places] = await Promise.all([
		sessionsForUniverse(db, universeId),
		db
			.select({
				sessionId: sessionContext.sessionEntityId,
				placeId: sessionContext.placeEntityId,
				workNodeId: sessionContext.workNodeId,
				startedAt: sessionContext.startedAt,
				endedAt: sessionContext.endedAt
			})
			.from(sessionContext)
			.where(eq(sessionContext.universeId, universeId))
			.orderBy(desc(sessionContext.startedAt)),
		playedSessionIds(db, universeId),
		db
			.select({ id: entity.id, name: entity.name })
			.from(entity)
			.where(and(eq(entity.universeId, universeId), entityKindIsUnder(entity.kindId, 'place')))
			.orderBy(asc(entity.name))
	]);

	const running = contexts.find((context) => context.endedAt === null) ?? null;

	const playedOn = new Map<string, Date | null>([...played].map((id) => [id, null]));
	// Newest first, so the date left in the map is the first time that session was declared.
	for (const context of contexts) {
		if (context.sessionId && played.has(context.sessionId)) {
			playedOn.set(context.sessionId, context.startedAt);
		}
	}

	const next =
		sessions.find((session) => session.id === running?.sessionId) ??
		nextSessionAfter(sessions, played) ??
		(played.size === 0 ? (sessions[0] ?? null) : null);

	const lastPlaceId = contexts.find((context) => context.placeId !== null)?.placeId;
	return {
		running: running && { placeId: running.placeId, sessionId: running.sessionId },
		next,
		lastPlace: places.find((place) => place.id === lastPlaceId) ?? null,
		restartNodeId:
			contexts.find(
				(context) => context.workNodeId && context.sessionId && played.has(context.sessionId)
			)?.workNodeId ?? null,
		places,
		sessions,
		playedOn
	};
}

export interface SceneRef {
	id: string;
	title: string;
	excerpt: string;
	workSlug: string;
}

/** A scene as the table and the Campaign page name it. */
export async function sceneRef(db: Db, nodeId: string | null): Promise<SceneRef | null> {
	if (!nodeId) return null;
	const [row] = await db
		.select({ id: workNode.id, title: workNode.title, body: workNode.body, workSlug: work.slug })
		.from(workNode)
		.innerJoin(work, eq(work.id, workNode.workId))
		.where(eq(workNode.id, nodeId));
	if (!row) return null;
	const { body, ...scene } = row;
	return { ...scene, excerpt: excerptOf(body) };
}

const EXCERPT_LENGTH = 220;

/** The first paragraph that is prose, cut at a word. */
export function excerptOf(body: string): string {
	const paragraph =
		stripMentionSyntax(body)
			.split('\n')
			.map((line) => line.trim())
			.find((line) => line !== '' && !line.startsWith('#') && !line.startsWith(':::')) ?? '';
	if (paragraph.length <= EXCERPT_LENGTH) return paragraph;
	return `${paragraph.slice(0, paragraph.lastIndexOf(' ', EXCERPT_LENGTH))}…`;
}

interface Named {
	name: string;
	slug: string;
}

/** One line of a session's diary. `read` was read from a sentence by the machine (RD3). */
export type DiaryLine = { read: boolean; subject: Named } & (
	| { kind: 'entry' }
	| { kind: 'link'; key: string; label: string; object: Named }
	| { kind: 'fact'; key: string; label: string; value: string }
);

export interface SessionDiary {
	/** Claims that hold from this session on. */
	began: DiaryLine[];
	/** Claims that hold up to and including this session, and no further. */
	ended: DiaryLine[];
	/** What the players discovered in it. */
	revealed: DiaryLine[];
}

const subject = alias(entity, 'diary_subject');
const object = alias(entity, 'diary_object');

const claimColumns = {
	literal: claim.objectLiteral,
	sourceKind: claim.sourceKind,
	key: relationType.key,
	label: relationType.label,
	translated: relationTypeLabel.label,
	subjectName: subject.name,
	subjectSlug: subject.slug,
	objectName: object.name,
	objectSlug: object.slug
};

function lineOf(row: {
	literal: { value: unknown } | null;
	sourceKind: string | null;
	key: string | null;
	label: string | null;
	translated: string | null;
	subjectName: string | null;
	subjectSlug: string | null;
	objectName: string | null;
	objectSlug: string | null;
}): DiaryLine {
	const marks = {
		read: row.sourceKind === 'reading',
		subject: { name: row.subjectName!, slug: row.subjectSlug! }
	};
	const predicate = { key: row.key!, label: row.translated ?? row.label! };
	return row.objectName !== null
		? {
				...marks,
				...predicate,
				kind: 'link',
				object: { name: row.objectName, slug: row.objectSlug! }
			}
		: { ...marks, ...predicate, kind: 'fact', value: String(row.literal?.value ?? '') };
}

/** Every session's diary, keyed by session entity id. A session nothing was recorded for has
 * no entry. */
export async function sessionDiaries(
	db: Db,
	universeId: string,
	sessions: readonly SessionOrdinalRow[],
	locale: string
): Promise<Map<string, SessionDiary>> {
	const diaries = new Map<string, SessionDiary>();
	if (sessions.length === 0) return diaries;
	const diaryOf = (sessionId: string): SessionDiary => {
		let diary = diaries.get(sessionId);
		if (!diary) {
			diary = { began: [], ended: [], revealed: [] };
			diaries.set(sessionId, diary);
		}
		return diary;
	};
	const translation = and(
		eq(relationTypeLabel.relationTypeId, relationType.id),
		eq(relationTypeLabel.locale, locale)
	);

	const [changes, discovered] = await Promise.all([
		// A derived claim's bounds are its premises', so it is not a second change.
		db
			.select({ ...claimColumns, validFrom: claim.validFrom, validTo: claim.validTo })
			.from(claim)
			.innerJoin(relationType, eq(relationType.id, claim.predicateId))
			.leftJoin(relationTypeLabel, translation)
			.innerJoin(subject, eq(subject.id, claim.subjectEntityId))
			.leftJoin(object, eq(object.id, claim.objectEntityId))
			.where(
				and(
					eq(claim.universeId, universeId),
					eq(claim.status, 'active'),
					ne(claim.sourceKind, 'derived'),
					or(isNotNull(claim.validFrom), isNotNull(claim.validTo))
				)
			)
			.orderBy(asc(subject.name), asc(claim.createdAt)),
		db
			.select({
				...claimColumns,
				sessionId: revelation.sessionEntityId,
				kind: revelation.kind,
				status: claim.status,
				entryName: entity.name,
				entrySlug: entity.slug
			})
			.from(revelation)
			.leftJoin(entity, eq(entity.id, revelation.entityId))
			.leftJoin(claim, eq(claim.id, revelation.claimId))
			.leftJoin(relationType, eq(relationType.id, claim.predicateId))
			.leftJoin(relationTypeLabel, translation)
			.leftJoin(subject, eq(subject.id, claim.subjectEntityId))
			.leftJoin(object, eq(object.id, claim.objectEntityId))
			.where(
				and(
					eq(revelation.universeId, universeId),
					isNotNull(revelation.confirmedAt),
					isNotNull(revelation.sessionEntityId)
				)
			)
			.orderBy(asc(revelation.confirmedAt))
	]);

	const byOrdinal = new Map(sessions.map((session) => [session.ordinal, session.id]));
	for (const row of changes) {
		const from = row.validFrom === null ? undefined : byOrdinal.get(row.validFrom);
		const to = row.validTo === null ? undefined : byOrdinal.get(row.validTo);
		if (from) diaryOf(from).began.push(lineOf(row));
		if (to) diaryOf(to).ended.push(lineOf(row));
	}
	for (const row of discovered) {
		if (row.kind === 'entity') {
			diaryOf(row.sessionId!).revealed.push({
				kind: 'entry',
				read: false,
				subject: { name: row.entryName!, slug: row.entrySlug! }
			});
		} else if (row.status === 'active') {
			diaryOf(row.sessionId!).revealed.push(lineOf(row));
		}
	}
	return diaries;
}
