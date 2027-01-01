/**
 * LOR-2263: the links of an entry, changed by hand from its page.
 *
 * A link read from a text is taken out as a reading correction (SPEC.md 4.2), so the next save
 * does not write it again. A link somebody stated or accepted is retracted. A derived one is
 * neither: it goes when what it stands on does. A link added by hand is the GM's own claim, held
 * to the checks an accepted one is. One that corrects a link which was kept off a shared screen
 * (`offScreenClaimIds`: "Only you", a fenced sentence, a GM-only entry) is the GM's alone, so that
 * putting a link right never publishes it (guardrail 6). Every change derives and flags again in its transaction, and
 * is taken back by `undoLinkChange` with what it answered.
 */
import { sentenceSpans } from '@canonry/lang';
import { and, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import type { Db } from '../client.js';
import { claim } from '../schema/claim.js';
import { validateClaim, type ClaimViolation } from '../schema/claim-rules.js';
import { entity } from '../schema/entity.js';
import { entityKind } from '../schema/entity-kind.js';
import { relationType } from '../schema/relation.js';
import { revision } from '../schema/revision.js';
import { ClaimDerivedError, ClaimNotFoundError } from './claims.js';
import { lockDerivation, refreshDerivedClaims } from './derived-claims.js';
import { entityKindIndexForUniverse } from './entity-kinds.js';
import { releaseKeptCopies, syncKeptCopies } from './link-marks.js';
import { offScreenClaimIds } from './off-screen.js';
import { correctReading, liftCorrection, sentenceHash } from './reading-corrections.js';

/** The link is already said, by the GM or by something they accepted. */
export class LinkExistsError extends Error {
	constructor() {
		super('this link is already there');
		this.name = 'LinkExistsError';
	}
}

/** The two entries or the predicate do not make a claim the canon takes. */
export class LinkRefusedError extends Error {
	constructor(readonly violations: ClaimViolation[]) {
		super(`link refused: ${violations.join(', ')}`);
		this.name = 'LinkRefusedError';
	}
}

/** A change cannot be taken back: the sentence a removed link was read from is gone, or the link
 * has been written again since. */
export class LinkUndoError extends Error {
	constructor(readonly code: 'textChanged' | 'gone') {
		super(`the change cannot be undone: ${code}`);
		this.name = 'LinkUndoError';
	}
}

export interface NewLink {
	predicateId: string;
	/** `from` when the entry is the link's subject, `to` when it is the object. */
	direction: 'from' | 'to';
	otherId: string;
	/** The GM keeps it to themselves ("Only you"). */
	onlyYou?: boolean;
}

export interface ChangeLinksInput {
	universeId: string;
	/** The entry whose page the change is made on: every claim named must be about it. */
	entityId: string;
	remove?: readonly string[];
	add?: NewLink;
	userId: string;
}

export interface LinkChange {
	removed: string[];
	added: string | null;
	/** The link added is "Only you": asked for, or because one it replaced was off screen. */
	onlyYou: boolean;
}

const endsOf = (rows: readonly { subjectEntityId: string; objectEntityId: string | null }[]) =>
	rows.flatMap((row) => [row.subjectEntityId, ...(row.objectEntityId ? [row.objectEntityId] : [])]);

async function sourceEntries(
	tx: Pick<Db, 'select'>,
	revisionIds: readonly string[]
): Promise<Map<string, string>> {
	if (revisionIds.length === 0) return new Map();
	const rows = await tx
		.select({ id: revision.id, entityId: revision.entityId })
		.from(revision)
		.where(inArray(revision.id, [...new Set(revisionIds)]));
	return new Map(rows.map((row) => [row.id, row.entityId]));
}

/** The entries a link of `entityId` can go to, by name: what the form that adds one lists. Every
 * one of them and no text of theirs. */
export async function linkTargets(
	db: Pick<Db, 'select'>,
	universeId: string,
	entitySlug: string
): Promise<{ slug: string; name: string; type: string; aliases: string[] }[]> {
	const rows = await db
		.select({
			slug: entity.slug,
			name: entity.name,
			type: entityKind.key,
			aliases: entity.aliases
		})
		.from(entity)
		.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
		.where(and(eq(entity.universeId, universeId), ne(entity.slug, entitySlug)))
		.orderBy(entity.name);
	return rows.map((row) => ({ ...row, aliases: row.aliases.map((alias) => alias.text) }));
}

/** Removes links, adds one, or both at once, which is a link corrected. */
export async function changeLinks(db: Db, input: ChangeLinksInput): Promise<LinkChange> {
	const { universeId, entityId } = input;
	return db.transaction(async (tx) => {
		await lockDerivation(tx, universeId);
		const now = new Date();
		const removed: string[] = [];
		const touched: string[] = [];

		const asked = [...new Set(input.remove ?? [])];
		// Read before anything is taken out: what is off screen is judged on the claims as they are.
		const off = input.add && asked.length > 0 ? await offScreenClaimIds(tx, universeId) : null;
		if (asked.length > 0) {
			const rows = await tx
				.select()
				.from(claim)
				.where(
					and(
						inArray(claim.id, asked),
						eq(claim.universeId, universeId),
						eq(claim.status, 'active'),
						or(eq(claim.subjectEntityId, entityId), eq(claim.objectEntityId, entityId))
					)
				)
				.for('update');
			if (rows.length !== asked.length) {
				throw new ClaimNotFoundError(asked.filter((id) => !rows.some((row) => row.id === id)));
			}
			const derived = rows.filter((row) => row.sourceKind === 'derived');
			if (derived.length > 0) throw new ClaimDerivedError(derived.map((row) => row.id));
			touched.push(...endsOf(rows));

			const read = rows.filter((row) => row.sourceKind === 'reading');
			const sources = await sourceEntries(
				tx,
				read.map((row) => row.sourceRevisionId!)
			);
			const gone = new Set<string>();
			for (const row of read) {
				if (gone.has(row.id)) continue;
				const ids = await correctReading(tx, {
					row,
					entityId: sources.get(row.sourceRevisionId!)!,
					flagProposalId: null,
					decidedBy: input.userId,
					now
				});
				for (const id of ids) gone.add(id);
			}
			const stated = rows.filter((row) => row.sourceKind !== 'reading').map((row) => row.id);
			if (stated.length > 0) {
				await tx
					.update(claim)
					.set({ status: 'retracted', updatedAt: now })
					.where(inArray(claim.id, stated));
			}
			removed.push(...gone, ...stated);
			await releaseKeptCopies(tx, universeId);
		}

		let added: string | null = null;
		let onlyYou = false;
		if (input.add) {
			const { predicateId, direction, otherId } = input.add;
			const subjectId = direction === 'from' ? entityId : otherId;
			const objectId = direction === 'from' ? otherId : entityId;
			onlyYou = input.add.onlyYou === true || removed.some((id) => off?.has(id));
			added = await stateLink(tx, {
				universeId,
				predicateId,
				subjectId,
				objectId,
				gmOnly: onlyYou
			});
			if (onlyYou) await syncKeptCopies(tx, [added]);
			touched.push(subjectId, objectId);
		}

		await refreshDerivedClaims(tx, universeId, { entityIds: [...new Set(touched)] });
		return { removed, added, onlyYou };
	});
}

/** Writes the GM's own claim between two entries. */
async function stateLink(
	tx: Pick<Db, 'select' | 'insert'>,
	input: {
		universeId: string;
		predicateId: string;
		subjectId: string;
		objectId: string;
		gmOnly: boolean;
	}
): Promise<string> {
	const { universeId, predicateId, subjectId, objectId, gmOnly } = input;
	const [predicate] = await tx
		.select()
		.from(relationType)
		.where(
			and(
				eq(relationType.id, predicateId),
				or(isNull(relationType.universeId), eq(relationType.universeId, universeId))
			)
		);
	const ends = await tx
		.select({ id: entity.id, kind: entityKind.key })
		.from(entity)
		.innerJoin(entityKind, eq(entityKind.id, entity.kindId))
		.where(and(eq(entity.universeId, universeId), inArray(entity.id, [subjectId, objectId])));
	const subject = ends.find((end) => end.id === subjectId);
	const object = ends.find((end) => end.id === objectId);
	if (!predicate || !subject || !object) throw new LinkRefusedError(['objectKindMismatch']);
	const violations = validateClaim(
		{
			subjectKind: subject.kind,
			objectEntityKind: object.kind,
			objectLiteral: null,
			selfLoop: subjectId === objectId
		},
		predicate,
		await entityKindIndexForUniverse(tx, universeId)
	);
	if (violations.length > 0) throw new LinkRefusedError(violations);

	// The same link said the other way round is the same link: by a symmetric predicate, or by
	// the predicate that is this one's inverse.
	const backwards = [
		...(predicate.symmetric ? [predicate.id] : []),
		...(predicate.inverseOf ? [predicate.inverseOf] : [])
	];
	const [said] = await tx
		.select({ id: claim.id })
		.from(claim)
		.where(
			and(
				eq(claim.universeId, universeId),
				eq(claim.status, 'active'),
				sql`${claim.sourceKind} not in ('reading', 'derived')`,
				isNull(claim.validFrom),
				isNull(claim.validTo),
				or(
					and(
						eq(claim.predicateId, predicate.id),
						eq(claim.subjectEntityId, subjectId),
						eq(claim.objectEntityId, objectId)
					),
					backwards.length > 0
						? and(
								inArray(claim.predicateId, backwards),
								eq(claim.subjectEntityId, objectId),
								eq(claim.objectEntityId, subjectId)
							)
						: undefined
				)
			)
		)
		.limit(1);
	if (said) throw new LinkExistsError();
	const [written] = await tx
		.insert(claim)
		.values({
			universeId,
			subjectEntityId: subjectId,
			predicateId: predicate.id,
			objectEntityId: objectId,
			sourceKind: 'gm',
			authorKind: 'human',
			gmOnly
		})
		.returning({ id: claim.id });
	return written!.id;
}

/** Takes a change of `changeLinks` back: the removed links hold again, the added one goes. */
export async function undoLinkChange(
	db: Db,
	input: { universeId: string; entityId: string; removed: readonly string[]; added: string | null }
): Promise<void> {
	const { universeId, entityId } = input;
	await db.transaction(async (tx) => {
		await lockDerivation(tx, universeId);
		const now = new Date();
		const touched: string[] = [];
		if (input.added) {
			const rows = await tx
				.update(claim)
				.set({ status: 'retracted', updatedAt: now })
				.where(
					and(
						eq(claim.id, input.added),
						eq(claim.universeId, universeId),
						eq(claim.status, 'active'),
						eq(claim.sourceKind, 'gm'),
						or(eq(claim.subjectEntityId, entityId), eq(claim.objectEntityId, entityId))
					)
				)
				.returning();
			if (rows.length === 0) throw new LinkUndoError('gone');
			touched.push(...endsOf(rows));
		}

		const asked = [...new Set(input.removed)];
		if (asked.length > 0) {
			const rows = await tx
				.select()
				.from(claim)
				.where(
					and(
						inArray(claim.id, asked),
						eq(claim.universeId, universeId),
						eq(claim.status, 'retracted')
					)
				)
				.for('update');
			if (rows.length !== asked.length || !rows.some((row) => endsOf([row]).includes(entityId))) {
				throw new LinkUndoError('gone');
			}
			touched.push(...endsOf(rows));

			const read = rows.filter((row) => row.sourceKind === 'reading');
			if (read.length > 0) {
				const sources = await sourceEntries(
					tx,
					read.map((row) => row.sourceRevisionId!)
				);
				await assertStillSaid(tx, read, sources);
				const byTriple = new Map<string, typeof read>();
				for (const row of read) {
					const key = [
						sources.get(row.sourceRevisionId!),
						row.subjectEntityId,
						row.predicateId,
						row.objectEntityId,
						JSON.stringify(row.objectLiteral)
					].join('|');
					(byTriple.get(key) ?? byTriple.set(key, []).get(key)!).push(row);
				}
				for (const group of byTriple.values()) {
					await liftCorrection(tx, sources.get(group[0]!.sourceRevisionId!)!, group);
				}
			}
			await tx
				.update(claim)
				.set({ status: 'active', updatedAt: now })
				.where(inArray(claim.id, asked))
				.catch((err: unknown) => {
					const cause = err instanceof Error ? (err.cause as { code?: string }) : undefined;
					if (cause?.code === '23505') throw new LinkUndoError('gone');
					throw err;
				});
		}
		await releaseKeptCopies(tx, universeId);
		await refreshDerivedClaims(tx, universeId, { entityIds: [...new Set(touched)] });
	});
}

/** A reading comes back only while the entry it was read from still says its sentence. */
async function assertStillSaid(
	tx: Pick<Db, 'select'>,
	read: readonly (typeof claim.$inferSelect)[],
	sources: ReadonlyMap<string, string>
): Promise<void> {
	const revisions = await tx
		.select({ id: revision.id, body: revision.body })
		.from(revision)
		.where(inArray(revision.id, [...new Set(read.map((row) => row.sourceRevisionId!))]));
	const current = await tx
		.select({ id: entity.id, body: entity.body })
		.from(entity)
		.where(inArray(entity.id, [...new Set(sources.values())]));
	const oldBodies = new Map(revisions.map((row) => [row.id, sentenceSpans(row.body)]));
	const saidNow = new Map(
		current.map((row) => [
			row.id,
			new Set(sentenceSpans(row.body).map((span) => sentenceHash(span.text)))
		])
	);
	for (const row of read) {
		const sentence = oldBodies
			.get(row.sourceRevisionId!)!
			.find((span) => row.spanStart! >= span.start && row.spanStart! < span.end);
		if (
			!sentence ||
			!saidNow.get(sources.get(row.sourceRevisionId!)!)!.has(sentenceHash(sentence.text))
		) {
			throw new LinkUndoError('textChanged');
		}
	}
}
