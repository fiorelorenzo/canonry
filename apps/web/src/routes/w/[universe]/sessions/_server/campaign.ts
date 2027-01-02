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
	firstActiveEvenings,
	inArray,
	nextSessionAfter,
	or,
	playedSessionIds,
	sessionDiscoveries,
	sessionsForUniverse,
	unplayedSessionIds,
	type Db,
	type DiaryRevelation,
	type SessionOrdinalRow,
	readSentences,
	type ReadSentence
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
import { plainWords, stripSecretsForPlayers } from '@canonry/lang';

export interface TableTarget {
	/** The table that is running right now, `null` between evenings. */
	running: { placeId: string | null; sessionId: string | null } | null;
	/** The session a "bring to the table" declares: the running one, else the first after
	 * the last one played (`nextSessionAfter`, shared with the world's home), else the first
	 * of all while none has been played. `null` when every one has been, or there is none. */
	next: SessionOrdinalRow | null;
	lastPlace: { id: string; name: string } | null;
	/** The scene the last played session was opened from, `null` when it was from none. */
	restartNodeId: string | null;
	places: Array<{ id: string; name: string }>;
	sessions: SessionOrdinalRow[];
	/** The played sessions (`playedSessionIds`), with when each was first at the table with
	 * something done; `null` for one played without the table. */
	playedOn: Map<string, Date | null>;
	/** The sessions the GM said were not played (LOR-2287). */
	unplayed: Set<string>;
}

export async function tableTarget(db: Db, universeId: string): Promise<TableTarget> {
	const [sessions, contexts, played, evenings, places, unplayed] = await Promise.all([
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
		firstActiveEvenings(db, universeId),
		db
			.select({ id: entity.id, name: entity.name })
			.from(entity)
			.where(and(eq(entity.universeId, universeId), entityKindIsUnder(entity.kindId, 'place')))
			.orderBy(asc(entity.name)),
		unplayedSessionIds(db, universeId)
	]);

	const running = contexts.find((context) => context.endedAt === null) ?? null;

	const playedOn = new Map<string, Date | null>(
		[...played].map((id) => [id, evenings.get(id) ?? null])
	);
	const lastPlayed = sessions.findLast((session) => played.has(session.id));

	const next =
		sessions.find((session) => session.id === running?.sessionId) ??
		nextSessionAfter(sessions, played) ??
		(played.size === 0 ? (sessions[0] ?? null) : null);

	const lastPlaceId = contexts.find((context) => context.placeId !== null)?.placeId;
	return {
		running: running && { placeId: running.placeId, sessionId: running.sessionId },
		next,
		lastPlace: places.find((place) => place.id === lastPlaceId) ?? null,
		// Newest first: the scene that session was last opened from.
		restartNodeId:
			contexts.find((context) => context.workNodeId && context.sessionId === lastPlayed?.id)
				?.workNodeId ?? null,
		places,
		sessions,
		playedOn,
		unplayed
	};
}

export interface SceneRef {
	id: string;
	title: string;
	excerpt: string;
	workSlug: string;
}

/** A scene as the table and the Campaign page name it. */
export async function sceneRef(
	db: Db,
	nodeId: string | null,
	/** `openOnly` quotes nothing from a `:::secret` or `:::gmnote` block (LOR-1795, the table). */
	{ openOnly = false }: { openOnly?: boolean } = {}
): Promise<SceneRef | null> {
	if (!nodeId) return null;
	const [row] = await db
		.select({ id: workNode.id, title: workNode.title, body: workNode.body, workSlug: work.slug })
		.from(workNode)
		.innerJoin(work, eq(work.id, workNode.workId))
		.where(eq(workNode.id, nodeId));
	if (!row) return null;
	const { body, ...scene } = row;
	return { ...scene, excerpt: excerptOf(openOnly ? stripSecretsForPlayers(body) : body) };
}

const EXCERPT_LENGTH = 220;

/** The first paragraph that is prose, cut at a word. */
export function excerptOf(body: string): string {
	const paragraph =
		body
			.split(/\n\s*\n/)
			.filter((block) => !block.trimStart().startsWith('#'))
			.map((block) => plainWords(block))
			.find((words) => words !== '') ?? '';
	if (paragraph.length <= EXCERPT_LENGTH) return paragraph;
	return `${paragraph.slice(0, paragraph.lastIndexOf(' ', EXCERPT_LENGTH))}…`;
}

interface Named {
	name: string;
	slug: string;
}

/** Where in a revision a claim was read from. */
interface SourceSpan {
	revisionId: string;
	spanStart: number;
	spanEnd: number;
}

type Nullable<T> = { [K in keyof T]: T[K] | null };

/** One line of a session's diary. `read` was read from a sentence by the machine (RD3); `quote`
 * is the sentence the claim was read from, null for one written by hand and for an entry. */
export type DiaryLine = { read: boolean; subject: Named; quote: ReadSentence | null } & (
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
	revisionId: claim.sourceRevisionId,
	spanStart: claim.spanStart,
	spanEnd: claim.spanEnd,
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
		quote: null,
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

/** One discovery as a diary line: the names and values the players read. */
function discoveredLine(found: DiaryRevelation): DiaryLine {
	if (found.kind === 'entity') {
		return { kind: 'entry', read: false, quote: null, subject: found.entity };
	}
	if (found.kind === 'fact') {
		return {
			kind: 'fact',
			quote: null,
			read: found.read,
			subject: found.entity,
			key: found.predicateKey,
			label: found.predicateLabel,
			value: found.label
		};
	}
	return {
		kind: 'link',
		quote: null,
		read: found.read,
		key: found.relationKey,
		label: found.relationLabel,
		subject: { name: found.from.name, slug: found.from.slug },
		object: { name: found.to.name, slug: found.to.slug }
	};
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
		sessionDiscoveries(
			db,
			universeId,
			sessions.map((session) => session.id),
			locale
		)
	]);

	// Guardrail 3: a change shows the sentence its claim was read from. A discovery names its
	// revelation, so the claim behind it is read here: the players' own loader never carries it.
	const revelationIds = [...discovered.values()].flat().map((found) => found.id);
	const behind =
		revelationIds.length === 0
			? []
			: await db
					.select({
						id: revelation.id,
						revisionId: claim.sourceRevisionId,
						spanStart: claim.spanStart,
						spanEnd: claim.spanEnd
					})
					.from(revelation)
					.innerJoin(claim, eq(claim.id, revelation.claimId))
					.where(inArray(revelation.id, revelationIds));

	const sourced: { line: DiaryLine; span: SourceSpan }[] = [];
	const quoting = (line: DiaryLine, row: Partial<Nullable<SourceSpan>> | undefined) => {
		if (row?.revisionId && row.spanStart != null && row.spanEnd != null) {
			sourced.push({
				line,
				span: { revisionId: row.revisionId, spanStart: row.spanStart, spanEnd: row.spanEnd }
			});
		}
		return line;
	};

	const byOrdinal = new Map(sessions.map((session) => [session.ordinal, session.id]));
	for (const row of changes) {
		const from = row.validFrom === null ? undefined : byOrdinal.get(row.validFrom);
		const to = row.validTo === null ? undefined : byOrdinal.get(row.validTo);
		if (from) diaryOf(from).began.push(quoting(lineOf(row), row));
		if (to) diaryOf(to).ended.push(quoting(lineOf(row), row));
	}
	const spans = new Map(behind.map((row) => [row.id, row]));
	for (const [sessionId, found] of discovered) {
		diaryOf(sessionId).revealed.push(
			...found.map((one) => quoting(discoveredLine(one), spans.get(one.id)))
		);
	}

	if (sourced.length > 0) {
		const sentences = await readSentences(
			db,
			sourced.map(({ span }) => span)
		);
		sourced.forEach(({ line }, index) => (line.quote = sentences[index]!));
	}
	return diaries;
}
